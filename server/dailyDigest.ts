import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { isStandaloneDesktopMode, resolveProjectRoot } from './store.js';
import { callDeepSeekJson } from './aiClient.js';
import { expandUserPath } from './agentAdapters.js';
import {
  DEFAULT_GENERATED_DIGEST_DIR,
  detectLocalCliAgents,
  readDailyDigestConfig,
} from './digestSources.js';
import type {
  AiDiscoveredProject,
  AiProjectSuggestion,
  DailyDigestActionItem,
  DailyDigestAiBrief,
  DailyDigestIssueDetail,
  DailyDigestIssueSummary,
  DailyDigestSection,
  DailyDigestSnapshot,
  DailyExecutiveBrief,
  DeepSeekModelId,
  ProjectProgress,
  TaskItem,
  TaskPriority,
  WebsiteSnapshot,
} from '../shared/types.js';

const DATA_DIR = path.join(resolveProjectRoot(), 'data');
const DIGEST_AI_CACHE_PATH = path.join(DATA_DIR, 'daily-digest-ai-cache.json');
const EXEC_BRIEF_CACHE_PATH = path.join(DATA_DIR, 'daily-executive-brief.json');

export const DEFAULT_DAILY_DIGEST_DIR =
  process.env.STILLWATER_DAILY_DIGEST_DIR?.trim() ||
  path.join(resolveProjectRoot(), 'data', 'daily-digest');

interface RawReportDataJson {
  issues?: Array<{
    id?: string;
    date?: string;
    weekday?: string;
    filename?: string;
    title?: string;
    positioning?: string;
    goal?: string;
    sections?: Array<{
      title?: string;
      category?: string;
      categoryName?: string;
      raw_md?: string;
      links?: unknown[];
    }>;
    action_items?: Array<{
      tag?: string;
      title?: string;
      detail?: string;
    }>;
    raw_markdown?: string;
    stats?: { chars?: number };
  }>;
}

const WEEKDAYS_ZH = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];

function inferWeekdayFromDate(dateStr: string): string {
  const m = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return '';
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? '' : WEEKDAYS_ZH[d.getDay()] || '';
}

function normalizePriority(raw?: string): TaskPriority {
  if (raw === 'p0' || raw === 'p1' || raw === 'p2' || raw === 'p3') return raw;
  return 'p1';
}

/**
 * Fallback Markdown parser for any YYYY-MM-DD-*.md briefing file that hasn't
 * been rebuilt into report_data.json yet.
 */
export function parseDailyMarkdownFallback(
  filename: string,
  filePath: string,
  rawMarkdown: string
): DailyDigestIssueDetail {
  const dateMatch = filename.match(/^(\d{4}-\d{2}-\d{2})/);
  const date = dateMatch ? dateMatch[1] : filename.replace(/\.md$/i, '');
  const id = date;
  const lines = rawMarkdown.replace(/\r/g, '').split('\n');

  let title = filename.replace(/\.md$/i, '');
  let positioning = '';
  let goal = '';

  for (const line of lines.slice(0, 25)) {
    const trimmed = line.trim();
    if (trimmed.startsWith('# ')) {
      title = trimmed.replace(/^#\s+/, '').trim();
    } else if (trimmed.startsWith('**参谋定位**')) {
      positioning = trimmed.replace(/^\*\*参谋定位\*\*[：:]\s*/, '').trim();
    } else if (trimmed.startsWith('**核心目标**')) {
      goal = trimmed.replace(/^\*\*核心目标\*\*[：:]\s*/, '').trim();
    }
  }

  // Split by level-2 headings
  const sections: DailyDigestSection[] = [];
  const actionItems: DailyDigestActionItem[] = [];
  const headingIndices: Array<{ idx: number; heading: string }> = [];
  lines.forEach((line, idx) => {
    if (/^##\s+/.test(line.trim())) {
      headingIndices.push({ idx, heading: line.trim().replace(/^##\s+/, '') });
    }
  });

  for (let i = 0; i < headingIndices.length; i++) {
    const start = headingIndices[i].idx;
    const end = i + 1 < headingIndices.length ? headingIndices[i + 1].idx : lines.length;
    const heading = headingIndices[i].heading;
    const body = lines.slice(start + 1, end).join('\n').trim();
    if (!body) continue;

    if (/行动点|Actionable|Follow-ups/i.test(heading)) {
      const itemRegex = /^\d+\.\s+\*\*【([^】]+)】([^*]+)\*\*[：:]?\s*([\s\S]*?)(?=\n\d+\.\s+\*\*|$)/gm;
      let match: RegExpExecArray | null;
      while ((match = itemRegex.exec(body)) !== null) {
        actionItems.push({
          tag: match[1].trim(),
          title: match[2].trim(),
          detail: match[3].replace(/^\s*[-*]\s+/gm, '').trim(),
        });
      }
      continue;
    }

    if (/^🧭/.test(heading) && body.length < 40) continue;
    const linksCount = (body.match(/https?:\/\/\S+/g) || []).length;
    sections.push({
      title: heading,
      category: `sec-${i}`,
      categoryName: heading.split(/[：:]/)[0].slice(0, 18),
      rawMd: body,
      linksCount,
    });
  }

  const preview =
    sections[0]?.title ||
    actionItems[0]?.title ||
    lines.find((l) => l.trim() && !l.startsWith('#') && !l.startsWith('---'))?.slice(0, 120) ||
    title;

  return {
    id,
    date,
    weekday: inferWeekdayFromDate(date),
    filename,
    filePath,
    title,
    positioning,
    goal,
    actionCount: actionItems.length,
    sectionCount: sections.length,
    charCount: rawMarkdown.length,
    preview,
    actionPreview: actionItems.slice(0, 3).map((a) => `${a.tag ? `【${a.tag}】` : ''}${a.title}`),
    sections,
    actionItems,
    rawMarkdown,
  };
}

async function readDigestAiCache(): Promise<Record<string, DailyDigestAiBrief>> {
  try {
    const raw = await fs.readFile(DIGEST_AI_CACHE_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as Record<string, DailyDigestAiBrief>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

async function saveDigestAiBrief(brief: DailyDigestAiBrief): Promise<void> {
  const cur = await readDigestAiCache();
  cur[brief.issueId] = brief;
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmp = `${DIGEST_AI_CACHE_PATH}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(cur, null, 2), 'utf-8');
  await fs.rename(tmp, DIGEST_AI_CACHE_PATH);
}

async function loadAllDigestIssues(sourceDir = DEFAULT_DAILY_DIGEST_DIR): Promise<{
  sourceFound: boolean;
  detailsById: Map<string, DailyDigestIssueDetail>;
}> {
  if (!fsSync.existsSync(sourceDir)) {
    return { sourceFound: false, detailsById: new Map() };
  }

  const detailsById = new Map<string, DailyDigestIssueDetail>();
  const jsonPath = path.join(sourceDir, 'report_data.json');

  // 1. Load structured report_data.json if present
  if (fsSync.existsSync(jsonPath)) {
    try {
      const raw = await fs.readFile(jsonPath, 'utf-8');
      const parsed = JSON.parse(raw) as RawReportDataJson;
      for (const issue of parsed.issues ?? []) {
        const date = String(issue.date || issue.id || '').trim();
        if (!date) continue;
        const filename = String(issue.filename || `${date}-晨报.md`);
        const filePath = path.join(sourceDir, filename);
        const sections: DailyDigestSection[] = (issue.sections ?? []).map((s, idx) => ({
          title: String(s.title || `板块 ${idx + 1}`).trim(),
          category: String(s.category || `cat-${idx}`),
          categoryName: String(s.categoryName || s.title?.split(/[：:]/)[0] || `板块 ${idx + 1}`).trim(),
          rawMd: String(s.raw_md || ''),
          linksCount: Array.isArray(s.links) ? s.links.length : 0,
        }));
        const actionItems: DailyDigestActionItem[] = (issue.action_items ?? [])
          .map((a) => ({
            tag: String(a.tag || '').trim(),
            title: String(a.title || '').trim(),
            detail: String(a.detail || '').trim(),
          }))
          .filter((a) => Boolean(a.title));

        const rawMarkdown = String(issue.raw_markdown || '');
        const preview =
          sections[0]?.title ||
          actionItems[0]?.title ||
          String(issue.title || '');

        detailsById.set(date, {
          id: date,
          date,
          weekday: String(issue.weekday || inferWeekdayFromDate(date)),
          filename,
          filePath,
          title: String(issue.title || `${date} 晨报`).trim(),
          positioning: String(issue.positioning || '').trim() || undefined,
          goal: String(issue.goal || '').trim() || undefined,
          actionCount: actionItems.length,
          sectionCount: sections.length,
          charCount: Number(issue.stats?.chars) || rawMarkdown.length,
          preview,
          actionPreview: actionItems
            .slice(0, 3)
            .map((a) => `${a.tag ? `【${a.tag}】` : ''}${a.title}`),
          sections,
          actionItems,
          rawMarkdown,
        });
      }
    } catch {
      // Fall back to direct markdown scan below
    }
  }

  // 2. Also scan directory for any newer YYYY-MM-DD-*.md files not yet in report_data.json
  try {
    const entries = await fs.readdir(sourceDir);
    for (const name of entries) {
      if (!/^\d{4}-\d{2}-\d{2}.*\.md$/i.test(name)) continue;
      const dateMatch = name.match(/^(\d{4}-\d{2}-\d{2})/);
      const id = dateMatch ? dateMatch[1] : name;
      if (detailsById.has(id)) continue;
      const fullPath = path.join(sourceDir, name);
      try {
        const md = await fs.readFile(fullPath, 'utf-8');
        detailsById.set(id, parseDailyMarkdownFallback(name, fullPath, md));
      } catch {
        // skip unreadable file
      }
    }
  } catch {
    // ignore readdir errors
  }

  return { sourceFound: true, detailsById };
}

async function loadMergedDigestIssues(explicitSourceDir?: string): Promise<{
  sourceDir: string;
  sourceFound: boolean;
  detailsById: Map<string, DailyDigestIssueDetail>;
}> {
  if (explicitSourceDir) {
    const dir = expandUserPath(explicitSourceDir);
    const single = await loadAllDigestIssues(dir);
    return { sourceDir: dir, ...single };
  }

  const config = await readDailyDigestConfig();
  const candidates: string[] = [];
  if (config.mode === 'builtin' || config.mode === 'hybrid') {
    candidates.push(expandUserPath(config.outputDir || DEFAULT_GENERATED_DIGEST_DIR));
  }
  if (config.mode === 'external_dir' || config.mode === 'hybrid') {
    if (config.externalDir?.trim()) {
      candidates.push(expandUserPath(config.externalDir.trim()));
    } else if (!isStandaloneDesktopMode()) {
      candidates.push(DEFAULT_DAILY_DIGEST_DIR);
    }
  }
  if (candidates.length === 0) {
    candidates.push(DEFAULT_DAILY_DIGEST_DIR);
  }

  const uniqueDirs = [...new Set(candidates)];
  const merged = new Map<string, DailyDigestIssueDetail>();
  let anyFound = false;

  for (const dir of uniqueDirs) {
    const res = await loadAllDigestIssues(dir);
    if (res.sourceFound) anyFound = true;
    for (const [id, detail] of res.detailsById.entries()) {
      if (!merged.has(id)) {
        merged.set(id, detail);
      }
    }
  }

  return {
    sourceDir: uniqueDirs.join(' | '),
    sourceFound: anyFound,
    detailsById: merged,
  };
}

export async function scanDailyDigests(
  sourceDir?: string
): Promise<DailyDigestSnapshot> {
  const [{ sourceDir: effectiveDir, sourceFound, detailsById }, config] = await Promise.all([
    loadMergedDigestIssues(sourceDir),
    readDailyDigestConfig(),
  ]);
  const issues: DailyDigestIssueSummary[] = Array.from(detailsById.values())
    .sort((a, b) => b.date.localeCompare(a.date))
    .map((d) => ({
      id: d.id,
      date: d.date,
      weekday: d.weekday,
      filename: d.filename,
      filePath: d.filePath,
      title: d.title,
      positioning: d.positioning,
      actionCount: d.actionCount,
      sectionCount: d.sectionCount,
      charCount: d.charCount,
      preview: d.preview,
      actionPreview: d.actionPreview,
    }));

  return {
    sourceDir: effectiveDir,
    sourceFound,
    scannedAt: new Date().toISOString(),
    totalIssues: issues.length,
    latestDate: issues[0]?.date || '',
    issues,
    config,
    localCliAgents: detectLocalCliAgents(),
  };
}

export async function getDailyDigestDetail(
  issueId: string,
  sourceDir?: string
): Promise<DailyDigestIssueDetail | null> {
  const [{ detailsById }, aiCache] = await Promise.all([
    loadMergedDigestIssues(sourceDir),
    readDigestAiCache(),
  ]);
  const detail = detailsById.get(issueId);
  if (!detail) return null;
  return {
    ...detail,
    aiBrief: aiCache[issueId],
  };
}

export async function generateDailyDigestAiBrief(options: {
  issueId: string;
  activeProjects: string[];
  openTasks: string[];
  model?: DeepSeekModelId;
  sourceDir?: string;
}): Promise<DailyDigestAiBrief> {
  const detail = await getDailyDigestDetail(options.issueId, options.sourceDir);
  if (!detail) {
    throw new Error(`未找到日期为 ${options.issueId} 的日报`);
  }

  const sectionDigest = detail.sections
    .map((s) => `## ${s.title}\n${s.rawMd.slice(0, 900)}`)
    .join('\n\n')
    .slice(0, 6000);
  const actionDigest = detail.actionItems
    .map((a) => `- [${a.tag}] ${a.title}：${a.detail.slice(0, 200)}`)
    .join('\n');

  const userPrompt = `【今日日报】${detail.date} ${detail.title}

【用户当前在推进的项目】
${options.activeProjects.slice(0, 12).join('、') || '暂无'}

【用户当前进行中/高优待办】
${options.openTasks.slice(0, 12).map((t) => `- ${t}`).join('\n') || '暂无'}

【日报核心行动点】
${actionDigest || '无'}

【日报各板块摘录】
${sectionDigest}`;

  const systemPrompt = `你是用户的私人战略参谋。请将这期 3-4 万字的行业晨报压缩为 30 秒高密度速读，并结合用户当前在做的项目与待办，筛选真正值得今天落地的动作。
输出严格为合法 JSON 对象：
{
  "headline": "一句话概括今天这期日报最核心的行业/技术主线（28字内）",
  "keySignals": ["最值得记住的一手硬信号 1（含具体数据/主体）", "信号 2", "信号 3"],
  "relevanceToMyWork": ["结合用户当前项目/待办的具体关联启发 1", "关联启发 2"],
  "recommendedActions": [
    { "title": "可直接加入任务看板的行动标题（18字内）", "detail": "落地说明（45字内）", "priority": "p0|p1|p2|p3" }
  ]
}
recommendedActions 给 2-3 条最值得立刻跟进的动作。`;

  interface RawBriefPayload {
    headline?: string;
    keySignals?: unknown;
    relevanceToMyWork?: unknown;
    recommendedActions?: Array<{ title?: string; detail?: string; priority?: string }>;
  }

  const { data, usage, model } = await callDeepSeekJson<RawBriefPayload>({
    systemPrompt,
    userPrompt,
    model: options.model,
    maxTokens: options.model === 'deepseek-reasoner' ? 4096 : 1400,
  });

  const brief: DailyDigestAiBrief = {
    issueId: detail.id,
    generatedAt: new Date().toISOString(),
    model,
    headline: String(data.headline || '').trim() || detail.title,
    keySignals: Array.isArray(data.keySignals)
      ? data.keySignals.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 5)
      : [],
    relevanceToMyWork: Array.isArray(data.relevanceToMyWork)
      ? data.relevanceToMyWork.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 4)
      : [],
    recommendedActions: Array.isArray(data.recommendedActions)
      ? data.recommendedActions
          .map((a): AiProjectSuggestion => ({
            title: String(a?.title || '').trim(),
            detail: String(a?.detail || '').trim(),
            priority: normalizePriority(a?.priority),
          }))
          .filter((a) => Boolean(a.title))
          .slice(0, 4)
      : [],
    usage,
  };

  await saveDigestAiBrief(brief);
  return brief;
}

export async function getCachedExecutiveBrief(): Promise<DailyExecutiveBrief | null> {
  try {
    const raw = await fs.readFile(EXEC_BRIEF_CACHE_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as DailyExecutiveBrief;
    if (parsed && parsed.headline && parsed.generatedAt) return parsed;
    return null;
  } catch {
    return null;
  }
}

export async function generateExecutiveBrief(input: {
  tasks: TaskItem[];
  projects: ProjectProgress[];
  aiProjects: AiDiscoveredProject[];
  latestDigest?: DailyDigestIssueSummary | null;
  websiteSnapshots: Record<string, WebsiteSnapshot>;
  model?: DeepSeekModelId;
}): Promise<DailyExecutiveBrief> {
  const today = new Date().toISOString().slice(0, 10);
  const openTasks = input.tasks
    .filter((t) => t.status === 'in_progress' || t.status === 'todo')
    .sort((a, b) => {
      if (a.status !== b.status) return a.status === 'in_progress' ? -1 : 1;
      return a.priority.localeCompare(b.priority);
    })
    .slice(0, 15);

  const activeAiProjects = input.aiProjects
    .filter((p) => !p.isScratch && p.stage === 'active')
    .slice(0, 10);

  const siteLines = Object.values(input.websiteSnapshots).map((s) => {
    const parts = [
      `站点 ${s.siteId}: ${s.online ? '在线' : '异常'} (${s.healthyPaths}/${s.totalPaths})`,
    ];
    if (s.ssl?.daysRemaining !== undefined) parts.push(`SSL剩余${s.ssl.daysRemaining}天`);
    if (s.gsc) parts.push(`GSC近28天 ${s.gsc.totalClicks}点/${s.gsc.totalImpressions}曝`);
    if (s.clarity) parts.push(`Clarity近${s.clarity.numOfDays}天 ${s.clarity.totalSessions}会话`);
    return parts.join(' · ');
  });

  const userPrompt = `日期：${today}

【当前进行中与待办高优任务（不含已收纳）】
${openTasks.map((t) => `- [${t.status}/${t.priority}/${t.tag}] ${t.title}${t.dueDate ? ` (预计 ${t.dueDate})` : ''}`).join('\n') || '暂无'}

【正在追踪的项目进度】
${input.projects.map((p) => `- ${p.name} (${p.status})：${p.summary}`).join('\n') || '暂无'}

【本周活跃 AI 协作项目（来自三端雷达）】
${activeAiProjects.map((p) => `- ${p.name}（${p.totalConversations}次对话${p.git?.dirtyCount ? `，${p.git.dirtyCount}个未提交改动` : ''}）：${p.latestSummary}`).join('\n') || '暂无'}

【最新每日晨报摘要】
${
  input.latestDigest
    ? `${input.latestDigest.date} ${input.latestDigest.title}\n行动点：\n${input.latestDigest.actionPreview.map((a) => `- ${a}`).join('\n')}`
    : '暂无最新晨报'
}

【线上站点状态】
${siteLines.join('\n') || '暂未巡检'}`;

  const systemPrompt = `你是用户的个人效能总参谋（止水台 Command Deck）。请基于今日真实任务、活跃项目、最新晨报行动点与线上站点状态，输出一份极简、克制、高可执行度的今日聚焦简报。
输出严格为合法 JSON 对象：
{
  "headline": "今日工作主轴一句话总结（26字内）",
  "topFocus": [
    { "title": "今天最值得推进的聚焦事项（20字内）", "reason": "为什么排在今天优先做（40字内）", "priority": "p0|p1|p2|p3", "source": "任务看板|项目雷达|每日晨报|网站监控" }
  ],
  "digestHighlights": ["今日晨报里最值得顺手看一眼的 1-2 条精华"],
  "watchouts": ["需要留意的风险提醒（如未提交改动/排期冲突/线上异常，无则空数组）"]
}
topFocus 严格控制在 3 条，聚焦不贪多。`;

  interface RawExecPayload {
    headline?: string;
    topFocus?: Array<{ title?: string; reason?: string; priority?: string; source?: string }>;
    digestHighlights?: unknown;
    watchouts?: unknown;
  }

  const { data, usage, model } = await callDeepSeekJson<RawExecPayload>({
    systemPrompt,
    userPrompt,
    model: input.model,
    maxTokens: input.model === 'deepseek-reasoner' ? 4096 : 1200,
  });

  const brief: DailyExecutiveBrief = {
    date: today,
    generatedAt: new Date().toISOString(),
    model,
    headline: String(data.headline || '').trim() || '聚焦核心任务，稳步推进今日重点',
    topFocus: Array.isArray(data.topFocus)
      ? data.topFocus
          .map((item) => ({
            title: String(item?.title || '').trim(),
            reason: String(item?.reason || '').trim(),
            priority: normalizePriority(item?.priority),
            source: String(item?.source || '综合').trim(),
          }))
          .filter((item) => Boolean(item.title))
          .slice(0, 4)
      : [],
    digestHighlights: Array.isArray(data.digestHighlights)
      ? data.digestHighlights.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 3)
      : [],
    watchouts: Array.isArray(data.watchouts)
      ? data.watchouts.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 3)
      : [],
    usage,
  };

  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmp = `${EXEC_BRIEF_CACHE_PATH}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(brief, null, 2), 'utf-8');
  await fs.rename(tmp, EXEC_BRIEF_CACHE_PATH);

  return brief;
}
