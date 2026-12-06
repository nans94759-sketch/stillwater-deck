import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {
  ALL_ENABLED_SCAN_PERMISSIONS,
  DEFAULT_SCAN_PERMISSIONS,
  resolveScanPermissions,
  type StoreData,
} from '../shared/types.js';

export function isStandaloneDesktopMode(): boolean {
  return process.env.STILLWATER_STANDALONE === '1';
}

export function resolveProjectRoot(): string {
  const override = process.env.STILLWATER_DATA_ROOT?.trim();
  if (override) {
    return path.resolve(override);
  }
  const seeds = [
    process.argv[1] ? path.dirname(path.resolve(process.argv[1])) : '',
    process.cwd(),
  ].filter(Boolean);
  for (const seed of seeds) {
    let dir = seed;
    for (let i = 0; i < 4; i++) {
      if (fsSync.existsSync(path.join(dir, 'package.json'))) {
        return dir;
      }
      dir = path.dirname(dir);
    }
  }
  return process.cwd();
}

const PROJECT_ROOT = resolveProjectRoot();
const DATA_DIR = path.join(PROJECT_ROOT, 'data');
const STORE_PATH = path.join(DATA_DIR, 'store.json');

function loadLocalStillwaterEnvOverrides(): void {
  if (isStandaloneDesktopMode() && process.env.STILLWATER_EDITION !== 'local') return;
  const envPath = path.join(PROJECT_ROOT, '.env.local');
  if (!fsSync.existsSync(envPath)) return;
  try {
    const raw = fsSync.readFileSync(envPath, 'utf-8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      if (!key.startsWith('STILLWATER_')) continue;
      if (process.env[key] !== undefined && process.env[key] !== '') continue;
      let val = trimmed.slice(eq + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      process.env[key] = val;
    }
  } catch {
    // ignore unreadable .env.local
  }
}

loadLocalStillwaterEnvOverrides();

const HOME = os.homedir();

export function createInitialStore(): StoreData {
  const now = new Date().toISOString();

  return {
    version: 1,
    settings: {
      theme: 'light',
      deckName: '止水台',
      deckSubtitle: 'Stillwater Deck',
      motto: '人莫鉴于流水，而鉴于止水',
      defaultFileRoot: HOME,
      activeCityId: 'beijing',
      onboardingCompleted: false,
      onboardingDismissed: false,
      scanPermissions: { ...DEFAULT_SCAN_PERMISSIONS },
      savedCities: [
        {
          id: 'beijing',
          name: '北京',
          region: '中国 · 北京市',
          latitude: 39.9042,
          longitude: 116.4074,
          timezone: 'Asia/Shanghai',
        },
        {
          id: 'shanghai',
          name: '上海',
          region: '中国 · 上海市',
          latitude: 31.2304,
          longitude: 121.4737,
          timezone: 'Asia/Shanghai',
        },
        {
          id: 'guangzhou',
          name: '广州',
          region: '中国 · 广东省',
          latitude: 23.1291,
          longitude: 113.2644,
          timezone: 'Asia/Shanghai',
        },
        {
          id: 'shenzhen',
          name: '深圳',
          region: '中国 · 广东省',
          latitude: 22.5431,
          longitude: 114.0579,
          timezone: 'Asia/Shanghai',
        },
        {
          id: 'hangzhou',
          name: '杭州',
          region: '中国 · 浙江省',
          latitude: 30.2741,
          longitude: 120.1551,
          timezone: 'Asia/Shanghai',
        },
        {
          id: 'chengdu',
          name: '成都',
          region: '中国 · 四川省',
          latitude: 30.5728,
          longitude: 104.0668,
          timezone: 'Asia/Shanghai',
        },
      ],
    },
    appMeta: {},
    pinnedPaths: [
      {
        id: 'pin-desktop',
        name: '桌面',
        path: path.join(HOME, 'Desktop'),
        kind: 'folder',
        category: '系统常用',
        note: '临时草稿与截屏文件',
      },
      {
        id: 'pin-downloads',
        name: '下载目录',
        path: path.join(HOME, 'Downloads'),
        kind: 'folder',
        category: '系统常用',
        note: '日常下载与中转文件',
      },
      {
        id: 'pin-documents',
        name: '文稿',
        path: path.join(HOME, 'Documents'),
        kind: 'folder',
        category: '系统常用',
        note: '个人文档与工作资料',
      },
    ],
    skillMeta: {},
    bookmarkMeta: {},
    customBookmarks: [],
    servers: [],
    websites: [],
    accounts: [],
    socialAccounts: [],
    githubAccountMeta: {},
    workflows: [
      {
        id: 'wf-first-principles',
        kind: 'methodology',
        title: '第一性原理 + 最小闭环拆解法',
        category: '产品研发',
        summary: '先剥离表面需求，回到真实痛点，再拆出最短可验证路径。',
        triggerContext: '面对需求庞杂、方向模糊或工具堆砌焦虑时',
        steps: [
          { id: 'm1', text: '写下真正想解决的 1 个高频痛点（而不是 10 个想象中的功能）', done: false },
          { id: 'm2', text: '列出当前手工操作中最耗时的 3 个摩擦点', done: false },
          { id: 'm3', text: '设计能在今天立刻用起来的最小版本（V1）', done: false },
          { id: 'm4', text: '使用一周后根据真实使用频率增减模块', done: false },
        ],
        relatedSkills: [],
        notes: '工具面板的价值取决于“每天打开的顺手程度”，而非功能表长度。',
        favorite: true,
        updatedAt: now,
      },
      {
        id: 'wf-weekly-review',
        kind: 'workflow',
        title: '每周个人资产与进度复盘流程',
        category: '个人复盘',
        summary: '每周日 30 分钟清空收集箱、对齐项目进度并更新下周核心计划。',
        triggerContext: '每周日下午或周一上午开工前',
        steps: [
          { id: 'r1', text: '回顾本周已完成与未完成任务，关闭过期事项', done: false },
          { id: 'r2', text: '更新每个活跃项目的里程碑百分比与阻塞点', done: false },
          { id: 'r3', text: '检查近期即将到期的订阅与账号台账', done: false },
          { id: 'r4', text: '写下下周最重要的 3 件必成事项（P0/P1）', done: false },
        ],
        relatedSkills: [],
        notes: '保持每周节奏比单日冲刺更能维持长期复利。',
        favorite: false,
        updatedAt: now,
      },
    ],
    tasks: [],
    plans: [],
    projects: [],
    memos: [],
  };
}

let writeQueue: Promise<void> = Promise.resolve();

async function ensureStoreFile(): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  try {
    await fs.access(STORE_PATH);
  } catch {
    const initial = createInitialStore();
    await atomicWrite(initial);
  }
}

async function atomicWrite(data: StoreData): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tempPath = `${STORE_PATH}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tempPath, JSON.stringify(data, null, 2), 'utf-8');
  await fs.rename(tempPath, STORE_PATH);
}

export function normalizeLoadedStore(parsed: Partial<StoreData>): StoreData {
  const defaults = createInitialStore();
  // Legacy workspace compatibility: existing store.json files created before `scanPermissions`
  // keep full scanning active until the user adjusts permissions explicitly.
  const hasExplicitPermissions = parsed.settings?.scanPermissions !== undefined;
  const resolvedScanPermissions = hasExplicitPermissions
    ? resolveScanPermissions({ scanPermissions: parsed.settings?.scanPermissions })
    : { ...ALL_ENABLED_SCAN_PERMISSIONS };
  const resolvedOnboardingCompleted =
    typeof parsed.settings?.onboardingCompleted === 'boolean'
      ? parsed.settings.onboardingCompleted
      : !hasExplicitPermissions
        ? true
        : defaults.settings.onboardingCompleted;

  return {
    ...defaults,
    ...parsed,
    settings: {
      ...defaults.settings,
      ...(parsed.settings ?? {}),
      scanPermissions: resolvedScanPermissions,
      onboardingCompleted: resolvedOnboardingCompleted,
    },
    appMeta: parsed.appMeta ?? defaults.appMeta,
    pinnedPaths: parsed.pinnedPaths ?? defaults.pinnedPaths,
    skillMeta: parsed.skillMeta ?? defaults.skillMeta,
    mcpMeta: parsed.mcpMeta ?? {},
    bookmarkMeta: parsed.bookmarkMeta ?? defaults.bookmarkMeta,
    customBookmarks: parsed.customBookmarks ?? defaults.customBookmarks,
    servers: parsed.servers ?? defaults.servers,
    websites: parsed.websites ?? defaults.websites,
    accounts: parsed.accounts ?? defaults.accounts,
    socialAccounts: parsed.socialAccounts ?? defaults.socialAccounts,
    githubAccountMeta: parsed.githubAccountMeta ?? defaults.githubAccountMeta,
    workflows: parsed.workflows ?? defaults.workflows,
    memos: Array.isArray(parsed.memos) ? parsed.memos : defaults.memos,
    tasks: parsed.tasks ?? defaults.tasks,
    plans: parsed.plans ?? defaults.plans,
    projects: parsed.projects ?? defaults.projects,
  };
}

export async function readStore(): Promise<StoreData> {
  await ensureStoreFile();
  const raw = await fs.readFile(STORE_PATH, 'utf-8');
  const parsed = JSON.parse(raw) as Partial<StoreData>;
  return normalizeLoadedStore(parsed);
}

export async function mutateStore<T>(
  updater: (store: StoreData) => T | Promise<T>
): Promise<T> {
  let result!: T;
  writeQueue = writeQueue.then(async () => {
    const store = await readStore();
    result = await updater(store);
    await atomicWrite(store);
  });
  await writeQueue;
  return result;
}

export function getStoreFilePath(): string {
  return STORE_PATH;
}
