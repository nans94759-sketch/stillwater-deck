import type {
  FollowerSnapshot,
  SocialAccount,
  SocialAccountRole,
  SocialAccountStatus,
  SocialLoginApp,
  SocialRegion,
} from './types.js';
import { detectSuspectedSecret } from './secretGuard.js';

export interface SocialPlatformPreset {
  id: string;
  label: string;
  shortLabel: string;
  region: SocialRegion;
  defaultStudioUrl: string;
  badgeClass: string;
  aliases: string[];
}

export const SOCIAL_PLATFORM_PRESETS: SocialPlatformPreset[] = [
  {
    id: 'xiaohongshu',
    label: '小红书',
    shortLabel: '小红书',
    region: 'cn',
    defaultStudioUrl: 'https://creator.xiaohongshu.com/',
    badgeClass: 'bg-rose-500/12 text-rose-600 dark:text-rose-300',
    aliases: ['小红书', 'xhs', 'xiaohongshu', 'redbook', '红书'],
  },
  {
    id: 'douyin',
    label: '抖音',
    shortLabel: '抖音',
    region: 'cn',
    defaultStudioUrl: 'https://creator.douyin.com/',
    badgeClass: 'bg-slate-900/10 text-slate-800 dark:bg-slate-200/15 dark:text-slate-200',
    aliases: ['抖音', 'douyin', 'dy'],
  },
  {
    id: 'wechat_channels',
    label: '微信视频号',
    shortLabel: '视频号',
    region: 'cn',
    defaultStudioUrl: 'https://channels.weixin.qq.com/',
    badgeClass: 'bg-amber-500/14 text-amber-700 dark:text-amber-300',
    aliases: ['视频号', '微信视频号', 'channels', 'wxchannels'],
  },
  {
    id: 'wechat_mp',
    label: '微信公众号',
    shortLabel: '公众号',
    region: 'cn',
    defaultStudioUrl: 'https://mp.weixin.qq.com/',
    badgeClass: 'bg-emerald-500/14 text-emerald-700 dark:text-emerald-300',
    aliases: ['公众号', '微信公众号', '微信公众平台', 'mp', 'wechat_mp'],
  },
  {
    id: 'bilibili',
    label: 'B 站',
    shortLabel: 'B站',
    region: 'cn',
    defaultStudioUrl: 'https://member.bilibili.com/',
    badgeClass: 'bg-pink-500/12 text-pink-600 dark:text-pink-300',
    aliases: ['b站', 'bilibili', '哔哩哔哩', 'bili'],
  },
  {
    id: 'zhihu',
    label: '知乎',
    shortLabel: '知乎',
    region: 'cn',
    defaultStudioUrl: 'https://www.zhihu.com/creator',
    badgeClass: 'bg-sky-500/14 text-sky-700 dark:text-sky-300',
    aliases: ['知乎', 'zhihu'],
  },
  {
    id: 'weibo',
    label: '微博',
    shortLabel: '微博',
    region: 'cn',
    defaultStudioUrl: 'https://weibo.com/',
    badgeClass: 'bg-orange-500/14 text-orange-700 dark:text-orange-300',
    aliases: ['微博', 'weibo'],
  },
  {
    id: 'jike',
    label: '即刻',
    shortLabel: '即刻',
    region: 'cn',
    defaultStudioUrl: 'https://web.okjike.com/',
    badgeClass: 'bg-yellow-500/18 text-yellow-700 dark:text-yellow-300',
    aliases: ['即刻', 'jike', 'okjike'],
  },
  {
    id: 'youtube',
    label: 'YouTube',
    shortLabel: 'YouTube',
    region: 'global',
    defaultStudioUrl: 'https://studio.youtube.com/',
    badgeClass: 'bg-red-500/12 text-red-600 dark:text-red-300',
    aliases: ['youtube', 'yt', 'ytb', '油管'],
  },
  {
    id: 'tiktok',
    label: 'TikTok',
    shortLabel: 'TikTok',
    region: 'global',
    defaultStudioUrl: 'https://www.tiktok.com/tiktokstudio',
    badgeClass: 'bg-cyan-500/14 text-cyan-700 dark:text-cyan-300',
    aliases: ['tiktok', 'tt', '海外抖音'],
  },
  {
    id: 'x',
    label: 'X (Twitter)',
    shortLabel: 'X',
    region: 'global',
    defaultStudioUrl: 'https://x.com/home',
    badgeClass: 'bg-zinc-900/10 text-zinc-800 dark:bg-zinc-200/15 dark:text-zinc-200',
    aliases: ['x', 'twitter', 'x (twitter)', '推特'],
  },
  {
    id: 'instagram',
    label: 'Instagram',
    shortLabel: 'IG',
    region: 'global',
    defaultStudioUrl: 'https://www.instagram.com/',
    badgeClass: 'bg-fuchsia-500/12 text-fuchsia-600 dark:text-fuchsia-300',
    aliases: ['instagram', 'ins', 'ig'],
  },
  {
    id: 'facebook',
    label: 'Facebook',
    shortLabel: 'Facebook',
    region: 'global',
    defaultStudioUrl: 'https://www.facebook.com/',
    badgeClass: 'bg-blue-500/12 text-blue-600 dark:text-blue-300',
    aliases: ['facebook', 'fb', '脸书'],
  },
  {
    id: 'reddit',
    label: 'Reddit',
    shortLabel: 'Reddit',
    region: 'global',
    defaultStudioUrl: 'https://www.reddit.com/',
    badgeClass: 'bg-orange-500/14 text-orange-600 dark:text-orange-300',
    aliases: ['reddit'],
  },
  {
    id: 'linkedin',
    label: 'LinkedIn',
    shortLabel: 'LinkedIn',
    region: 'global',
    defaultStudioUrl: 'https://www.linkedin.com/',
    badgeClass: 'bg-blue-600/12 text-blue-700 dark:text-blue-300',
    aliases: ['linkedin', '领英'],
  },
];

export const DEFAULT_SOCIAL_PROJECTS = ['个人IP', '产品官号', '内容矩阵'];

export const SOCIAL_ROLE_META: Record<
  SocialAccountRole,
  { label: string; tone: 'accent' | 'neutral' | 'warning' }
> = {
  main: { label: '主号', tone: 'accent' },
  matrix: { label: '矩阵号', tone: 'neutral' },
  seed: { label: '引流/小号', tone: 'warning' },
  backup: { label: '备用号', tone: 'neutral' },
};

export const SOCIAL_STATUS_META: Record<
  SocialAccountStatus,
  { label: string; tone: 'success' | 'accent' | 'neutral' | 'warning' | 'danger' }
> = {
  active: { label: '正常运营', tone: 'success' },
  warming: { label: '养号期', tone: 'accent' },
  paused: { label: '已暂停', tone: 'neutral' },
  restricted: { label: '限流/异常', tone: 'warning' },
  banned: { label: '封禁/废弃', tone: 'danger' },
};

export const SOCIAL_LOGIN_APP_META: Record<
  SocialLoginApp,
  { label: string; canLaunchDesktop: boolean }
> = {
  default: { label: '系统默认浏览器', canLaunchDesktop: true },
  chrome: { label: 'Google Chrome', canLaunchDesktop: true },
  egolite: { label: 'Ego Lite', canLaunchDesktop: true },
  safari: { label: 'Safari', canLaunchDesktop: true },
  mobile: { label: '手机端专属', canLaunchDesktop: false },
  fingerprint: { label: '指纹浏览器', canLaunchDesktop: false },
  other: { label: '其他环境', canLaunchDesktop: false },
};

export function findPlatformPreset(raw: string): SocialPlatformPreset | undefined {
  const key = raw.trim().toLowerCase();
  if (!key) return undefined;
  return SOCIAL_PLATFORM_PRESETS.find(
    (p) => p.id === key || p.label.toLowerCase() === key || p.aliases.some((a) => a === key)
  );
}

export function maskPhoneIfPlain(phone: string): string {
  const trimmed = phone.trim();
  const cnMatch = trimmed.match(/^(\+?86[-\s]?)?(1\d{2})(\d{4})(\d{4})$/);
  if (cnMatch) {
    return `${cnMatch[1] ?? ''}${cnMatch[2]}****${cnMatch[4]}`;
  }
  return trimmed;
}

export function formatFollowerCount(count: number | null | undefined): string {
  if (count === null || count === undefined || Number.isNaN(count)) return '—';
  if (count >= 10000) {
    const val = count / 10000;
    return `${val >= 100 ? val.toFixed(0) : val.toFixed(1)}w`;
  }
  return count.toLocaleString('zh-CN');
}

export function computeFollowerDelta(history: FollowerSnapshot[] | undefined): number | null {
  if (!history || history.length < 2) return null;
  const sorted = [...history].sort((a, b) => a.date.localeCompare(b.date));
  const last = sorted[sorted.length - 1];
  const prev = sorted[sorted.length - 2];
  return last.count - prev.count;
}

export type PostingHealthState = 'ok' | 'due_soon' | 'overdue' | 'inactive';

export interface PostingHealth {
  state: PostingHealthState;
  daysSincePost: number | null;
  label: string;
}

export function computePostingHealth(
  account: Pick<SocialAccount, 'status' | 'cadenceDays' | 'lastPostedAt'>,
  todayIso?: string
): PostingHealth {
  if (account.status === 'paused' || account.status === 'banned' || account.cadenceDays <= 0) {
    return { state: 'inactive', daysSincePost: null, label: '未开启节奏提醒' };
  }

  const todayStr = todayIso || new Date().toISOString().slice(0, 10);
  if (!account.lastPostedAt) {
    return {
      state: 'overdue',
      daysSincePost: null,
      label: `尚未记录发文（周期 ${account.cadenceDays} 天）`,
    };
  }

  const todayMs = new Date(`${todayStr}T00:00:00`).getTime();
  const lastMs = new Date(`${account.lastPostedAt.slice(0, 10)}T00:00:00`).getTime();
  if (Number.isNaN(todayMs) || Number.isNaN(lastMs)) {
    return { state: 'inactive', daysSincePost: null, label: '日期格式异常' };
  }

  const diffDays = Math.max(0, Math.round((todayMs - lastMs) / 86_400_000));
  if (diffDays > account.cadenceDays) {
    return {
      state: 'overdue',
      daysSincePost: diffDays,
      label: `已断更 ${diffDays} 天（超期 ${diffDays - account.cadenceDays} 天）`,
    };
  }
  if (diffDays >= Math.max(1, account.cadenceDays - 1)) {
    return {
      state: 'due_soon',
      daysSincePost: diffDays,
      label: diffDays === 0 ? '今日已更新' : `${diffDays} 天前更新（即将到期）`,
    };
  }
  return {
    state: 'ok',
    daysSincePost: diffDays,
    label: diffDays === 0 ? '今日已更新' : `${diffDays} 天前更新`,
  };
}

export type SocialAccountDraft = Omit<SocialAccount, 'id' | 'updatedAt'>;

export interface ParsedSocialImportRow {
  rowIndex: number;
  draft: SocialAccountDraft;
  duplicateOf?: string;
  error?: string;
}

export interface BatchSocialParseResult {
  rows: ParsedSocialImportRow[];
  validCount: number;
  duplicateCount: number;
  errorCount: number;
}

function splitDelimitedLine(line: string, delimiter: '\t' | ','): string[] {
  if (delimiter === '\t') {
    return line.split('\t').map((cell) => cell.trim().replace(/^"|"$/g, ''));
  }
  const result: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  result.push(cur.trim());
  return result;
}

function normalizeRole(raw: string): SocialAccountRole {
  const s = raw.trim().toLowerCase();
  if (/主号|官号|官方|main/.test(s)) return 'main';
  if (/引流|小号|种草|seed/.test(s)) return 'seed';
  if (/备用|backup/.test(s)) return 'backup';
  return 'matrix';
}

function normalizeStatus(raw: string): SocialAccountStatus {
  const s = raw.trim().toLowerCase();
  if (/养号|warm/.test(s)) return 'warming';
  if (/暂停|静置|停更|pause/.test(s)) return 'paused';
  if (/限流|异常|风控|违规|restrict/.test(s)) return 'restricted';
  if (/封禁|封号|废弃|注销|ban/.test(s)) return 'banned';
  return 'active';
}

function normalizeLoginApp(raw: string): { loginApp: SocialLoginApp; extraProfile: string } {
  const s = raw.trim();
  const lower = s.toLowerCase();
  if (!s) return { loginApp: 'default', extraProfile: '' };
  if (/chrome/.test(lower)) {
    const rest = s.replace(/google\s*chrome|chrome/i, '').replace(/^[\s·\-:/]+/, '').trim();
    return { loginApp: 'chrome', extraProfile: rest };
  }
  if (/ego/.test(lower)) {
    const rest = s.replace(/ego\s*lite|ego/i, '').replace(/^[\s·\-:/]+/, '').trim();
    return { loginApp: 'egolite', extraProfile: rest };
  }
  if (/safari/.test(lower)) {
    return { loginApp: 'safari', extraProfile: '' };
  }
  if (/手机|iphone|android|安卓|副机|主力机|mobile/.test(lower)) {
    return { loginApp: 'mobile', extraProfile: s };
  }
  if (/指纹|adspower|bitbrowser|hubstudio|morelogin|fingerprint/.test(lower)) {
    return { loginApp: 'fingerprint', extraProfile: s };
  }
  return { loginApp: 'other', extraProfile: s };
}

function parseFollowersNumber(raw: string): number | null {
  const cleaned = raw.trim().toLowerCase().replace(/,/g, '');
  if (!cleaned) return null;
  const wMatch = cleaned.match(/^(\d+(?:\.\d+)?)\s*(?:w|万)$/);
  if (wMatch) return Math.round(Number(wMatch[1]) * 10000);
  const kMatch = cleaned.match(/^(\d+(?:\.\d+)?)\s*k$/);
  if (kMatch) return Math.round(Number(kMatch[1]) * 1000);
  const num = Number(cleaned);
  return Number.isFinite(num) && num >= 0 ? Math.round(num) : null;
}

const HEADER_ALIASES: Record<string, string[]> = {
  platform: ['平台', '社媒平台', '渠道', 'platform'],
  project: ['项目', '归属项目', '品牌', '业务', '分组', 'project', 'brand'],
  nickname: ['昵称', '账号名称', '账号名', '名称', 'nickname', 'name'],
  handle: ['账号id', 'handle', 'id', '小红书号', '抖音号', '微信号', '用户名'],
  role: ['角色', '层级', '类型', 'role'],
  status: ['状态', '账号状态', 'status'],
  loginEnv: ['登录环境', '浏览器', '设备', '登录设备', 'login', 'browser', 'env'],
  loginProfile: ['profile', '配置', '设备名', '浏览器配置'],
  bindPhone: ['绑定手机', '手机号', '手机', 'phone'],
  bindEmail: ['绑定邮箱', '邮箱', 'email'],
  realNameHolder: ['实名', '实名主体', '归属人', '负责人', 'holder'],
  followers: ['粉丝', '粉丝数', 'followers'],
  cadenceDays: ['周期', '更新周期', '发帖周期', 'cadence'],
  lastPostedAt: ['最近发文', '最近更新', '最后发文', 'lastpostedat'],
  studioUrl: ['后台', '创作后台', '后台链接', 'studiourl'],
  profileUrl: ['主页', '主页链接', '链接', 'url', 'profileurl'],
  note: ['备注', '说明', '人设', 'note'],
};

function matchHeaderField(headerCell: string): string | null {
  const norm = headerCell.trim().toLowerCase().replace(/[\s_*()（）]/g, '');
  for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
    if (aliases.some((a) => a.toLowerCase().replace(/[\s_*()（）]/g, '') === norm)) {
      return field;
    }
  }
  return null;
}

export function parseBatchSocialText(
  rawText: string,
  existingAccounts: Array<Pick<SocialAccount, 'platform' | 'handle' | 'nickname'>> = []
): BatchSocialParseResult {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    return { rows: [], validCount: 0, duplicateCount: 0, errorCount: 0 };
  }

  const delimiter: '\t' | ',' = lines[0].includes('\t') ? '\t' : ',';
  const firstCols = splitDelimitedLine(lines[0], delimiter);
  const mappedHeaders = firstCols.map(matchHeaderField);
  const hasHeader = mappedHeaders.filter(Boolean).length >= 2;

  const colOrder = hasHeader
    ? mappedHeaders
    : [
        'platform',
        'project',
        'nickname',
        'handle',
        'role',
        'status',
        'loginEnv',
        'bindPhone',
        'bindEmail',
        'followers',
        'note',
      ];

  const dataLines = hasHeader ? lines.slice(1) : lines;
  const existingKeys = new Set<string>();
  for (const acc of existingAccounts) {
    if (acc.handle.trim()) {
      existingKeys.add(`${acc.platform.toLowerCase()}::handle::${acc.handle.trim().toLowerCase()}`);
    }
    if (acc.nickname.trim()) {
      existingKeys.add(`${acc.platform.toLowerCase()}::nick::${acc.nickname.trim().toLowerCase()}`);
    }
  }

  const today = new Date().toISOString().slice(0, 10);
  const rows: ParsedSocialImportRow[] = [];

  dataLines.forEach((line, idx) => {
    const cells = splitDelimitedLine(line, delimiter);
    const record: Record<string, string> = {};
    colOrder.forEach((field, colIdx) => {
      if (field && cells[colIdx] !== undefined) {
        record[field] = cells[colIdx];
      }
    });

    const rawPlatform = (record.platform || '').trim();
    const preset = findPlatformPreset(rawPlatform);
    const platform = preset ? preset.id : rawPlatform.toLowerCase().replace(/\s+/g, '_') || 'other';
    const platformLabel = preset ? preset.label : rawPlatform || '其他平台';
    const nickname = (record.nickname || '').trim();
    const handle = (record.handle || '').trim();
    const project = (record.project || '').trim() || '未分组';
    const loginParsed = normalizeLoginApp(record.loginEnv || '');
    const loginProfile = (record.loginProfile || loginParsed.extraProfile || '').trim();
    const followers = parseFollowersNumber(record.followers || '');
    const cadenceRaw = Number(record.cadenceDays);
    const cadenceDays = Number.isFinite(cadenceRaw) && cadenceRaw >= 0 ? Math.round(cadenceRaw) : 7;
    const bindPhone = maskPhoneIfPlain(record.bindPhone || '');

    const draft: SocialAccountDraft = {
      platform,
      platformLabel,
      region: preset?.region ?? 'cn',
      project,
      role: normalizeRole(record.role || ''),
      nickname,
      handle,
      profileUrl: (record.profileUrl || '').trim(),
      studioUrl: (record.studioUrl || '').trim() || preset?.defaultStudioUrl || '',
      status: normalizeStatus(record.status || ''),
      loginApp: loginParsed.loginApp,
      loginProfile,
      bindPhone,
      bindEmail: (record.bindEmail || '').trim(),
      realNameHolder: (record.realNameHolder || '').trim(),
      vaultApp: 'passwords',
      vaultHint: nickname ? `${platformLabel} ${nickname}` : '',
      cadenceDays,
      lastPostedAt: /^\d{4}-\d{2}-\d{2}$/.test((record.lastPostedAt || '').trim())
        ? (record.lastPostedAt || '').trim()
        : '',
      followers,
      followerHistory: followers !== null ? [{ date: today, count: followers }] : [],
      tags: [],
      note: (record.note || '').trim(),
      pinned: false,
    };

    let error: string | undefined;
    if (!rawPlatform || !nickname) {
      error = '缺少必填列：平台或账号昵称';
    } else {
      const suspected = detectSuspectedSecret([
        draft.nickname,
        draft.handle,
        draft.bindPhone,
        draft.bindEmail,
        draft.loginProfile,
        draft.vaultHint,
        draft.note,
      ]);
      if (suspected) {
        error = `安全拦截：检测到疑似敏感凭证（${suspected}）`;
      }
    }

    let duplicateOf: string | undefined;
    if (!error) {
      const handleKey = handle ? `${platform.toLowerCase()}::handle::${handle.toLowerCase()}` : '';
      const nickKey = `${platform.toLowerCase()}::nick::${nickname.toLowerCase()}`;
      if (handleKey && existingKeys.has(handleKey)) {
        duplicateOf = `已存在同平台同 ID（${handle}）`;
      } else if (existingKeys.has(nickKey)) {
        duplicateOf = `已存在同平台同昵称（${nickname}）`;
      } else {
        if (handleKey) existingKeys.add(handleKey);
        existingKeys.add(nickKey);
      }
    }

    rows.push({
      rowIndex: idx + 1,
      draft,
      duplicateOf,
      error,
    });
  });

  return {
    rows,
    validCount: rows.filter((r) => !r.error && !r.duplicateOf).length,
    duplicateCount: rows.filter((r) => !r.error && Boolean(r.duplicateOf)).length,
    errorCount: rows.filter((r) => Boolean(r.error)).length,
  };
}
