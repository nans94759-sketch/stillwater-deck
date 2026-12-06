import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { isStandaloneDesktopMode, resolveProjectRoot } from './store.js';
import { callDeepSeekJson } from './aiClient.js';
import {
  expandUserPath,
  inferUniversalProjectCategory,
  mergeConfiguredAgentSources,
  scanAllAgentSources,
  type RawAgentConvEntry,
} from './agentAdapters.js';
import type {
  AgentSourceConfig,
  AiDiscoveredProject,
  AiProjectChecklistProgress,
  AiProjectConversation,
  AiProjectDomainCategory,
  AiProjectGitInfo,
  AiProjectStage,
  AiProjectSuggestion,
  AiProjectSummary,
  AiProjectsSnapshot,
  AiSourceTool,
  DeepSeekModelId,
  TaskPriority,
} from '../shared/types.js';

const execFileAsync = promisify(execFile);
const HOME = os.homedir();
const DATA_DIR = path.join(resolveProjectRoot(), 'data');
const CACHE_PATH = path.join(DATA_DIR, 'ai-projects-cache.json');
const SUMMARIES_CACHE_PATH = path.join(DATA_DIR, 'ai-project-summaries.json');

const ANTIGRAVITY_BRAIN_DIR = path.join(HOME, '.gemini', 'antigravity', 'brain');

export function normalizeProjectPath(raw: string): string {
  if (!raw) return '';
  let p = raw.trim();
  if (p.startsWith('file://')) {
    try {
      p = decodeURIComponent(new URL(p).pathname);
    } catch {
      p = p.replace(/^file:\/\//, '');
    }
  }
  if (p === '~') return HOME;
  if (p.startsWith('~/')) p = path.join(HOME, p.slice(2));
  // Strip trailing slashes except root
  if (p.length > 1) p = p.replace(/\/+$/, '');
  return p;
}

export function cleanConversationTitle(raw: string): string {
  if (!raw) return '';
  const stripped = raw.replace(/<environment_context>[\s\S]*?<\/environment_context>/gi, '\n');
  const lines = stripped
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(
      (l) =>
        Boolean(l) &&
        !/^#\s*Files\s+(mentioned|pasted)\s+by\s+the\s+user/i.test(l) &&
        !/^<[^>]+>$/.test(l) &&
        !/^Automation ID:/i.test(l) &&
        !/^```/.test(l)
    );
  const picked = (lines[0] || stripped.trim())
    .replace(/^#+\s*/, '')
    .replace(/^["'`]+|["'`]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return picked.length > 90 ? `${picked.slice(0, 90)}…` : picked;
}

export function isScratchOrGenericPath(p: string): boolean {
  if (!p || p === '/' || p === HOME || p === '/tmp' || p === '/private/tmp') return true;
  if (/\/Documents\/Codex(?:\/\d{4}-\d{2}-\d{2}(?:[\/-]|$)|\/?$)/.test(p)) return true;
  if (/\/Documents\/antigravity\/[a-z]+-[a-z]+$/.test(p)) return true;
  if (/\/New project(?:\s+\d+)?$/i.test(p)) return true;
  if (/\/\.gemini\/antigravity\/brain\//.test(p)) return true;
  if (/\/\.codex\/worktrees\//.test(p)) return true;
  if (/\/claude-coding-session$/.test(p)) return true;
  if (p === path.join(HOME, 'Desktop') || p === path.join(HOME, 'Downloads')) return true;
  return false;
}

export function inferAiProjectCategory(
  name: string,
  projectPath: string,
  summary = '',
  customCategories?: string[]
): AiProjectDomainCategory {
  return inferUniversalProjectCategory(name, projectPath, summary, customCategories);
}

export function parseTaskChecklist(markdown: string): { done: number; total: number } {
  let done = 0;
  let total = 0;
  for (const line of markdown.split(/\r?\n/)) {
    const m = line.match(/^\s*[-*]\s*\[([ xX/])\]\s+/);
    if (!m) continue;
    total += 1;
    if (m[1].toLowerCase() === 'x') done += 1;
  }
  return { done, total };
}

async function inspectAntigravityBrain(
  convIds: string[],
  brainDir = ANTIGRAVITY_BRAIN_DIR
): Promise<{
  plans: number;
  walkthroughs: number;
  latestWalkthroughTitle?: string;
  checklist?: AiProjectChecklistProgress;
  convArtifacts: Map<string, { hasPlan: boolean; hasWalkthrough: boolean }>;
}> {
  let plans = 0;
  let walkthroughs = 0;
  let latestWalkthroughTitle: string | undefined;
  let checklist: AiProjectChecklistProgress | undefined;
  const convArtifacts = new Map<string, { hasPlan: boolean; hasWalkthrough: boolean }>();

  for (const cid of convIds.slice(0, 6)) {
    const dir = path.join(brainDir, cid);
    try {
      const files = await fs.readdir(dir);
      const hasPlan = files.some((f) => /plan.*\.md$/i.test(f));
      const hasWalkthrough = files.includes('walkthrough.md');
      if (hasPlan) plans += 1;
      if (hasWalkthrough) {
        walkthroughs += 1;
        if (!latestWalkthroughTitle) {
          try {
            const wt = await fs.readFile(path.join(dir, 'walkthrough.md'), 'utf-8');
            const heading = wt.match(/^#\s+(.+)$/m)?.[1]?.trim();
            if (heading) latestWalkthroughTitle = heading;
          } catch {
            // ignore
          }
        }
      }
      if (!checklist && files.includes('task.md')) {
        try {
          const taskMd = await fs.readFile(path.join(dir, 'task.md'), 'utf-8');
          const parsed = parseTaskChecklist(taskMd);
          if (parsed.total > 0) {
            checklist = {
              done: parsed.done,
              total: parsed.total,
              percent: Math.round((parsed.done / parsed.total) * 100),
              sourceFile: path.join(dir, 'task.md'),
            };
          }
        } catch {
          // ignore
        }
      }
      convArtifacts.set(cid, { hasPlan, hasWalkthrough });
    } catch {
      // brain folder may not exist
    }
  }
  return { plans, walkthroughs, latestWalkthroughTitle, checklist, convArtifacts };
}

async function probeGitInfo(projectPath: string): Promise<AiProjectGitInfo | undefined> {
  if (!fsSync.existsSync(path.join(projectPath, '.git'))) return undefined;
  try {
    const [branchRes, logRes, statusRes] = await Promise.all([
      execFileAsync('/usr/bin/git', ['-C', projectPath, 'rev-parse', '--abbrev-ref', 'HEAD'], {
        timeout: 1500,
      }),
      execFileAsync('/usr/bin/git', ['-C', projectPath, 'log', '-1', '--format=%h|%cs|%s'], {
        timeout: 1500,
      }),
      execFileAsync('/usr/bin/git', ['-C', projectPath, 'status', '--porcelain'], {
        timeout: 1500,
      }),
    ]);
    const [hash = '', date = '', ...subjParts] = logRes.stdout.trim().split('|');
    const dirtyCount = statusRes.stdout
      .split(/\r?\n/)
      .filter((l) => l.trim().length > 0).length;
    return {
      branch: branchRes.stdout.trim() || 'main',
      lastCommitHash: hash,
      lastCommitDate: date,
      lastCommitSubject: subjParts.join('|').trim(),
      dirtyCount,
    };
  } catch {
    return undefined;
  }
}

function classifyStage(lastActiveMs: number, nowMs: number): { stage: AiProjectStage; label: string } {
  const days = (nowMs - lastActiveMs) / (1000 * 60 * 60 * 24);
  if (days <= 7) return { stage: 'active', label: '本周活跃' };
  if (days <= 30) return { stage: 'recent', label: '近月推进' };
  return { stage: 'dormant', label: '阶段搁置' };
}

export async function getCachedAiProjects(): Promise<AiProjectsSnapshot | null> {
  try {
    const raw = await fs.readFile(CACHE_PATH, 'utf-8');
    return JSON.parse(raw) as AiProjectsSnapshot;
  } catch {
    return null;
  }
}

export async function scanAiProjects(options?: {
  agentSources?: AgentSourceConfig[];
  customCategories?: string[];
}): Promise<AiProjectsSnapshot> {
  const mergedSources = mergeConfiguredAgentSources(options?.agentSources);
  const { entries: allEntries, sourcesAvailable, sources } = await scanAllAgentSources(
    mergedSources
  );

  const agSource = mergedSources.find((s) => s.id === 'antigravity');
  const agBrainDir = agSource?.rootPath
    ? path.join(path.dirname(expandUserPath(agSource.rootPath)), 'brain')
    : ANTIGRAVITY_BRAIN_DIR;

  const grouped = new Map<string, RawAgentConvEntry[]>();
  for (const entry of allEntries) {
    const list = grouped.get(entry.projectPath) ?? [];
    list.push(entry);
    grouped.set(entry.projectPath, list);
  }

  const nowMs = Date.now();
  const prelim = Array.from(grouped.entries()).map(([projectPath, entries]) => {
    entries.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
    const lastActiveMs = entries[0]?.updatedAtMs || 0;
    const isScratch = isScratchOrGenericPath(projectPath);
    return { projectPath, entries, lastActiveMs, isScratch };
  });

  // Sort real projects by most recent activity first
  prelim.sort((a, b) => {
    if (a.isScratch !== b.isScratch) return a.isScratch ? 1 : -1;
    return b.lastActiveMs - a.lastActiveMs;
  });

  // Inspect Git + Antigravity artifacts for top 36 real projects
  const projects: AiDiscoveredProject[] = [];
  const enrichLimit = 36;
  let enrichedCount = 0;
  const useUniversalCategories =
    isStandaloneDesktopMode() ||
    (Array.isArray(options?.customCategories) && options.customCategories.length > 0);

  await Promise.all(
    prelim.map(async (item) => {
      const existsOnDisk = fsSync.existsSync(item.projectPath);
      const shouldEnrich = !item.isScratch && existsOnDisk && enrichedCount < enrichLimit;
      if (shouldEnrich) enrichedCount += 1;

      const agConvIds = item.entries
        .filter((e) => e.source === 'antigravity')
        .map((e) => e.id);

      const [brainInfo, gitInfo] = shouldEnrich
        ? await Promise.all([
            inspectAntigravityBrain(agConvIds, agBrainDir),
            probeGitInfo(item.projectPath),
          ])
        : [
            {
              plans: 0,
              walkthroughs: 0,
              latestWalkthroughTitle: undefined,
              checklist: undefined,
              convArtifacts: new Map<string, { hasPlan: boolean; hasWalkthrough: boolean }>(),
            },
            undefined,
          ];

      const countsBySource: Record<AiSourceTool, number> = {
        antigravity: 0,
        codex: 0,
        claude: 0,
        cursor: 0,
        workbuddy: 0,
        openclaw: 0,
      };
      for (const s of mergedSources) {
        countsBySource[s.id] = 0;
      }
      for (const e of item.entries) {
        countsBySource[e.source] = (countsBySource[e.source] || 0) + 1;
      }

      const recentConversations: AiProjectConversation[] = item.entries
        .slice(0, 8)
        .map((e) => {
          const art = brainInfo.convArtifacts.get(e.id);
          return {
            id: `${e.source}:${e.id}`,
            source: e.source,
            title: e.title,
            preview: e.preview,
            updatedAt: e.updatedAtMs ? new Date(e.updatedAtMs).toISOString() : '',
            stepCount: e.stepCount,
            hasPlan: art?.hasPlan,
            hasWalkthrough: art?.hasWalkthrough,
          };
        });

      const { stage, label } = classifyStage(item.lastActiveMs, nowMs);
      const latestEntry = item.entries[0];
      const latestSummary =
        brainInfo.latestWalkthroughTitle ||
        latestEntry?.preview ||
        latestEntry?.title ||
        '';

      const id = `aip-${crypto.createHash('sha1').update(item.projectPath).digest('hex').slice(0, 12)}`;
      const projName = path.basename(item.projectPath) || item.projectPath;
      const category = useUniversalCategories
        ? inferUniversalProjectCategory(
            projName,
            item.projectPath,
            latestSummary,
            options?.customCategories
          )
        : inferAiProjectCategory(projName, item.projectPath, latestSummary);

      projects.push({
        id,
        name: projName,
        path: item.projectPath,
        category,
        existsOnDisk,
        isScratch: item.isScratch,
        stage,
        stageLabel: label,
        lastActiveAt: item.lastActiveMs ? new Date(item.lastActiveMs).toISOString() : '',
        totalConversations: item.entries.length,
        countsBySource,
        latestSummary,
        recentConversations,
        artifacts: {
          plans: brainInfo.plans,
          walkthroughs: brainInfo.walkthroughs,
          latestWalkthroughTitle: brainInfo.latestWalkthroughTitle,
        },
        checklist: brainInfo.checklist,
        git: gitInfo,
      });
    })
  );

  // Re-sort deterministically after Promise.all
  projects.sort((a, b) => {
    if (a.isScratch !== b.isScratch) return a.isScratch ? 1 : -1;
    return b.lastActiveAt.localeCompare(a.lastActiveAt);
  });

  const bySource: Record<string, number> = {};
  for (const s of sources) {
    bySource[s.id] = s.count;
  }

  const nonScratch = projects.filter((p) => !p.isScratch);
  const snapshot: AiProjectsSnapshot = {
    scannedAt: new Date().toISOString(),
    totals: {
      projects: nonScratch.length,
      activeProjects: nonScratch.filter((p) => p.stage === 'active').length,
      recentProjects: nonScratch.filter((p) => p.stage === 'recent').length,
      dormantProjects: nonScratch.filter((p) => p.stage === 'dormant').length,
      antigravityConversations: bySource['antigravity'] ?? 0,
      codexThreads: bySource['codex'] ?? 0,
      claudeSessions: bySource['claude'] ?? 0,
      totalConversations: allEntries.length,
      bySource,
    },
    sourcesAvailable,
    sources,
    projects,
  };

  try {
    await fs.mkdir(DATA_DIR, { recursive: true });
    const tmp = `${CACHE_PATH}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(snapshot, null, 2), 'utf-8');
    await fs.rename(tmp, CACHE_PATH);
  } catch {
    // non-fatal cache write error
  }

  return snapshot;
}

let summaryWriteQueue: Promise<void> = Promise.resolve();

export async function getCachedProjectSummaries(): Promise<Record<string, AiProjectSummary>> {
  try {
    const raw = await fs.readFile(SUMMARIES_CACHE_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as Record<string, AiProjectSummary>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

async function saveProjectSummary(summary: AiProjectSummary): Promise<void> {
  summaryWriteQueue = summaryWriteQueue.then(async () => {
    const cur = await getCachedProjectSummaries();
    cur[summary.projectPath] = summary;
    await fs.mkdir(DATA_DIR, { recursive: true });
    const tmp = `${SUMMARIES_CACHE_PATH}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(cur, null, 2), 'utf-8');
    await fs.rename(tmp, SUMMARIES_CACHE_PATH);
  });
  await summaryWriteQueue;
}

async function readHeadTruncated(filePath: string, maxChars: number): Promise<string> {
  try {
    const raw = await fs.readFile(filePath, 'utf-8');
    const trimmed = raw.trim();
    return trimmed.length > maxChars ? `${trimmed.slice(0, maxChars)}\n...(已截断)` : trimmed;
  } catch {
    return '';
  }
}

async function collectProjectDeepContext(project: AiDiscoveredProject): Promise<string> {
  const parts: string[] = [];
  parts.push(`项目名称：${project.name}`);
  parts.push(`本地路径：${project.path}`);
  parts.push(`活跃阶段：${project.stageLabel}（最近活跃：${project.lastActiveAt || '未知'}）`);
  parts.push(
    `三端对话统计：共 ${project.totalConversations} 次（Antigravity ${project.countsBySource.antigravity} · Codex ${project.countsBySource.codex} · Claude ${project.countsBySource.claude}）`
  );

  if (project.checklist) {
    parts.push(
      `task.md 清单进度：${project.checklist.done}/${project.checklist.total}（${project.checklist.percent}%）`
    );
  }

  // Recent conversations list
  if (project.recentConversations.length > 0) {
    parts.push('\n【近期对话轨迹】');
    for (const c of project.recentConversations.slice(0, 8)) {
      const dateStr = c.updatedAt ? c.updatedAt.slice(0, 10) : '';
      const flags = [c.hasPlan ? '含方案' : '', c.hasWalkthrough ? '含总结' : ''].filter(Boolean).join('/');
      parts.push(
        `- [${c.source}${dateStr ? ` ${dateStr}` : ''}${flags ? ` ${flags}` : ''}] ${c.title}${
          c.preview && c.preview !== c.title ? ` — ${c.preview.slice(0, 140)}` : ''
        }`
      );
    }
  }

  // Extract latest Antigravity brain artifacts (task.md / walkthrough.md / implementation_plan.md)
  const agConvs = project.recentConversations
    .filter((c) => c.source === 'antigravity')
    .slice(0, 3);
  const artifactChunks: string[] = [];
  for (const c of agConvs) {
    const rawId = c.id.replace(/^antigravity:/, '');
    const brainDir = path.join(ANTIGRAVITY_BRAIN_DIR, rawId);
    if (!fsSync.existsSync(brainDir)) continue;
    for (const fileName of ['walkthrough.md', 'task.md', 'implementation_plan.md']) {
      const full = path.join(brainDir, fileName);
      if (!fsSync.existsSync(full)) continue;
      const snippet = await readHeadTruncated(full, 900);
      if (snippet) {
        artifactChunks.push(`--- 会话「${c.title}」产物 ${fileName} ---\n${snippet}`);
      }
    }
    if (artifactChunks.length >= 4) break;
  }
  if (artifactChunks.length > 0) {
    parts.push('\n【近期方案/任务/总结产物摘录】');
    parts.push(artifactChunks.join('\n\n'));
  }

  // Git history & status if exists on disk
  if (project.existsOnDisk && fsSync.existsSync(path.join(project.path, '.git'))) {
    try {
      const [logRes, statusRes] = await Promise.all([
        execFileAsync('git', ['log', '-n', '10', '--pretty=format:%h %cs %s'], {
          cwd: project.path,
          timeout: 3000,
        }).catch(() => ({ stdout: '' })),
        execFileAsync('git', ['status', '--short'], {
          cwd: project.path,
          timeout: 3000,
        }).catch(() => ({ stdout: '' })),
      ]);
      if (logRes.stdout.trim()) {
        parts.push('\n【最近 Git 提交】');
        parts.push(logRes.stdout.trim().slice(0, 1200));
      }
      if (statusRes.stdout.trim()) {
        const dirtyLines = statusRes.stdout.trim().split('\n');
        parts.push(`\n【当前未提交改动（共 ${dirtyLines.length} 项）】`);
        parts.push(dirtyLines.slice(0, 15).join('\n'));
      }
    } catch {
      // ignore git errors
    }
  }

  return parts.join('\n').slice(0, 7500);
}

function normalizePriority(raw?: string): TaskPriority {
  if (raw === 'p0' || raw === 'p1' || raw === 'p2' || raw === 'p3') return raw;
  return 'p1';
}

export async function summarizeAiProject(
  projectPath: string,
  model: DeepSeekModelId = 'deepseek-chat',
  options?: { agentSources?: AgentSourceConfig[]; customCategories?: string[] }
): Promise<AiProjectSummary> {
  const normalized = normalizeProjectPath(projectPath);
  const snapshot = (await getCachedAiProjects()) ?? (await scanAiProjects(options));
  const project = snapshot.projects.find(
    (p) => normalizeProjectPath(p.path) === normalized
  );
  if (!project) {
    throw new Error('未在 AI 项目雷达中找到该项目，请先点击「立即扫描本地 Agent 对话」');
  }

  const context = await collectProjectDeepContext(project);
  const systemPrompt = `你是用户的资深技术与产品项目参谋。请严格基于提供的本地真实证据（对话记录、task.md/walkthrough.md 产物、Git 提交与工作区状态），客观总结项目进展并给出可落地建议。
硬性要求：
1. 绝不编造证据中不存在的进展或数据；若证据不足，如实指出。
2. 输出严格为合法 JSON 对象，字段如下：
{
  "headline": "一句话定性当前项目所处状态（25字以内）",
  "recentWork": ["基于事实的近期完成事项 1", "事项 2", "事项 3"],
  "currentStatus": "2-3 句话客观说明目前进度与推进节奏",
  "risks": ["当前卡点或风险 1（若无明显风险给空数组）"],
  "suggestions": [
    { "title": "可直接作为待办任务的简短行动标题（18字内）", "detail": "为什么做及具体怎么做（40字内）", "priority": "p0|p1|p2|p3" }
  ]
}
其中 priority 定义：p0=重要且紧急，p1=重要不紧急，p2=紧急不重要，p3=不紧急不重要。suggestions 给 2-4 条最值当的动作。`;

  interface RawSummaryPayload {
    headline?: string;
    recentWork?: unknown;
    currentStatus?: string;
    risks?: unknown;
    suggestions?: Array<{ title?: string; detail?: string; priority?: string }>;
  }

  const { data, usage, model: usedModel } = await callDeepSeekJson<RawSummaryPayload>({
    systemPrompt,
    userPrompt: context,
    model,
    maxTokens: model === 'deepseek-reasoner' ? 4096 : 1500,
  });

  const recentWork = Array.isArray(data.recentWork)
    ? data.recentWork.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 6)
    : [];
  const risks = Array.isArray(data.risks)
    ? data.risks.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 5)
    : [];
  const suggestions: AiProjectSuggestion[] = Array.isArray(data.suggestions)
    ? data.suggestions
        .map((s) => ({
          title: String(s?.title || '').trim(),
          detail: String(s?.detail || '').trim(),
          priority: normalizePriority(s?.priority),
        }))
        .filter((s) => Boolean(s.title))
        .slice(0, 5)
    : [];

  const summary: AiProjectSummary = {
    projectPath: project.path,
    projectName: project.name,
    generatedAt: new Date().toISOString(),
    model: usedModel,
    headline: String(data.headline || '').trim() || `${project.name} · ${project.stageLabel}`,
    recentWork,
    currentStatus: String(data.currentStatus || '').trim() || project.latestSummary,
    risks,
    suggestions,
    usage,
  };

  await saveProjectSummary(summary);
  return summary;
}
