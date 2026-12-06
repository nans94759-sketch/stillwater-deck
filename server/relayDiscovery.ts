import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolveProjectRoot } from './store.js';
import { parseEnvFile } from './websites.js';
import { DEFAULT_API_VAULT_ROOT } from './apiVault.js';
import type { RelayKeySummary, RelayProtocol, RelayProviderConfig } from '../shared/types.js';

const HOME = os.homedir();
const PROJECT_ROOT = resolveProjectRoot();
const DATA_DIR = path.join(PROJECT_ROOT, 'data');
const ENV_LOCAL_PATH = path.join(PROJECT_ROOT, '.env.local');
const PROVIDERS_CONFIG_PATH = path.join(DATA_DIR, 'relay-providers.json');
const SECRETS_STORE_PATH = path.join(DATA_DIR, 'relay-secrets.json');

interface KnownRelayProfile {
  hosts: string[];
  canonicalHost: string;
  name: string;
  protocol: RelayProtocol;
  baseUrl: string;
  consoleUrl: string;
  docsUrl?: string;
  balanceGuide?: string;
  preferredSkillPattern?: RegExp;
  discoverFromBookmark?: boolean;
  defaultRmbPerUsd: number;
}

const KNOWN_RELAY_PROFILES: KnownRelayProfile[] = [
  {
    hosts: ['api.deepseek.com'],
    canonicalHost: 'api.deepseek.com',
    name: 'DeepSeek 官方',
    protocol: 'deepseek',
    baseUrl: 'https://api.deepseek.com',
    consoleUrl: 'https://platform.deepseek.com/',
    docsUrl: 'https://api-docs.deepseek.com/zh-cn/quick_start/pricing',
    balanceGuide: 'API Key 直查 GET /user/balance，官方人民币直充',
    preferredSkillPattern: /\.env\.local|deepseek/i,
    defaultRmbPerUsd: 7.25,
  },
  {
    hosts: ['openrouter.ai'],
    canonicalHost: 'openrouter.ai',
    name: 'OpenRouter',
    protocol: 'openrouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    consoleUrl: 'https://openrouter.ai/settings/credits',
    docsUrl: 'https://openrouter.ai/docs/api/reference/overview',
    balanceGuide: '无 Key 也可自动拉取 300+ 模型公开实时价；在「配置」填入 sk-or-v1 Key 后可直查 Credits 余额',
    defaultRmbPerUsd: 7.25,
  },
  {
    hosts: ['api.lk888.ai', 'api.lk666.ai', 'akc.kk0606.com'],
    canonicalHost: 'api.lk888.ai',
    name: '智核 AI 中转站 (LK888)',
    protocol: 'zhihe',
    baseUrl: 'https://api.lk888.ai',
    consoleUrl: 'https://akc.kk0606.com/api',
    docsUrl: 'https://api.lk888.ai/v1/skills',
    balanceGuide: '原生 Key 直查 /v1/skills/balance 与 /v1/skills/usage（1 算力 = ¥1），支持多 Key 独立用量追踪',
    preferredSkillPattern: /zhihe/i,
    defaultRmbPerUsd: 1,
  },
  {
    hosts: ['api.chancexj.com', 'sub.chancexj.com'],
    canonicalHost: 'api.chancexj.com',
    name: 'Starlink 中转站 (ChanceXJ)',
    protocol: 'starlink',
    baseUrl: 'https://api.chancexj.com',
    consoleUrl: 'https://sub.chancexj.com/dashboard',
    docsUrl: 'https://api.chancexj.com/video-docs/guides/quickstart',
    balanceGuide: '模型与分组单价由公开 GET /api/v1/channels/public 自动拉取；余额需在官网控制台（sub.chancexj.com）查看',
    preferredSkillPattern: /starlink/i,
    defaultRmbPerUsd: 7.25,
  },
  {
    hosts: ['byy.jj.link'],
    canonicalHost: 'byy.jj.link',
    name: 'BYY MiniMax H3 视频站',
    protocol: 'byy',
    baseUrl: 'https://byy.jj.link',
    consoleUrl: 'https://byy.jj.link/',
    docsUrl: 'https://byy.jj.link/developers',
    balanceGuide: '原生只读 Key 直查 GET /api/open/v1/wallet 与 /models（1 积分 = ¥0.01，0 限额防误扣）',
    discoverFromBookmark: true,
    defaultRmbPerUsd: 1,
  },
  {
    hosts: ['h3.zhongbiao.cloud'],
    canonicalHost: 'h3.zhongbiao.cloud',
    name: '聚好帧 H3 视频站',
    protocol: 'juhaozhen',
    baseUrl: 'https://h3.zhongbiao.cloud',
    consoleUrl: 'https://h3.zhongbiao.cloud/pricing',
    docsUrl: 'https://h3.zhongbiao.cloud/developers',
    balanceGuide: '公开 GET /api/videos/capabilities 实时同步各分辨率/时段/活动折扣价（1 积分 = ¥0.02）；查余额需登录控制台',
    discoverFromBookmark: true,
    defaultRmbPerUsd: 1,
  },
  {
    hosts: ['rb.coolhs.com'],
    canonicalHost: 'rb.coolhs.com',
    name: '瞬映工作台 (MiniMax H3)',
    protocol: 'generic_openai',
    baseUrl: 'https://rb.coolhs.com',
    consoleUrl: 'https://rb.coolhs.com/studio',
    docsUrl: 'https://rb.coolhs.com/docs',
    balanceGuide: '卡密制（牧野小铺 10/100/300 次卡均合 ¥0.20/条，失败退次）；在「配置」填入 RB-XXXX 卡密可连 /api/v1/presets',
    discoverFromBookmark: true,
    defaultRmbPerUsd: 1,
  },
  {
    hosts: ['aigc-token.com'],
    canonicalHost: 'aigc-token.com',
    name: 'AZAPI 令牌中转',
    protocol: 'newapi',
    baseUrl: 'https://aigc-token.com',
    consoleUrl: 'https://aigc-token.com/console',
    docsUrl: 'https://docs.azapi.com.cn',
    balanceGuide: '来自书签 · 实付 ¥1=$1，已自动拉取 384 款公开实时价（含 MiniMax-H3）；查余额需填系统访问令牌',
    discoverFromBookmark: true,
    defaultRmbPerUsd: 1,
  },
  {
    hosts: ['newapi.pockgo.com'],
    canonicalHost: 'newapi.pockgo.com',
    name: '糖果姐姐 API',
    protocol: 'newapi',
    baseUrl: 'https://newapi.pockgo.com',
    consoleUrl: 'https://newapi.pockgo.com/console',
    docsUrl: 'https://docs.newapi.pro/zh/docs/api/ai-model/videos/createvideogeneration',
    balanceGuide: '来自书签 · 实付 ¥1=$1，已自动拉取 185 款公开实时价（含 Grok Video 1.5 / MiniMax M3）；查余额需填系统访问令牌',
    discoverFromBookmark: true,
    defaultRmbPerUsd: 1,
  },
  {
    hosts: ['x-llm.net'],
    canonicalHost: 'x-llm.net',
    name: 'X-LLM 专线',
    protocol: 'newapi',
    baseUrl: 'https://x-llm.net',
    consoleUrl: 'https://x-llm.net/dashboard/overview',
    balanceGuide: '来自书签 · 实付 ¥1=$1，已自动拉取 104 款公开实时价（含 Seedance 2.5 / MiniMax M3）；查余额需填系统访问令牌',
    discoverFromBookmark: true,
    defaultRmbPerUsd: 1,
  },
  {
    hosts: ['aihubcc.cc'],
    canonicalHost: 'aihubcc.cc',
    name: 'AIHUB CC 中转站',
    protocol: 'newapi',
    baseUrl: 'https://aihubcc.cc',
    consoleUrl: 'https://aihubcc.cc/',
    docsUrl: 'https://docs.aihubcc.cc/#account-api',
    balanceGuide: '实付 ¥1=$1；已直查令牌用量与 103 款实时价，查账户总余额需在控制台生成系统访问令牌（PAT）',
    defaultRmbPerUsd: 1,
  },
  {
    hosts: ['img.zikl.dev', 'img.mzfe.de'],
    canonicalHost: 'img.zikl.dev',
    name: 'ZIKL 申图网',
    protocol: 'newapi',
    baseUrl: 'https://img.zikl.dev',
    consoleUrl: 'https://img.zikl.dev/pricing',
    docsUrl: 'https://usedoc.zikl.dev/',
    balanceGuide: '按站点实际启用分组倍率折算（汇率 ¥7.3/$1）；查余额需在控制台生成系统访问令牌（Access Token）',
    preferredSkillPattern: /zikl/i,
    defaultRmbPerUsd: 7.3,
  },
  {
    hosts: ['chenlinbc.cn'],
    canonicalHost: 'chenlinbc.cn',
    name: '超级厉害生图站',
    protocol: 'newapi',
    baseUrl: 'https://chenlinbc.cn',
    consoleUrl: 'https://chenlinbc.cn/pricing',
    docsUrl: 'https://docs.newapi.pro',
    balanceGuide: '实付 ¥1=$1；已直查令牌用量与 25 款实时价，查账户余额需填系统访问令牌（Access Token）',
    preferredSkillPattern: /chaojilihai|超级厉害/i,
    defaultRmbPerUsd: 1,
  },
  {
    hosts: ['xuedingmao.top', 'xuedingmao.com'],
    canonicalHost: 'xuedingmao.top',
    name: '薛定猫中转站 (国内站)',
    protocol: 'newapi',
    baseUrl: 'https://xuedingmao.top',
    consoleUrl: 'https://xuedingmao.com/',
    docsUrl: 'https://apifox.com/apidoc/shared-0cc9d8a3-2430-47aa-bf45-98c5e07f58cf',
    balanceGuide: '实付 ¥0.8=$1；官方公告：国内模型留本站，海外 GPT/Claude/Gemini 已迁至云智 AI 新站（yunzhicode.com）',
    preferredSkillPattern: /image-2|xuedingmao|薛定猫/i,
    defaultRmbPerUsd: 0.8,
  },
  {
    hosts: ['yunzhicode.com'],
    canonicalHost: 'yunzhicode.com',
    name: '云智 AI (薛定猫海外新站)',
    protocol: 'newapi',
    baseUrl: 'https://yunzhicode.com',
    consoleUrl: 'https://yunzhicode.com/pricing',
    docsUrl: 'https://s.apifox.cn/17d5fbb9-ff2f-4ab3-83b6-4dc7fecdaa2a',
    balanceGuide: '薛定猫海外模型迁移新站（实付 ¥1=$1），已自动拉取公开实时价；查余额需在控制台配置新站 Key / Access Token',
    defaultRmbPerUsd: 1,
  },
  {
    hosts: ['api.stepfun.com'],
    canonicalHost: 'api.stepfun.com',
    name: '阶跃星辰 StepFun',
    protocol: 'generic_openai',
    baseUrl: 'https://api.stepfun.com',
    consoleUrl: 'https://platform.stepfun.com/',
    docsUrl: 'https://platform.stepfun.com/docs/zh/guides/pricing/details',
    balanceGuide: '官方未提供 API 查余额，请前往 platform.stepfun.com 查看；已内置官方最新人民币按量定价表',
    preferredSkillPattern: /stepfun|step/i,
    defaultRmbPerUsd: 1,
  },
  {
    hosts: ['api.xiaomimimo.com'],
    canonicalHost: 'api.xiaomimimo.com',
    name: '小米 MiMo',
    protocol: 'generic_openai',
    baseUrl: 'https://api.xiaomimimo.com',
    consoleUrl: 'https://platform.xiaomimimo.com/',
    docsUrl: 'https://mimo.mi.com/docs/zh-CN/price/pay-as-you-go',
    balanceGuide: '官方未开放 API 查余额，请前往控制台查看；已内置 V2.6 官方定价（V2.5 对话模型已于 2026-10-21 下线）',
    defaultRmbPerUsd: 1,
  },
  {
    hosts: ['apihub.agnes-ai.com', 'api.agnes-ai.cn'],
    canonicalHost: 'apihub.agnes-ai.com',
    name: 'Agnes AI 视频站',
    protocol: 'generic_openai',
    baseUrl: 'https://apihub.agnes-ai.com',
    consoleUrl: 'https://platform.agnes-ai.com/',
    balanceGuide: '自研登录门户，暂未开放公开价格与 Key 查余额 API，请登录 platform.agnes-ai.com 查看',
    defaultRmbPerUsd: 7.25,
  },
  {
    hosts: ['translate.02070904.xyz'],
    canonicalHost: 'translate.02070904.xyz',
    name: 'Gemini 翻译中转',
    protocol: 'generic_openai',
    baseUrl: 'https://translate.02070904.xyz',
    consoleUrl: 'https://translate.02070904.xyz/',
    balanceGuide: '纯 API 反代网关，仅支持 /v1/models 与对话调用，无公开控制台、价目表或余额接口',
    defaultRmbPerUsd: 7.25,
  },
  {
    hosts: ['vibe-subsapi.net', 'api.vibe-subsapi.net', 'api1.vibe-subsapi.net', 'www.vibe-subsapi.com'],
    canonicalHost: 'vibe-subsapi.net',
    name: 'Vibe-Subs 中转站',
    protocol: 'sub2api',
    baseUrl: 'https://vibe-subsapi.net',
    consoleUrl: 'https://vibe-subsapi.net/home#marketplace',
    docsUrl: 'https://www.vibe-subsapi.com/docs',
    balanceGuide: 'Sub2API 网关（实付 ¥1 = $1）；Key 直查 GET /v1/usage 余额与用量，公开同步 /api/v1/channels/public-pricing 多分组实时价',
    defaultRmbPerUsd: 1,
  },
  {
    hosts: ['api.elevenlabs.io', 'api.us.elevenlabs.io'],
    canonicalHost: 'api.elevenlabs.io',
    name: 'ElevenLabs 语音',
    protocol: 'elevenlabs',
    baseUrl: 'https://api.elevenlabs.io',
    consoleUrl: 'https://elevenlabs.io/app/subscription',
    docsUrl: 'https://elevenlabs.io/docs/api-reference/user/get-subscription',
    balanceGuide: 'Skill 使用的网页短时 Token 无法直查官方订阅配额；如需自动查字符余额，请在「配置」填入官方 sk_... API Key',
    defaultRmbPerUsd: 7.25,
  },
  {
    hosts: ['api.302.ai'],
    canonicalHost: 'api.302.ai',
    name: '302.AI 中转站',
    protocol: 'newapi',
    baseUrl: 'https://api.302.ai',
    consoleUrl: 'https://302.ai/',
    docsUrl: 'https://doc.302.ai/',
    defaultRmbPerUsd: 7.25,
  },
];

export interface RelayExtraSecretKey {
  id: string;
  label: string;
  apiKey: string;
}

export interface RelaySecretRecord {
  apiKey?: string;
  accessToken?: string;
  userId?: string;
  extraKeys?: RelayExtraSecretKey[];
  primaryKeyId?: string;
  hiddenKeyIds?: string[];
}

export interface RelayRuntimeKey {
  id: string;
  label: string;
  source: 'discovered' | 'manual';
  apiKey: string;
  fingerprint: string;
  isPrimary: boolean;
}

interface RelayProvidersDisk {
  overrides: Record<string, Partial<RelayProviderConfig>>;
  manual: RelayProviderConfig[];
  hiddenIds: string[];
}

interface DiscoveredKeyEntry {
  apiKey: string;
  sources: Set<string>;
  priorityScore: number;
}

interface DiscoveredRelayInternal {
  profile: KnownRelayProfile;
  config: RelayProviderConfig;
  discoveredKeys: Map<string, DiscoveredKeyEntry>;
}

export function maskApiKey(rawKey?: string): string {
  const k = (rawKey || '').trim();
  if (!k) return '未配置';
  if (k.length <= 10) return '****';
  const sepIdx = k.search(/[-_]/);
  const prefix = sepIdx > 0 && sepIdx <= 6 ? k.slice(0, sepIdx + 1) : k.slice(0, 3);
  return `${prefix}****${k.slice(-4)}`;
}

export function makeDeterministicKeyId(rawKey: string): string {
  return `key-${crypto.createHash('sha256').update(rawKey.trim()).digest('hex').slice(0, 10)}`;
}

function makeProviderId(canonicalHost: string): string {
  const slug = canonicalHost.replace(/[^a-z0-9]+/gi, '-').toLowerCase().replace(/^-|-$/g, '');
  return `relay-${slug}`;
}

function matchKnownProfile(host: string): KnownRelayProfile | undefined {
  const h = host.toLowerCase().replace(/^www\./, '');
  return KNOWN_RELAY_PROFILES.find((p) => p.hosts.some((kh) => kh === h));
}

export function extractCandidateKeysFromText(
  text: string,
  protocol: RelayProtocol,
  canonicalHost?: string,
  allowStandaloneVaultToken = false
): string[] {
  const out = new Set<string>();

  if (protocol === 'elevenlabs') {
    for (const m of text.matchAll(/\bsk_[a-f0-9]{24,}\b/gi)) {
      out.add(m[0]);
    }
    return Array.from(out);
  }

  if (protocol === 'openrouter') {
    for (const m of text.matchAll(/\bsk-or-v1-[A-Za-z0-9]{20,}\b/g)) {
      out.add(m[0]);
    }
    return Array.from(out);
  }

  if (protocol === 'byy') {
    for (const m of text.matchAll(/\bsc_live_[A-Za-z0-9_-]{16,}\b/g)) {
      out.add(m[0]);
    }
    return Array.from(out);
  }

  if (canonicalHost === 'api.stepfun.com') {
    for (const m of text.matchAll(
      /(?:DEFAULT_API_KEY|STEP_API_KEY|STEPFUN_API_KEY)\s*=\s*["']?([A-Za-z0-9_-]{24,128})["']?/g
    )) {
      const candidate = m[1];
      if (!/^(?:your|demo|test|placeholder|xxx)/i.test(candidate)) {
        out.add(candidate);
      }
    }
    if (allowStandaloneVaultToken) {
      for (const rawLine of text.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (/^[A-Za-z0-9_-]{32,128}$/.test(line) && /[a-zA-Z]/.test(line) && /\d/.test(line)) {
          out.add(line);
        }
      }
    }
  }

  const matches = text.match(/\bsk-[A-Za-z0-9_-]{18,}\b/g) ?? [];
  for (const candidate of matches) {
    if (/^sk-(?:x+|your|demo|test|placeholder|1234|abcd)/i.test(candidate)) continue;
    out.add(candidate);
  }
  return Array.from(out);
}

async function readProvidersDisk(): Promise<RelayProvidersDisk> {
  try {
    const raw = await fs.readFile(PROVIDERS_CONFIG_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<RelayProvidersDisk>;
    return {
      overrides: parsed.overrides ?? {},
      manual: Array.isArray(parsed.manual) ? parsed.manual : [],
      hiddenIds: Array.isArray(parsed.hiddenIds) ? parsed.hiddenIds : [],
    };
  } catch {
    return { overrides: {}, manual: [], hiddenIds: [] };
  }
}

async function writeProvidersDisk(data: RelayProvidersDisk): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmp = `${PROVIDERS_CONFIG_PATH}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(data, null, 2), 'utf-8');
  await fs.rename(tmp, PROVIDERS_CONFIG_PATH);
}

async function readSecretsDisk(): Promise<Record<string, RelaySecretRecord>> {
  try {
    const raw = await fs.readFile(SECRETS_STORE_PATH, 'utf-8');
    return JSON.parse(raw) as Record<string, RelaySecretRecord>;
  } catch {
    return {};
  }
}

async function writeSecretsDisk(data: Record<string, RelaySecretRecord>): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmp = `${SECRETS_STORE_PATH}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(data, null, 2), { encoding: 'utf-8', mode: 0o600 });
  await fs.chmod(tmp, 0o600).catch(() => undefined);
  await fs.rename(tmp, SECRETS_STORE_PATH);
}

function scoreKeyPriority(profile: KnownRelayProfile, sourceLabel: string): number {
  let score = 10;
  if (sourceLabel.startsWith('.env.local')) score += 50;
  if (profile.preferredSkillPattern && profile.preferredSkillPattern.test(sourceLabel)) {
    score += 30;
  }
  if (sourceLabel.startsWith('接口目录:')) score += 15;
  return score;
}

export interface RelayDiscoveryOptions {
  allowAutoDiscovery?: boolean;
  allowBookmarkDiscovery?: boolean;
  allowApiVaultDiscovery?: boolean;
}

/**
 * Discovers relay providers & ALL unique API keys per provider from local .env.local,
 * Skills folders, and API vault folder. Keeps raw keys strictly in-memory / 0600 disk.
 */
async function discoverLocalRelaysInternal(
  options: RelayDiscoveryOptions = {}
): Promise<Map<string, DiscoveredRelayInternal>> {
  const byId = new Map<string, DiscoveredRelayInternal>();
  if (options.allowAutoDiscovery === false) {
    return byId;
  }
  const allowBookmarks = options.allowBookmarkDiscovery !== false;
  const allowVault = options.allowApiVaultDiscovery !== false;
  const sourceLabels = new Map<string, Set<string>>();

  const upsert = (
    profile: KnownRelayProfile,
    source: RelayProviderConfig['source'],
    sourceLabel: string,
    foundKeys: string[]
  ) => {
    const id = makeProviderId(profile.canonicalHost);
    const set = sourceLabels.get(id) ?? new Set<string>();
    set.add(sourceLabel);
    sourceLabels.set(id, set);

    const existing = byId.get(id);
    const keyMap = existing?.discoveredKeys ?? new Map<string, DiscoveredKeyEntry>();
    const pScore = scoreKeyPriority(profile, sourceLabel);

    for (const rawKey of foundKeys) {
      const clean = rawKey.trim();
      if (!clean) continue;
      const kId = makeDeterministicKeyId(clean);
      const prev = keyMap.get(kId);
      if (prev) {
        prev.sources.add(sourceLabel);
        prev.priorityScore = Math.max(prev.priorityScore, pScore);
      } else {
        keyMap.set(kId, {
          apiKey: clean,
          sources: new Set([sourceLabel]),
          priorityScore: pScore,
        });
      }
    }

    byId.set(id, {
      profile,
      config: {
        id,
        name: profile.name,
        protocol: profile.protocol,
        baseUrl: profile.baseUrl,
        consoleUrl: profile.consoleUrl,
        docsUrl: profile.docsUrl,
        balanceGuide: profile.balanceGuide,
        source: existing ? existing.config.source : source,
        sourceDetail: Array.from(set).join(' · '),
        keyConfigured: keyMap.size > 0,
        keyFingerprint: '未配置',
        hasAccessToken: false,
        rmbPerUsdQuota: profile.defaultRmbPerUsd,
        lowBalanceThresholdRmb: 10,
        note: '',
        enabled: true,
      },
      discoveredKeys: keyMap,
    });
  };

  // 1. Check project .env.local for DEEPSEEK_API_KEY
  try {
    const envRaw = await fs.readFile(ENV_LOCAL_PATH, 'utf-8');
    const envParsed = parseEnvFile(envRaw);
    if (envParsed.DEEPSEEK_API_KEY) {
      const ds = matchKnownProfile('api.deepseek.com')!;
      upsert(ds, 'discovered_env', '.env.local (DeepSeek)', [envParsed.DEEPSEEK_API_KEY]);
    }
  } catch {
    // ignore missing .env.local
  }

  // 2. Scan Skills directories
  const skillRoots = [
    path.join(HOME, '.gemini', 'config', 'skills'),
    path.join(HOME, '.claude', 'skills'),
    path.join(HOME, '.codex', 'skills'),
    path.join(HOME, '.agents', 'skills'),
  ];
  const urlRe = /https?:\/\/([a-zA-Z0-9._-]+)/g;

  for (const root of skillRoots) {
    if (!fsSync.existsSync(root)) continue;
    let dirs: string[] = [];
    try {
      dirs = await fs.readdir(root);
    } catch {
      continue;
    }
    for (const dirName of dirs) {
      if (dirName.startsWith('.')) continue;
      const skillDir = path.join(root, dirName);
      const skillMd = path.join(skillDir, 'SKILL.md');
      if (!fsSync.existsSync(skillMd)) continue;

      let combined = '';
      try {
        combined += await fs.readFile(skillMd, 'utf-8');
      } catch {
        continue;
      }

      const scriptsDir = path.join(skillDir, 'scripts');
      try {
        if (fsSync.existsSync(scriptsDir) && (await fs.stat(scriptsDir)).isDirectory()) {
          const files = (await fs.readdir(scriptsDir)).slice(0, 8);
          for (const f of files) {
            if (!/\.(py|js|ts|mjs|sh|json|env)$/i.test(f)) continue;
            const fp = path.join(scriptsDir, f);
            const st = await fs.stat(fp).catch(() => null);
            if (st?.isFile() && st.size < 64 * 1024) {
              combined += '\n' + (await fs.readFile(fp, 'utf-8'));
            }
          }
        }
      } catch {
        // ignore
      }

      const hosts = new Set<string>();
      let m: RegExpExecArray | null;
      urlRe.lastIndex = 0;
      while ((m = urlRe.exec(combined)) !== null) {
        hosts.add(m[1].toLowerCase());
      }

      const matchedProfiles = new Map<string, KnownRelayProfile>();
      for (const h of hosts) {
        const profile = matchKnownProfile(h);
        if (profile) matchedProfiles.set(profile.canonicalHost, profile);
      }

      const multiHostSkill = matchedProfiles.size > 1;
      for (const profile of matchedProfiles.values()) {
        let searchScope = combined;
        if (multiHostSkill) {
          // Only extract keys near mentions of this host so multi-provider skills don't cross-assign keys
          const slices: string[] = [];
          for (const hostName of profile.hosts) {
            let fromIdx = 0;
            while (true) {
              const pos = combined.toLowerCase().indexOf(hostName.toLowerCase(), fromIdx);
              if (pos === -1) break;
              slices.push(combined.slice(Math.max(0, pos - 400), Math.min(combined.length, pos + 600)));
              fromIdx = pos + hostName.length;
            }
          }
          searchScope = slices.join('\n');
        }
        const foundKeys = extractCandidateKeysFromText(
          searchScope,
          profile.protocol,
          profile.canonicalHost
        );
        upsert(profile, 'discovered_skill', `Skill: ${dirName}`, foundKeys);
      }
    }
  }

  // 3. Scan known local API vault directories
  if (allowVault && fsSync.existsSync(DEFAULT_API_VAULT_ROOT)) {
    const vaultHints: Array<{ folderMatch: RegExp; host: string }> = [
      { folderMatch: /openrouter/i, host: 'openrouter.ai' },
      { folderMatch: /deepseek/i, host: 'api.deepseek.com' },
      { folderMatch: /step生图/i, host: 'api.stepfun.com' },
      { folderMatch: /zikl/i, host: 'img.zikl.dev' },
      { folderMatch: /薛定猫/i, host: 'xuedingmao.top' },
    ];
    try {
      const entries = await fs.readdir(DEFAULT_API_VAULT_ROOT, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const matched = vaultHints.find((vh) => vh.folderMatch.test(entry.name));
        if (!matched) continue;
        const profile = matchKnownProfile(matched.host);
        if (!profile) continue;

        const foundKeys: string[] = [];
        const dirFull = path.join(DEFAULT_API_VAULT_ROOT, entry.name);
        try {
          const files = await fs.readdir(dirFull);
          for (const fn of files) {
            if (!/(\.env|\.txt|\.md)$/i.test(fn) || /backup|recovery/i.test(fn)) continue;
            const fp = path.join(dirFull, fn);
            const st = await fs.stat(fp).catch(() => null);
            if (!st?.isFile() || st.size > 32 * 1024) continue;
            const content = await fs.readFile(fp, 'utf-8');
            const candidates = extractCandidateKeysFromText(
              content,
              profile.protocol,
              profile.canonicalHost,
              true
            );
            foundKeys.push(...candidates);
          }
        } catch {
          // ignore unreadable vault files
        }
        upsert(profile, 'discovered_vault', `接口目录: ${entry.name}`, foundKeys);
      }
    } catch {
      // ignore
    }
  }

  // 4. Companion station: when 薛定猫 (xuedingmao.top) is discovered, also include its migrated overseas site
  if (byId.has(makeProviderId('xuedingmao.top'))) {
    const yz = matchKnownProfile('yunzhicode.com');
    if (yz && !byId.has(makeProviderId('yunzhicode.com'))) {
      upsert(yz, 'discovered_skill', '薛定猫公告迁移新站 (海外模型)', []);
    }
  }

  // 5. Scan Ego Lite bookmarks for known video/API stations with public pricing or native APIs (URLs only)
  const egoBookmarksPath = path.join(
    HOME,
    'Library',
    'Application Support',
    'Citro Labs',
    'ego lite',
    'Default',
    'Bookmarks'
  );
  if (allowBookmarks && fsSync.existsSync(egoBookmarksPath)) {
    try {
      const bmRaw = await fs.readFile(egoBookmarksPath, 'utf-8');
      const bmJson = JSON.parse(bmRaw) as { roots?: Record<string, unknown> };
      const walkBookmarks = (node: unknown) => {
        if (!node || typeof node !== 'object') return;
        const rec = node as { type?: string; url?: string; name?: string; children?: unknown[] };
        if (rec.type === 'url' && typeof rec.url === 'string') {
          try {
            const h = new URL(rec.url).hostname.toLowerCase();
            const profile = matchKnownProfile(h);
            if (profile?.discoverFromBookmark) {
              const label = `书签: ${(rec.name || profile.name).trim().slice(0, 24)}`;
              upsert(profile, 'discovered_bookmark', label, []);
            }
          } catch {
            // ignore invalid url
          }
        }
        if (Array.isArray(rec.children)) {
          for (const ch of rec.children) walkBookmarks(ch);
        }
      };
      for (const root of Object.values(bmJson.roots ?? {})) {
        walkBookmarks(root);
      }
    } catch {
      // ignore unreadable bookmarks
    }
  }

  return byId;
}

function buildRuntimeKeys(
  discovered: Map<string, DiscoveredKeyEntry>,
  sec: RelaySecretRecord
): RelayRuntimeKey[] {
  const hiddenSet = new Set(sec.hiddenKeyIds ?? []);
  const byKeyId = new Map<
    string,
    { id: string; label: string; source: 'discovered' | 'manual'; apiKey: string; score: number }
  >();

  for (const [kId, entry] of discovered.entries()) {
    if (hiddenSet.has(kId)) continue;
    byKeyId.set(kId, {
      id: kId,
      label: Array.from(entry.sources).slice(0, 2).join(' · '),
      source: 'discovered',
      apiKey: entry.apiKey,
      score: entry.priorityScore,
    });
  }

  // Legacy single manual override key (from config modal "覆盖 API Key")
  if (sec.apiKey?.trim()) {
    const clean = sec.apiKey.trim();
    const kId = makeDeterministicKeyId(clean);
    byKeyId.set(kId, {
      id: kId,
      label: byKeyId.get(kId)?.label || '手动配置主 Key',
      source: 'manual',
      apiKey: clean,
      score: 120,
    });
  }

  // Explicitly added multi-keys
  for (const extra of sec.extraKeys ?? []) {
    const clean = extra.apiKey?.trim();
    if (!clean) continue;
    const kId = extra.id || makeDeterministicKeyId(clean);
    const dedupId = makeDeterministicKeyId(clean);
    const existing = byKeyId.get(dedupId);
    byKeyId.set(dedupId, {
      id: existing ? existing.id : kId,
      label: extra.label?.trim() || existing?.label || '手动添加 Key',
      source: 'manual',
      apiKey: clean,
      score: Math.max(existing?.score ?? 0, 80),
    });
  }

  const list = Array.from(byKeyId.values());
  if (list.length === 0) return [];

  // Determine primary key: explicit user selection > highest score
  let primaryId =
    sec.primaryKeyId && list.some((k) => k.id === sec.primaryKeyId) ? sec.primaryKeyId : '';
  if (!primaryId) {
    list.sort((a, b) => b.score - a.score || a.label.localeCompare(b.label, 'zh-CN'));
    primaryId = list[0].id;
  } else {
    list.sort((a, b) => {
      if (a.id === primaryId) return -1;
      if (b.id === primaryId) return 1;
      return b.score - a.score || a.label.localeCompare(b.label, 'zh-CN');
    });
  }

  return list.map((k) => ({
    id: k.id,
    label: k.label,
    source: k.source,
    apiKey: k.apiKey,
    fingerprint: maskApiKey(k.apiKey),
    isPrimary: k.id === primaryId,
  }));
}

export async function listRelayProvidersWithSecrets(
  options?: RelayDiscoveryOptions
): Promise<
  Array<{ config: RelayProviderConfig; secret: RelaySecretRecord; runtimeKeys: RelayRuntimeKey[] }>
> {
  const [discoveredMap, disk, secretsDisk] = await Promise.all([
    discoverLocalRelaysInternal(options),
    readProvidersDisk(),
    readSecretsDisk(),
  ]);

  const hiddenSet = new Set(disk.hiddenIds);
  const results: Array<{
    config: RelayProviderConfig;
    secret: RelaySecretRecord;
    runtimeKeys: RelayRuntimeKey[];
  }> = [];

  for (const [id, item] of discoveredMap.entries()) {
    if (hiddenSet.has(id)) continue;
    const override = disk.overrides[id] ?? {};
    const secOverride = secretsDisk[id] ?? {};
    const runtimeKeys = buildRuntimeKeys(item.discoveredKeys, secOverride);
    const primaryKey = runtimeKeys.find((k) => k.isPrimary) ?? runtimeKeys[0];
    const effectiveKey = primaryKey?.apiKey || '';
    const effectiveAccess = secOverride.accessToken?.trim() || '';
    const effectiveUserId = secOverride.userId?.trim() || override.userId || '';

    const keySummaries: RelayKeySummary[] = runtimeKeys.map((k) => ({
      id: k.id,
      label: k.label,
      source: k.source,
      fingerprint: k.fingerprint,
      isPrimary: k.isPrimary,
    }));

    results.push({
      config: {
        ...item.config,
        ...override,
        id,
        keyConfigured: runtimeKeys.length > 0,
        keyFingerprint: maskApiKey(effectiveKey),
        keys: keySummaries,
        hasAccessToken: Boolean(effectiveAccess),
        userId: effectiveUserId || undefined,
      },
      secret: {
        ...secOverride,
        apiKey: effectiveKey || undefined,
        accessToken: effectiveAccess || undefined,
        userId: effectiveUserId || undefined,
      },
      runtimeKeys,
    });
  }

  for (const manualCfg of disk.manual) {
    if (hiddenSet.has(manualCfg.id)) continue;
    const sec = secretsDisk[manualCfg.id] ?? {};
    const runtimeKeys = buildRuntimeKeys(new Map(), sec);
    const primaryKey = runtimeKeys.find((k) => k.isPrimary) ?? runtimeKeys[0];
    const effectiveKey = primaryKey?.apiKey || '';
    const effectiveAccess = sec.accessToken?.trim() || '';
    const keySummaries: RelayKeySummary[] = runtimeKeys.map((k) => ({
      id: k.id,
      label: k.label,
      source: k.source,
      fingerprint: k.fingerprint,
      isPrimary: k.isPrimary,
    }));

    results.push({
      config: {
        ...manualCfg,
        keyConfigured: runtimeKeys.length > 0,
        keyFingerprint: maskApiKey(effectiveKey),
        keys: keySummaries,
        hasAccessToken: Boolean(effectiveAccess),
        userId: sec.userId?.trim() || manualCfg.userId || undefined,
      },
      secret: {
        ...sec,
        apiKey: effectiveKey || undefined,
        accessToken: effectiveAccess || undefined,
        userId: sec.userId?.trim() || manualCfg.userId || undefined,
      },
      runtimeKeys,
    });
  }

  // Put official/major relays with live balance or rich pricing first, then alphabetically
  const priorityOrder = [
    'relay-api-lk888-ai',
    'relay-api-deepseek-com',
    'relay-vibe-subsapi-net',
    'relay-openrouter-ai',
    'relay-img-zikl-dev',
    'relay-byy-jj-link',
    'relay-h3-zhongbiao-cloud',
    'relay-xuedingmao-top',
    'relay-aihubcc-cc',
    'relay-chenlinbc-cn',
    'relay-api-chancexj-com',
    'relay-rb-coolhs-com',
    'relay-aigc-token-com',
    'relay-newapi-pockgo-com',
    'relay-x-llm-net',
    'relay-yunzhicode-com',
  ];
  results.sort((a, b) => {
    const pa = priorityOrder.indexOf(a.config.id);
    const pb = priorityOrder.indexOf(b.config.id);
    if (pa !== -1 || pb !== -1) {
      return (pa === -1 ? 999 : pa) - (pb === -1 ? 999 : pb);
    }
    return a.config.name.localeCompare(b.config.name, 'zh-CN');
  });

  return results;
}

export async function createManualRelayProvider(input: {
  name: string;
  protocol: RelayProtocol;
  baseUrl: string;
  consoleUrl?: string;
  rmbPerUsdQuota?: number;
  lowBalanceThresholdRmb?: number;
  note?: string;
  apiKey?: string;
  accessToken?: string;
  userId?: string;
  manualModels?: RelayProviderConfig['manualModels'];
}): Promise<RelayProviderConfig> {
  const disk = await readProvidersDisk();
  const secrets = await readSecretsDisk();

  const cleanBase = input.baseUrl.trim().replace(/\/+$/, '');
  const id = `relay-custom-${crypto.randomBytes(4).toString('hex')}`;
  const cfg: RelayProviderConfig = {
    id,
    name: input.name.trim(),
    protocol: input.protocol,
    baseUrl: cleanBase,
    consoleUrl: (input.consoleUrl || cleanBase).trim(),
    source: 'manual',
    sourceDetail: '手动添加',
    keyConfigured: Boolean(input.apiKey?.trim()),
    keyFingerprint: maskApiKey(input.apiKey),
    hasAccessToken: Boolean(input.accessToken?.trim()),
    userId: input.userId?.trim() || undefined,
    rmbPerUsdQuota: Number(input.rmbPerUsdQuota) > 0 ? Number(input.rmbPerUsdQuota) : 7.25,
    lowBalanceThresholdRmb:
      Number(input.lowBalanceThresholdRmb) >= 0 ? Number(input.lowBalanceThresholdRmb) : 10,
    manualModels: input.manualModels ?? [],
    note: input.note?.trim() || '',
    enabled: true,
  };

  disk.manual.unshift(cfg);
  await writeProvidersDisk(disk);

  if (input.apiKey?.trim() || input.accessToken?.trim() || input.userId?.trim()) {
    secrets[id] = {
      ...(input.apiKey?.trim() ? { apiKey: input.apiKey.trim() } : {}),
      ...(input.accessToken?.trim() ? { accessToken: input.accessToken.trim() } : {}),
      ...(input.userId?.trim() ? { userId: input.userId.trim() } : {}),
    };
    await writeSecretsDisk(secrets);
  }

  return cfg;
}

export async function updateRelayProvider(
  id: string,
  patch: Partial<RelayProviderConfig> & {
    apiKey?: string;
    accessToken?: string;
    clearAccessToken?: boolean;
  }
): Promise<RelayProviderConfig | null> {
  const [disk, secrets] = await Promise.all([readProvidersDisk(), readSecretsDisk()]);

  const safeMetaPatch: Partial<RelayProviderConfig> = {};
  if (typeof patch.name === 'string' && patch.name.trim()) safeMetaPatch.name = patch.name.trim();
  if (patch.protocol) safeMetaPatch.protocol = patch.protocol;
  if (typeof patch.baseUrl === 'string' && patch.baseUrl.trim()) {
    safeMetaPatch.baseUrl = patch.baseUrl.trim().replace(/\/+$/, '');
  }
  if (typeof patch.consoleUrl === 'string') safeMetaPatch.consoleUrl = patch.consoleUrl.trim();
  if (typeof patch.rmbPerUsdQuota === 'number' && patch.rmbPerUsdQuota > 0) {
    safeMetaPatch.rmbPerUsdQuota = patch.rmbPerUsdQuota;
  }
  if (typeof patch.lowBalanceThresholdRmb === 'number' && patch.lowBalanceThresholdRmb >= 0) {
    safeMetaPatch.lowBalanceThresholdRmb = patch.lowBalanceThresholdRmb;
  }
  if (typeof patch.note === 'string') safeMetaPatch.note = patch.note.trim();
  if (typeof patch.enabled === 'boolean') safeMetaPatch.enabled = patch.enabled;
  if (typeof patch.userId === 'string') safeMetaPatch.userId = patch.userId.trim() || undefined;
  if (Array.isArray(patch.manualModels)) safeMetaPatch.manualModels = patch.manualModels;

  const manualIdx = disk.manual.findIndex((m) => m.id === id);
  if (manualIdx >= 0) {
    disk.manual[manualIdx] = { ...disk.manual[manualIdx], ...safeMetaPatch, id };
  } else {
    disk.overrides[id] = { ...(disk.overrides[id] ?? {}), ...safeMetaPatch };
  }
  await writeProvidersDisk(disk);

  // Update local-only 0600 secrets file if credentials supplied
  const prevSec = secrets[id] ?? {};
  let secChanged = false;
  if (typeof patch.apiKey === 'string' && patch.apiKey.trim()) {
    const clean = patch.apiKey.trim();
    prevSec.apiKey = clean;
    prevSec.primaryKeyId = makeDeterministicKeyId(clean);
    secChanged = true;
  }
  if (patch.clearAccessToken) {
    delete prevSec.accessToken;
    secChanged = true;
  } else if (typeof patch.accessToken === 'string' && patch.accessToken.trim()) {
    prevSec.accessToken = patch.accessToken.trim();
    secChanged = true;
  }
  if (typeof patch.userId === 'string') {
    if (patch.userId.trim()) prevSec.userId = patch.userId.trim();
    else delete prevSec.userId;
    secChanged = true;
  }
  if (secChanged) {
    secrets[id] = prevSec;
    await writeSecretsDisk(secrets);
  }

  const all = await listRelayProvidersWithSecrets();
  return all.find((x) => x.config.id === id)?.config ?? null;
}

export async function addRelayKey(
  providerId: string,
  input: { label: string; apiKey: string; makePrimary?: boolean }
): Promise<RelayProviderConfig | null> {
  const cleanKey = input.apiKey.trim();
  if (!cleanKey) {
    throw new Error('API Key 不能为空');
  }
  const secrets = await readSecretsDisk();
  const prev = secrets[providerId] ?? {};
  const keyId = makeDeterministicKeyId(cleanKey);

  // Unhide if previously hidden
  const hiddenKeyIds = (prev.hiddenKeyIds ?? []).filter((h) => h !== keyId);
  const extraKeys = (prev.extraKeys ?? []).filter((k) => makeDeterministicKeyId(k.apiKey) !== keyId);
  extraKeys.push({
    id: keyId,
    label: input.label.trim() || `Key (${maskApiKey(cleanKey)})`,
    apiKey: cleanKey,
  });

  secrets[providerId] = {
    ...prev,
    extraKeys,
    hiddenKeyIds,
    ...(input.makePrimary ? { primaryKeyId: keyId } : {}),
  };
  await writeSecretsDisk(secrets);

  const all = await listRelayProvidersWithSecrets();
  return all.find((x) => x.config.id === providerId)?.config ?? null;
}

export async function setPrimaryRelayKey(
  providerId: string,
  keyId: string
): Promise<RelayProviderConfig | null> {
  const secrets = await readSecretsDisk();
  const prev = secrets[providerId] ?? {};
  secrets[providerId] = {
    ...prev,
    primaryKeyId: keyId.trim(),
  };
  await writeSecretsDisk(secrets);

  const all = await listRelayProvidersWithSecrets();
  return all.find((x) => x.config.id === providerId)?.config ?? null;
}

export async function removeRelayKey(
  providerId: string,
  keyId: string
): Promise<RelayProviderConfig | null> {
  const secrets = await readSecretsDisk();
  const prev = secrets[providerId] ?? {};
  const extraKeys = (prev.extraKeys ?? []).filter(
    (k) => k.id !== keyId && makeDeterministicKeyId(k.apiKey) !== keyId
  );
  const nextLegacyApiKey =
    prev.apiKey && makeDeterministicKeyId(prev.apiKey) === keyId ? undefined : prev.apiKey;
  const hiddenKeyIds = Array.from(new Set([...(prev.hiddenKeyIds ?? []), keyId]));
  const nextPrimary = prev.primaryKeyId === keyId ? undefined : prev.primaryKeyId;

  secrets[providerId] = {
    ...prev,
    apiKey: nextLegacyApiKey,
    extraKeys,
    hiddenKeyIds,
    primaryKeyId: nextPrimary,
  };
  await writeSecretsDisk(secrets);

  const all = await listRelayProvidersWithSecrets();
  return all.find((x) => x.config.id === providerId)?.config ?? null;
}

export async function deleteOrHideRelayProvider(id: string): Promise<void> {
  const [disk, secrets] = await Promise.all([readProvidersDisk(), readSecretsDisk()]);
  const beforeLen = disk.manual.length;
  disk.manual = disk.manual.filter((m) => m.id !== id);
  if (disk.manual.length === beforeLen && !disk.hiddenIds.includes(id)) {
    disk.hiddenIds.push(id);
  }
  delete disk.overrides[id];
  await writeProvidersDisk(disk);

  if (secrets[id]) {
    delete secrets[id];
    await writeSecretsDisk(secrets);
  }
}
