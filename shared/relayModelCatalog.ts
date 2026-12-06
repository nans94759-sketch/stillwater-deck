import type {
  RelayModelGroupPrice,
  RelayModelPrice,
  RelayPricingType,
  RelayProtocol,
  RelayProviderWithSnapshot,
} from './types.js';

export type ModelPriceMode = 'rmb' | 'raw';
export type TokenPriceUnit = '1m' | '1k';

export type RelayCatalogGroupChip = RelayModelGroupPrice;

export interface ModelIdentity {
  /** 归一化后的真实标准模型 ID（用于跨站同款比价与搜索归类） */
  canonicalModelId: string;
  /** 面向展示的真实模型名称（通常等于 canonicalModelId） */
  realModelName: string;
  /** 识别到的真实原厂供应商 */
  vendor: string;
  /** 是否属于中转站擦边/缩写/代号/路由包装命名 */
  isAliased: boolean;
  /** 别名识别说明（如：代号还原、按次前缀、通道后缀） */
  aliasNote?: string;
}

export interface RelayCatalogItem {
  key: string;
  modelId: string;
  canonicalModelId: string;
  realModelName: string;
  isAliased: boolean;
  aliasNote?: string;
  variant?: string;
  providerId: string;
  providerName: string;
  providerProtocol: RelayProtocol;
  providerBaseUrl: string;
  providerConsoleUrl: string;
  providerBalanceDisplay: string;
  providerBalanceRmb: number | null;
  providerReachable: boolean;
  providerLatencyMs: number;
  providerRate: number;
  vendor: string;
  tags: string[];
  endpoints: string[];
  description?: string;
  groupName?: string;
  groups: RelayCatalogGroupChip[];
  activeGroup?: RelayCatalogGroupChip;
  hasMultiGroupPricing: boolean;
  groupRatioRange?: [number, number];
  pricingType: RelayPricingType;
  hasPrice: boolean;
  isFree: boolean;
  price: RelayModelPrice;
  sortCostRmb: number;
  isCheapestAcrossRelays: boolean;
  peerRelayCount: number;
}

export const CANONICAL_CAPABILITY_TAGS = [
  '对话',
  '图像',
  '视频',
  '音频',
  '推理',
  '向量/检索',
] as const;

export const VENDOR_BADGE_META: Record<string, { short: string; bg: string; text: string }> = {
  OpenAI: { short: 'OA', bg: 'bg-emerald-500/12', text: 'text-emerald-700 dark:text-emerald-300' },
  Anthropic: { short: 'AN', bg: 'bg-amber-500/15', text: 'text-amber-700 dark:text-amber-300' },
  Google: { short: 'GG', bg: 'bg-blue-500/12', text: 'text-blue-700 dark:text-blue-300' },
  DeepSeek: { short: 'DS', bg: 'bg-indigo-500/12', text: 'text-indigo-700 dark:text-indigo-300' },
  MiniMax: { short: 'MM', bg: 'bg-rose-500/12', text: 'text-rose-700 dark:text-rose-300' },
  字节跳动: { short: '豆', bg: 'bg-sky-500/12', text: 'text-sky-700 dark:text-sky-300' },
  阿里巴巴: { short: '千', bg: 'bg-violet-500/12', text: 'text-violet-700 dark:text-violet-300' },
  智谱: { short: '智', bg: 'bg-cyan-500/12', text: 'text-cyan-700 dark:text-cyan-300' },
  xAI: { short: 'xA', bg: 'bg-zinc-500/15', text: 'text-zinc-800 dark:text-zinc-200' },
  Moonshot: { short: 'KM', bg: 'bg-slate-500/15', text: 'text-slate-700 dark:text-slate-300' },
  阶跃星辰: { short: '跃', bg: 'bg-teal-500/12', text: 'text-teal-700 dark:text-teal-300' },
  '小米 MiMo': { short: '米', bg: 'bg-orange-500/15', text: 'text-orange-700 dark:text-orange-300' },
  Meta: { short: 'MT', bg: 'bg-blue-600/12', text: 'text-blue-700 dark:text-blue-300' },
  Mistral: { short: 'MS', bg: 'bg-amber-600/12', text: 'text-amber-700 dark:text-amber-300' },
  腾讯: { short: '腾', bg: 'bg-blue-500/15', text: 'text-blue-700 dark:text-blue-300' },
  'Agnes AI': { short: 'AG', bg: 'bg-fuchsia-500/12', text: 'text-fuchsia-700 dark:text-fuchsia-300' },
  ElevenLabs: { short: '11', bg: 'bg-neutral-500/15', text: 'text-neutral-700 dark:text-neutral-300' },
  '可灵 / 快手': { short: '灵', bg: 'bg-lime-500/15', text: 'text-lime-700 dark:text-lime-300' },
  'Vidu / 生数': { short: 'VD', bg: 'bg-purple-500/12', text: 'text-purple-700 dark:text-purple-300' },
  PixVerse: { short: 'PV', bg: 'bg-pink-500/12', text: 'text-pink-700 dark:text-pink-300' },
  Midjourney: { short: 'MJ', bg: 'bg-slate-600/15', text: 'text-slate-700 dark:text-slate-300' },
  Suno: { short: 'SN', bg: 'bg-pink-500/12', text: 'text-pink-700 dark:text-pink-300' },
  NVIDIA: { short: 'NV', bg: 'bg-lime-600/15', text: 'text-lime-700 dark:text-lime-300' },
  Amazon: { short: 'AZ', bg: 'bg-amber-500/15', text: 'text-amber-700 dark:text-amber-300' },
  Cohere: { short: 'CO', bg: 'bg-emerald-600/12', text: 'text-emerald-700 dark:text-emerald-300' },
  Perplexity: { short: 'PX', bg: 'bg-cyan-600/12', text: 'text-cyan-700 dark:text-cyan-300' },
  '蚂蚁 / 灵光': { short: '灵', bg: 'bg-sky-600/12', text: 'text-sky-700 dark:text-sky-300' },
  百度: { short: '百', bg: 'bg-blue-600/12', text: 'text-blue-700 dark:text-blue-300' },
  Microsoft: { short: 'MS', bg: 'bg-sky-500/12', text: 'text-sky-700 dark:text-sky-300' },
  OpenRouter: { short: 'OR', bg: 'bg-indigo-500/12', text: 'text-indigo-700 dark:text-indigo-300' },
  其他: { short: 'AI', bg: 'bg-zinc-500/12', text: 'text-zinc-600 dark:text-zinc-400' },
};

const STATION_PALETTE = [
  'bg-blue-500/10 text-blue-700 border-blue-500/25 dark:text-blue-300',
  'bg-emerald-500/10 text-emerald-700 border-emerald-500/25 dark:text-emerald-300',
  'bg-violet-500/10 text-violet-700 border-violet-500/25 dark:text-violet-300',
  'bg-amber-500/10 text-amber-700 border-amber-500/25 dark:text-amber-300',
  'bg-rose-500/10 text-rose-700 border-rose-500/25 dark:text-rose-300',
  'bg-cyan-500/10 text-cyan-700 border-cyan-500/25 dark:text-cyan-300',
  'bg-indigo-500/10 text-indigo-700 border-indigo-500/25 dark:text-indigo-300',
  'bg-teal-500/10 text-teal-700 border-teal-500/25 dark:text-teal-300',
  'bg-fuchsia-500/10 text-fuchsia-700 border-fuchsia-500/25 dark:text-fuchsia-300',
  'bg-orange-500/10 text-orange-700 border-orange-500/25 dark:text-orange-300',
];

export function getStationBadgeClass(providerId: string): string {
  let hash = 0;
  for (let i = 0; i < providerId.length; i += 1) {
    hash = (hash * 31 + providerId.charCodeAt(i)) >>> 0;
  }
  return STATION_PALETTE[hash % STATION_PALETTE.length];
}

function mapRawVendorName(raw: string): string | null {
  const s = raw.trim().toLowerCase().replace(/^~+/, '');
  if (!s) return null;
  if (s === 'openai' || s.includes('openai')) return 'OpenAI';
  if (s === 'anthropic' || s.includes('anthropic') || s.includes('claude')) return 'Anthropic';
  if (s === 'google' || s.includes('google') || s.includes('gemini') || s.includes('vertex')) return 'Google';
  if (s.includes('deepseek')) return 'DeepSeek';
  if (s.includes('minimax') || s.includes('hailuo')) return 'MiniMax';
  if (s.includes('bytedance') || s.includes('doubao') || s.includes('volc') || s.includes('字节')) return '字节跳动';
  if (s.includes('alibaba') || s.includes('qwen') || s.includes('aliyun') || s.includes('阿里') || s.includes('dashscope')) return '阿里巴巴';
  if (s.includes('zhipu') || s.includes('z-ai') || s.includes('thudm') || s.includes('智谱') || s.includes('bigmodel')) return '智谱';
  if (s === 'xai' || s === 'x-ai' || s.includes('grok')) return 'xAI';
  if (s.includes('moonshot') || s.includes('kimi')) return 'Moonshot';
  if (s.includes('stepfun') || s.includes('阶跃')) return '阶跃星辰';
  if (s.includes('xiaomi') || s.includes('mimo')) return '小米 MiMo';
  if (s.includes('meta-llama') || s === 'meta') return 'Meta';
  if (s.includes('mistral')) return 'Mistral';
  if (s === 'tencent' || s.includes('tencent') || s.includes('hunyuan') || s.includes('腾讯')) return '腾讯';
  if (s.includes('agnes')) return 'Agnes AI';
  if (s.includes('eleven')) return 'ElevenLabs';
  if (s.includes('kling') || s.includes('kuaishou') || s.includes('kwai')) return '可灵 / 快手';
  if (s.includes('vidu') || s.includes('shengshu')) return 'Vidu / 生数';
  if (s.includes('pixverse')) return 'PixVerse';
  if (s.includes('midjourney')) return 'Midjourney';
  if (s.includes('suno')) return 'Suno';
  if (s === 'nvidia' || s.includes('nvidia')) return 'NVIDIA';
  if (s === 'amazon' || s.includes('amazon')) return 'Amazon';
  if (s === 'cohere' || s.includes('cohere')) return 'Cohere';
  if (s === 'perplexity' || s.includes('perplexity')) return 'Perplexity';
  if (s === 'inclusionai' || s.includes('inclusionai')) return '蚂蚁 / 灵光';
  if (s === 'baidu' || s.includes('baidu')) return '百度';
  if (s === 'microsoft' || s.includes('microsoft')) return 'Microsoft';
  if (s === 'openrouter') return 'OpenRouter';
  return null;
}

function inferVendorFromProviderBaseUrl(baseUrl?: string): string | null {
  if (!baseUrl) return null;
  const u = baseUrl.toLowerCase();
  if (u.includes('stepfun.com')) return '阶跃星辰';
  if (u.includes('deepseek.com')) return 'DeepSeek';
  if (u.includes('xiaomimimo.com')) return '小米 MiMo';
  if (u.includes('agnes-ai.com')) return 'Agnes AI';
  if (u.includes('elevenlabs.io')) return 'ElevenLabs';
  return null;
}

function normalizeVersionDots(ver: string): string {
  // Normalize hyphenated minor versions like "4-6" -> "4.6", "5-5" -> "5.5", "4-20" -> "4.20"
  // while leaving date stamps like "-20250929" intact.
  return ver.replace(/^(\d+)-(\d{1,2})(?=$|[-_])/, '$1.$2');
}

function stripRelayChannelSuffixes(id: string): { clean: string; notes: string[] } {
  let clean = id;
  const notes: string[] = [];

  // Strip trailing Chinese bracketed channel markers e.g. "-【无加速】", "[竞技场前瞻版自测]"
  const bracketMatch = clean.match(/[-_]?([【\[][^】\]]+[】\]])$/);
  if (bracketMatch) {
    const label = bracketMatch[1].replace(/^[【\[]|[】\]]$/g, '').trim();
    if (label) notes.push(label);
    clean = clean.slice(0, -bracketMatch[0].length);
  }

  // Strip relay billing/channel suffixes iteratively (keep resolution/quality suffixes like -2k/-4k/-thinking)
  const suffixRules: Array<[RegExp, (m: RegExpMatchArray) => string]> = [
    [/-token$/i, () => 'Token计费'],
    [/-guan$/i, () => '官转'],
    [/-count$/i, () => '按次'],
    [/-anci$/i, () => '按次'],
    [/-anmiao$/i, () => '按秒'],
    [/-guanfang(?:-anmiao)?$/i, () => '官方通道'],
    [/-([A-I])$/, (m) => `线路 ${m[1]}`],
    [/-w$/i, () => '通道 w'],
  ];

  let changed = true;
  while (changed) {
    changed = false;
    for (const [re, labelFn] of suffixRules) {
      const m = clean.match(re);
      if (m && clean.length > m[0].length + 2) {
        notes.push(labelFn(m));
        clean = clean.slice(0, -m[0].length);
        changed = true;
        break;
      }
    }
  }

  return { clean, notes };
}

/**
 * 识别中转站模型的真实身份：
 * - 解析擦边/缩写/避审代号（如 tt-image-2.5 → gpt-image-2.5、img-2-5f → gpt-image-2.5-flare、
 *   op-5-5 → claude-opus-5.5、fb-5-2 → claude-fable-5.2、gk-4.7 → grok-4.7、vo3.1 → veo-3.1 等）
 * - 同时保留原厂归一化 ID 以便跨站同款比价，并区分“真实别名/擦边映射”与普通官方/OpenRouter 命名
 */
export function resolveModelIdentity(
  modelId: string,
  rawVendor?: string,
  providerBaseUrl?: string
): ModelIdentity {
  const original = modelId.trim();
  const notes: string[] = [];
  let isAliased = false;

  // 1. Handle routing prefixes like "[P]gemini-4-argon" or "~openai/gpt-sol-latest"
  let working = original;
  const bracketPrefix = working.match(/^\[([^\]]+)\]\s*(.+)$/);
  if (bracketPrefix) {
    const tag = bracketPrefix[1].trim();
    working = bracketPrefix[2].trim();
    isAliased = true;
    notes.push(tag.toUpperCase() === 'P' ? '按次路由 [P]' : `前缀 [${tag}]`);
  }
  const hadTildePrefix = working.startsWith('~');
  if (hadTildePrefix) {
    working = working.replace(/^~+/, '');
  }

  // 2. Split OpenRouter-style "vendor/model" namespace
  const slashIdx = working.indexOf('/');
  const nsPrefix = slashIdx > 0 ? working.slice(0, slashIdx) : '';
  const nsVendor = nsPrefix ? mapRawVendorName(nsPrefix) : null;
  let bareRaw = slashIdx > 0 ? working.slice(slashIdx + 1) : working;

  // Strip :free / :batch suffix for canonical comparison only (not considered obfuscation)
  const colonIdx = bareRaw.indexOf(':');
  const bareNoTier = colonIdx > 0 ? bareRaw.slice(0, colonIdx) : bareRaw;
  const bareLower = bareNoTier.toLowerCase();

  // Strip pure relay channel suffixes (e.g. -token, -guan, -count, -A, -【无加速】)
  const { clean: strippedCased, notes: suffixNotes } = stripRelayChannelSuffixes(bareNoTier);
  const stripped = strippedCased.toLowerCase();
  if (suffixNotes.length > 0) {
    notes.push(...suffixNotes);
  }

  let canonical = stripped;
  let vendor: string | null = null;

  // --- OBFUSCATED / EUPHEMISTIC ALIAS RULES ---

  // A. OpenAI: tt-image-* / tt-4o / tt-5.* / tt-6* (智核 LK888 等中转站擦边命名)
  if (/^tt-image(?:-|$)/.test(stripped)) {
    canonical = stripped.replace(/^tt-image/, 'gpt-image');
    vendor = 'OpenAI';
    isAliased = true;
    notes.unshift('擦边代号 tt-image → gpt-image');
  } else if (/^tt-(4o|5(?:\.\d+)?|6(?:\.\d+)?)(?=$|-)/.test(stripped)) {
    canonical = stripped.replace(/^tt-/, 'gpt-');
    vendor = 'OpenAI';
    isAliased = true;
    notes.unshift('擦边代号 tt → gpt');
  }
  // B. OpenAI GPT-Image: img-2 / img-2-5f / img-2-5s / img-2-6f / img-2-6s (BYY 等中转站缩写)
  else if (/^img-2(?:[-.]([56])([fs])?)?$/.test(stripped)) {
    const m = stripped.match(/^img-2(?:[-.]([56])([fs])?)?$/);
    const minor = m?.[1];
    const variantCode = m?.[2];
    const variantSuffix =
      variantCode === 'f' ? '-flare' : variantCode === 's' ? '-sunburst' : '';
    canonical = minor ? `gpt-image-2.${minor}${variantSuffix}` : 'gpt-image-2';
    vendor = 'OpenAI';
    isAliased = true;
    notes.unshift('缩写代号 img-2 → gpt-image');
  }
  // C. Anthropic Claude: op-* (Opus), sn-* (Sonnet), hk-* (Haiku), fb-* (Fable)
  else if (/^op-(\d+(?:[.-]\d+)?.*)$/.test(stripped)) {
    const m = stripped.match(/^op-(.+)$/)!;
    canonical = `claude-opus-${normalizeVersionDots(m[1])}`;
    vendor = 'Anthropic';
    isAliased = true;
    notes.unshift('缩写代号 op → claude-opus');
  } else if (/^sn-(\d+(?:[.-]\d+)?.*)$/.test(stripped)) {
    const m = stripped.match(/^sn-(.+)$/)!;
    canonical = `claude-sonnet-${normalizeVersionDots(m[1])}`;
    vendor = 'Anthropic';
    isAliased = true;
    notes.unshift('缩写代号 sn → claude-sonnet');
  } else if (/^hk-(\d+(?:[.-]\d+)?.*)$/.test(stripped)) {
    const m = stripped.match(/^hk-(.+)$/)!;
    canonical = `claude-haiku-${normalizeVersionDots(m[1])}`;
    vendor = 'Anthropic';
    isAliased = true;
    notes.unshift('缩写代号 hk → claude-haiku');
  } else if (/^fb-(\d+(?:[.-]\d+)?.*)$/.test(stripped)) {
    const m = stripped.match(/^fb-(.+)$/)!;
    canonical = `claude-fable-${normalizeVersionDots(m[1])}`;
    vendor = 'Anthropic';
    isAliased = true;
    notes.unshift('缩写代号 fb → claude-fable');
  }
  // D. Google: gem-* -> gemini-*, banana-* / nano-banana* -> gemini-nano-banana*, vo3.1 -> veo-3.1, omni-* -> gemini-omni-*
  else if (/^gem-(.+)$/.test(stripped)) {
    canonical = stripped.replace(/^gem-/, 'gemini-');
    vendor = 'Google';
    isAliased = true;
    notes.unshift('缩写代号 gem → gemini');
  } else if (/^(?:nano-)?banana(.*)$/.test(stripped)) {
    const m = stripped.match(/^(?:nano-)?banana(.*)$/)!;
    canonical = `gemini-nano-banana${m[1]}`;
    vendor = 'Google';
    isAliased = true;
    notes.unshift('代号 banana → Gemini 图像模型');
  } else if (/^vo(\d+(?:\.\d+)?.*)$/.test(stripped)) {
    const m = stripped.match(/^vo(\d+(?:\.\d+)?.*)$/)!;
    canonical = `veo-${m[1]}`;
    vendor = 'Google';
    isAliased = true;
    notes.unshift('缩写代号 vo → veo');
  } else if (
    /^omni[-_](1\.1|flash|fast|extend)/.test(stripped) &&
    !stripped.startsWith('omni-moderation')
  ) {
    if (stripped === 'omni-1.1') {
      canonical = 'gemini-omni-1.1-flash';
    } else if (stripped === 'omni-flash-1.2') {
      canonical = 'gemini-omni-1.2-flash';
    } else if (/^omni[_-]flash/.test(stripped)) {
      canonical = stripped.replace(/^omni[_-]flash/, 'gemini-omni-flash');
    } else {
      canonical = `gemini-${stripped}`;
    }
    vendor = 'Google';
    isAliased = true;
    notes.unshift('省略前缀 omni → gemini-omni');
  }
  // E. xAI Grok: gk-* -> grok-* / grok-imagine-*
  else if (/^gk-(.+)$/.test(stripped)) {
    const rest = stripped.slice(3);
    if (rest.startsWith('image-')) {
      canonical = `grok-imagine-${rest}`;
    } else if (rest.startsWith('video-')) {
      canonical = `grok-imagine-${rest}`;
    } else {
      canonical = `grok-${normalizeVersionDots(rest)}`;
    }
    vendor = 'xAI';
    isAliased = true;
    notes.unshift('缩写代号 gk → grok');
  }
  // F. MiniMax: h3-video* / hailuo-h3* / music-2.5* / speech-2.8
  else if (/^h3-video(.*)$/.test(stripped)) {
    const rest = stripped.slice('h3-video'.length);
    canonical = 'minimax-h3';
    vendor = 'MiniMax';
    isAliased = true;
    notes.unshift(rest ? `缩写代号 h3-video${rest} → minimax-h3` : '缩写代号 h3-video → minimax-h3');
  } else if (/^hailuo-h3(?=$|-)/.test(stripped)) {
    const isMax = /^hailuo-h3-max(?=$|-)/.test(stripped);
    canonical = isMax ? 'minimax-h3-max' : 'minimax-h3';
    vendor = 'MiniMax';
    isAliased = true;
    notes.unshift(`海螺别名 → ${canonical}`);
  } else if (/^music-2\.5\+?$|^speech-2\.\d+/.test(stripped)) {
    canonical = `minimax-${stripped}`;
    vendor = 'MiniMax';
    isAliased = true;
    notes.unshift('省去原厂前缀 → MiniMax');
  }
  // G. 腾讯混元: hy3 / hy4-* (无 tencent/ 前缀的简写)
  else if (!nsPrefix && /^hy[34](?=$|-)/.test(stripped)) {
    canonical = `tencent/${stripped}`;
    vendor = '腾讯';
    isAliased = true;
    notes.unshift('简写代号 hy → 腾讯混元');
  } else if (nsVendor === '腾讯' && /^hy[34](?=$|-)/.test(stripped)) {
    canonical = `tencent/${stripped}`;
    vendor = '腾讯';
  }
  // H. 可灵 / 快手: kwvideo-v2*
  else if (/^kwvideo-(.+)$/.test(stripped)) {
    const rest = stripped.slice('kwvideo-'.length);
    const verMatch = rest.match(/^(v\d+(?:\.\d+)?)/);
    canonical = verMatch ? `kling-video-${verMatch[1]}` : `kling-${rest}`;
    vendor = '可灵 / 快手';
    isAliased = true;
    notes.unshift('代号 kwvideo → 可灵视频');
  }
  // I. Midjourney: mj_imagine / mj-*
  else if (/^mj[_-](.+)$/.test(stripped)) {
    canonical = `midjourney-${stripped.slice(3)}`;
    vendor = 'Midjourney';
    isAliased = true;
    notes.unshift('缩写代号 mj → Midjourney');
  }
  // J. DeepSeek: ds-*
  else if (/^ds-(.+)$/.test(stripped)) {
    canonical = `deepseek-${stripped.slice(3)}`;
    vendor = 'DeepSeek';
    isAliased = true;
    notes.unshift('缩写代号 ds → deepseek');
  }
  // K. Standard models — normalize minor versions & prefixes for clean cross-relay comparison
  else {
    // Claude standard: unify claude-{opus|sonnet|haiku|fable}-4-6 <-> 4.6
    const claudeStd = stripped.match(/^claude-(opus|sonnet|haiku|fable)-(.+)$/);
    if (claudeStd) {
      canonical = `claude-${claudeStd[1]}-${normalizeVersionDots(claudeStd[2])}`;
      vendor = 'Anthropic';
    }
    // Seedance / Seedream without doubao- prefix
    else if (/^seedance-/.test(stripped)) {
      canonical = `doubao-${stripped.replace(/^seedance-(\d+)-(\d+)/, 'seedance-$1.$2')}`;
      vendor = '字节跳动';
      if (suffixNotes.length > 0) isAliased = true;
    } else if (/^doubao-(seedance|seedream)-/.test(stripped)) {
      canonical = stripped.replace(/^doubao-(seedance|seedream)-(\d+)-(\d+)/, 'doubao-$1-$2.$3');
      vendor = '字节跳动';
    }
    // Grok 4-20 -> grok-4.20
    else if (/^grok-/.test(stripped)) {
      canonical = `grok-${normalizeVersionDots(stripped.slice(5))}`;
      vendor = 'xAI';
    }
    // Wan 3.0 hyphen normalization: wan-3.0-video <-> wan3.0-video
    else if (/^wan-(\d+\.\d+)/.test(stripped)) {
      canonical = stripped.replace(/^wan-(\d+\.\d+)/, 'wan$1');
      vendor = '阿里巴巴';
    }
    // GPT-Image / Veo / Gemini with relay channel suffixes like gpt-image-2-A, gpt-image-2-【无加速】
    if (
      !isAliased &&
      suffixNotes.length > 0 &&
      canonical !== bareLower
    ) {
      isAliased = true;
    }
  }

  // --- VENDOR INFERENCE (if not already resolved by alias rules) ---
  if (!vendor) {
    if (nsVendor) {
      vendor = nsVendor;
    } else if (
      /^(gpt|o[134]($|[-_.])|chatgpt|dall-e|whisper|tts-|text-embedding|sora|codex|omni-moderation)/.test(
        canonical
      )
    ) {
      vendor = 'OpenAI';
    } else if (/^(claude|anthropic)/.test(canonical) || canonical.includes('claude')) {
      vendor = 'Anthropic';
    } else if (
      /^(gemini|gemma|imagen|veo)/.test(canonical) ||
      canonical.includes('gemini')
    ) {
      vendor = 'Google';
    } else if (/^(deepseek)/.test(canonical) || canonical.includes('deepseek')) {
      vendor = 'DeepSeek';
    } else if (
      /^(minimax|hailuo|abab)/.test(canonical) ||
      canonical.includes('minimax') ||
      canonical.includes('hailuo')
    ) {
      vendor = 'MiniMax';
    } else if (
      /^(doubao|seedance|seedream|jimeng|volc|ep-)/.test(canonical) ||
      canonical.includes('doubao') ||
      canonical.includes('seedance') ||
      canonical.includes('seedream')
    ) {
      vendor = '字节跳动';
    } else if (
      /^(qwen|qwq|qvq|wan\d|wan-|wanx|tongyi|cosyvoice|paraformer|happyhorse|z-image|gui-plus)/.test(
        canonical
      ) ||
      canonical.includes('qwen')
    ) {
      vendor = '阿里巴巴';
    } else if (/^(glm|chatglm|cogview|cogvideo|charglm)/.test(canonical) || canonical.includes('glm-')) {
      vendor = '智谱';
    } else if (/^(grok)/.test(canonical) || canonical.includes('grok')) {
      vendor = 'xAI';
    } else if (/^(kimi|moonshot)/.test(canonical) || canonical.includes('kimi')) {
      vendor = 'Moonshot';
    } else if (/^(step-|stepaudio|step_)/.test(canonical)) {
      vendor = '阶跃星辰';
    } else if (/^(mimo-)/.test(canonical)) {
      vendor = '小米 MiMo';
    } else if (/^(llama|meta-llama|muse-)/.test(canonical)) {
      vendor = 'Meta';
    } else if (/^(mistral|mixtral|codestral|pixtral|ministral|devstral)/.test(canonical)) {
      vendor = 'Mistral';
    } else if (/^(tencent\/|hy-mt|wand-vega)/.test(canonical)) {
      vendor = '腾讯';
    } else if (/^(agnes-)/.test(canonical)) {
      vendor = 'Agnes AI';
    } else if (/^(eleven_|eleven-)/.test(canonical)) {
      vendor = 'ElevenLabs';
    } else if (/^(kling|kolors)/.test(canonical)) {
      vendor = '可灵 / 快手';
    } else if (/^(vidu)/.test(canonical)) {
      vendor = 'Vidu / 生数';
    } else if (/^(pixverse)/.test(canonical)) {
      vendor = 'PixVerse';
    } else if (/^(midjourney|mj[_-])/.test(canonical)) {
      vendor = 'Midjourney';
    } else if (/^(suno)/.test(canonical)) {
      vendor = 'Suno';
    } else if (rawVendor) {
      vendor = mapRawVendorName(rawVendor);
    }
  }

  if (!vendor) {
    vendor = inferVendorFromProviderBaseUrl(providerBaseUrl) ?? '其他';
  }

  // Keep tencent/ prefix only when canonical itself starts with tencent/ (or clean display)
  const realModelName = canonical;

  return {
    canonicalModelId: canonical,
    realModelName,
    vendor,
    isAliased,
    ...(notes.length > 0 ? { aliasNote: notes.join(' · ') } : {}),
  };
}

export function inferModelVendor(
  modelId: string,
  rawVendor?: string,
  providerBaseUrl?: string
): string {
  return resolveModelIdentity(modelId, rawVendor, providerBaseUrl).vendor;
}

export function inferModelTagsAndEndpoints(
  modelId: string,
  price: Partial<RelayModelPrice>,
  canonicalModelId?: string
): { tags: string[]; endpoints: string[] } {
  const id = modelId.toLowerCase();
  const canon = (canonicalModelId || modelId).toLowerCase();
  const group = (price.groupName || '').toLowerCase();
  const desc = (price.description || '').toLowerCase();
  const rawTags = (price.tags ?? []).map((t) => t.toLowerCase());
  const rawEndpoints = (price.endpoints ?? []).map((e) => e.toLowerCase());
  const hay = `${id} ${canon} ${group} ${desc} ${rawTags.join(' ')} ${rawEndpoints.join(' ')}`;

  const tags = new Set<string>();
  const endpoints = new Set<string>(price.endpoints ?? []);

  const isVideo =
    price.perSecondRmb !== undefined ||
    price.priceUnit === '5秒' ||
    /(veo|sora|kling|kwvideo|hailuo|minimax-h3|h3-video|h3-reference|h3-tail|h3-easy|h3-dmad|seedance|cogvideo|runway|luma|vidu(?!-image)|pika|pixverse|happyhorse|wand-vega|wan\d|wan-|agnes-video|muse-video|gemini-omni|omni-fast|omni-extend|omni-1\.1|omni[_-]flash|\bvideo\b|视频|flashvsr)/.test(
      hay
    );
  const isImage =
    price.priceUnit === '张' ||
    /(image|dall-e|imagen|flux|midjourney|mj[_-]|sdxl|stable-diffusion|banana|seedream|cogview|kolors|ideogram|recraft|im2\.|1k图|超分|生图|文生图|图像|pic)/.test(
      hay
    );
  const isAudio =
    /(\btts\b|\basr\b|whisper|audio|speech|realtime|suno|music-2|eleven_|voice|cosyvoice|paraformer|podcast|语音|音乐)/.test(
      hay
    );
  const isEmbed =
    /(embedding|rerank|bge-|gte-|text-embedding|dr-search|search-image|向量|重排)/.test(hay);
  const isReasoning =
    /(reasoner|thinking|\br1\b|\bo1\b|\bo3\b|\bo4\b|qwq|qvq|推理|思考)/.test(hay);

  if (isVideo) {
    tags.add('视频');
    if (endpoints.size === 0) endpoints.add('videos');
  }
  if (isImage) {
    tags.add('图像');
    if (endpoints.size === 0) endpoints.add('images/generations');
  }
  if (isAudio) {
    tags.add('音频');
    if (endpoints.size === 0) endpoints.add('audio');
  }
  if (isEmbed) {
    tags.add('向量/检索');
    if (endpoints.size === 0) endpoints.add('embeddings');
  }
  if (isReasoning) {
    tags.add('推理');
  }

  // Default to 对话 when it's a chat/text/reasoning model (or not exclusively media/embedding)
  if (
    (!isVideo && !isImage && !isAudio && !isEmbed) ||
    isReasoning ||
    /chat|instruct|pro|flash|sonnet|opus|haiku|fable|gpt-|glm-|qwen|deepseek|grok|kimi|mimo|step-/.test(
      canon
    )
  ) {
    if (!isVideo && !isImage && !isAudio && !isEmbed) {
      tags.add('对话');
    } else if (/vision|realtime|search/.test(canon)) {
      tags.add('对话');
    }
    if (endpoints.size === 0) {
      endpoints.add(canon.includes('claude') ? 'messages' : 'chat/completions');
    }
  }

  if (tags.size === 0) {
    tags.add('对话');
  }
  if (endpoints.size === 0) {
    endpoints.add('chat/completions');
  }

  return {
    tags: Array.from(tags),
    endpoints: Array.from(endpoints).slice(0, 3),
  };
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

export function extractGroupChips(
  groupName?: string,
  groups?: RelayModelGroupPrice[]
): RelayCatalogGroupChip[] {
  if (groups && groups.length > 0) {
    return groups.map((g) => ({ ...g }));
  }
  if (!groupName) return [];
  const trimmed = groupName.trim();
  if (!trimmed) return [];

  // Format: "福利gemini (0.06x)"
  const ratioMatch = trimmed.match(/^(.+?)\s*\(([0-9.]+)x\)$/);
  if (ratioMatch) {
    return [{ name: ratioMatch[1].trim(), ratio: Number(ratioMatch[2]) }];
  }
  // Format: "MC-H3特价 · 1080P · ¥0.2198/秒 (按5秒折算)" -> keep the meaningful group head
  if (trimmed.includes('·')) {
    const head = trimmed.split('·')[0].trim();
    if (head && !/^\d{3,4}p$/i.test(head) && !head.startsWith('¥')) {
      return [{ name: head }];
    }
    return [];
  }
  return [{ name: trimmed }];
}

export function inferAppliedGroupRatio(price: RelayModelPrice): number | null {
  if (
    typeof price.appliedGroupRatio === 'number' &&
    Number.isFinite(price.appliedGroupRatio) &&
    price.appliedGroupRatio > 0
  ) {
    return price.appliedGroupRatio;
  }
  if (price.groupName) {
    const m = price.groupName.match(/\(([0-9.]+)x\)/);
    if (m) {
      const r = Number(m[1]);
      if (Number.isFinite(r) && r > 0) return r;
    }
  }
  if (price.groups && price.groups.length > 0) {
    const def = price.groups.find((g) => g.name === 'default' && typeof g.ratio === 'number' && g.ratio > 0);
    if (def?.ratio) return def.ratio;
    const first = price.groups.find((g) => typeof g.ratio === 'number' && g.ratio > 0);
    if (first?.ratio) return first.ratio;
  }
  return null;
}

export function resolveDefaultActiveGroup(
  price: RelayModelPrice,
  groups: RelayCatalogGroupChip[]
): RelayCatalogGroupChip | undefined {
  if (groups.length === 0) return undefined;
  if (price.groupName) {
    const cleanHead = price.groupName.replace(/\s*\([0-9.]+x\)$/, '').split('·')[0].trim();
    const byName = groups.find((g) => g.name === cleanHead);
    if (byName) return byName;
  }
  const def = groups.find((g) => g.name === 'default');
  if (def && (!price.groupName || price.groupName.startsWith('default'))) return def;
  return groups[0];
}

export function computePriceForGroup(
  price: RelayModelPrice,
  group: RelayCatalogGroupChip
): RelayModelPrice {
  // 1. Explicit per-group prices (e.g. Zhihe channel_groups / StarLink merged channels)
  if (price.pricingType === 'per_call' && typeof group.perCallRmb === 'number') {
    return {
      ...price,
      perCallRmb: group.perCallRmb,
      ...(typeof group.rawPerCallPrice === 'number' ? { rawPerCallPrice: group.rawPerCallPrice } : {}),
      groupName: group.ratio !== undefined ? `${group.name} (${group.ratio}x)` : group.name,
      ...(group.ratio !== undefined ? { appliedGroupRatio: group.ratio } : {}),
    };
  }
  if (price.pricingType === 'token' && typeof group.inputRmbPerM === 'number') {
    return {
      ...price,
      inputRmbPerM: group.inputRmbPerM,
      outputRmbPerM: typeof group.outputRmbPerM === 'number' ? group.outputRmbPerM : price.outputRmbPerM,
      ...(typeof group.rawInputPrice === 'number' ? { rawInputPrice: group.rawInputPrice } : {}),
      ...(typeof group.rawOutputPrice === 'number' ? { rawOutputPrice: group.rawOutputPrice } : {}),
      groupName: group.ratio !== undefined ? `${group.name} (${group.ratio}x)` : group.name,
      ...(group.ratio !== undefined ? { appliedGroupRatio: group.ratio } : {}),
    };
  }

  // 2. Fixed per-second video tiers (price extracted from text in RMB/sec, independent of group_ratio)
  if (price.perSecondRmb !== undefined) {
    return price;
  }

  // 3. Multiplier scaling (NewAPI / OneAPI / StarLink ratio-based groups)
  const targetRatio = group.ratio;
  const baseRatio = inferAppliedGroupRatio(price);
  if (
    typeof targetRatio !== 'number' ||
    !Number.isFinite(targetRatio) ||
    targetRatio <= 0 ||
    baseRatio === null ||
    baseRatio <= 0
  ) {
    return {
      ...price,
      groupName: group.ratio !== undefined ? `${group.name} (${group.ratio}x)` : group.name,
    };
  }

  const factor = targetRatio / baseRatio;
  if (Math.abs(factor - 1) < 1e-9) {
    return {
      ...price,
      groupName: `${group.name} (${targetRatio}x)`,
      appliedGroupRatio: targetRatio,
    };
  }

  return {
    ...price,
    ...(typeof price.inputRmbPerM === 'number' ? { inputRmbPerM: round4(price.inputRmbPerM * factor) } : {}),
    ...(typeof price.outputRmbPerM === 'number' ? { outputRmbPerM: round4(price.outputRmbPerM * factor) } : {}),
    ...(typeof price.rawInputPrice === 'number' ? { rawInputPrice: round4(price.rawInputPrice * factor) } : {}),
    ...(typeof price.rawOutputPrice === 'number' ? { rawOutputPrice: round4(price.rawOutputPrice * factor) } : {}),
    ...(typeof price.perCallRmb === 'number' ? { perCallRmb: round4(price.perCallRmb * factor) } : {}),
    ...(typeof price.rawPerCallPrice === 'number' ? { rawPerCallPrice: round4(price.rawPerCallPrice * factor) } : {}),
    groupName: `${group.name} (${targetRatio}x)`,
    appliedGroupRatio: targetRatio,
  };
}

export function repriceCatalogItemForGroup(
  item: RelayCatalogItem,
  selectedGroupName: string
): RelayCatalogItem {
  if (!selectedGroupName || selectedGroupName === 'all' || !item.hasPrice) {
    return item;
  }
  const matched = item.groups.find((g) => g.name === selectedGroupName);
  if (!matched) return item;

  const nextPrice = computePriceForGroup(item.price, matched);
  const nextSortCost = computeSortCostRmb(nextPrice, item.hasPrice);
  const nextIsFree =
    item.hasPrice &&
    ((nextPrice.pricingType === 'per_call' && nextPrice.perCallRmb === 0) ||
      (nextPrice.pricingType === 'token' &&
        nextPrice.inputRmbPerM === 0 &&
        (nextPrice.outputRmbPerM ?? 0) === 0));

  return {
    ...item,
    price: nextPrice,
    groupName: nextPrice.groupName,
    activeGroup: matched,
    isFree: nextIsFree,
    sortCostRmb: nextSortCost,
  };
}

export function recomputeCrossRelayCheapest(items: RelayCatalogItem[]): RelayCatalogItem[] {
  const cheapestByCompareKey = new Map<string, { minCost: number; providerIds: Set<string> }>();
  for (const item of items) {
    const cmpKey = `${normalizeCompareKey(item.canonicalModelId, item.variant)}::${item.pricingType}`;
    const entry = cheapestByCompareKey.get(cmpKey) ?? {
      minCost: Number.MAX_SAFE_INTEGER,
      providerIds: new Set<string>(),
    };
    entry.providerIds.add(item.providerId);
    if (item.hasPrice && item.sortCostRmb < entry.minCost) {
      entry.minCost = item.sortCostRmb;
    }
    cheapestByCompareKey.set(cmpKey, entry);
  }
  return items.map((item) => {
    const cmpKey = `${normalizeCompareKey(item.canonicalModelId, item.variant)}::${item.pricingType}`;
    const cmp = cheapestByCompareKey.get(cmpKey);
    const isCheapest = Boolean(
      cmp && cmp.providerIds.size >= 2 && item.hasPrice && item.sortCostRmb === cmp.minCost
    );
    return isCheapest === item.isCheapestAcrossRelays
      ? item
      : { ...item, isCheapestAcrossRelays: isCheapest };
  });
}

export function formatSmartMoney(
  val: number | null | undefined,
  currency: 'CNY' | 'USD'
): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  const symbol = currency === 'USD' ? '$' : '¥';
  if (val === 0) return `${symbol}0`;
  const abs = Math.abs(val);
  let formatted: string;
  if (abs >= 100) {
    formatted = val.toFixed(2);
  } else if (abs >= 1) {
    formatted = val.toFixed(3);
  } else if (abs >= 0.01) {
    formatted = val.toFixed(4);
  } else if (abs >= 0.0001) {
    formatted = val.toFixed(5);
  } else {
    formatted = val.toFixed(6);
  }
  // Trim redundant trailing zeros after decimal point
  formatted = formatted.replace(/(\.\d*?[1-9])0+$/, '$1').replace(/\.0+$/, '');
  return `${symbol}${formatted}`;
}

export function formatTokenUnitPrice(
  valPerM: number | null | undefined,
  unit: TokenPriceUnit,
  currency: 'CNY' | 'USD'
): string {
  if (valPerM === null || valPerM === undefined || !Number.isFinite(valPerM)) return '—';
  const scaled = unit === '1k' ? valPerM / 1000 : valPerM;
  return formatSmartMoney(scaled, currency);
}

export function computeSortCostRmb(price: RelayModelPrice, hasPrice: boolean): number {
  if (!hasPrice) return Number.MAX_SAFE_INTEGER;
  if (price.pricingType === 'per_call') {
    return typeof price.perCallRmb === 'number' ? price.perCallRmb : Number.MAX_SAFE_INTEGER;
  }
  if (typeof price.inputRmbPerM === 'number') {
    return price.inputRmbPerM + (price.outputRmbPerM ?? 0) * 0.5;
  }
  return Number.MAX_SAFE_INTEGER;
}

export function normalizeCompareKey(modelId: string, variant?: string): string {
  return `${modelId.trim().toLowerCase()}::${(variant || '').trim().toLowerCase()}`;
}

export function buildRelayModelCatalog(providers: RelayProviderWithSnapshot[]): {
  items: RelayCatalogItem[];
  peersByModelId: Map<string, RelayCatalogItem[]>;
} {
  const items: RelayCatalogItem[] = [];

  for (const provider of providers) {
    const { config, snapshot } = provider;
    const balanceDisplay = snapshot?.rawBalanceDisplay || '未探测';
    const balanceRmb = snapshot?.balanceRmb ?? null;
    const reachable = Boolean(snapshot?.reachable);
    const latencyMs = snapshot?.latencyMs ?? 0;

    const pricedIds = new Set<string>();
    const modelPrices = snapshot?.modelPrices ?? [];

    modelPrices.forEach((mp, idx) => {
      pricedIds.add(mp.modelId.toLowerCase());
      const hasPrice =
        mp.pricingType === 'per_call'
          ? typeof mp.perCallRmb === 'number'
          : typeof mp.inputRmbPerM === 'number';
      const isFree =
        hasPrice &&
        ((mp.pricingType === 'per_call' && mp.perCallRmb === 0) ||
          (mp.pricingType === 'token' && mp.inputRmbPerM === 0 && (mp.outputRmbPerM ?? 0) === 0));
      const identity = resolveModelIdentity(mp.modelId, mp.vendor, config.baseUrl);
      const { tags, endpoints } = inferModelTagsAndEndpoints(
        mp.modelId,
        mp,
        identity.canonicalModelId
      );
      const groups = extractGroupChips(mp.groupName, mp.groups);
      const activeGroup = resolveDefaultActiveGroup(mp, groups);
      const numericRatios = groups
        .map((g) => g.ratio)
        .filter((r): r is number => typeof r === 'number' && Number.isFinite(r) && r > 0);
      const minRatio = numericRatios.length > 0 ? Math.min(...numericRatios) : null;
      const maxRatio = numericRatios.length > 0 ? Math.max(...numericRatios) : null;
      const groupRatioRange: [number, number] | undefined =
        minRatio !== null && maxRatio !== null && maxRatio > minRatio * 1.0001
          ? [minRatio, maxRatio]
          : undefined;
      const explicitDistinctPrices =
        groups.length > 1 &&
        new Set(
          groups.map((g) =>
            mp.pricingType === 'per_call'
              ? g.perCallRmb ?? g.ratio ?? ''
              : `${g.inputRmbPerM ?? ''}:${g.outputRmbPerM ?? ''}:${g.ratio ?? ''}`
          )
        ).size > 1;
      const hasMultiGroupPricing = Boolean(groupRatioRange || explicitDistinctPrices);
      const sortCostRmb = computeSortCostRmb(mp, hasPrice);

      items.push({
        key: `${config.id}::${mp.modelId}::${mp.variant || ''}::${mp.groupName || ''}::${idx}`,
        modelId: mp.modelId,
        canonicalModelId: identity.canonicalModelId,
        realModelName: identity.realModelName,
        isAliased: identity.isAliased,
        aliasNote: identity.aliasNote,
        variant: mp.variant,
        providerId: config.id,
        providerName: config.name,
        providerProtocol: config.protocol,
        providerBaseUrl: config.baseUrl,
        providerConsoleUrl: config.consoleUrl,
        providerBalanceDisplay: balanceDisplay,
        providerBalanceRmb: balanceRmb,
        providerReachable: reachable,
        providerLatencyMs: latencyMs,
        providerRate: config.rmbPerUsdQuota,
        vendor: identity.vendor,
        tags,
        endpoints,
        description: mp.description,
        groupName: mp.groupName,
        groups,
        activeGroup,
        hasMultiGroupPricing,
        groupRatioRange,
        pricingType: mp.pricingType,
        hasPrice,
        isFree,
        price: mp,
        sortCostRmb,
        isCheapestAcrossRelays: false,
        peerRelayCount: 1,
      });
    });

    // Include discovered live models without explicit pricing so users know every callable model
    for (const modelId of snapshot?.models ?? []) {
      const cleanId = modelId.trim();
      if (!cleanId || pricedIds.has(cleanId.toLowerCase())) continue;
      const stubPrice: RelayModelPrice = {
        modelId: cleanId,
        providerId: config.id,
        providerName: config.name,
        pricingType: 'token',
        source: 'live',
      };
      const identity = resolveModelIdentity(cleanId, undefined, config.baseUrl);
      const { tags, endpoints } = inferModelTagsAndEndpoints(
        cleanId,
        stubPrice,
        identity.canonicalModelId
      );

      items.push({
        key: `${config.id}::${cleanId}::unpriced`,
        modelId: cleanId,
        canonicalModelId: identity.canonicalModelId,
        realModelName: identity.realModelName,
        isAliased: identity.isAliased,
        aliasNote: identity.aliasNote,
        providerId: config.id,
        providerName: config.name,
        providerProtocol: config.protocol,
        providerBaseUrl: config.baseUrl,
        providerConsoleUrl: config.consoleUrl,
        providerBalanceDisplay: balanceDisplay,
        providerBalanceRmb: balanceRmb,
        providerReachable: reachable,
        providerLatencyMs: latencyMs,
        providerRate: config.rmbPerUsdQuota,
        vendor: identity.vendor,
        tags,
        endpoints,
        groups: [],
        hasMultiGroupPricing: false,
        pricingType: 'token',
        hasPrice: false,
        isFree: false,
        price: stubPrice,
        sortCostRmb: Number.MAX_SAFE_INTEGER,
        isCheapestAcrossRelays: false,
        peerRelayCount: 1,
      });
    }
  }

  // Group by canonicalModelId (case-insensitive) so aliased & official names compare together!
  const peersByModelId = new Map<string, RelayCatalogItem[]>();
  const cheapestByCompareKey = new Map<string, { minCost: number; providerIds: Set<string> }>();

  for (const item of items) {
    const idKey = item.canonicalModelId.trim().toLowerCase();
    const list = peersByModelId.get(idKey) ?? [];
    list.push(item);
    peersByModelId.set(idKey, list);

    const cmpKey = `${normalizeCompareKey(item.canonicalModelId, item.variant)}::${item.pricingType}`;
    const entry = cheapestByCompareKey.get(cmpKey) ?? {
      minCost: Number.MAX_SAFE_INTEGER,
      providerIds: new Set<string>(),
    };
    entry.providerIds.add(item.providerId);
    if (item.hasPrice && item.sortCostRmb < entry.minCost) {
      entry.minCost = item.sortCostRmb;
    }
    cheapestByCompareKey.set(cmpKey, entry);
  }

  for (const list of peersByModelId.values()) {
    list.sort((a, b) => a.sortCostRmb - b.sortCostRmb);
  }

  for (const item of items) {
    const peers = peersByModelId.get(item.canonicalModelId.trim().toLowerCase()) ?? [];
    const distinctRelays = new Set(peers.map((p) => p.providerId)).size;
    item.peerRelayCount = distinctRelays;

    const cmpKey = `${normalizeCompareKey(item.canonicalModelId, item.variant)}::${item.pricingType}`;
    const cmp = cheapestByCompareKey.get(cmpKey);
    if (
      cmp &&
      cmp.providerIds.size >= 2 &&
      item.hasPrice &&
      item.sortCostRmb === cmp.minCost
    ) {
      item.isCheapestAcrossRelays = true;
    }
  }

  return { items, peersByModelId };
}
