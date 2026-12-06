import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { readStore, resolveProjectRoot } from './store.js';
import {
  callDeepSeekMultiTurnJson,
  normalizeDeepSeekModel,
  sanitizeForLlm,
  streamDeepSeekMultiTurn,
} from './aiClient.js';
import { getPersonalMemoriesForAiContext } from './personalMemory.js';
import {
  createExpertAgenticToolset,
  getExpertsSnapshot,
  parseExpertMentions,
  searchExpertsForGlobalAssistant,
} from './experts.js';
import { expertRagEngine } from './expertRag.js';
import { getRelayMonitorState } from './relayMonitor.js';
import { getCachedAiProjects } from './aiProjects.js';
import { scanDailyDigests } from './dailyDigest.js';
import { getWeeklySummarySnapshot } from './weeklySummary.js';
import { scanApiVault } from './apiVault.js';
import { scanMcpHub } from './mcpHub.js';
import { scanApps, scanEgoLiteBookmarks, scanSkills } from './system.js';
import { getWeatherForCity } from './weather.js';
import {
  buildAccountingAssistantCandidates,
  getAccountingSnapshot,
} from './accounting.js';
import { getCachedWebsiteSnapshots } from './websites.js';
import { readVideoFavoritesFile } from './videoFavorites.js';
import { computePostingHealth } from '../shared/socialCatalog.js';
import type {
  AiAssistantCitation,
  AiAssistantMessage,
  AiAssistantProposedAction,
  AiAssistantScope,
  AiAssistantSession,
  DeepSeekModelId,
  ExpertAgenticStep,
  ExpertRetrievalMeta,
  ModuleId,
  TaskPriority,
} from '../shared/types.js';

const DATA_DIR = path.join(resolveProjectRoot(), 'data');
const SESSIONS_PATH = path.join(DATA_DIR, 'ai-assistant-sessions.json');

export const ALL_ASSISTANT_SCOPES: AiAssistantScope[] = [
  'bookmarks',
  'personal_memory',
  'experts',
  'memos',
  'tasks_projects',
  'ai_projects',
  'daily_digest',
  'relays',
  'social_accounts',
  'assets_skills',
  'accounting',
  'ops_weather',
];

export function detectNaturalScopeHints(query: string): AiAssistantScope[] {
  const q = query.toLowerCase();
  const hints: AiAssistantScope[] = [];
  if (/网址导航|书签|收藏夹|导航里|导航中|网站列表/.test(q)) hints.push('bookmarks');
  if (/备忘录|随手记|便签/.test(q)) hints.push('memos');
  if (/个人记忆|个人档案|个人原则/.test(q)) hints.push('personal_memory');
  if (/专家智库|专家团|专家视角/.test(q)) hints.push('experts');
  if (/任务看板|待办|工作流|方法论|项目进度/.test(q)) hints.push('tasks_projects');
  if (/项目雷达|ai\s*雷达/.test(q)) hints.push('ai_projects');
  if (/每日日报|晨报|日报|周报|周总结|每周总结|本周复盘|本周总结/.test(q)) hints.push('daily_digest');
  if (/中转站|模型价格|比价|api\s*余额/.test(q)) hints.push('relays');
  if (/社媒矩阵|小红书号|抖音号|账号矩阵/.test(q)) hints.push('social_accounts');
  if (
    /软件|装了什么|装了哪些|装了啥|安装了|已安装|本机|电脑上|客户端|桌面应用|应用列表|mac\s*应用|技能中心|skills?|账号台账|接口库|工作区|mcp/.test(
      q
    )
  ) {
    hints.push('assets_skills');
  }
  if (
    /记账|账单|开销|花销|花费|花在|花了|钱花|收了多少|支出|收入|贷款|e招贷|还贷|月供|信用卡|余额|消费|财务|预算|省钱|房租|租金|物业|外卖|咖啡|打车|理财|基金|余额宝|净资产|负债|托管/.test(
      q
    )
  ) {
    hints.push('accounting');
  }
  if (/云主机|服务器|网站监控|天气/.test(q)) hints.push('ops_weather');
  return hints;
}

const ASSISTANT_FOLLOWUP_RE =
  /^(?:那|这|它|他|她|上面|刚才|刚刚|前面|其中|继续|详细|具体|再|还有|比如|举个例子|怎么落地|怎么用|展开|追问|从网址导航|从备忘|从专家|换成|帮我找|再找找|不是这个|我说的是)|(?:它|这个|那个|刚才说的|上面提到|具体怎么|怎么应用到|this|that|it|they|above)/i;

export function buildEffectiveRetrievalQuery(
  currentMessage: string,
  history: Array<{ role: 'user' | 'assistant'; content: string }>
): string {
  const trimmed = currentMessage.trim();
  if (!trimmed || history.length === 0) return trimmed;
  // Only carry prior user topic when the current turn is short or clearly a follow-up reference;
  // prevents topic bleed when the user starts a brand-new question in the same chat session.
  const isFollowup = trimmed.length <= 22 || ASSISTANT_FOLLOWUP_RE.test(trimmed);
  if (!isFollowup) return trimmed;

  const lastUser = [...history]
    .reverse()
    .find((m) => m.role === 'user' && m.content.trim().length >= 4);
  if (!lastUser) return trimmed;
  const prev = lastUser.content.trim().slice(0, 120);
  if (!prev || prev === trimmed) return trimmed;
  return `${trimmed} ${prev}`.slice(0, 320);
}

const MODULE_LABELS: Record<ModuleId, string> = {
  overview: '总览看板',
  tasks: '任务看板',
  plans: '计划',
  progress: '项目进度',
  ai_projects: 'AI 项目雷达',
  daily_digest: '每日日报',
  weekly_summary: '每周总结',
  memos: '随手备忘录',
  video_favorites: '视频收藏',
  personal_memory: '个人信息与记忆',
  experts: '专家智库',
  workflows: '方法论与工作流',
  bookmarks: '网址导航',
  servers: '云主机监控',
  local_services: '本地服务',
  websites: '网站监控',
  github: 'GitHub 仓库',
  software: '软件管理',
  files: '文件工作区',
  skills: '技能中心',
  mcp_hub: 'MCP 中心',
  accounts: '账号台账',
  api_relays: '中转站监控',
  social_accounts: '社媒矩阵',
  accounting: '个人记账',
  weather: '天气与环境',
};

export interface RetrievalCandidate {
  module: ModuleId;
  moduleLabel: string;
  title: string;
  text: string;
  boost?: number;
  expertId?: string;
  articleId?: string;
}

const STOP_WORDS = new Set([
  '的', '了', '吗', '呢', '吧', '啊', '和', '与', '在', '是', '有', '我', '你', '帮', '请', '一下', '什么', '怎么', '哪些', '如何', '可以', '这个', '那个', '目前', '现在', '最近',
  'the', 'and', 'for', 'with', 'how', 'what', 'which', 'are', 'is', 'my', 'me',
]);

export function extractQueryTerms(query: string): string[] {
  const lower = query.toLowerCase();
  const terms = new Set<string>();

  // English/alphanumeric tokens (e.g. deepseek, gpt-5, hsk, yct, claude, openrouter)
  const enMatches = lower.match(/[a-z0-9][a-z0-9._-]{1,}/g) ?? [];
  for (const t of enMatches) {
    if (!STOP_WORDS.has(t)) terms.add(t);
  }

  // Chinese runs -> full run + 2-char bigrams for high recall without external tokenizer
  const zhRuns = lower.match(/[\u4e00-\u9fff]{2,}/g) ?? [];
  for (const run of zhRuns) {
    if (run.length <= 6 && !STOP_WORDS.has(run)) terms.add(run);
    for (let i = 0; i < run.length - 1; i += 1) {
      const bg = run.slice(i, i + 2);
      if (!STOP_WORDS.has(bg)) terms.add(bg);
    }
  }

  return Array.from(terms).slice(0, 32);
}

export function scoreCorpusCandidates(
  query: string,
  candidates: RetrievalCandidate[],
  topK = 12
): Array<RetrievalCandidate & { score: number }> {
  const terms = extractQueryTerms(query);
  if (terms.length === 0) {
    return candidates
      .slice(0, topK)
      .map((c) => ({ ...c, score: c.boost ?? 1 }));
  }

  const scored: Array<RetrievalCandidate & { score: number }> = [];
  for (const item of candidates) {
    const titleLower = item.title.toLowerCase();
    const textLower = item.text.toLowerCase();
    let score = 0;
    for (const term of terms) {
      const weight = term.length >= 3 ? 2 : 1;
      if (titleLower.includes(term)) score += 4 * weight;
      if (textLower.includes(term)) score += 1.5 * weight;
    }
    if (score > 0) {
      scored.push({ ...item, score: score + (item.boost ?? 0) });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, topK);
}

async function readSessionsDisk(): Promise<AiAssistantSession[]> {
  try {
    const raw = await fs.readFile(SESSIONS_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as AiAssistantSession[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeSessionsDisk(sessions: AiAssistantSession[]): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const trimmed = sessions.slice(0, 20);
  const tmp = `${SESSIONS_PATH}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(trimmed, null, 2), 'utf-8');
  await fs.rename(tmp, SESSIONS_PATH);
}

export async function listAssistantSessions(): Promise<AiAssistantSession[]> {
  return readSessionsDisk();
}

export async function deleteAssistantSession(id: string): Promise<void> {
  const sessions = await readSessionsDisk();
  await writeSessionsDisk(sessions.filter((s) => s.id !== id));
}

async function assembleStillwaterContext(options: {
  query: string;
  currentMessage: string;
  scopes: AiAssistantScope[];
  activeModule?: ModuleId;
  forcedExpertIds?: string[];
}): Promise<{
  executiveContext: string;
  retrievedContext: string;
  expertMentionContext: string;
  citations: AiAssistantCitation[];
  effectiveScopes: AiAssistantScope[];
  retrievalMeta?: ExpertRetrievalMeta;
}> {
  const requestedAll =
    options.scopes.length === 0 || options.scopes.length >= ALL_ASSISTANT_SCOPES.length;
  const naturalHints = requestedAll ? detectNaturalScopeHints(options.currentMessage) : [];
  const effectiveScopes =
    naturalHints.length > 0
      ? naturalHints
      : options.scopes.length > 0
        ? options.scopes
        : ALL_ASSISTANT_SCOPES;
  const scopeSet = new Set<AiAssistantScope>(effectiveScopes);
  const isNarrowed = effectiveScopes.length <= 2;
  const store = await readStore();
  const executiveParts: string[] = [];
  const candidates: RetrievalCandidate[] = [];

  executiveParts.push(
    `当前日期：${new Date().toISOString().slice(0, 10)}；用户当前浏览模块：${
      options.activeModule ? MODULE_LABELS[options.activeModule] : '总览看板'
    }；本次限定检索范围：${isNarrowed ? effectiveScopes.join('、') : '全部版块'}。`
  );

  // 0. Bookmarks / Website Navigation (ALL bookmarks, no 200 truncation!)
  if (scopeSet.has('bookmarks')) {
    const bmScan = await scanEgoLiteBookmarks(store.bookmarkMeta, store.customBookmarks).catch(
      () => ({ bookmarks: [] })
    );
    const catCounts = new Map<string, number>();
    for (const bm of bmScan.bookmarks) {
      catCounts.set(bm.topCategory, (catCounts.get(bm.topCategory) || 0) + 1);
      candidates.push({
        module: 'bookmarks',
        moduleLabel: '网址导航',
        title: bm.name,
        text: `分类:${bm.topCategory}/${bm.subCategory} 链接:${bm.url} 域名:${bm.domain} 简介:${bm.summary} 备注:${bm.meta.note || ''}`,
        boost: bm.meta.pinned ? 1.5 : 0.4,
      });
    }
    if (bmScan.bookmarks.length > 0) {
      const catSummary = Array.from(catCounts.entries())
        .map(([c, n]) => `${c}(${n})`)
        .join('、');
      executiveParts.push(
        `【网址导航】共收录 ${bmScan.bookmarks.length} 个站点，大类分布：${catSummary}。`
      );
    }
  }

  // 0.5 Quick Memos
  if (scopeSet.has('memos')) {
    const activeMemos = (store.memos ?? []).filter((m) => !m.archived);
    if (activeMemos.length > 0) {
      executiveParts.push(`【随手备忘录】共 ${activeMemos.length} 条活跃备忘。`);
      for (const memo of activeMemos) {
        candidates.push({
          module: 'memos',
          moduleLabel: '随手备忘录',
          title: memo.title || memo.content.slice(0, 28),
          text: `标签:${memo.tags.join(',')} 内容:${memo.content.slice(0, 600)}`,
          boost: memo.pinned ? 1.4 : 0.5,
        });
      }
    }

    const favFile = await readVideoFavoritesFile().catch(() => null);
    if (favFile && favFile.items.length > 0) {
      executiveParts.push(`【视频收藏】已同步 ${favFile.items.length} 条抖音收藏视频。`);
      for (const fav of favFile.items.slice(0, 120)) {
        candidates.push({
          module: 'video_favorites',
          moduleLabel: '视频收藏',
          title: `${fav.title} · @${fav.authorName}`,
          text: `分类:${fav.category || '待分类'} 标签:${[...fav.tags, ...fav.hashtags].join(',')} 文案:${fav.desc.slice(0, 300)} 笔记:${fav.note.slice(0, 200)} 链接:${fav.shareUrl}`,
          boost: fav.pinned ? 1.3 : 0.45,
        });
      }
    }
  }

  // 1. Personal Memory & Info (M1)
  if (scopeSet.has('personal_memory')) {
    const mem = await getPersonalMemoriesForAiContext(store.settings, 1800).catch(() => null);
    if (mem) {
      if (mem.pinnedSnippets.length > 0) {
        executiveParts.push(
          '【用户核心个人档案与原则】\n' +
            mem.pinnedSnippets
              .map((p) => `- 《${p.title}》(${p.sourceLabel})：${p.content.slice(0, 650)}`)
              .join('\n')
        );
      }
      for (const doc of mem.allDocs) {
        candidates.push({
          module: 'personal_memory',
          moduleLabel: '个人信息与记忆',
          title: doc.title,
          text: `${doc.sourceLabel} ${doc.category} ${doc.content.slice(0, 1200)}`,
          boost: 1.5,
        });
      }
    }
  }

  // 1.5 Experts Knowledge Base (专家智库) — SQLite hybrid RAG
  let expertMentionContext = '';
  let expertRetrievalMeta: ExpertRetrievalMeta | undefined;
  const expertCitations: AiAssistantCitation[] = [];
  if (scopeSet.has('experts') || options.forcedExpertIds) {
    const targetIds = options.forcedExpertIds && options.forcedExpertIds.length > 0
      ? options.forcedExpertIds
      : undefined;
    const isMentionFocused = Boolean(targetIds && targetIds.length > 0);
    const expRes = await searchExpertsForGlobalAssistant({
      query: options.query,
      targetExpertIds: targetIds,
      perExpertBalance: !targetIds || targetIds.length > 1,
      maxPassages: isMentionFocused ? 10 : 5,
      maxTotalChars: isMentionFocused ? 8200 : 2800,
    }).catch(() => null);

    if (expRes && expRes.experts.length > 0) {
      expertRetrievalMeta = expRes.retrievalMeta;
      executiveParts.push(
        `【专家智库】已收录专家：${expRes.experts
          .map((e) => `${e.name}（${e.domain}）`)
          .join('、')}。`
      );
      if (isMentionFocused) {
        expertMentionContext = expRes.formattedContext;
        for (const c of expRes.citations.slice(0, 8)) {
          expertCitations.push({
            module: 'experts',
            moduleLabel: `专家·${c.expertName}`,
            title: c.title,
            snippet: c.snippet,
            expertId: c.expertId,
            articleId: c.articleId,
          });
        }
      } else {
        for (const p of expRes.passages) {
          candidates.push({
            module: 'experts',
            moduleLabel: `专家·${p.expertName}`,
            title: p.title,
            text: `${p.heading ? `[${p.heading}] ` : ''}${p.text}`,
            boost: 1.4,
            expertId: p.expertId,
            articleId: p.articleId,
          });
        }
      }
    }
  }

  // 2. Tasks, Projects & Workflows
  if (scopeSet.has('tasks_projects')) {
    const openTasks = store.tasks.filter((t) => t.status === 'in_progress' || t.status === 'todo');
    executiveParts.push(
      `【任务概况】进行中/待办 ${openTasks.length} 条，已完成 ${
        store.tasks.filter((t) => t.status === 'done').length
      } 条。重点任务：${openTasks
        .slice(0, 6)
        .map((t) => `[${t.priority}/${t.status}] ${t.title}`)
        .join('；')}`
    );
    for (const t of store.tasks) {
      candidates.push({
        module: 'tasks',
        moduleLabel: '任务看板',
        title: t.title,
        text: `状态:${t.status} 优先级:${t.priority} 类型:${t.tag} 截止:${t.dueDate} 备注:${t.notes}`,
        boost: t.status === 'in_progress' ? 1.2 : 0.4,
      });
    }
    for (const p of store.projects) {
      candidates.push({
        module: 'progress',
        moduleLabel: '项目进度',
        title: p.name,
        text: `分类:${p.category} 状态:${p.status} 概要:${p.summary} 里程碑:${p.milestones
          .map((m) => `${m.done ? '✓' : '○'}${m.title}`)
          .join(',')}`,
        boost: 1.0,
      });
    }
    for (const wf of store.workflows) {
      candidates.push({
        module: 'workflows',
        moduleLabel: '方法论与工作流',
        title: wf.title,
        text: `${wf.category} ${wf.summary} ${wf.triggerContext} ${wf.steps.map((s) => s.text).join(' ')}`,
      });
    }
  }

  // 3. AI Project Radar
  if (scopeSet.has('ai_projects')) {
    const aiSnap = await getCachedAiProjects().catch(() => null);
    if (aiSnap) {
      const active = aiSnap.projects.filter((p) => !p.isScratch && p.stage === 'active');
      executiveParts.push(
        `【AI 项目雷达】共 ${aiSnap.totals.projects} 个项目，本周活跃 ${active.length} 个：${active
          .slice(0, 6)
          .map((p) => `${p.name}(${p.totalConversations}对话)`)
          .join('、')}`
      );
      for (const proj of aiSnap.projects.filter((p) => !p.isScratch).slice(0, 60)) {
        candidates.push({
          module: 'ai_projects',
          moduleLabel: 'AI 项目雷达',
          title: proj.name,
          text: `${proj.stageLabel} 路径:${proj.path} 焦点:${proj.latestSummary} 对话:${proj.recentConversations
            .slice(0, 4)
            .map((c) => c.title)
            .join(' | ')}`,
          boost: proj.stage === 'active' ? 1.0 : 0.2,
        });
      }
    }
  }

  // 4. Daily Digest & Weekly Summary
  if (scopeSet.has('daily_digest')) {
    const [dig, weekly] = await Promise.all([
      scanDailyDigests().catch(() => null),
      getWeeklySummarySnapshot().catch(() => null),
    ]);
    if (dig && dig.issues.length > 0) {
      const latest = dig.issues[0];
      executiveParts.push(
        `【最新每日日报】${latest.date}《${latest.title}》，行动点：${latest.actionPreview
          .slice(0, 3)
          .join('；')}`
      );
      for (const issue of dig.issues.slice(0, 15)) {
        candidates.push({
          module: 'daily_digest',
          moduleLabel: '每日日报',
          title: `${issue.date} ${issue.title}`,
          text: `${issue.preview} 行动点:${issue.actionPreview.join(' ; ')}`,
        });
      }
    }
    if (weekly && weekly.reports.length > 0) {
      const latestW = weekly.reports[0];
      executiveParts.push(
        `【最新每周总结】${latestW.date}《${latestW.title}》（共 ${weekly.totalReports} 期），摘要：${latestW.preview}`
      );
      for (const r of weekly.reports.slice(0, 8)) {
        candidates.push({
          module: 'weekly_summary',
          moduleLabel: '每周总结',
          title: `${r.date} ${r.title}`,
          text: `${r.preview} (${r.sectionCount}板块 / ${r.actionCount}行动项)`,
        });
      }
    }
  }

  // 5. API Relays & Prices (M2)
  if (scopeSet.has('relays')) {
    const relays = await getRelayMonitorState().catch(() => null);
    if (relays) {
      executiveParts.push(
        `【中转站与模型监控】共 ${relays.totals.providerCount} 个站点，可查总余额约 ¥${relays.totals.totalBalanceRmb}，去重模型 ${relays.totals.uniqueModelCount} 个。站点：${relays.providers
          .slice(0, 8)
          .map(
            (p) =>
              `${p.config.name}(${p.snapshot?.rawBalanceDisplay ?? '未探测'}, ${
                p.snapshot?.modelCount ?? 0
              }模型, 汇率¥${p.config.rmbPerUsdQuota}/$1)`
          )
          .join('；')}`
      );
      for (const p of relays.providers) {
        const priceSample = (p.snapshot?.modelPrices ?? [])
          .slice(0, 25)
          .map((mp) =>
            mp.pricingType === 'per_call'
              ? `${mp.modelId}:¥${mp.perCallRmb}/次`
              : `${mp.modelId}:入¥${mp.inputRmbPerM}/出¥${mp.outputRmbPerM}/1M`
          )
          .join(', ');
        candidates.push({
          module: 'api_relays',
          moduleLabel: '中转站监控',
          title: p.config.name,
          text: `地址:${p.config.baseUrl} 协议:${p.config.protocol} 来源:${p.config.sourceDetail} 余额:${
            p.snapshot?.rawBalanceDisplay ?? '未探测'
          } 已用:${p.snapshot?.rawUsedDisplay ?? '未知'} 汇率:¥${p.config.rmbPerUsdQuota}/$1 备注:${
            p.config.note
          } 模型:${(p.snapshot?.models ?? []).slice(0, 40).join(',')} 价格:${priceSample}`,
          boost: 1.1,
        });
      }
    }
  }

  // 6. Social Media Matrix
  if (scopeSet.has('social_accounts') && store.socialAccounts.length > 0) {
    const overdue = store.socialAccounts.filter((a) => computePostingHealth(a).state === 'overdue');
    executiveParts.push(
      `【社媒矩阵】共 ${store.socialAccounts.length} 个账号，断更待发 ${overdue.length} 个。`
    );
    for (const acc of store.socialAccounts) {
      candidates.push({
        module: 'social_accounts',
        moduleLabel: '社媒矩阵',
        title: `${acc.platformLabel} · ${acc.nickname}`,
        text: `项目:${acc.project} ID:${acc.handle} 角色:${acc.role} 状态:${acc.status} 登录环境:${acc.loginApp} ${acc.loginProfile} 粉丝:${acc.followers ?? '未知'} 最近发文:${acc.lastPostedAt} 备注:${acc.note}`,
      });
    }
  }

  // 7. Software Apps, Workspaces, Skills, MCP Hub, Accounts & API Vault
  if (scopeSet.has('assets_skills')) {
    const [apps, skills, vault, mcpHub] = await Promise.all([
      scanApps(store.appMeta).catch(() => []),
      scanSkills(store.skillMeta).catch(() => []),
      scanApiVault().catch(() => null),
      scanMcpHub({ mcpMeta: store.mcpMeta }).catch(() => null),
    ]);

    if (apps.length > 0) {
      const nonSystemApps = apps.filter((a) => a.meta.category !== '系统内置');
      const byCategory = new Map<string, typeof apps>();
      for (const a of nonSystemApps) {
        const cat = a.meta.category || '其他';
        const list = byCategory.get(cat) ?? [];
        list.push(a);
        byCategory.set(cat, list);
      }
      const catSummary = Array.from(byCategory.entries())
        .sort((a, b) => b[1].length - a[1].length)
        .map(([cat, list]) => `${cat}(${list.length})`)
        .join('、');
      executiveParts.push(
        `【本机软件管理】已扫描 ${apps.length} 款软件（第三方应用 ${nonSystemApps.length} 款）：${catSummary}。`
      );

      // Category-level grouped summaries so conceptual queries ("指纹浏览器" / "代理软件" / "AI 工具") always hit
      for (const [cat, list] of byCategory.entries()) {
        const sample = list
          .slice(0, 28)
          .map((a) => {
            const desc = a.meta.note || a.description || '';
            return desc && desc !== '实用工具应用，点击即可快速启动'
              ? `${a.name}(${desc.slice(0, 22)})`
              : a.name;
          })
          .join('、');
        candidates.push({
          module: 'software',
          moduleLabel: '软件管理·分类清单',
          title: `电脑已安装软件·${cat}（共${list.length}款）`,
          text: `${sample}`,
          boost: 1.3,
        });
      }

      // Per-app searchable candidates (all installed apps)
      for (const a of apps) {
        candidates.push({
          module: 'software',
          moduleLabel: '软件管理',
          title: a.name,
          text: `分类:${a.meta.category || '未分类'} 描述:${a.description || '无'} 路径:${a.path}${
            a.meta.note ? ` 备注:${a.meta.note}` : ''
          }${a.meta.pinned ? ' [常用置顶]' : ''}`,
          boost: a.meta.category === '系统内置' ? 0.2 : a.meta.pinned ? 1.4 : 1.0,
        });
      }
    }

    for (const pinned of store.pinnedPaths ?? []) {
      candidates.push({
        module: 'files',
        moduleLabel: '文件工作区',
        title: pinned.name,
        text: `类型:${pinned.kind} 分类:${pinned.category || '未分类'} 路径:${pinned.path}${
          pinned.note ? ` 备注:${pinned.note}` : ''
        }`,
      });
    }

    if (mcpHub && mcpHub.servers.length > 0) {
      executiveParts.push(
        `【MCP 接口中心】共扫描 ${mcpHub.servers.length} 个 MCP 服务（已启用实例 ${mcpHub.totals.enabledInstances} 个）。`
      );
      for (const srv of mcpHub.servers) {
        candidates.push({
          module: 'mcp_hub',
          moduleLabel: 'MCP 接口中心',
          title: srv.name,
          text: `分类:${srv.category} 传输:${srv.transport} 已启用客户端:${
            srv.enabledClients.join(',') || '无'
          } 指令/地址:${srv.urlPreview || srv.commandPreview}${
            srv.meta?.note ? ` 备注:${srv.meta.note}` : ''
          }`,
          boost: srv.enabledClients.length > 0 ? 1.1 : 0.4,
        });
      }
    }

    for (const s of skills) {
      candidates.push({
        module: 'skills',
        moduleLabel: '技能中心',
        title: s.name,
        text: `[${s.source}] ${s.description} ${s.meta.note} ${s.meta.tags.join(' ')}`,
      });
    }
    for (const acc of store.accounts) {
      candidates.push({
        module: 'accounts',
        moduleLabel: '账号台账',
        title: acc.platform,
        text: `分类:${acc.category} 标识:${acc.identifier} 费用:${acc.costNote} 到期:${acc.renewalDate} 备注:${acc.note}`,
      });
    }
    for (const item of vault?.items ?? []) {
      candidates.push({
        module: 'accounts',
        moduleLabel: '账号台账（接口库）',
        title: item.name,
        text: `归属:${item.owner} 分类:${item.category} 文件:${item.files.join(', ')} 特征:${item.credentialBadges.join(',')}`,
      });
    }
  }

  // 8. Personal Accounting (脱敏中粒度明细聚合：按月、分类、大额、高频商户与关键词实时聚合)
  if (scopeSet.has('accounting')) {
    const acc = await getAccountingSnapshot().catch(() => null);
    if (acc && acc.summary.totalRows > 0) {
      const built = buildAccountingAssistantCandidates(acc, options.query);
      executiveParts.push(built.executiveSummary);
      for (const c of built.candidates) {
        candidates.push({
          module: 'accounting',
          moduleLabel: c.moduleLabel,
          title: c.title,
          text: c.text,
          boost: c.boost,
        });
      }
    }
  }

  // 9. Ops & Weather
  if (scopeSet.has('ops_weather')) {
    const activeCity =
      store.settings.savedCities.find((c) => c.id === store.settings.activeCityId) ??
      store.settings.savedCities[0];
    const [weather, siteSnaps] = await Promise.all([
      activeCity ? getWeatherForCity(activeCity, false).catch(() => null) : Promise.resolve(null),
      getCachedWebsiteSnapshots().catch(() => ({})),
    ]);

    if (weather && weather.current.weatherCode >= 0) {
      executiveParts.push(
        `【当前天气】${weather.city.name} ${weather.current.temperature}°C（体感 ${weather.current.apparentTemperature}°C，湿度 ${weather.current.humidity}%${
          weather.airQuality ? `，US AQI ${weather.airQuality.usAqi}` : ''
        }）。`
      );
    }
    for (const srv of store.servers) {
      candidates.push({
        module: 'servers',
        moduleLabel: '云主机监控',
        title: srv.name,
        text: `${srv.provider} ${srv.region} ${srv.host} ${srv.specs} 到期:${srv.expiryDate} 备注:${srv.note}`,
      });
    }
    for (const site of store.websites) {
      const snap = (siteSnaps as Record<string, { online?: boolean; avgLatencyMs?: number }>)[site.id];
      candidates.push({
        module: 'websites',
        moduleLabel: '网站监控',
        title: site.name,
        text: `URL:${site.url} 在线:${snap ? String(snap.online) : '未检'} 延迟:${snap?.avgLatencyMs ?? '未知'}ms`,
      });
    }
  }

  const topK = isNarrowed ? 20 : 14;
  const maxRetrievedChars = isNarrowed ? 5600 : 4000;
  const maxCitations = isNarrowed ? 12 : 8;
  const topMatches = scoreCorpusCandidates(options.query, candidates, topK);
  const retrievedLines: string[] = [];
  const citations: AiAssistantCitation[] = [];
  const seenCite = new Set<string>();
  let usedChars = 0;

  for (const item of topMatches) {
    const line = `[${item.moduleLabel}] ${item.title}：${item.text.slice(0, 360)}`;
    if (usedChars + line.length > maxRetrievedChars) break;
    retrievedLines.push(line);
    usedChars += line.length;

    const citeKey = `${item.module}::${item.articleId || item.title}`;
    if (!seenCite.has(citeKey) && citations.length < maxCitations) {
      seenCite.add(citeKey);
      citations.push({
        module: item.module,
        moduleLabel: item.moduleLabel,
        title: item.title,
        snippet: item.text.slice(0, 80),
        expertId: item.expertId,
        articleId: item.articleId,
      });
    }
  }

  // Put @-mentioned expert citations first so users can jump straight to referenced expert articles
  const mergedCitations: AiAssistantCitation[] = [];
  const mergedSeen = new Set<string>();
  for (const c of [...expertCitations, ...citations]) {
    const key = `${c.module}::${c.articleId || c.title}`;
    if (mergedSeen.has(key)) continue;
    mergedSeen.add(key);
    mergedCitations.push(c);
    if (mergedCitations.length >= 12) break;
  }

  return {
    executiveContext: sanitizeForLlm(executiveParts.join('\n').slice(0, 2600)),
    retrievedContext: sanitizeForLlm(retrievedLines.join('\n')),
    expertMentionContext: sanitizeForLlm(expertMentionContext),
    citations: mergedCitations,
    effectiveScopes,
    retrievalMeta: expertRetrievalMeta,
  };
}

export async function runGlobalAssistantChat(input: {
  sessionId?: string;
  message: string;
  scopes?: AiAssistantScope[];
  activeModule?: ModuleId;
  model?: DeepSeekModelId;
}): Promise<{
  session: AiAssistantSession;
  assistantMessage: AiAssistantMessage;
}> {
  const trimmed = input.message.trim();
  if (!trimmed) {
    throw new Error('请输入要咨询的问题');
  }

  const [sessions, expertsSnap] = await Promise.all([
    readSessionsDisk(),
    getExpertsSnapshot().catch(() => ({ experts: [], articles: [], expertsDir: '', totals: { experts: 0, articles: 0 } })),
  ]);
  let session = input.sessionId ? sessions.find((s) => s.id === input.sessionId) : undefined;
  const now = new Date().toISOString();

  if (!session) {
    session = {
      id: `chat-${crypto.randomBytes(4).toString('hex')}`,
      title: trimmed.slice(0, 26),
      createdAt: now,
      updatedAt: now,
      messages: [],
    };
    sessions.unshift(session);
  }

  const mention = parseExpertMentions(trimmed, expertsSnap.experts);
  const history = session.messages.map((m) => ({ role: m.role, content: m.content }));
  const effectiveQuery = buildEffectiveRetrievalQuery(mention.cleanedQuery || trimmed, history);

  // When @-mentioning expert(s), ensure experts scope is searched deeply while keeping personal_memory/tasks context available
  const effectiveInputScopes =
    mention.mode !== 'none'
      ? Array.from(new Set<AiAssistantScope>([...(input.scopes ?? ALL_ASSISTANT_SCOPES), 'experts']))
      : (input.scopes ?? ALL_ASSISTANT_SCOPES);

  const { executiveContext, retrievedContext, expertMentionContext, citations, retrievalMeta } =
    await assembleStillwaterContext({
      query: effectiveQuery,
      currentMessage: mention.cleanedQuery || trimmed,
      scopes: effectiveInputScopes,
      activeModule: input.activeModule,
      forcedExpertIds: mention.mode !== 'none' ? mention.expertIds : undefined,
    });

  const mentionedExpertProfiles =
    mention.mode === 'all_experts'
      ? expertsSnap.experts
      : expertsSnap.experts.filter((e) => mention.expertIds.includes(e.id));

  let expertModeInstruction = '';
  if (mention.mode === 'all_experts' || mentionedExpertProfiles.length > 1) {
    const roster = mentionedExpertProfiles
      .map((e) => `- **${e.name}**（${e.domain}）：${e.bio}`)
      .join('\n');
    expertModeInstruction = `\n\n【专家团圆桌会诊模式（已激活）】
用户本次通过 @ 呼叫了多位专家联合会诊：\n${roster}
请严格按照以下结构作答：
1. 按每位专家分小节（例如 \`### 专家A视角\`、\`### 专家B视角\`），分别立足下方检索到的该专家知识库原文段落与用户批注，阐述各自的核心观点与具体方法，并用《文章标题》注明出处。
2. 最后增设 \`### 综合对比与落地建议\`，提炼各位专家的共识、视角差异，并结合用户的止水台本地背景（项目/个人记忆/任务）给出可执行方案。`;
  } else if (mentionedExpertProfiles.length === 1) {
    const exp = mentionedExpertProfiles[0];
    expertModeInstruction = `\n\n【单专家深度咨询模式（已激活：${exp.name}）】
用户本次通过 @ 指定向专家「${exp.name}」（${exp.domain}；${exp.bio}）提问。
请优先立足下方检索到的「${exp.name}」知识库原文段落与用户批注，以「${exp.name}」的核心方法论与思维模型为主轴深度解答（并结合用户止水台中的个人背景给出贴合建议），引用原文时用《文章标题》注明出处；若该专家收录的资料未覆盖该问题，请如实说明，不要编造。`;
  }

  const systemPrompt = `你是「止水台 Stillwater Deck」的专属全局 AI 参谋，熟悉用户本机面板里的专家智库、网址导航、软件管理、文件工作区、技能中心、MCP 接口中心、个人记账、个人记忆、随手备忘录、任务、项目、日报、中转站模型价格、社媒矩阵与账号资产。

请严格遵守以下准则：
1. 只基于下方提供的本地事实数据、专家知识库原文与前序对话回答；如果上下文里没有相关数据，直接如实说明“当前止水台本地数据中未记录”，绝不编造数字、余额、价格、网址或专家未说过的话。
2. 回复使用清晰简洁的中文 Markdown（可用列表、小标题或对比表），结论先行，避免套话寒暄；引用网址导航里的站点时请附上可点击的 Markdown 链接 [站点名](URL) 与简要用途。
3. 严禁输出或猜测任何明文密码、API Key 或私钥。
4. 必须严格返回 JSON 对象，结构如下：
{
  "reply": "Markdown 格式的完整中文回答",
  "suggestedTasks": [{ "title": "可执行待办标题", "priority": "p0|p1|p2|p3", "detail": "简短说明" }],
  "suggestedMemory": { "title": "建议沉淀的记忆标题", "content": "Markdown 记忆要点" },
  "proposedActions": [
    { "kind": "create_task|create_memo|create_bookmark|create_memory", "label": "确认动作标题", "payload": { ... } }
  ]
}
其中 suggestedTasks、suggestedMemory 与 proposedActions 仅当用户明确要求录入、整理或保存内容时才输出，否则省略或为空数组/null。proposedActions 常用 payload：create_memo { "title": "...", "content": "...", "tags": [] }；create_bookmark { "name": "...", "url": "https://...", "topCategory": "...", "subCategory": "...", "note": "..." }；create_task { "title": "...", "priority": "p1", "notes": "..." }；create_memory { "title": "...", "category": "...", "content": "..." }。${expertModeInstruction}`;

  const userPrompt = [
    `【止水台全局核心概况】\n${executiveContext || '（无）'}`,
    expertMentionContext
      ? `【被 @ 咨询的专家知识库精选原文与批注证据】\n${expertMentionContext}`
      : '',
    `【与本次提问最相关的本地检索证据】\n${retrievedContext || '（未命中特定关键词条目，请基于上方概况与专家证据作答）'}`,
    `【用户提问】\n${trimmed}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  const model = normalizeDeepSeekModel(input.model);
  const { data, usage } = await callDeepSeekMultiTurnJson<{
    reply?: string;
    suggestedTasks?: Array<{ title?: string; priority?: string; detail?: string }>;
    suggestedMemory?: { title?: string; content?: string } | null;
    proposedActions?: Array<{ kind?: string; label?: string; payload?: Record<string, unknown> }>;
  }>({
    systemPrompt,
    history,
    userPrompt,
    model,
    maxTokens: mention.mode !== 'none' ? (model === 'deepseek-reasoner' ? 4096 : 2600) : undefined,
  });

  const userMsg: AiAssistantMessage = {
    id: `msg-${crypto.randomBytes(4).toString('hex')}`,
    role: 'user',
    content: trimmed,
    createdAt: now,
    mentionedExperts: mention.labels.length > 0 ? mention.labels : undefined,
  };

  const validTasks = (Array.isArray(data.suggestedTasks) ? data.suggestedTasks : [])
    .filter((t) => t && typeof t.title === 'string' && t.title.trim())
    .slice(0, 2)
    .map((t) => ({
      title: String(t.title).trim(),
      priority: (['p0', 'p1', 'p2', 'p3'].includes(String(t.priority))
        ? t.priority
        : 'p1') as TaskPriority,
      detail: String(t.detail || '').trim(),
    }));

  const validMemory =
    data.suggestedMemory &&
    typeof data.suggestedMemory.title === 'string' &&
    data.suggestedMemory.title.trim() &&
    typeof data.suggestedMemory.content === 'string' &&
    data.suggestedMemory.content.trim()
      ? {
          title: data.suggestedMemory.title.trim(),
          content: data.suggestedMemory.content.trim(),
        }
      : undefined;

  const validActions: AiAssistantProposedAction[] = (
    Array.isArray(data.proposedActions) ? data.proposedActions : []
  )
    .filter(
      (a) =>
        a &&
        typeof a.kind === 'string' &&
        ['create_task', 'create_memo', 'create_bookmark', 'create_memory'].includes(a.kind) &&
        a.payload &&
        typeof a.payload === 'object'
    )
    .slice(0, 6)
    .map((a, idx) => ({
      id: `act-${idx}-${crypto.randomBytes(3).toString('hex')}`,
      kind: a.kind as AiAssistantProposedAction['kind'],
      label: typeof a.label === 'string' && a.label.trim() ? a.label.trim() : '写入止水台',
      payload: a.payload!,
    }));

  const assistantMessage: AiAssistantMessage = {
    id: `msg-${crypto.randomBytes(4).toString('hex')}`,
    role: 'assistant',
    content: (data.reply || '抱歉，未能生成有效回复。').trim(),
    createdAt: new Date().toISOString(),
    model,
    mentionedExperts: mention.labels.length > 0 ? mention.labels : undefined,
    citations,
    retrievalMeta,
    suggestedTasks: validTasks.length > 0 ? validTasks : undefined,
    suggestedMemory: validMemory,
    proposedActions: validActions.length > 0 ? validActions : undefined,
    usage,
  };

  session.messages.push(userMsg, assistantMessage);
  session.updatedAt = assistantMessage.createdAt;

  // Move active session to top
  const reordered = [session, ...sessions.filter((s) => s.id !== session!.id)];
  await writeSessionsDisk(reordered);

  return { session, assistantMessage };
}

export async function streamGlobalAssistantChat(input: {
  sessionId?: string;
  message: string;
  scopes?: AiAssistantScope[];
  activeModule?: ModuleId;
  model?: DeepSeekModelId;
  signal?: AbortSignal;
  onMeta?: (payload: {
    sessionId: string;
    mentionedExperts?: Array<{ id: string; name: string; isAll?: boolean }>;
    citations: AiAssistantCitation[];
    retrievalMeta?: ExpertRetrievalMeta;
    model: DeepSeekModelId;
  }) => void;
  onToolStep?: (step: ExpertAgenticStep) => void;
  onReasoningDelta?: (delta: string) => void;
  onContentDelta?: (delta: string) => void;
}): Promise<{
  session: AiAssistantSession;
  assistantMessage: AiAssistantMessage | null;
  aborted: boolean;
}> {
  const trimmed = input.message.trim();
  if (!trimmed) {
    throw new Error('请输入要咨询的问题');
  }

  const [sessions, expertsSnap] = await Promise.all([
    readSessionsDisk(),
    getExpertsSnapshot().catch(() => ({
      experts: [],
      articles: [],
      expertsDir: '',
      totals: { experts: 0, articles: 0 },
    })),
  ]);
  let session = input.sessionId ? sessions.find((s) => s.id === input.sessionId) : undefined;
  const now = new Date().toISOString();

  if (!session) {
    session = {
      id: `chat-${crypto.randomBytes(4).toString('hex')}`,
      title: trimmed.slice(0, 26),
      createdAt: now,
      updatedAt: now,
      messages: [],
    };
    sessions.unshift(session);
  }

  const mention = parseExpertMentions(trimmed, expertsSnap.experts);
  const history = session.messages.map((m) => ({ role: m.role, content: m.content }));
  const effectiveQuery = buildEffectiveRetrievalQuery(mention.cleanedQuery || trimmed, history);

  const effectiveInputScopes =
    mention.mode !== 'none'
      ? Array.from(new Set<AiAssistantScope>([...(input.scopes ?? ALL_ASSISTANT_SCOPES), 'experts']))
      : (input.scopes ?? ALL_ASSISTANT_SCOPES);

  const { executiveContext, retrievedContext, expertMentionContext, citations, retrievalMeta } =
    await assembleStillwaterContext({
      query: effectiveQuery,
      currentMessage: mention.cleanedQuery || trimmed,
      scopes: effectiveInputScopes,
      activeModule: input.activeModule,
      forcedExpertIds: mention.mode !== 'none' ? mention.expertIds : undefined,
    });

  const model = normalizeDeepSeekModel(input.model);

  const mentionedExpertProfiles =
    mention.mode === 'all_experts'
      ? expertsSnap.experts
      : expertsSnap.experts.filter((e) => mention.expertIds.includes(e.id));

  const enableExpertTools = mentionedExpertProfiles.length > 0;
  let liveCitations = [...citations];
  const expertKnowledgeMap = enableExpertTools
    ? expertRagEngine.buildKnowledgeMap({
        expertIds: mentionedExpertProfiles.map((e) => e.id),
        maxChars: 1200,
      })
    : '';

  const toolset = enableExpertTools
    ? createExpertAgenticToolset({
        allowedExpertIds: mentionedExpertProfiles.map((e) => e.id),
        onToolStep: input.onToolStep,
        onCitationsUpdated: (updatedExpCites) => {
          const seenArt = new Set(
            liveCitations.filter((c) => c.articleId).map((c) => c.articleId!)
          );
          let changed = false;
          for (const ec of updatedExpCites) {
            if (seenArt.has(ec.articleId)) continue;
            seenArt.add(ec.articleId);
            liveCitations.push({
              module: 'experts',
              moduleLabel: `专家·${ec.expertName}`,
              title: ec.title,
              snippet: ec.snippet,
              expertId: ec.expertId,
              articleId: ec.articleId,
            });
            changed = true;
          }
          if (changed) {
            input.onMeta?.({
              sessionId: session!.id,
              mentionedExperts: mention.labels.length > 0 ? mention.labels : undefined,
              citations: liveCitations.slice(0, 12),
              retrievalMeta: retrievalMeta
                ? {
                    ...retrievalMeta,
                    selectedPassages:
                      retrievalMeta.selectedPassages + toolset!.getAddedPassageCount(),
                    agenticSteps: toolset!.getSteps(),
                  }
                : undefined,
              model,
            });
          }
        },
      })
    : null;

  input.onMeta?.({
    sessionId: session.id,
    mentionedExperts: mention.labels.length > 0 ? mention.labels : undefined,
    citations: liveCitations,
    retrievalMeta,
    model,
  });

  let expertModeInstruction = '';
  if (mention.mode === 'all_experts' || mentionedExpertProfiles.length > 1) {
    const roster = mentionedExpertProfiles
      .map((e) => `- **${e.name}**（${e.domain}）：${e.bio}`)
      .join('\n');
    expertModeInstruction = `\n\n【专家团圆桌会诊模式（已激活）】
用户本次通过 @ 呼叫了多位专家联合会诊：\n${roster}
请严格按照以下结构作答：
1. 按每位专家分小节（例如 \`### 专家A视角\`、\`### 专家B视角\`），分别立足下方检索到的该专家知识库原文段落与用户批注，阐述各自的核心观点与具体方法，并用《文章标题》注明出处。
2. 最后增设 \`### 综合对比与落地建议\`，提炼各位专家的共识、视角差异，并结合用户的止水台本地背景（项目/个人记忆/任务）给出可执行方案。
3. 若首轮片段足够回答请直接作答；仅当某位专家的关键证据缺失时，才调用工具补查（最多 2 轮）。${
      expertKnowledgeMap ? `\n\n${expertKnowledgeMap}` : ''
    }`;
  } else if (mentionedExpertProfiles.length === 1) {
    const exp = mentionedExpertProfiles[0];
    expertModeInstruction = `\n\n【单专家深度咨询模式（已激活：${exp.name}）】
用户本次通过 @ 指定向专家「${exp.name}」（${exp.domain}；${exp.bio}）提问。
请优先立足下方检索到的「${exp.name}」知识库原文段落与用户批注，以「${exp.name}」的核心方法论与思维模型为主轴深度解答（并结合用户止水台中的个人背景给出贴合建议），引用原文时用《文章标题》注明出处；若首轮证据已足够请直接回答，仅在关键细节缺失或目录地图中存在明显相关未读章节时才调用工具补查（最多 2 轮）。${
      expertKnowledgeMap ? `\n\n${expertKnowledgeMap}` : ''
    }`;
  }

  const systemPrompt = `你是「止水台 Stillwater Deck」的专属全局 AI 参谋，熟悉用户本机面板里的专家智库、网址导航、软件管理、文件工作区、技能中心、MCP 接口中心、个人记账、个人记忆、随手备忘录、任务、项目、日报、中转站模型价格、社媒矩阵与账号资产。

请严格遵守以下准则：
1. 只基于下方提供的本地事实数据、专家知识库原文与前序对话回答；如果上下文里没有相关数据，直接如实说明“当前止水台本地数据中未记录”，绝不编造数字、余额、价格、网址或专家未说过的话。
2. 直接输出清晰简洁的中文 Markdown（可用列表、小标题或对比表），结论先行，避免套话寒暄，不要输出 JSON 外壳；引用网址导航或专家资料里的站点/工具 URL 时请附上可点击的 Markdown 链接 [站点名](URL) 与简要用途。
3. 严禁输出或猜测任何明文密码、API Key 或私钥。
4. 仅当用户明确要求“添加/保存/整理并录入任务、备忘、网址书签或记忆文档”时，在回复最末尾附带一段 fenced 代码块 \`\`\`stillwater-actions\\n[{"kind":"create_task|create_memo|create_bookmark|create_memory","label":"...","payload":{...}}]\\n\`\`\` 供前端渲染一键确认卡片。${expertModeInstruction}`;

  const userPrompt = [
    `【止水台全局核心概况】\n${executiveContext || '（无）'}`,
    expertMentionContext
      ? `【被 @ 咨询的专家知识库精选原文与批注证据】\n${expertMentionContext}`
      : '',
    `【与本次提问最相关的本地检索证据】\n${retrievedContext || '（未命中特定关键词条目，请基于上方概况与专家证据作答）'}`,
    `【用户提问】\n${trimmed}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  const streamRes = await streamDeepSeekMultiTurn({
    systemPrompt,
    history,
    userPrompt,
    model,
    maxTokens: mention.mode !== 'none' ? (model === 'deepseek-reasoner' ? 4096 : 2600) : 2200,
    signal: input.signal,
    tools: toolset?.tools,
    maxToolRounds: 2,
    onToolCall: toolset?.executeTool,
    onReasoningDelta: input.onReasoningDelta,
    onContentDelta: input.onContentDelta,
  });

  if (streamRes.aborted && !streamRes.content.trim()) {
    return { session, assistantMessage: null, aborted: true };
  }

  const finalSteps = toolset?.getSteps() || [];
  const finalRetrievalMeta: ExpertRetrievalMeta | undefined = retrievalMeta
    ? {
        ...retrievalMeta,
        selectedPassages: retrievalMeta.selectedPassages + (toolset?.getAddedPassageCount() ?? 0),
        agenticSteps: finalSteps.length > 0 ? finalSteps : undefined,
        historyCompacted: streamRes.historyCompacted || undefined,
      }
    : undefined;

  const userMsg: AiAssistantMessage = {
    id: `msg-${crypto.randomBytes(4).toString('hex')}`,
    role: 'user',
    content: trimmed,
    createdAt: now,
    mentionedExperts: mention.labels.length > 0 ? mention.labels : undefined,
  };

  const rawFinal = streamRes.aborted
    ? `${streamRes.content.trim()}\n\n> *[已手动停止生成]*`
    : streamRes.content.trim() || '抱歉，未能生成有效回复。';

  let finalContent = rawFinal;
  let streamActions: AiAssistantProposedAction[] | undefined;
  const actionBlockMatch = rawFinal.match(/```stillwater-actions\s*([\s\S]*?)```\s*$/);
  if (actionBlockMatch) {
    finalContent = rawFinal.slice(0, actionBlockMatch.index).trim() || rawFinal;
    try {
      const parsed = JSON.parse(actionBlockMatch[1].trim()) as unknown;
      if (Array.isArray(parsed)) {
        const list = parsed
          .filter(
            (a): a is { kind: string; label?: string; payload: Record<string, unknown> } =>
              Boolean(
                a &&
                  typeof a === 'object' &&
                  ['create_task', 'create_memo', 'create_bookmark', 'create_memory'].includes(
                    String((a as Record<string, unknown>).kind)
                  ) &&
                  (a as Record<string, unknown>).payload &&
                  typeof (a as Record<string, unknown>).payload === 'object'
              )
          )
          .slice(0, 6)
          .map((a, idx) => ({
            id: `act-${idx}-${crypto.randomBytes(3).toString('hex')}`,
            kind: a.kind as AiAssistantProposedAction['kind'],
            label: typeof a.label === 'string' && a.label.trim() ? a.label.trim() : '写入止水台',
            payload: a.payload,
          }));
        if (list.length > 0) streamActions = list;
      }
    } catch {
      // keep raw markdown if JSON invalid
    }
  }

  const assistantMessage: AiAssistantMessage = {
    id: `msg-${crypto.randomBytes(4).toString('hex')}`,
    role: 'assistant',
    content: finalContent,
    reasoning: streamRes.reasoning || undefined,
    createdAt: new Date().toISOString(),
    model,
    mentionedExperts: mention.labels.length > 0 ? mention.labels : undefined,
    citations: liveCitations.slice(0, 12),
    retrievalMeta: finalRetrievalMeta,
    proposedActions: streamActions,
    usage: streamRes.usage,
  };

  session.messages.push(userMsg, assistantMessage);
  session.updatedAt = assistantMessage.createdAt;

  const reordered = [session, ...sessions.filter((s) => s.id !== session!.id)];
  await writeSessionsDisk(reordered);

  return { session, assistantMessage, aborted: streamRes.aborted };
}
