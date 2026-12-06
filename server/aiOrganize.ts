import { callDeepSeekJson, getAiProviderPublicConfig } from './aiClient.js';
import { getCachedAiProjects, scanAiProjects } from './aiProjects.js';
import { scanMcpHub } from './mcpHub.js';
import { mutateStore, readStore } from './store.js';
import {
  DEFAULT_VIDEO_FAVORITE_CATEGORIES,
  mutateVideoFavoritesFile,
  readVideoFavoritesFile,
} from './videoFavorites.js';
import {
  invalidateSystemScanCache,
  scanApps,
  scanEgoLiteBookmarks,
  scanSkills,
} from './system.js';
import { detectSuspectedSecret } from '../shared/secretGuard.js';
import type {
  AiOrganizeDomain,
  AiOrganizeEstimate,
  AiOrganizePreviewResult,
  AiOrganizeProposalItem,
  AiOrganizeScope,
  AiTokenUsage,
  DeepSeekModelId,
} from '../shared/types.js';

export const DEFAULT_SKILL_CATEGORIES = [
  'AI 与 Agent',
  '开发与工程',
  '前端与设计',
  '内容与创作',
  '效率与办公',
  '运维与部署',
  '其他',
];

export const DEFAULT_MCP_CATEGORIES = [
  'UI 与设计',
  '浏览器与桌面自动化',
  '检索与研究',
  '开发与调试',
  '本地与效率',
  '其他',
];

export const DEFAULT_APP_CATEGORIES = [
  'AI 工具',
  '开发工具',
  '浏览器',
  '效率办公',
  '设计与创意',
  '沟通协作',
  '影音娱乐',
  '实用工具',
  '系统内置',
];

export const DEFAULT_BOOKMARK_TOP_CATEGORIES = [
  'AI 与大模型',
  '开发与技术',
  '设计与创意',
  '效率与办公',
  '学习与资料',
  '出海与增长',
  '资讯与社区',
  '生活与常用',
];

export const DEFAULT_AI_PROJECT_CATEGORIES = [
  'AI 与自动化',
  '工程开发',
  '内容与文档',
  '调研与实验',
  '综合工作区',
];

export const MAX_ORGANIZE_ITEMS_PER_RUN = 60;
export const ORGANIZE_BATCH_SIZE = 25;

export interface OrganizeCandidateInput {
  id: string;
  label: string;
  subtitle?: string;
  currentCategory?: string;
  currentSubCategory?: string;
  currentSummary?: string;
  contextText: string;
  isUnclassified: boolean;
}

export type OrganizeLlmCaller = (options: {
  systemPrompt: string;
  userPrompt: string;
  model?: DeepSeekModelId;
  maxTokens?: number;
  temperature?: number;
}) => Promise<{ data: unknown; usage: AiTokenUsage; model: DeepSeekModelId }>;

function looksEnglishHeavy(text: string): boolean {
  const s = text.trim();
  if (!s) return true;
  if (/[\u4e00-\u9fff]/.test(s)) return false;
  return s.length > 6;
}

export function selectOrganizeCandidates(
  _domain: AiOrganizeDomain,
  items: OrganizeCandidateInput[],
  scope: AiOrganizeScope,
  maxItems = MAX_ORGANIZE_ITEMS_PER_RUN
): OrganizeCandidateInput[] {
  const picked = scope === 'unclassified' ? items.filter((item) => item.isUnclassified) : items;
  return picked.slice(0, Math.max(1, maxItems));
}

export function resolveDomainCategories(
  domain: AiOrganizeDomain,
  settings: {
    skillCategories?: string[];
    mcpCategories?: string[];
    appCategories?: string[];
    aiProjectCategories?: string[];
    videoFavoriteCategories?: string[];
  },
  customCategories?: string[]
): string[] {
  if (Array.isArray(customCategories) && customCategories.length > 0) {
    const clean = Array.from(new Set(customCategories.map((c) => c.trim()).filter(Boolean)));
    if (clean.length > 0) return clean;
  }
  switch (domain) {
    case 'skills':
      return settings.skillCategories?.length
        ? settings.skillCategories
        : DEFAULT_SKILL_CATEGORIES;
    case 'mcp':
      return settings.mcpCategories?.length ? settings.mcpCategories : DEFAULT_MCP_CATEGORIES;
    case 'apps':
      return settings.appCategories?.length ? settings.appCategories : DEFAULT_APP_CATEGORIES;
    case 'ai_projects':
      return settings.aiProjectCategories?.length
        ? settings.aiProjectCategories
        : DEFAULT_AI_PROJECT_CATEGORIES;
    case 'video_favorites':
      return settings.videoFavoriteCategories?.length
        ? settings.videoFavoriteCategories
        : DEFAULT_VIDEO_FAVORITE_CATEGORIES;
    case 'bookmarks':
    default:
      return DEFAULT_BOOKMARK_TOP_CATEGORIES;
  }
}

async function loadDomainCandidates(domain: AiOrganizeDomain): Promise<OrganizeCandidateInput[]> {
  const store = await readStore();

  if (domain === 'bookmarks') {
    const scanned = await scanEgoLiteBookmarks(
      store.bookmarkMeta,
      store.customBookmarks,
      false,
      store.settings.bookmarkSourcePath
    );
    const genericTops = new Set(['', '未分类书签', '其他书签', '书签栏', 'Bookmarks Bar']);
    return scanned.bookmarks.map((b) => {
      const noManualSummary = !b.meta.customSummary?.trim() && (!b.summary || b.summary === b.domain || b.summary === b.name);
      const isGeneric = genericTops.has(b.topCategory.trim()) || !b.subCategory.trim() || b.subCategory === '默认分组';
      return {
        id: b.id,
        label: b.name,
        subtitle: b.domain,
        currentCategory: b.topCategory,
        currentSubCategory: b.subCategory,
        currentSummary: b.summary,
        contextText: `名称:${b.name} 域名:${b.domain} URL:${b.url} 原分类:${b.topCategory}/${b.subCategory}`,
        isUnclassified: !b.meta.customTopCategory && (isGeneric || noManualSummary),
      };
    });
  }

  if (domain === 'apps') {
    const apps = await scanApps(store.appMeta, false);
    return apps
      .filter((a) => a.source !== '/System/Applications')
      .map((a) => {
        const currentNote = a.meta.note?.trim() || a.description?.trim() || '';
        const needsNote = !currentNote || currentNote.startsWith('本机已安装应用');
        return {
          id: a.id,
          label: a.name,
          subtitle: a.source,
          currentCategory: a.meta.category,
          currentSummary: currentNote,
          contextText: `应用名:${a.name} 路径:${a.path} 当前分类:${a.meta.category} 说明:${currentNote}`,
          isUnclassified:
            a.meta.category === '实用工具' || a.meta.category === '常用软件' || needsNote,
        };
      });
  }

  if (domain === 'skills') {
    const skills = await scanSkills(store.skillMeta, false, store.settings.customSkillDirs);
    return skills.map((s) => {
      const curCat = s.meta.category?.trim() || '';
      const curSummary = s.meta.summary?.trim() || '';
      return {
        id: s.id,
        label: s.name,
        subtitle: s.source,
        currentCategory: curCat || '未分类',
        currentSummary: curSummary || s.description.slice(0, 80),
        contextText: `技能:${s.name} (slug:${s.slug}, source:${s.source}) 描述:${s.description.slice(0, 280)}`,
        isUnclassified: !curCat || !curSummary || looksEnglishHeavy(curSummary),
      };
    });
  }

  if (domain === 'mcp') {
    const snap = await scanMcpHub({
      customClients: store.settings.customMcpClients,
      mcpMeta: store.mcpMeta,
    });
    return snap.servers.map((srv) => {
      const hasNote = Boolean(srv.meta.note?.trim());
      return {
        id: srv.name,
        label: srv.name,
        subtitle: srv.transport.toUpperCase(),
        currentCategory: srv.meta.category || srv.category,
        currentSummary: srv.meta.note || '',
        contextText: `MCP:${srv.name} 命令:${srv.commandPreview || srv.urlPreview || ''} 当前分类:${srv.category} 备注:${srv.meta.note || ''}`,
        isUnclassified: srv.category === '其他' || !hasNote || !srv.meta.category,
      };
    });
  }

  if (domain === 'video_favorites') {
    const favFile = await readVideoFavoritesFile();
    return favFile.items.map((item) => ({
      id: item.id,
      label: item.title,
      subtitle: item.authorName,
      currentCategory: item.category || '待分类',
      currentSummary: item.note || '',
      contextText: `标题:${item.title} 作者:${item.authorName} 话题:${item.hashtags.join(',')} 简介:${item.desc.slice(0, 180)} 笔记:${item.note}`,
      isUnclassified: !item.category || item.category === '待分类' || item.category === '其他',
    }));
  }

  // ai_projects
  const projSnap =
    (await getCachedAiProjects()) ??
    (await scanAiProjects({
      agentSources: store.settings.agentSources,
    }));
  const overrides = store.settings.aiProjectCategoryOverrides ?? {};
  return projSnap.projects
    .filter((p) => !p.isScratch)
    .map((p) => {
      const normPath = p.path.replace(/\/+$/, '');
      const curCat = overrides[normPath] || overrides[p.path] || p.category;
      return {
        id: normPath,
        label: p.name,
        subtitle: p.path,
        currentCategory: curCat,
        currentSummary: p.latestSummary || '',
        contextText: `项目:${p.name} 路径:${p.path} 摘要:${(p.latestSummary || '').slice(0, 200)} 最近会话:${p.recentConversations
          .slice(0, 3)
          .map((c) => c.title)
          .join(' | ')}`,
        isUnclassified:
          !overrides[normPath] &&
          (curCat === '综合工作区' || curCat === '其它与实验探索' || !curCat),
      };
    });
}

export function parseOrganizeBatchJson(
  raw: unknown,
  domain: AiOrganizeDomain,
  allowedCategories: string[],
  candidates: OrganizeCandidateInput[]
): AiOrganizeProposalItem[] {
  const byId = new Map(candidates.map((c) => [c.id, c]));
  let rows: unknown[] = [];
  if (Array.isArray(raw)) {
    rows = raw;
  } else if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    if (Array.isArray(obj.items)) rows = obj.items;
    else if (Array.isArray(obj.results)) rows = obj.results;
    else if (Array.isArray(obj.proposals)) rows = obj.proposals;
  }

  const allowedSet = new Set(allowedCategories);
  const proposals: AiOrganizeProposalItem[] = [];

  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const rec = row as Record<string, unknown>;
    const id = typeof rec.id === 'string' ? rec.id.trim() : '';
    const src = byId.get(id);
    if (!src) continue;

    const rawCat =
      typeof rec.category === 'string'
        ? rec.category.trim()
        : typeof rec.topCategory === 'string'
          ? rec.topCategory.trim()
          : '';
    const nextCategory =
      domain === 'bookmarks'
        ? rawCat || src.currentCategory
        : rawCat && (allowedSet.size === 0 || allowedSet.has(rawCat))
          ? rawCat
          : src.currentCategory;

    const nextSubCategory =
      domain === 'bookmarks' && typeof rec.subCategory === 'string' && rec.subCategory.trim()
        ? rec.subCategory.trim()
        : undefined;

    const rawSummary =
      typeof rec.summary === 'string'
        ? rec.summary.trim()
        : typeof rec.note === 'string'
          ? rec.note.trim()
          : '';
    const nextSummary = rawSummary ? rawSummary.slice(0, 120) : undefined;

    const nextTags = Array.isArray(rec.tags)
      ? Array.from(
          new Set(
            rec.tags
              .map((t) => String(t).trim())
              .filter(Boolean)
              .slice(0, 4)
          )
        )
      : undefined;

    // Only emit meaningful updates
    const catChanged = Boolean(nextCategory && nextCategory !== src.currentCategory);
    const subChanged = Boolean(nextSubCategory && nextSubCategory !== src.currentSubCategory);
    const summaryChanged = Boolean(nextSummary && nextSummary !== src.currentSummary);
    const tagsChanged = Boolean(
      nextTags &&
        nextTags.length > 0 &&
        (domain === 'skills' || domain === 'mcp' || domain === 'video_favorites')
    );

    if (!catChanged && !subChanged && !summaryChanged && !tagsChanged) continue;

    proposals.push({
      id: src.id,
      label: src.label,
      subtitle: src.subtitle,
      currentCategory: src.currentCategory,
      nextCategory,
      currentSubCategory: src.currentSubCategory,
      nextSubCategory,
      nextTags,
      currentSummary: src.currentSummary,
      nextSummary,
    });
  }

  return proposals;
}

export async function estimateOrganizeJob(
  domain: AiOrganizeDomain,
  scope: AiOrganizeScope,
  customCategories?: string[]
): Promise<AiOrganizeEstimate> {
  const [store, allItems, provider] = await Promise.all([
    readStore(),
    loadDomainCandidates(domain),
    getAiProviderPublicConfig(),
  ]);
  const categories = resolveDomainCategories(domain, store.settings, customCategories);
  const candidates = selectOrganizeCandidates(domain, allItems, scope, MAX_ORGANIZE_ITEMS_PER_RUN);
  const batchCount = candidates.length === 0 ? 0 : Math.ceil(candidates.length / ORGANIZE_BATCH_SIZE);
  const totalChars = candidates.reduce((sum, item) => sum + item.contextText.length, 0);
  const estimatedInputTokens =
    candidates.length === 0 ? 0 : Math.round(totalChars * 0.75 + batchCount * 240);

  return {
    domain,
    scope,
    totalCount: allItems.length,
    candidateCount: candidates.length,
    batchCount,
    estimatedInputTokens,
    providerConfigured: provider.hasApiKey || !provider.requiresApiKey,
    providerLabel: provider.label,
    modelLabel: provider.chatModel,
    isLocalFree: provider.preset === 'ollama' || !provider.requiresApiKey,
    categories,
  };
}

function buildOrganizePrompts(
  domain: AiOrganizeDomain,
  batch: OrganizeCandidateInput[],
  categories: string[]
): { systemPrompt: string; userPrompt: string } {
  const catList = categories.join('、');
  const fieldsDesc =
    domain === 'bookmarks'
      ? `{ "items": [{ "id": "...", "topCategory": "一级中文分类", "subCategory": "二级中文分组", "summary": "15-30字中文用途简介" }] }`
      : domain === 'skills'
        ? `{ "items": [{ "id": "...", "category": "必须从可选分类中选一项", "tags": ["2-3个简短中文标签"], "summary": "15-35字中文功能速览" }] }`
        : domain === 'mcp'
          ? `{ "items": [{ "id": "...", "category": "必须从可选分类中选一项", "tags": ["1-3个简短中文标签"], "summary": "15-30字中文用途备注" }] }`
          : domain === 'apps'
            ? `{ "items": [{ "id": "...", "category": "必须从可选分类中选一项", "summary": "12-28字中文一句话功能介绍" }] }`
            : domain === 'video_favorites'
              ? `{ "items": [{ "id": "...", "category": "必须从可选分类中选一项", "tags": ["2-3个简短中文标签"], "summary": "15-30字视频核心看点中文提炼" }] }`
              : `{ "items": [{ "id": "...", "category": "必须从可选分类中选一项" }] }`;

  const systemPrompt = `你是本地工作台的智能信息架构整理助手。请根据给定的条目元信息，返回严格合法的 JSON 对象，结构如下：
${fieldsDesc}
规则：
1. 可选分类列表：[${catList}]。请优先严格匹配给定分类名称。
2. 保留每个条目的原始 "id" 原样返回，不要漏掉或修改 id。
3. 所有摘要、标签必须使用简洁准确的中文。`;

  const userPrompt = JSON.stringify(
    batch.map((item) => ({
      id: item.id,
      name: item.label,
      info: item.contextText,
    })),
    null,
    2
  );

  return { systemPrompt, userPrompt };
}

export async function previewOrganizeJob(
  domain: AiOrganizeDomain,
  scope: AiOrganizeScope,
  customCategories?: string[],
  llmFn: OrganizeLlmCaller = callDeepSeekJson
): Promise<AiOrganizePreviewResult> {
  const store = await readStore();
  const categories = resolveDomainCategories(domain, store.settings, customCategories);
  const allItems = await loadDomainCandidates(domain);
  const candidates = selectOrganizeCandidates(domain, allItems, scope, MAX_ORGANIZE_ITEMS_PER_RUN);

  const proposals: AiOrganizeProposalItem[] = [];
  const usage: AiTokenUsage = { promptTokens: 0, completionTokens: 0, totalTokens: 0, estimatedCostRmb: 0 };

  for (let i = 0; i < candidates.length; i += ORGANIZE_BATCH_SIZE) {
    const batch = candidates.slice(i, i + ORGANIZE_BATCH_SIZE);
    const { systemPrompt, userPrompt } = buildOrganizePrompts(domain, batch, categories);
    const res = await llmFn({
      systemPrompt,
      userPrompt,
      model: 'deepseek-chat',
      maxTokens: 3200,
      temperature: 0.2,
    });
    usage.promptTokens += res.usage?.promptTokens ?? 0;
    usage.completionTokens += res.usage?.completionTokens ?? 0;
    usage.totalTokens += res.usage?.totalTokens ?? 0;
    usage.estimatedCostRmb += res.usage?.estimatedCostRmb ?? 0;
    proposals.push(...parseOrganizeBatchJson(res.data, domain, categories, batch));
  }

  return {
    domain,
    proposals,
    processedCount: candidates.length,
    usage,
  };
}

export async function applyOrganizeProposals(
  domain: AiOrganizeDomain,
  proposals: AiOrganizeProposalItem[]
): Promise<{ updatedCount: number }> {
  if (!Array.isArray(proposals) || proposals.length === 0) {
    return { updatedCount: 0 };
  }

  for (const p of proposals) {
    const suspected = detectSuspectedSecret([
      p.nextCategory,
      p.nextSubCategory,
      p.nextSummary,
      ...(p.nextTags ?? []),
    ]);
    if (suspected) {
      throw new Error(`安全拦截：检测到疑似敏感凭证（${suspected}），已拒绝写入。`);
    }
  }

  if (domain === 'video_favorites') {
    let updatedCount = 0;
    await mutateVideoFavoritesFile((favFile) => {
      const byId = new Map(favFile.items.map((item) => [item.id, item]));
      for (const p of proposals) {
        const target = byId.get(p.id);
        if (!target) continue;
        if (p.nextCategory) target.category = p.nextCategory.trim();
        if (p.nextTags && p.nextTags.length > 0) target.tags = p.nextTags;
        if (p.nextSummary && !target.note.trim()) {
          target.note = p.nextSummary.trim();
        }
        updatedCount += 1;
      }
    });
    return { updatedCount };
  }

  let updatedCount = 0;
  await mutateStore((store) => {
    if (domain === 'bookmarks') {
      for (const p of proposals) {
        if (!p.id) continue;
        const prev = store.bookmarkMeta[p.id] ?? { pinned: false, note: '' };
        store.bookmarkMeta[p.id] = {
          ...prev,
          ...(p.nextCategory ? { customTopCategory: p.nextCategory.trim() } : {}),
          ...(p.nextSubCategory ? { customSubCategory: p.nextSubCategory.trim() } : {}),
          ...(p.nextSummary ? { customSummary: p.nextSummary.trim() } : {}),
        };
        const customItem = store.customBookmarks.find((c) => c.id === p.id);
        if (customItem) {
          if (p.nextCategory) customItem.topCategory = p.nextCategory.trim();
          if (p.nextSubCategory) customItem.subCategory = p.nextSubCategory.trim();
        }
        updatedCount += 1;
      }
      return;
    }

    if (domain === 'apps') {
      for (const p of proposals) {
        if (!p.id) continue;
        const prev = store.appMeta[p.id] ?? { pinned: false, category: '实用工具', note: '' };
        store.appMeta[p.id] = {
          ...prev,
          ...(p.nextCategory ? { category: p.nextCategory.trim() } : {}),
          ...(p.nextSummary ? { note: p.nextSummary.trim() } : {}),
        };
        updatedCount += 1;
      }
      return;
    }

    if (domain === 'skills') {
      for (const p of proposals) {
        if (!p.id) continue;
        const prev = store.skillMeta[p.id] ?? { starred: false, tags: [], note: '' };
        store.skillMeta[p.id] = {
          ...prev,
          ...(p.nextCategory ? { category: p.nextCategory.trim() } : {}),
          ...(p.nextSummary ? { summary: p.nextSummary.trim() } : {}),
          ...(p.nextTags && p.nextTags.length > 0 ? { tags: p.nextTags } : {}),
        };
        updatedCount += 1;
      }
      return;
    }

    if (domain === 'mcp') {
      if (!store.mcpMeta) store.mcpMeta = {};
      for (const p of proposals) {
        if (!p.id) continue;
        const prev = store.mcpMeta[p.id] ?? { starred: false, tags: [], note: '' };
        store.mcpMeta[p.id] = {
          ...prev,
          ...(p.nextCategory ? { category: p.nextCategory.trim() } : {}),
          ...(p.nextSummary ? { note: p.nextSummary.trim() } : {}),
          ...(p.nextTags && p.nextTags.length > 0 ? { tags: p.nextTags } : {}),
        };
        updatedCount += 1;
      }
      return;
    }

    if (domain === 'ai_projects') {
      const nextOverrides = { ...(store.settings.aiProjectCategoryOverrides ?? {}) };
      for (const p of proposals) {
        const key = p.id.trim().replace(/\/+$/, '');
        if (!key || !p.nextCategory) continue;
        nextOverrides[key] = p.nextCategory.trim();
        updatedCount += 1;
      }
      store.settings.aiProjectCategoryOverrides = nextOverrides;
    }
  });

  if (domain === 'bookmarks') invalidateSystemScanCache('bookmarks');
  if (domain === 'apps') invalidateSystemScanCache('apps');
  if (domain === 'skills') invalidateSystemScanCache('skills');

  return { updatedCount };
}
