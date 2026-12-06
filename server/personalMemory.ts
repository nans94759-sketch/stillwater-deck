import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolveProjectRoot } from './store.js';
import { detectSuspectedSecret } from '../shared/secretGuard.js';
import type {
  DashboardSettings,
  DiscoveredNoteVault,
  PersonalMemoryDocDetail,
  PersonalMemoryDocSummary,
  PersonalMemoryMount,
  PersonalMemorySnapshot,
  PersonalMemorySource,
} from '../shared/types.js';

const HOME = os.homedir();
const VAULT_DIR = path.join(resolveProjectRoot(), 'data', 'personal-memory');

const STARTER_DOCS: Array<{ filename: string; content: string }> = [
  {
    filename: '关于我.md',
    content: `---
title: 关于我
category: 个人档案
tags: [个人档案, 自我介绍, AI背景]
---

# 关于我

> 这份文档仅保存在你本机数据目录 \`data/personal-memory/\`，可随时编辑；开启右上角「AI 核心背景」后，内置 AI 助手会在每次对话中自动了解你的背景。

## 基本画像
- **角色 / 身份**：（在这里填写你的职业角色或擅长领域）
- **常驻城市**：（例如：北京 / 上海 / 深圳）
- **主力协作工具**：止水台 / AI 编程助手

## 当前关注的核心方向
- （在这里写下你近期重点推进的 2–3 个方向）
`,
  },
  {
    filename: '决策原则与偏好.md',
    content: `---
title: 决策原则与偏好
category: 原则偏好
tags: [决策原则, 沟通风格, AI偏好]
---

# 决策原则与偏好

## 希望 AI 助手如何配合我
- 回复简洁直奔结论，给出可执行清单与优先级判断。
- 发现方案隐患或更好路径时直接指出并给出依据。
`,
  },
];

export function sanitizeMemorySlug(raw: string): string {
  if (raw.includes('..') || /[\\/]/.test(raw)) {
    throw new Error('文档名称不合法，请避免使用路径符号');
  }
  const cleaned = raw
    .trim()
    .replace(/\.md$/i, '')
    .replace(/[:*?"<>|]/g, '-')
    .replace(/^\.+/, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) {
    throw new Error('文档名称不合法，请避免使用路径符号');
  }
  return cleaned.slice(0, 80);
}

export function parseMarkdownMeta(
  rawContent: string,
  fallbackTitle: string,
  defaultCategory: string
): {
  title: string;
  category: string;
  tags: string[];
  preview: string;
} {
  let body = rawContent.replace(/\r/g, '');
  let title = '';
  let category = defaultCategory;
  let tags: string[] = [];

  const fmMatch = body.match(/^---\n([\s\S]*?)\n---\n?/);
  if (fmMatch) {
    const fmBlock = fmMatch[1];
    body = body.slice(fmMatch[0].length);
    for (const line of fmBlock.split('\n')) {
      const m = line.match(/^([a-zA-Z0-9_-]+)\s*:\s*(.*)$/);
      if (!m) continue;
      const key = m[1].toLowerCase();
      const val = m[2].trim().replace(/^['"]|['"]$/g, '');
      if (key === 'title' || key === 'name') title = val;
      if (key === 'category' || key === 'type') category = val || defaultCategory;
      if (key === 'tags') {
        tags = val
          .replace(/^\[|\]$/g, '')
          .split(/[,，]/)
          .map((t) => t.trim().replace(/^['"]|['"]$/g, ''))
          .filter(Boolean);
      }
    }
  }

  if (!title) {
    const h1 = body.match(/^#\s+(.+)$/m);
    if (h1) title = h1[1].trim();
  }
  if (!title) {
    title = fallbackTitle.replace(/\.md$/i, '');
  }

  const plainLines = body
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#') && !l.startsWith('---') && !l.startsWith('```'))
    .map((l) => l.replace(/^[-*>]\s+/, '').replace(/\*\*|`|__/g, ''));

  const preview = plainLines.join(' ').slice(0, 140) || '（空白文档）';
  return { title, category, tags, preview };
}

function makeDocId(source: PersonalMemorySource, filePath: string): string {
  const hash = crypto.createHash('sha1').update(`${source}:${filePath}`).digest('hex').slice(0, 12);
  return `mem-${source}-${hash}`;
}

async function ensureStarterVault(): Promise<void> {
  await fs.mkdir(VAULT_DIR, { recursive: true });
  const existing = await fs.readdir(VAULT_DIR);
  const mdFiles = existing.filter((n) => n.endsWith('.md'));
  if (mdFiles.length === 0) {
    for (const doc of STARTER_DOCS) {
      const target = path.join(VAULT_DIR, doc.filename);
      if (!fsSync.existsSync(target)) {
        await fs.writeFile(target, doc.content, 'utf-8');
      }
    }
  }
}

function expandHome(rawPath: string): string {
  const trimmed = rawPath.trim();
  if (trimmed === '~') return HOME;
  if (trimmed.startsWith('~/')) return path.join(HOME, trimmed.slice(2));
  return path.resolve(trimmed);
}

async function readDocSummary(
  filePath: string,
  source: PersonalMemorySource,
  sourceLabel: string,
  defaultCategory: string,
  pinnedSet: Set<string>,
  autoPinDefault: boolean
): Promise<PersonalMemoryDocSummary | null> {
  try {
    const stat = await fs.stat(filePath);
    if (!stat.isFile() || stat.size > 512 * 1024) return null;
    const raw = await fs.readFile(filePath, 'utf-8');
    const basename = path.basename(filePath);
    const meta = parseMarkdownMeta(raw, basename, defaultCategory);
    const id = makeDocId(source, filePath);
    const pinnedForAi =
      pinnedSet.has(id) ||
      (autoPinDefault &&
        source === 'vault' &&
        (basename === '关于我.md' || basename === '决策原则与偏好.md'));
    return {
      id,
      slug: basename.replace(/\.md$/i, ''),
      title: meta.title,
      category: meta.category,
      source,
      sourceLabel,
      path: filePath,
      editable: source === 'vault',
      pinnedForAi,
      tags: meta.tags,
      preview: meta.preview,
      charCount: raw.length,
      updatedAt: stat.mtime.toISOString(),
    };
  } catch {
    return null;
  }
}

async function collectMarkdownFiles(dirPath: string, maxDepth = 2, maxFiles = 100): Promise<string[]> {
  const results: string[] = [];
  async function walk(cur: string, depth: number) {
    if (results.length >= maxFiles) return;
    let dirents;
    try {
      dirents = await fs.readdir(cur, { withFileTypes: true });
    } catch {
      return;
    }
    for (const d of dirents) {
      if (results.length >= maxFiles) return;
      if (d.name.startsWith('.') || d.name === 'node_modules' || d.name === 'dist') continue;
      const full = path.join(cur, d.name);
      if (d.isFile() && /\.(md|markdown|txt)$/i.test(d.name)) {
        results.push(full);
      } else if (d.isDirectory() && depth < maxDepth) {
        await walk(full, depth + 1);
      }
    }
  }
  await walk(dirPath, 0);
  return results;
}

export async function scanPersonalMemories(
  settings: Pick<DashboardSettings, 'personalMemoryMounts' | 'pinnedMemoryIds'>
): Promise<PersonalMemorySnapshot> {
  await ensureStarterVault();
  const scannedAt = new Date().toISOString();
  const mounts: PersonalMemoryMount[] = settings.personalMemoryMounts ?? [];
  const autoPinDefault = settings.pinnedMemoryIds === undefined;
  const pinnedSet = new Set<string>(settings.pinnedMemoryIds ?? []);

  const docs: PersonalMemoryDocSummary[] = [];
  const seenPaths = new Set<string>();

  const pushUnique = (doc: PersonalMemoryDocSummary | null) => {
    if (!doc || seenPaths.has(doc.path)) return;
    seenPaths.add(doc.path);
    docs.push(doc);
  };

  // 1. Built-in editable vault
  const vaultFiles = (await fs.readdir(VAULT_DIR))
    .filter((n) => n.endsWith('.md') && !n.startsWith('.'))
    .sort((a, b) => a.localeCompare(b, 'zh-CN'));
  for (const fn of vaultFiles) {
    const doc = await readDocSummary(
      path.join(VAULT_DIR, fn),
      'vault',
      '止水台记忆库',
      '个人记忆',
      pinnedSet,
      autoPinDefault
    );
    pushUnique(doc);
  }

  // 2. Local AI Tool Memory & Rule Files (read-only)
  const toolFiles: Array<{ p: string; label: string; cat: string }> = [
    { p: path.join(HOME, '.gemini', 'GEMINI.md'), label: 'Antigravity 全局准则', cat: 'AI 工具记忆' },
    { p: path.join(HOME, '.claude', 'CLAUDE.md'), label: 'Claude Code 全局指令', cat: 'AI 工具记忆' },
    { p: path.join(HOME, '.codex', 'AGENTS.md'), label: 'Codex 全局准则', cat: 'AI 工具记忆' },
  ];
  for (const tf of toolFiles) {
    if (fsSync.existsSync(tf.p)) {
      pushUnique(
        await readDocSummary(tf.p, 'ai_tool', tf.label, tf.cat, pinnedSet, autoPinDefault)
      );
    }
  }

  // Claude project memory directories
  const claudeProjRoot = path.join(HOME, '.claude', 'projects');
  if (fsSync.existsSync(claudeProjRoot)) {
    try {
      const projDirs = await fs.readdir(claudeProjRoot);
      for (const pd of projDirs) {
        const memDir = path.join(claudeProjRoot, pd, 'memory');
        if (!fsSync.existsSync(memDir)) continue;
        const mFiles = (await fs.readdir(memDir)).filter((n) => n.endsWith('.md'));
        for (const mf of mFiles) {
          pushUnique(
            await readDocSummary(
              path.join(memDir, mf),
              'ai_tool',
              'Claude 长期记忆',
              'AI 工具记忆',
              pinnedSet,
              autoPinDefault
            )
          );
        }
      }
    } catch {
      // ignore permission errors
    }
  }

  // 3. User-mounted external directories / files (read-only)
  for (const mount of mounts) {
    const resolved = expandHome(mount.path);
    if (!fsSync.existsSync(resolved)) continue;
    try {
      const st = await fs.stat(resolved);
      if (st.isFile()) {
        pushUnique(
          await readDocSummary(
            resolved,
            'mounted',
            mount.label || path.basename(resolved),
            '外部挂载',
            pinnedSet,
            autoPinDefault
          )
        );
      } else if (st.isDirectory()) {
        const files = await collectMarkdownFiles(resolved, 2, 80);
        for (const f of files) {
          pushUnique(
            await readDocSummary(
              f,
              'mounted',
              mount.label || path.basename(resolved),
              '外部挂载',
              pinnedSet,
              autoPinDefault
            )
          );
        }
      }
    } catch {
      // ignore unreadable mount
    }
  }

  docs.sort((a, b) => {
    const order: Record<PersonalMemorySource, number> = { vault: 0, mounted: 1, ai_tool: 2 };
    if (a.source !== b.source) return order[a.source] - order[b.source];
    if (a.pinnedForAi !== b.pinnedForAi) return a.pinnedForAi ? -1 : 1;
    return b.updatedAt.localeCompare(a.updatedAt);
  });

  return {
    vaultDir: VAULT_DIR,
    scannedAt,
    mounts,
    totals: {
      all: docs.length,
      vault: docs.filter((d) => d.source === 'vault').length,
      aiTool: docs.filter((d) => d.source === 'ai_tool').length,
      mounted: docs.filter((d) => d.source === 'mounted').length,
      pinnedForAi: docs.filter((d) => d.pinnedForAi).length,
    },
    docs,
  };
}

export async function readPersonalMemoryDetail(
  docId: string,
  settings: Pick<DashboardSettings, 'personalMemoryMounts' | 'pinnedMemoryIds'>
): Promise<PersonalMemoryDocDetail | null> {
  const snap = await scanPersonalMemories(settings);
  const target = snap.docs.find((d) => d.id === docId);
  if (!target) return null;
  const content = await fs.readFile(target.path, 'utf-8');
  return { ...target, content };
}

export async function createVaultMemoryDoc(input: {
  title: string;
  category?: string;
  tags?: string[];
  content: string;
}): Promise<PersonalMemoryDocDetail> {
  await ensureStarterVault();
  const slug = sanitizeMemorySlug(input.title);
  const targetPath = path.join(VAULT_DIR, `${slug}.md`);
  if (fsSync.existsSync(targetPath)) {
    throw new Error(`已存在同名记忆文档「${slug}.md」`);
  }

  const suspected = detectSuspectedSecret([input.title, input.content, ...(input.tags ?? [])]);
  if (suspected) {
    throw new Error(
      `安全拦截：检测到疑似敏感凭证（${suspected}）。个人信息与记忆仅保存非敏感笔记，密钥请存于系统密码库或本地受保护接口目录。`
    );
  }

  const rawContent = input.content.trim().startsWith('---')
    ? input.content
    : `---\ntitle: ${input.title.trim()}\ncategory: ${(input.category || '个人记忆').trim()}\ntags: [${(
        input.tags ?? []
      )
        .map((t) => t.trim())
        .filter(Boolean)
        .join(', ')}]\n---\n\n${input.content.trim() || `# ${input.title.trim()}\n`}\n`;

  await fs.writeFile(targetPath, rawContent, 'utf-8');
  const detail = await readDocSummary(
    targetPath,
    'vault',
    '止水台记忆库',
    '个人记忆',
    new Set(),
    false
  );
  if (!detail) throw new Error('写入后读取文档失败');
  return { ...detail, content: rawContent };
}

export async function updateVaultMemoryDoc(
  slugRaw: string,
  content: string
): Promise<PersonalMemoryDocDetail> {
  await ensureStarterVault();
  const slug = sanitizeMemorySlug(slugRaw);
  const targetPath = path.join(VAULT_DIR, `${slug}.md`);
  if (!fsSync.existsSync(targetPath)) {
    throw new Error(`未找到内置记忆文档「${slug}.md」`);
  }

  const suspected = detectSuspectedSecret([content]);
  if (suspected) {
    throw new Error(
      `安全拦截：检测到疑似敏感凭证（${suspected}）。请移除明文密钥或密码后再保存。`
    );
  }

  const tmp = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmp, content, 'utf-8');
  await fs.rename(tmp, targetPath);

  const summary = await readDocSummary(
    targetPath,
    'vault',
    '止水台记忆库',
    '个人记忆',
    new Set(),
    false
  );
  if (!summary) throw new Error('保存后读取文档失败');
  return { ...summary, content };
}

export async function deleteVaultMemoryDoc(slugRaw: string): Promise<void> {
  const slug = sanitizeMemorySlug(slugRaw);
  const targetPath = path.join(VAULT_DIR, `${slug}.md`);
  if (!fsSync.existsSync(targetPath)) {
    throw new Error(`未找到内置记忆文档「${slug}.md」`);
  }
  await fs.unlink(targetPath);
}

export async function getPersonalMemoriesForAiContext(
  settings: Pick<DashboardSettings, 'personalMemoryMounts' | 'pinnedMemoryIds'>,
  maxPinnedChars = 2400
): Promise<{
  pinnedSnippets: Array<{ title: string; sourceLabel: string; content: string }>;
  allDocs: Array<{ id: string; title: string; sourceLabel: string; category: string; content: string }>;
}> {
  const snap = await scanPersonalMemories(settings);
  const pinnedSnippets: Array<{ title: string; sourceLabel: string; content: string }> = [];
  const allDocs: Array<{ id: string; title: string; sourceLabel: string; category: string; content: string }> = [];

  let usedChars = 0;
  for (const doc of snap.docs.slice(0, 40)) {
    try {
      const content = await fs.readFile(doc.path, 'utf-8');
      allDocs.push({
        id: doc.id,
        title: doc.title,
        sourceLabel: doc.sourceLabel,
        category: doc.category,
        content,
      });
      if (doc.pinnedForAi && usedChars < maxPinnedChars) {
        const slice = content.slice(0, Math.max(300, maxPinnedChars - usedChars));
        pinnedSnippets.push({
          title: doc.title,
          sourceLabel: doc.sourceLabel,
          content: slice,
        });
        usedChars += slice.length;
      }
    } catch {
      // ignore unreadable
    }
  }
  return { pinnedSnippets, allDocs };
}

export async function discoverLocalNoteVaults(
  homeDir = os.homedir()
): Promise<DiscoveredNoteVault[]> {
  const seen = new Set<string>();
  const vaults: DiscoveredNoteVault[] = [];

  // 1. Obsidian global config
  const obsidianCfg = path.join(homeDir, 'Library', 'Application Support', 'obsidian', 'obsidian.json');
  try {
    const raw = JSON.parse(await fs.readFile(obsidianCfg, 'utf-8')) as {
      vaults?: Record<string, { path?: string }>;
    };
    for (const [id, v] of Object.entries(raw.vaults ?? {})) {
      const p = v?.path?.trim();
      if (!p) continue;
      const norm = path.resolve(p);
      if (seen.has(norm) || !fsSync.existsSync(norm)) continue;
      seen.add(norm);
      vaults.push({
        id: `obsidian-${id}`,
        label: `Obsidian: ${path.basename(norm)}`,
        path: norm,
        source: 'obsidian',
      });
    }
  } catch {
    // Obsidian not installed or unreadable
  }

  // 2. Common Markdown folders
  const folderCandidates: Array<{ label: string; dir: string }> = [
    { label: 'Obsidian (iCloud)', dir: path.join(homeDir, 'Library', 'Mobile Documents', 'iCloud~md~obsidian', 'Documents') },
    { label: 'Notes', dir: path.join(homeDir, 'Notes') },
    { label: 'Logseq', dir: path.join(homeDir, 'Logseq') },
    { label: 'Documents', dir: path.join(homeDir, 'Documents') },
  ];

  for (const item of folderCandidates) {
    const norm = path.resolve(item.dir);
    if (seen.has(norm) || !fsSync.existsSync(norm)) continue;
    try {
      const entries = await fs.readdir(norm, { withFileTypes: true });
      const hasMdOrSub = entries.some((e) => !e.name.startsWith('.') && (e.isDirectory() || /\.md$/i.test(e.name)));
      if (!hasMdOrSub) continue;
      seen.add(norm);
      vaults.push({
        id: `folder-${path.basename(norm).toLowerCase()}`,
        label: item.label,
        path: norm,
        source: 'folder',
      });
    } catch {
      // ignore permission errors
    }
  }

  return vaults;
}
