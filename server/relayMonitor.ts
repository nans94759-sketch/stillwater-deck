import fs from 'node:fs/promises';
import path from 'node:path';
import { resolveProjectRoot } from './store.js';
import {
  listRelayProvidersWithSecrets,
  type RelayDiscoveryOptions,
  type RelayRuntimeKey,
  type RelaySecretRecord,
} from './relayDiscovery.js';
import type {
  RelayKeyProbeSnapshot,
  RelayModelPrice,
  RelayMonitorPayload,
  RelayProviderConfig,
  RelayProviderProbeSnapshot,
  RelayUsageByModel,
  RelayUsageDay,
} from '../shared/types.js';

const DATA_DIR = path.join(resolveProjectRoot(), 'data');
const RELAY_CACHE_PATH = path.join(DATA_DIR, 'relay-monitor-cache.json');

interface RelayCacheDisk {
  discoveredAt: string;
  snapshots: Record<string, RelayProviderProbeSnapshot>;
}

interface OfficialTokenPriceRow {
  modelId: string;
  inputRmbPerM: number;
  outputRmbPerM: number;
  groupName?: string;
}

const DEEPSEEK_OFFICIAL_PRICES: OfficialTokenPriceRow[] = [
  { modelId: 'deepseek-chat', inputRmbPerM: 2, outputRmbPerM: 3 },
  { modelId: 'deepseek-reasoner', inputRmbPerM: 4, outputRmbPerM: 16 },
];

// Verified from https://mimo.mi.com/docs/zh-CN/price/pay-as-you-go (2026-11)
const MIMO_OFFICIAL_PRICES: OfficialTokenPriceRow[] = [
  { modelId: 'mimo-v2.6-pro', inputRmbPerM: 3, outputRmbPerM: 6, groupName: '国内按量' },
  { modelId: 'mimo-v2.6-flash', inputRmbPerM: 1, outputRmbPerM: 2, groupName: '国内按量' },
  { modelId: 'mimo-v2.6-pro-ultraspeed', inputRmbPerM: 30, outputRmbPerM: 60, groupName: '国内极速' },
  { modelId: 'mimo-v2.5-tts', inputRmbPerM: 0, outputRmbPerM: 0, groupName: '限时免费' },
  { modelId: 'mimo-v2.5-tts-voiceclone', inputRmbPerM: 0, outputRmbPerM: 0, groupName: '限时免费' },
  { modelId: 'mimo-v2.5-tts-voicedesign', inputRmbPerM: 0, outputRmbPerM: 0, groupName: '限时免费' },
];

// Verified from https://platform.stepfun.com/docs/zh/guides/pricing/details.md (2026-11)
const STEPFUN_OFFICIAL_PRICES: OfficialTokenPriceRow[] = [
  { modelId: 'step-5-preview', inputRmbPerM: 7, outputRmbPerM: 20, groupName: '官方人民币' },
  { modelId: 'step-3.7-flash', inputRmbPerM: 1.35, outputRmbPerM: 8.1, groupName: '官方人民币' },
  { modelId: 'step-3.5-flash', inputRmbPerM: 0.7, outputRmbPerM: 2.1, groupName: '官方人民币' },
  { modelId: 'step-3.5-flash-2603', inputRmbPerM: 0.7, outputRmbPerM: 2.1, groupName: '官方人民币' },
  { modelId: 'step-1o-turbo-vision', inputRmbPerM: 2.5, outputRmbPerM: 8, groupName: '官方人民币' },
  { modelId: 'stepaudio-2.5-realtime', inputRmbPerM: 13, outputRmbPerM: 90, groupName: '官方人民币' },
  { modelId: 'stepaudio-2.5-chat', inputRmbPerM: 13, outputRmbPerM: 32, groupName: '官方人民币' },
  { modelId: 'step-1o-audio', inputRmbPerM: 25, outputRmbPerM: 60, groupName: '官方人民币' },
  { modelId: 'step-audio-2', inputRmbPerM: 10, outputRmbPerM: 70, groupName: '官方人民币' },
  { modelId: 'step-audio-r1.5', inputRmbPerM: 10, outputRmbPerM: 105, groupName: '官方人民币' },
];

const ZHIHE_PRIORITY_PRICING_MODELS = [
  'minimax-h3',
  'hailuo-h3',
  'minimax-h3-max',
  'hailuo-h3-max',
  'deepseek-v4-pro',
  'deepseek-v4.1-flash',
  'op-5-5',
  'sn-5-5',
  'tt-6.1-sol',
  'tt-5.6-sol',
  'gem-4-argon',
  'gem-3.8-flash',
  'qwen3.8-max',
  'kimi-k3',
  'tt-image-2.5',
  'tt-image-2.6',
  'banana-2.1',
  'doubao-tts-2.0',
  'suno-v6',
  'seedance-2.5-guanfang-anmiao',
];

function round4(val: number): number {
  return Math.round(val * 10000) / 10000;
}

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

function toOfficialPriceItems(
  rows: OfficialTokenPriceRow[],
  config: RelayProviderConfig
): RelayModelPrice[] {
  return rows.map((p) => ({
    modelId: p.modelId,
    providerId: config.id,
    providerName: config.name,
    pricingType: 'token',
    inputRmbPerM: p.inputRmbPerM,
    outputRmbPerM: p.outputRmbPerM,
    rawCurrency: 'CNY',
    rawInputPrice: p.inputRmbPerM,
    rawOutputPrice: p.outputRmbPerM,
    groupName: p.groupName,
    source: 'official_table',
  }));
}

async function fetchJsonSafe(
  url: string,
  headers: Record<string, string> = {},
  timeoutMs = 8000
): Promise<{ ok: boolean; status: number; data: unknown; latencyMs: number }> {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'StillwaterDeck/1.0 (local-monitor)',
        ...headers,
      },
    });
    const text = await res.text();
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    return { ok: res.ok, status: res.status, data, latencyMs: Date.now() - started };
  } catch {
    return { ok: false, status: 0, data: null, latencyMs: Date.now() - started };
  } finally {
    clearTimeout(timer);
  }
}

export function parseNewApiStatusResponse(raw: unknown): {
  docsLink?: string;
  detectedRate?: number;
  systemName?: string;
} {
  const d = (raw as {
    data?: {
      price?: number;
      usd_exchange_rate?: number;
      docs_link?: string;
      system_name?: string;
    };
  } | null)?.data;
  if (!d) return {};

  const price = Number(d.price);
  const usdRate = Number(d.usd_exchange_rate);
  let detectedRate: number | undefined;
  // NewAPI `price` is RMB per $1 quota when <= 8 (e.g., 0.8, 1, 2, 7.3); some sites set `price: 10` as package price with `usd_exchange_rate: 1`.
  if (Number.isFinite(price) && price > 0 && price <= 8) {
    detectedRate = price;
  } else if (Number.isFinite(usdRate) && usdRate > 0 && usdRate <= 8) {
    detectedRate = usdRate;
  }

  const rawDocs = typeof d.docs_link === 'string' ? d.docs_link.trim() : '';
  const docsLink = /^https?:\/\//i.test(rawDocs) ? rawDocs : undefined;
  const systemName = typeof d.system_name === 'string' && d.system_name.trim() ? d.system_name.trim() : undefined;

  return { docsLink, detectedRate, systemName };
}

export function parseNewApiPricingResponse(
  raw: unknown,
  providerId: string,
  providerName: string,
  rmbPerUsdQuota: number
): RelayModelPrice[] {
  const obj = raw as {
    data?: Array<{
      model_name?: string;
      quota_type?: number;
      model_ratio?: number;
      completion_ratio?: number;
      model_price?: number;
      enable_groups?: string[];
      description?: string | null;
      tags?: string | string[] | null;
      supported_endpoint_types?: string[] | null;
      owner_by?: string | null;
      owned_by?: string | null;
    }>;
    group_ratio?: Record<string, number>;
    group_model_ratio?: Record<string, Record<string, number>>;
    usable_group?: Record<string, string>;
  } | null;

  if (!obj || !Array.isArray(obj.data)) return [];
  const groupRatios = obj.group_ratio ?? {};
  const groupModelRatios = obj.group_model_ratio ?? {};
  const usableGroups = obj.usable_group ?? {};
  const fallbackDefaultRatio =
    typeof groupRatios.default === 'number' && groupRatios.default > 0 ? groupRatios.default : 1;

  const resolveGroups = (
    modelId: string,
    enableGroups?: string[]
  ): {
    ratio: number;
    groupName?: string;
    allGroups?: Array<{ name: string; ratio: number; description?: string }>;
  } => {
    const groups = Array.isArray(enableGroups) ? enableGroups : [];
    const seen = new Set<string>();
    const matched: Array<{ name: string; ratio: number; description?: string }> = [];

    for (const rawName of groups) {
      const name = String(rawName || '').trim();
      if (!name || seen.has(name)) continue;
      seen.add(name);
      // Prefer per-group per-model override ratio (e.g. DragonAPI group_model_ratio.gemini["gemini-4-carbon"] = 0.45)
      const overrideTable = groupModelRatios[name];
      const overrideVal =
        overrideTable && typeof overrideTable[modelId] === 'number' && overrideTable[modelId] > 0
          ? Number(overrideTable[modelId])
          : null;
      const baseVal = Number(groupRatios[name]);
      const ratio = overrideVal ?? (Number.isFinite(baseVal) && baseVal > 0 ? baseVal : NaN);
      if (!Number.isFinite(ratio) || ratio <= 0) continue;
      const rawDesc = typeof usableGroups[name] === 'string' ? usableGroups[name].trim() : '';
      matched.push({
        name,
        ratio,
        ...(rawDesc ? { description: rawDesc.slice(0, 120) } : {}),
      });
    }

    if (matched.length === 0) {
      return { ratio: fallbackDefaultRatio };
    }
    const sorted = [...matched].sort((a, b) => a.ratio - b.ratio);
    const def = matched.find((g) => g.name === 'default');
    if (def) {
      return {
        ratio: def.ratio,
        groupName: def.ratio === 1 ? undefined : `default (${def.ratio}x)`,
        allGroups: sorted,
      };
    }
    const best = sorted[0];
    return {
      ratio: best.ratio,
      groupName: `${best.name} (${best.ratio}x)`,
      allGroups: sorted,
    };
  };

  const normalizeTags = (rawTags: string | string[] | null | undefined): string[] | undefined => {
    if (!rawTags) return undefined;
    const arr = Array.isArray(rawTags)
      ? rawTags
      : typeof rawTags === 'string'
        ? rawTags.split(/[,，|/]/)
        : [];
    const cleaned = Array.from(new Set(arr.map((t) => String(t).trim()).filter(Boolean))).slice(0, 8);
    return cleaned.length > 0 ? cleaned : undefined;
  };

  const prices: RelayModelPrice[] = [];
  for (const item of obj.data) {
    const modelId = (item.model_name || '').trim();
    if (!modelId) continue;

    const { ratio: effGroupRatio, groupName, allGroups } = resolveGroups(modelId, item.enable_groups);
    const desc = typeof item.description === 'string' ? item.description.trim() : '';
    const shortDesc = desc ? desc.slice(0, 180) : undefined;
    const tags = normalizeTags(item.tags);
    const endpoints = Array.isArray(item.supported_endpoint_types)
      ? Array.from(new Set(item.supported_endpoint_types.map((e) => String(e).trim()).filter(Boolean))).slice(0, 6)
      : undefined;
    const rawVendor = (item.owner_by || item.owned_by || '').trim() || undefined;
    const metaFields = {
      ...(allGroups && allGroups.length > 0 ? { groups: allGroups } : {}),
      ...(shortDesc ? { description: shortDesc } : {}),
      ...(rawVendor ? { vendor: rawVendor } : {}),
      ...(tags ? { tags } : {}),
      ...(endpoints && endpoints.length > 0 ? { endpoints } : {}),
    };

    if (item.quota_type === 1) {
      // Detect NewAPI video models whose quota_type=1 actually stores per-second pricing with resolution tiers in description
      // e.g. "支持 768P（¥0.19/秒）与 2K（¥0.25/秒）多清晰度按秒计费"
      const resSecMatches = Array.from(
        desc.matchAll(/(\d{3,4}[pP]|[24][kK])\s*[（(]\s*[¥￥]\s*([0-9]+(?:\.[0-9]+)?)\s*\/\s*秒\s*[）)]/g)
      );
      if (resSecMatches.length > 0) {
        for (const m of resSecMatches) {
          const resLabel = m[1].toUpperCase();
          const secRmb = Number(m[2]);
          if (!Number.isFinite(secRmb) || secRmb <= 0) continue;
          const rmb5s = round4(secRmb * 5);
          prices.push({
            modelId,
            variant: resLabel,
            providerId,
            providerName,
            pricingType: 'per_call',
            perCallRmb: rmb5s,
            perSecondRmb: round4(secRmb),
            priceUnit: '5秒',
            rawCurrency: 'CNY',
            rawPerCallPrice: rmb5s,
            groupName: [groupName, `${resLabel} · ¥${round4(secRmb)}/秒 (按5秒折算)`].filter(Boolean).join(' · '),
            ...metaFields,
            source: 'live',
          });
        }
        continue;
      }

      const singleSecMatch = desc.match(/按秒计费[^\d¥￥]{0,6}[¥￥]\s*([0-9]+(?:\.[0-9]+)?)\s*\/\s*秒/);
      if (singleSecMatch) {
        const secRmb = Number(singleSecMatch[1]);
        if (Number.isFinite(secRmb) && secRmb > 0) {
          const rmb5s = round4(secRmb * 5);
          prices.push({
            modelId,
            providerId,
            providerName,
            pricingType: 'per_call',
            perCallRmb: rmb5s,
            perSecondRmb: round4(secRmb),
            priceUnit: '5秒',
            rawCurrency: 'CNY',
            rawPerCallPrice: rmb5s,
            groupName: [groupName, `按秒计费 · ¥${round4(secRmb)}/秒 (按5秒折算)`].filter(Boolean).join(' · '),
            ...metaFields,
            source: 'live',
          });
          continue;
        }
      }

      const perCallUsd = Number(item.model_price) || 0;
      if (perCallUsd <= 0) continue;
      prices.push({
        modelId,
        providerId,
        providerName,
        pricingType: 'per_call',
        perCallRmb: round4(perCallUsd * effGroupRatio * rmbPerUsdQuota),
        priceUnit: '次',
        rawCurrency: 'USD',
        rawPerCallPrice: round4(perCallUsd * effGroupRatio),
        groupName,
        appliedGroupRatio: effGroupRatio,
        ...metaFields,
        source: 'live',
      });
    } else {
      const modelRatio = Number(item.model_ratio) || 0;
      if (modelRatio <= 0) continue;
      const completionRatio = Number(item.completion_ratio) > 0 ? Number(item.completion_ratio) : 1;
      // OneAPI/NewAPI standard: ratio 1.0 = $0.002 / 1K tokens = $2 / 1M tokens
      const inputUsdPerM = modelRatio * 2 * effGroupRatio;
      const outputUsdPerM = inputUsdPerM * completionRatio;
      prices.push({
        modelId,
        providerId,
        providerName,
        pricingType: 'token',
        inputRmbPerM: round4(inputUsdPerM * rmbPerUsdQuota),
        outputRmbPerM: round4(outputUsdPerM * rmbPerUsdQuota),
        rawCurrency: 'USD',
        rawInputPrice: round4(inputUsdPerM),
        rawOutputPrice: round4(outputUsdPerM),
        groupName,
        appliedGroupRatio: effGroupRatio,
        ...metaFields,
        source: 'live',
      });
    }
  }
  return prices;
}

export function parseStarLinkPublicChannels(
  raw: unknown,
  providerId: string,
  providerName: string,
  rmbPerUsdQuota: number
): { models: string[]; prices: RelayModelPrice[] } {
  const obj = raw as {
    data?: Array<{
      platforms?: Array<{
        platform?: string;
        groups?: Array<{ name?: string; rate_multiplier?: number }>;
        supported_models?: Array<{
          name?: string;
          pricing?: {
            billing_mode?: string;
            input_price?: number | null;
            output_price?: number | null;
            per_request_price?: number | null;
          };
        }>;
      }>;
    }>;
  } | null;

  if (!obj || !Array.isArray(obj.data)) return { models: [], prices: [] };

  const modelSet = new Set<string>();
  const priceByModel = new Map<string, { price: RelayModelPrice; sortCost: number }>();

  for (const channel of obj.data) {
    for (const plat of channel.platforms ?? []) {
      const validGroups = (plat.groups ?? [])
        .map((g) => ({
          name: (g.name || '').trim(),
          mult: Number(g.rate_multiplier),
        }))
        .filter((g) => Number.isFinite(g.mult) && g.mult > 0)
        .sort((a, b) => a.mult - b.mult);

      const bestGroup = validGroups[0];
      const mult = bestGroup?.mult ?? 1;
      const groupName = bestGroup
        ? `${bestGroup.name || plat.platform || 'default'} (${mult}x)`
        : undefined;

      for (const m of plat.supported_models ?? []) {
        const modelId = (m.name || '').trim();
        if (!modelId) continue;
        modelSet.add(modelId);

        const p = m.pricing;
        if (!p) continue;

        let candidate: RelayModelPrice | null = null;
        let sortCost = Number.MAX_SAFE_INTEGER;

        if (
          (p.billing_mode === 'per_request' || p.billing_mode === 'image') &&
          typeof p.per_request_price === 'number' &&
          p.per_request_price > 0
        ) {
          const perCallUsd = p.per_request_price * mult;
          const perCallRmb = round4(perCallUsd * rmbPerUsdQuota);
          candidate = {
            modelId,
            providerId,
            providerName,
            pricingType: 'per_call',
            perCallRmb,
            rawCurrency: 'USD',
            rawPerCallPrice: round4(perCallUsd),
            groupName,
            appliedGroupRatio: mult,
            ...(validGroups.length > 0
              ? {
                  groups: validGroups.map((g) => ({
                    name: g.name || plat.platform || 'default',
                    ratio: g.mult,
                    perCallRmb: round4(p.per_request_price! * g.mult * rmbPerUsdQuota),
                    rawPerCallPrice: round4(p.per_request_price! * g.mult),
                  })),
                }
              : {}),
            ...(plat.platform ? { vendor: plat.platform } : {}),
            source: 'live',
          };
          sortCost = perCallRmb;
        } else if (typeof p.input_price === 'number' && p.input_price > 0) {
          const inputUsdPerM = p.input_price * 1_000_000 * mult;
          const outputUsdPerM =
            typeof p.output_price === 'number' && p.output_price >= 0
              ? p.output_price * 1_000_000 * mult
              : 0;
          const inputRmbPerM = round4(inputUsdPerM * rmbPerUsdQuota);
          const outputRmbPerM = round4(outputUsdPerM * rmbPerUsdQuota);
          candidate = {
            modelId,
            providerId,
            providerName,
            pricingType: 'token',
            inputRmbPerM,
            outputRmbPerM,
            rawCurrency: 'USD',
            rawInputPrice: round4(inputUsdPerM),
            rawOutputPrice: round4(outputUsdPerM),
            groupName,
            appliedGroupRatio: mult,
            ...(validGroups.length > 0
              ? {
                  groups: validGroups.map((g) => {
                    const gInUsd = p.input_price! * 1_000_000 * g.mult;
                    const gOutUsd =
                      typeof p.output_price === 'number' && p.output_price >= 0
                        ? p.output_price * 1_000_000 * g.mult
                        : 0;
                    return {
                      name: g.name || plat.platform || 'default',
                      ratio: g.mult,
                      inputRmbPerM: round4(gInUsd * rmbPerUsdQuota),
                      outputRmbPerM: round4(gOutUsd * rmbPerUsdQuota),
                      rawInputPrice: round4(gInUsd),
                      rawOutputPrice: round4(gOutUsd),
                    };
                  }),
                }
              : {}),
            ...(plat.platform ? { vendor: plat.platform } : {}),
            source: 'live',
          };
          sortCost = inputRmbPerM + outputRmbPerM * 0.5;
        }

        if (candidate) {
          const prev = priceByModel.get(modelId);
          if (!prev) {
            priceByModel.set(modelId, { price: candidate, sortCost });
          } else {
            // Merge groups across channels for the same model so every group tier is preserved!
            const mergedMap = new Map<string, NonNullable<RelayModelPrice['groups']>[number]>();
            for (const g of [...(prev.price.groups ?? []), ...(candidate.groups ?? [])]) {
              const existing = mergedMap.get(g.name);
              if (!existing || (g.ratio ?? Infinity) < (existing.ratio ?? Infinity)) {
                mergedMap.set(g.name, g);
              }
            }
            const mergedGroups = Array.from(mergedMap.values()).sort(
              (a, b) => (a.ratio ?? 999) - (b.ratio ?? 999)
            );
            const winner = sortCost < prev.sortCost ? candidate : prev.price;
            priceByModel.set(modelId, {
              price: {
                ...winner,
                ...(mergedGroups.length > 0 ? { groups: mergedGroups } : {}),
              },
              sortCost: Math.min(prev.sortCost, sortCost),
            });
          }
        }
      }
    }
  }

  return {
    models: Array.from(modelSet).sort((a, b) => a.localeCompare(b)),
    prices: Array.from(priceByModel.values()).map((x) => x.price),
  };
}

export interface Sub2ApiUsageParsed {
  balanceRmb: number | null;
  usedRmb: number | null;
  totalRmb: number | null;
  rawBalanceDisplay?: string;
  rawUsedDisplay?: string;
  usageSummary?: RelayProviderProbeSnapshot['usageSummary'];
}

export function parseSub2ApiUsageResponse(
  raw: unknown,
  rmbPerUsdQuota: number
): Sub2ApiUsageParsed | null {
  const obj = raw as {
    isValid?: boolean;
    remaining?: number;
    balance?: number;
    unit?: string;
    quota?: {
      limit?: number;
      remaining?: number;
      used?: number;
      unit?: string;
    };
    usage?: {
      today?: {
        requests?: number;
        total_tokens?: number;
        actual_cost?: number;
        cost?: number;
      };
      total?: {
        requests?: number;
        total_tokens?: number;
        actual_cost?: number;
        cost?: number;
      };
    };
    daily_usage?: Array<{
      date?: string;
      requests?: number;
      input_tokens?: number;
      output_tokens?: number;
      total_tokens?: number;
      actual_cost?: number;
      cost?: number;
    }>;
    model_stats?: Array<{
      model?: string;
      requests?: number;
      total_tokens?: number;
      actual_cost?: number;
      cost?: number;
    }>;
  } | null;

  if (!obj || typeof obj !== 'object') return null;

  const unit = (obj.quota?.unit || obj.unit || 'USD').toUpperCase();
  const mult = unit === 'CNY' || unit === 'RMB' ? 1 : rmbPerUsdQuota;
  const currencyPrefix = unit === 'CNY' || unit === 'RMB' ? '¥' : '$';

  const rawRem =
    typeof obj.remaining === 'number'
      ? obj.remaining
      : typeof obj.quota?.remaining === 'number'
        ? obj.quota.remaining
        : typeof obj.balance === 'number'
          ? obj.balance
          : null;
  const rawLimit = typeof obj.quota?.limit === 'number' ? obj.quota.limit : null;
  const rawUsed =
    typeof obj.quota?.used === 'number'
      ? obj.quota.used
      : typeof obj.usage?.total?.actual_cost === 'number'
        ? obj.usage.total.actual_cost
        : typeof obj.usage?.total?.cost === 'number'
          ? obj.usage.total.cost
          : null;

  const balanceRmb = rawRem !== null && Number.isFinite(rawRem) ? round2(rawRem * mult) : null;
  const usedRmb = rawUsed !== null && Number.isFinite(rawUsed) ? round2(rawUsed * mult) : null;
  const totalRmb =
    rawLimit !== null && Number.isFinite(rawLimit) && rawLimit > 0
      ? round2(rawLimit * mult)
      : balanceRmb !== null && usedRmb !== null
        ? round2(balanceRmb + usedRmb)
        : null;

  const rawBalanceDisplay =
    rawRem !== null && Number.isFinite(rawRem)
      ? rawLimit !== null && rawLimit > 0
        ? `${currencyPrefix}${round2(rawRem)} / ${currencyPrefix}${round2(rawLimit)}${mult !== 1 ? ` (≈¥${balanceRmb})` : ''}`
        : `${currencyPrefix}${round2(rawRem)}${mult !== 1 ? ` (≈¥${balanceRmb})` : ''}`
      : undefined;

  const rawUsedDisplay =
    rawUsed !== null && Number.isFinite(rawUsed)
      ? `${currencyPrefix}${round2(rawUsed)}${mult !== 1 ? ` (≈¥${usedRmb})` : ''}`
      : undefined;

  const byDay: RelayUsageDay[] = [];
  if (Array.isArray(obj.daily_usage)) {
    for (const d of obj.daily_usage) {
      if (!d.date) continue;
      const costRaw = Number(d.actual_cost ?? d.cost ?? 0) || 0;
      byDay.push({
        date: String(d.date).slice(0, 10),
        requests: Number(d.requests) || 0,
        promptTokens: Number(d.input_tokens) || 0,
        completionTokens: Number(d.output_tokens) || 0,
        costRmb: round4(costRaw * mult),
      });
    }
    byDay.sort((a, b) => a.date.localeCompare(b.date));
  }

  const byModel: RelayUsageByModel[] = [];
  if (Array.isArray(obj.model_stats)) {
    for (const m of obj.model_stats) {
      const mId = (m.model || '').trim();
      if (!mId) continue;
      const costRaw = Number(m.actual_cost ?? m.cost ?? 0) || 0;
      byModel.push({
        modelId: mId,
        requests: Number(m.requests) || 0,
        tokens: Number(m.total_tokens) || 0,
        costRmb: round4(costRaw * mult),
      });
    }
    byModel.sort((a, b) => b.costRmb - a.costRmb || b.requests - a.requests);
  }

  const totalRequests =
    Number(obj.usage?.total?.requests) ||
    byDay.reduce((acc, d) => acc + d.requests, 0) ||
    byModel.reduce((acc, m) => acc + m.requests, 0);
  const totalTokens =
    Number(obj.usage?.total?.total_tokens) ||
    byModel.reduce((acc, m) => acc + m.tokens, 0) ||
    byDay.reduce((acc, d) => acc + d.promptTokens + d.completionTokens, 0);
  const totalCostRmb =
    usedRmb !== null
      ? usedRmb
      : round4(
          (Number(obj.usage?.total?.actual_cost ?? obj.usage?.total?.cost ?? 0) || 0) * mult
        );

  const hasUsage = totalRequests > 0 || byDay.length > 0 || byModel.length > 0;
  return {
    balanceRmb,
    usedRmb,
    totalRmb,
    rawBalanceDisplay,
    rawUsedDisplay,
    usageSummary: hasUsage
      ? {
          periodLabel: '令牌累计用量',
          totalRequests,
          totalTokens,
          totalCostRmb,
          byDay,
          byModel,
        }
      : undefined,
  };
}

export function parseSub2ApiPublicPricing(
  publicPricingRaw: unknown,
  catalogRaw: unknown,
  providerId: string,
  providerName: string,
  rmbPerUsdQuota: number
): { models: string[]; prices: RelayModelPrice[]; groupRatios: Record<string, number> } {
  const pubObj = publicPricingRaw as {
    data?: Array<{
      name?: string;
      description?: string;
      platforms?: Array<{
        platform?: string;
        groups?: Array<{
          name?: string;
          platform?: string;
          rate_multiplier?: number;
          allow_image_generation?: boolean;
          image_rate_independent?: boolean;
          image_price_1k?: number | null;
          image_price_2k?: number | null;
          image_price_4k?: number | null;
          supported_models?: string[];
        }>;
        supported_models?: Array<{
          name?: string;
          platform?: string;
          pricing?: {
            billing_mode?: string;
            input_price?: number | null;
            output_price?: number | null;
            per_request_price?: number | null;
          } | null;
        }>;
      }>;
    }>;
  } | null;

  const catObj = catalogRaw as {
    data?: Array<{
      model_name?: string;
      quota_type?: number;
      model_ratio?: number;
      model_price?: number;
      completion_ratio?: number;
      description?: string;
      tags?: string | string[];
      supported_endpoint_types?: string[];
    }>;
  } | null;

  const catalogByModel = new Map<
    string,
    {
      quota_type?: number;
      model_ratio?: number;
      model_price?: number;
      completion_ratio?: number;
      description?: string;
      tags?: string[];
      endpoints?: string[];
    }
  >();

  if (catObj && Array.isArray(catObj.data)) {
    for (const item of catObj.data) {
      const name = (item.model_name || '').trim();
      if (!name) continue;
      const tags = Array.isArray(item.tags)
        ? item.tags.map((t) => String(t).trim()).filter(Boolean)
        : typeof item.tags === 'string'
          ? item.tags.split(',').map((t) => t.trim()).filter(Boolean)
          : undefined;
      const endpoints = Array.isArray(item.supported_endpoint_types)
        ? item.supported_endpoint_types.map((e) => String(e).trim()).filter(Boolean)
        : undefined;
      catalogByModel.set(name, {
        quota_type: item.quota_type,
        model_ratio: item.model_ratio,
        model_price: item.model_price,
        completion_ratio: item.completion_ratio,
        description: item.description?.trim() || undefined,
        tags: tags && tags.length > 0 ? tags : undefined,
        endpoints: endpoints && endpoints.length > 0 ? endpoints : undefined,
      });
    }
  }

  if (!pubObj || !Array.isArray(pubObj.data)) {
    return { models: [], prices: [], groupRatios: {} };
  }

  const modelSet = new Set<string>();
  const groupRatios: Record<string, number> = {};
  const tokenPriceByModel = new Map<string, { price: RelayModelPrice; sortCost: number }>();
  const imageVariantPrices: RelayModelPrice[] = [];
  const seenImageVariant = new Set<string>();

  for (const channel of pubObj.data) {
    const channelDesc = (channel.description || '').trim() || undefined;
    for (const plat of channel.platforms ?? []) {
      const platName = (plat.platform || '').trim();
      const inlinePricingByModel = new Map<
        string,
        {
          billing_mode?: string;
          input_price?: number | null;
          output_price?: number | null;
          per_request_price?: number | null;
        }
      >();
      for (const sm of plat.supported_models ?? []) {
        const smName = (sm.name || '').trim();
        if (!smName) continue;
        modelSet.add(smName);
        if (sm.pricing) inlinePricingByModel.set(smName, sm.pricing);
      }

      for (const g of plat.groups ?? []) {
        const gName = (g.name || channel.name || platName || 'default').trim();
        const mult =
          typeof g.rate_multiplier === 'number' && Number.isFinite(g.rate_multiplier) && g.rate_multiplier > 0
            ? g.rate_multiplier
            : 1;
        if (gName) {
          groupRatios[gName] = mult;
        }

        const groupModels =
          Array.isArray(g.supported_models) && g.supported_models.length > 0
            ? g.supported_models
            : (plat.supported_models ?? []).map((x) => x.name || '').filter(Boolean);

        const imageTiers: Array<{ variant: string; price: number }> = [];
        if (g.allow_image_generation && g.image_rate_independent) {
          if (typeof g.image_price_1k === 'number' && g.image_price_1k > 0) {
            imageTiers.push({ variant: '1K', price: g.image_price_1k });
          }
          if (typeof g.image_price_2k === 'number' && g.image_price_2k > 0) {
            imageTiers.push({ variant: '2K', price: g.image_price_2k });
          }
          if (typeof g.image_price_4k === 'number' && g.image_price_4k > 0) {
            imageTiers.push({ variant: '4K', price: g.image_price_4k });
          }
        }

        for (const rawModelId of groupModels) {
          const modelId = (rawModelId || '').trim();
          if (!modelId) continue;
          modelSet.add(modelId);

          if (imageTiers.length > 0) {
            for (const tier of imageTiers) {
              const key = `${modelId}::${tier.variant}::${gName}`;
              if (seenImageVariant.has(key)) continue;
              seenImageVariant.add(key);
              const perCallRmb = round4(tier.price * rmbPerUsdQuota);
              imageVariantPrices.push({
                modelId,
                variant: tier.variant,
                providerId,
                providerName,
                pricingType: 'per_call',
                perCallRmb,
                priceUnit: '张',
                rawCurrency: 'USD',
                rawPerCallPrice: round4(tier.price),
                groupName: `${gName} (${tier.variant})`,
                appliedGroupRatio: mult,
                groups: [
                  {
                    name: gName,
                    ratio: mult,
                    description: channelDesc,
                    perCallRmb,
                    rawPerCallPrice: round4(tier.price),
                  },
                ],
                ...(platName ? { vendor: platName } : {}),
                source: 'live',
              });
            }
            continue;
          }

          const inlineP = inlinePricingByModel.get(modelId);
          const cat = catalogByModel.get(modelId);
          let candidate: RelayModelPrice | null = null;
          let sortCost = Number.MAX_SAFE_INTEGER;

          if (inlineP && typeof inlineP.input_price === 'number' && inlineP.input_price > 0) {
            const inputUsdPerM = inlineP.input_price * 1_000_000 * mult;
            const outputUsdPerM =
              typeof inlineP.output_price === 'number' && inlineP.output_price > 0
                ? inlineP.output_price * 1_000_000 * mult
                : inputUsdPerM;
            const inputRmbPerM = round4(inputUsdPerM * rmbPerUsdQuota);
            const outputRmbPerM = round4(outputUsdPerM * rmbPerUsdQuota);
            candidate = {
              modelId,
              providerId,
              providerName,
              pricingType: 'token',
              inputRmbPerM,
              outputRmbPerM,
              rawCurrency: 'USD',
              rawInputPrice: round4(inputUsdPerM),
              rawOutputPrice: round4(outputUsdPerM),
              groupName: `${gName} (${mult}x)`,
              appliedGroupRatio: mult,
              groups: [
                {
                  name: gName,
                  ratio: mult,
                  description: channelDesc,
                  inputRmbPerM,
                  outputRmbPerM,
                  rawInputPrice: round4(inputUsdPerM),
                  rawOutputPrice: round4(outputUsdPerM),
                },
              ],
              ...(platName ? { vendor: platName } : {}),
              source: 'live',
            };
            sortCost = inputRmbPerM + outputRmbPerM * 0.5;
          } else if (cat) {
            const isPerCall = cat.quota_type === 1 || ((Number(cat.model_price) || 0) > 0 && !(Number(cat.model_ratio) > 0));
            if (isPerCall && (Number(cat.model_price) || 0) > 0) {
              const perCallUsd = Number(cat.model_price) * mult;
              const perCallRmb = round4(perCallUsd * rmbPerUsdQuota);
              candidate = {
                modelId,
                providerId,
                providerName,
                pricingType: 'per_call',
                perCallRmb,
                priceUnit: '次',
                rawCurrency: 'USD',
                rawPerCallPrice: round4(perCallUsd),
                groupName: `${gName} (${mult}x)`,
                appliedGroupRatio: mult,
                groups: [
                  {
                    name: gName,
                    ratio: mult,
                    description: channelDesc,
                    perCallRmb,
                    rawPerCallPrice: round4(perCallUsd),
                  },
                ],
                ...(platName ? { vendor: platName } : {}),
                ...(cat.description ? { description: cat.description } : {}),
                ...(cat.tags ? { tags: cat.tags } : {}),
                ...(cat.endpoints ? { endpoints: cat.endpoints } : {}),
                source: 'live',
              };
              sortCost = perCallRmb;
            } else if ((Number(cat.model_ratio) || 0) > 0) {
              const modelRatio = Number(cat.model_ratio);
              const completionRatio =
                Number(cat.completion_ratio) > 0 ? Number(cat.completion_ratio) : 1;
              const inputUsdPerM = modelRatio * 2 * mult;
              const outputUsdPerM = inputUsdPerM * completionRatio;
              const inputRmbPerM = round4(inputUsdPerM * rmbPerUsdQuota);
              const outputRmbPerM = round4(outputUsdPerM * rmbPerUsdQuota);
              candidate = {
                modelId,
                providerId,
                providerName,
                pricingType: 'token',
                inputRmbPerM,
                outputRmbPerM,
                rawCurrency: 'USD',
                rawInputPrice: round4(inputUsdPerM),
                rawOutputPrice: round4(outputUsdPerM),
                groupName: `${gName} (${mult}x)`,
                appliedGroupRatio: mult,
                groups: [
                  {
                    name: gName,
                    ratio: mult,
                    description: channelDesc,
                    inputRmbPerM,
                    outputRmbPerM,
                    rawInputPrice: round4(inputUsdPerM),
                    rawOutputPrice: round4(outputUsdPerM),
                  },
                ],
                ...(platName ? { vendor: platName } : {}),
                ...(cat.description ? { description: cat.description } : {}),
                ...(cat.tags ? { tags: cat.tags } : {}),
                ...(cat.endpoints ? { endpoints: cat.endpoints } : {}),
                source: 'live',
              };
              sortCost = inputRmbPerM + outputRmbPerM * 0.5;
            }
          }

          if (candidate) {
            const prev = tokenPriceByModel.get(modelId);
            if (!prev) {
              tokenPriceByModel.set(modelId, { price: candidate, sortCost });
            } else {
              const mergedMap = new Map<string, NonNullable<RelayModelPrice['groups']>[number]>();
              for (const grp of [...(prev.price.groups ?? []), ...(candidate.groups ?? [])]) {
                const existing = mergedMap.get(grp.name);
                if (!existing || (grp.ratio ?? Infinity) < (existing.ratio ?? Infinity)) {
                  mergedMap.set(grp.name, grp);
                }
              }
              const mergedGroups = Array.from(mergedMap.values()).sort(
                (a, b) => (a.ratio ?? 999) - (b.ratio ?? 999)
              );
              const winner = sortCost < prev.sortCost ? candidate : prev.price;
              tokenPriceByModel.set(modelId, {
                price: {
                  ...winner,
                  ...(mergedGroups.length > 0 ? { groups: mergedGroups } : {}),
                },
                sortCost: Math.min(prev.sortCost, sortCost),
              });
            }
          }
        }
      }
    }
  }

  return {
    models: Array.from(modelSet).sort((a, b) => a.localeCompare(b)),
    prices: [...Array.from(tokenPriceByModel.values()).map((x) => x.price), ...imageVariantPrices],
    groupRatios,
  };
}

export function parseZhiheModelPricingList(
  raw: unknown,
  modelId: string,
  providerId: string,
  providerName: string
): RelayModelPrice[] {
  const obj = raw as {
    channel_groups?: Array<{
      group_name?: string;
      is_active?: boolean;
      excluded_for_this_key?: boolean;
      billing_method?: string;
      base_price?: number;
      min_price?: number;
      input_token_price?: number;
      output_token_price?: number;
      current_time_discount?: number;
      option_prices?: Array<{
        param_name?: string;
        option_value?: string;
        option_label?: string;
        final_price?: number;
      }>;
    }>;
  } | null;

  const groups = (obj?.channel_groups ?? []).filter((g) => !g.excluded_for_this_key);
  if (groups.length === 0) return [];

  const active = groups.filter((g) => g.is_active);
  const candidates = active.length > 0 ? active : groups;

  // Handle per-second video models with per-resolution option_prices (dedupe by resolution, keep cheapest active channel)
  const perSecGroups = candidates.filter((ch) => (ch.billing_method || '').trim() === '按秒');
  if (perSecGroups.length > 0) {
    const bestByRes = new Map<string, { price: RelayModelPrice; secRmb: number }>();
    let fallbackBest: { price: RelayModelPrice; secRmb: number } | null = null;

    for (const ch of perSecGroups) {
      const gName = (ch.group_name || '').trim() || undefined;
      const resOpts = (ch.option_prices ?? []).filter(
        (o) => (o.param_name || '').toLowerCase() === 'resolution' && Number(o.final_price) > 0
      );
      if (resOpts.length > 0) {
        for (const opt of resOpts) {
          const resLabel = String(opt.option_value || opt.option_label || '').trim().toUpperCase();
          const secRmb = round4(Number(opt.final_price));
          if (!resLabel || secRmb <= 0) continue;
          const rmb5s = round4(secRmb * 5);
          const item: RelayModelPrice = {
            modelId,
            variant: resLabel,
            providerId,
            providerName,
            pricingType: 'per_call',
            perCallRmb: rmb5s,
            perSecondRmb: secRmb,
            priceUnit: '5秒',
            rawCurrency: 'CNY',
            rawPerCallPrice: rmb5s,
            groupName: [gName, `${resLabel} · ¥${secRmb}/秒 (按5秒折算)`].filter(Boolean).join(' · '),
            source: 'live',
          };
          const prev = bestByRes.get(resLabel);
          if (!prev || secRmb < prev.secRmb) {
            bestByRes.set(resLabel, { price: item, secRmb });
          }
        }
      } else {
        const secRmb = round4(Number(ch.min_price) > 0 ? Number(ch.min_price) : Number(ch.base_price) || 0);
        if (secRmb <= 0) continue;
        const rmb5s = round4(secRmb * 5);
        const item: RelayModelPrice = {
          modelId,
          providerId,
          providerName,
          pricingType: 'per_call',
          perCallRmb: rmb5s,
          perSecondRmb: secRmb,
          priceUnit: '5秒',
          rawCurrency: 'CNY',
          rawPerCallPrice: rmb5s,
          groupName: [gName, `¥${secRmb}/秒 (按5秒折算)`].filter(Boolean).join(' · '),
          source: 'live',
        };
        if (!fallbackBest || secRmb < fallbackBest.secRmb) {
          fallbackBest = { price: item, secRmb };
        }
      }
    }

    if (bestByRes.size > 0) {
      return Array.from(bestByRes.values())
        .sort((a, b) => a.secRmb - b.secRmb)
        .map((x) => x.price);
    }
    if (fallbackBest) return [fallbackBest.price];
  }

  let best: { price: RelayModelPrice; sortCost: number } | null = null;
  const collectedChannelGroups: Array<{
    sortCost: number;
    entry: NonNullable<RelayModelPrice['groups']>[number];
  }> = [];

  for (const ch of candidates) {
    const discount =
      typeof ch.current_time_discount === 'number' && ch.current_time_discount > 0
        ? ch.current_time_discount
        : 1;
    const method = (ch.billing_method || '').trim();
    const gName = (ch.group_name || '').trim() || undefined;

    if (method === '按次') {
      const rawPerCall = Number(ch.min_price) > 0 ? Number(ch.min_price) : Number(ch.base_price) || 0;
      if (rawPerCall <= 0) continue;
      // Note: Zhihe min_price/base_price already reflects active time slot discount
      const perCallRmb = round4(rawPerCall);
      if (gName) {
        collectedChannelGroups.push({
          sortCost: perCallRmb,
          entry: {
            name: gName,
            perCallRmb,
            rawPerCallPrice: perCallRmb,
            ...(discount < 1 ? { description: `当前时段 ${Math.round(discount * 100)}% 折` } : {}),
          },
        });
      }
      const item: RelayModelPrice = {
        modelId,
        providerId,
        providerName,
        pricingType: 'per_call',
        perCallRmb,
        priceUnit: '次',
        rawCurrency: 'CNY',
        rawPerCallPrice: perCallRmb,
        groupName: gName,
        source: 'live',
      };
      if (!best || perCallRmb < best.sortCost) {
        best = { price: item, sortCost: perCallRmb };
      }
    } else if (method === '按token' || Number(ch.input_token_price) > 0) {
      const inp = (Number(ch.input_token_price) || 0) * discount;
      const outp = (Number(ch.output_token_price) || 0) * discount;
      if (inp <= 0 && outp <= 0) continue;
      const inputRmbPerM = round4(inp);
      const outputRmbPerM = round4(outp);
      const sortCost = inputRmbPerM + outputRmbPerM * 0.5;
      if (gName) {
        collectedChannelGroups.push({
          sortCost,
          entry: {
            name: gName,
            inputRmbPerM,
            outputRmbPerM,
            rawInputPrice: inputRmbPerM,
            rawOutputPrice: outputRmbPerM,
            ...(discount < 1 ? { description: `当前时段 ${Math.round(discount * 100)}% 折` } : {}),
          },
        });
      }
      const item: RelayModelPrice = {
        modelId,
        providerId,
        providerName,
        pricingType: 'token',
        inputRmbPerM,
        outputRmbPerM,
        rawCurrency: 'CNY',
        rawInputPrice: inputRmbPerM,
        rawOutputPrice: outputRmbPerM,
        groupName: gName,
        source: 'live',
      };
      if (!best || sortCost < best.sortCost) {
        best = { price: item, sortCost };
      }
    }
  }

  if (!best) return [];
  if (collectedChannelGroups.length > 0) {
    const dedup = new Map<string, { sortCost: number; entry: NonNullable<RelayModelPrice['groups']>[number] }>();
    for (const cg of collectedChannelGroups) {
      const prev = dedup.get(cg.entry.name);
      if (!prev || cg.sortCost < prev.sortCost) {
        dedup.set(cg.entry.name, cg);
      }
    }
    const sortedGroups = Array.from(dedup.values())
      .sort((a, b) => a.sortCost - b.sortCost)
      .map((x) => x.entry);
    return [{ ...best.price, groups: sortedGroups }];
  }
  return [best.price];
}

export function parseZhiheModelPricing(
  raw: unknown,
  modelId: string,
  providerId: string,
  providerName: string
): RelayModelPrice | null {
  return parseZhiheModelPricingList(raw, modelId, providerId, providerName)[0] ?? null;
}

export function parseByyModelsResponse(
  raw: unknown,
  providerId: string,
  providerName: string
): { models: string[]; prices: RelayModelPrice[] } {
  const obj = raw as {
    data?: Array<{
      id?: string;
      display_name?: string;
      output?: string;
      pricing?: {
        minimumCredits?: number;
        perSecond?: Array<{ resolution?: string; credits?: number; audioCredits?: number }>;
        perOutput?: Array<{ quality?: string; credits?: number }>;
      };
    }>;
  } | null;

  if (!obj || !Array.isArray(obj.data)) return { models: [], prices: [] };
  const models: string[] = [];
  const prices: RelayModelPrice[] = [];

  for (const m of obj.data) {
    const id = (m.id || '').trim();
    if (!id) continue;
    models.push(id);

    const perOut = m.pricing?.perOutput ?? [];
    const perSec = m.pricing?.perSecond ?? [];
    const minCr = Number(m.pricing?.minimumCredits) || 0;
    const minNote = minCr > 0 ? `最低¥${round4(minCr * 0.01)}` : '';

    if (perOut.length > 0) {
      for (const tier of perOut) {
        const credits = Number(tier.credits) || 0;
        if (credits <= 0) continue;
        const rmb = round4(credits * 0.01);
        const qLabel = (tier.quality || 'standard').trim();
        prices.push({
          modelId: id,
          variant: qLabel !== 'standard' ? qLabel : undefined,
          providerId,
          providerName,
          pricingType: 'per_call',
          perCallRmb: rmb,
          priceUnit: '张',
          rawCurrency: 'CNY',
          rawPerCallPrice: rmb,
          groupName: `${qLabel === 'standard' ? '标准画质' : qLabel} (1积分=¥0.01)`,
          source: 'live',
        });
      }
    } else if (perSec.length > 0) {
      for (const tier of perSec) {
        const creditsPerSec = Number(tier.credits) || 0;
        if (creditsPerSec <= 0) continue;
        const resLabel = (tier.resolution || '默认').trim();
        const rmbPerSec = round4(creditsPerSec * 0.01);
        const rmb5s = round4(rmbPerSec * 5);
        prices.push({
          modelId: id,
          variant: resLabel,
          providerId,
          providerName,
          pricingType: 'per_call',
          perCallRmb: rmb5s,
          perSecondRmb: rmbPerSec,
          priceUnit: '5秒',
          rawCurrency: 'CNY',
          rawPerCallPrice: rmb5s,
          groupName: [
            `${resLabel} · ¥${rmbPerSec}/秒 (按5秒折算)`,
            minNote,
          ]
            .filter(Boolean)
            .join(' · '),
          source: 'live',
        });
      }
    }
  }

  return { models, prices };
}

export function parseJuhaozhenCapabilities(
  raw: unknown,
  providerId: string,
  providerName: string,
  nowMs = Date.now()
): { models: string[]; prices: RelayModelPrice[]; promoLabel?: string } {
  const obj = raw as {
    pricing?: {
      cnyPerCredit?: number;
      rates?: Record<string, number>;
      activeRates?: Record<string, number>;
      timeSlot?: { name?: string };
      qualityMultipliers?: Record<string, number>;
      qualityModes?: Array<{ id?: string; enabled?: boolean }>;
      promotion?: {
        enabled?: boolean;
        name?: string;
        discountRate?: number;
        startsAt?: string;
        endsAt?: string;
      };
    };
  } | null;

  const pr = obj?.pricing;
  if (!pr) return { models: [], prices: [] };

  const cnyPerCredit = Number(pr.cnyPerCredit) > 0 ? Number(pr.cnyPerCredit) : 0.02;
  const activeRates = pr.activeRates ?? pr.rates ?? {};
  const qMults = pr.qualityMultipliers ?? { fast: 0.4, high: 1, ultra: 2 };
  const enabledModeSet = Array.isArray(pr.qualityModes)
    ? new Set(pr.qualityModes.filter((m) => m.enabled !== false && m.id).map((m) => m.id as string))
    : null;
  const slotName = (pr.timeSlot?.name || '').trim();

  let discount = 1;
  let promoLabel = '';
  if (pr.promotion?.enabled && typeof pr.promotion.discountRate === 'number' && pr.promotion.discountRate > 0) {
    const startOk = !pr.promotion.startsAt || nowMs >= Date.parse(pr.promotion.startsAt);
    const endOk = !pr.promotion.endsAt || nowMs <= Date.parse(pr.promotion.endsAt);
    if (startOk && endOk) {
      discount = pr.promotion.discountRate;
      const zhe = Math.round(discount * 100) / 10;
      promoLabel = `${pr.promotion.name || '活动'}(${zhe}折)`;
    }
  }

  const models: string[] = [];
  const prices: RelayModelPrice[] = [];
  const qualities: Array<{ key: string; label: string }> = [
    { key: 'fast', label: '快速' },
    { key: 'high', label: '高画质' },
    { key: 'ultra', label: '极致' },
  ];

  for (const [res, creditsPerSec] of Object.entries(activeRates)) {
    const baseCr = Number(creditsPerSec) || 0;
    if (baseCr <= 0) continue;
    for (const q of qualities) {
      if (enabledModeSet && !enabledModeSet.has(q.key)) continue;
      const mult = Number(qMults[q.key]);
      if (!Number.isFinite(mult) || mult <= 0) continue;
      const modelId = `minimax-h3-${res.toLowerCase()}-${q.key}`;
      const rmbPerSec = round4(baseCr * mult * discount * cnyPerCredit);
      const rmb5s = round4(baseCr * mult * discount * cnyPerCredit * 5);
      const groupParts = [slotName, promoLabel, `${res}·${q.label}·¥${rmbPerSec}/秒 (按5秒折算)`].filter(Boolean);
      models.push(modelId);
      prices.push({
        modelId,
        variant: `${res}·${q.label}`,
        providerId,
        providerName,
        pricingType: 'per_call',
        perCallRmb: rmb5s,
        perSecondRmb: rmbPerSec,
        priceUnit: '5秒',
        rawCurrency: 'CNY',
        rawPerCallPrice: rmb5s,
        groupName: groupParts.join(' · '),
        source: 'live',
      });
    }
  }

  return { models, prices, promoLabel: promoLabel || undefined };
}

const SHUNYING_OFFICIAL_H3_PRICES: Array<{
  modelId: string;
  variant: string;
  perCallRmb: number;
  groupName: string;
}> = [
  { modelId: 'minimax-h3-reference', variant: '≤1440长边·2-8s', perCallRmb: 0.2, groupName: '卡密统一按次 (参考图·失败退次)' },
  { modelId: 'minimax-h3-tail-frame', variant: '≤1440长边·2-8s', perCallRmb: 0.2, groupName: '卡密统一按次 (首尾帧·失败退次)' },
  { modelId: 'minimax-h3-easy-15s', variant: '1344×768·2-15s', perCallRmb: 0.2, groupName: '卡密统一按次 (15秒档·失败退次)' },
  { modelId: 'minimax-h3-dmad-20s', variant: '1184×672·20s', perCallRmb: 0.2, groupName: '卡密统一按次 (20秒档·失败退次)' },
  { modelId: 'minimax-h3-dmad-30s', variant: '1184×672·30s', perCallRmb: 0.2, groupName: '卡密统一按次 (30秒档·失败退次)' },
  { modelId: 'flashvsr_upscale', variant: '480-1080p超分', perCallRmb: 0.2, groupName: '卡密统一按次 (视频变清晰·失败退次)' },
];

export function parseZhiheUsageResponse(raw: unknown): RelayProviderProbeSnapshot['usageSummary'] | undefined {
  const obj = raw as {
    by_model?: Array<{
      model?: string;
      count?: number;
      cost?: number;
    }>;
    grand_total?: {
      count?: number;
      cost?: number;
    };
  } | null;

  if (!obj || !obj.grand_total) return undefined;
  const byModel: RelayUsageByModel[] = (obj.by_model ?? [])
    .filter((m) => m.model)
    .map((m) => ({
      modelId: String(m.model),
      requests: Number(m.count) || 0,
      tokens: 0,
      costRmb: round4(Number(m.cost) || 0),
    }))
    .sort((a, b) => b.costRmb - a.costRmb)
    .slice(0, 15);

  return {
    periodLabel: '近 30 天算力消费',
    totalRequests: Number(obj.grand_total.count) || 0,
    totalTokens: 0,
    totalCostRmb: round4(Number(obj.grand_total.cost) || 0),
    byDay: [],
    byModel,
  };
}

export function parseOpenRouterModelsResponse(
  raw: unknown,
  providerId: string,
  providerName: string,
  rmbPerUsdQuota: number
): { models: string[]; prices: RelayModelPrice[] } {
  const obj = raw as {
    data?: Array<{
      id?: string;
      description?: string;
      architecture?: { modality?: string };
      pricing?: { prompt?: string | number; completion?: string | number };
    }>;
  } | null;

  if (!obj || !Array.isArray(obj.data)) return { models: [], prices: [] };

  const models: string[] = [];
  const prices: RelayModelPrice[] = [];

  for (const item of obj.data) {
    const id = (item.id || '').trim();
    if (!id) continue;
    models.push(id);

    const promptPerTok = Number(item.pricing?.prompt);
    const compPerTok = Number(item.pricing?.completion);
    if (Number.isFinite(promptPerTok) && promptPerTok >= 0) {
      const inputUsdPerM = promptPerTok * 1_000_000;
      const outputUsdPerM = Number.isFinite(compPerTok) && compPerTok >= 0 ? compPerTok * 1_000_000 : 0;
      const desc = typeof item.description === 'string' && item.description.trim()
        ? item.description.trim().slice(0, 180)
        : undefined;
      const modality = (item.architecture?.modality || '').toLowerCase();
      const extraTags: string[] = [];
      if (modality.includes('image')) extraTags.push('视觉');
      if (modality.includes('audio')) extraTags.push('音频');
      prices.push({
        modelId: id,
        providerId,
        providerName,
        pricingType: 'token',
        inputRmbPerM: round4(inputUsdPerM * rmbPerUsdQuota),
        outputRmbPerM: round4(outputUsdPerM * rmbPerUsdQuota),
        rawCurrency: 'USD',
        rawInputPrice: round4(inputUsdPerM),
        rawOutputPrice: round4(outputUsdPerM),
        ...(desc ? { description: desc } : {}),
        ...(extraTags.length > 0 ? { tags: extraTags } : {}),
        source: 'live',
      });
    }
  }

  return { models, prices };
}

export function parseNewApiUsageLogs(
  raw: unknown,
  rmbPerUsdQuota: number
): {
  totalRequests: number;
  totalTokens: number;
  totalCostRmb: number;
  byDay: RelayUsageDay[];
  byModel: RelayUsageByModel[];
} | null {
  const obj = raw as {
    data?:
      | Array<{
          created_at?: number;
          model_name?: string;
          quota?: number;
          prompt_tokens?: number;
          completion_tokens?: number;
        }>
      | {
          items?: Array<{
            created_at?: number;
            model_name?: string;
            quota?: number;
            prompt_tokens?: number;
            completion_tokens?: number;
          }>;
        };
  } | null;

  const items = Array.isArray(obj?.data)
    ? obj.data
    : Array.isArray(obj?.data?.items)
      ? obj.data.items
      : null;
  if (!items || items.length === 0) return null;

  const dayMap = new Map<string, RelayUsageDay>();
  const modelMap = new Map<string, RelayUsageByModel>();
  let totalRequests = 0;
  let totalTokens = 0;
  let totalCostRmb = 0;

  for (const row of items) {
    const ts = Number(row.created_at) || 0;
    const date = ts > 0 ? new Date(ts * 1000).toISOString().slice(0, 10) : '未知日期';
    const modelId = (row.model_name || 'unknown').trim();
    const promptTokens = Number(row.prompt_tokens) || 0;
    const completionTokens = Number(row.completion_tokens) || 0;
    const tokens = promptTokens + completionTokens;
    // Standard NewAPI/OneAPI unit: 500,000 quota = $1 USD
    const costRmb = ((Number(row.quota) || 0) / 500_000) * rmbPerUsdQuota;

    totalRequests += 1;
    totalTokens += tokens;
    totalCostRmb += costRmb;

    const d = dayMap.get(date) ?? {
      date,
      requests: 0,
      promptTokens: 0,
      completionTokens: 0,
      costRmb: 0,
    };
    d.requests += 1;
    d.promptTokens += promptTokens;
    d.completionTokens += completionTokens;
    d.costRmb = round4(d.costRmb + costRmb);
    dayMap.set(date, d);

    const m = modelMap.get(modelId) ?? { modelId, requests: 0, tokens: 0, costRmb: 0 };
    m.requests += 1;
    m.tokens += tokens;
    m.costRmb = round4(m.costRmb + costRmb);
    modelMap.set(modelId, m);
  }

  return {
    totalRequests,
    totalTokens,
    totalCostRmb: round4(totalCostRmb),
    byDay: Array.from(dayMap.values())
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(-14),
    byModel: Array.from(modelMap.values())
      .sort((a, b) => b.costRmb - a.costRmb)
      .slice(0, 15),
  };
}

function mergeManualModels(
  livePrices: RelayModelPrice[],
  config: RelayProviderConfig
): RelayModelPrice[] {
  const byModel = new Map<string, RelayModelPrice>();
  for (const p of livePrices) {
    const key = p.variant ? `${p.modelId}::${p.variant}` : p.modelId;
    byModel.set(key, p);
  }
  for (const mm of config.manualModels ?? []) {
    if (!mm.modelId.trim()) continue;
    byModel.set(mm.modelId.trim(), {
      modelId: mm.modelId.trim(),
      providerId: config.id,
      providerName: config.name,
      pricingType: mm.pricingType,
      inputRmbPerM: mm.inputRmbPerM,
      outputRmbPerM: mm.outputRmbPerM,
      perCallRmb: mm.perCallRmb,
      rawCurrency: 'CNY',
      source: 'manual',
    });
  }
  return Array.from(byModel.values());
}

function extractOpenAiModels(raw: unknown): string[] {
  const obj = raw as { data?: Array<{ id?: string }> } | null;
  if (!obj || !Array.isArray(obj.data)) return [];
  return Array.from(
    new Set(obj.data.map((m) => (m.id || '').trim()).filter(Boolean))
  ).sort((a, b) => a.localeCompare(b));
}

function getOrigin(baseUrl: string): string {
  try {
    return new URL(baseUrl).origin;
  } catch {
    return baseUrl.replace(/\/v1\/?$/, '').replace(/\/+$/, '');
  }
}

function getHostname(baseUrl: string): string {
  try {
    return new URL(baseUrl).hostname.toLowerCase();
  } catch {
    return '';
  }
}

function getV1ModelsUrl(baseUrl: string): string {
  const clean = baseUrl.replace(/\/+$/, '');
  if (clean.endsWith('/v1')) return `${clean}/models`;
  return `${clean}/v1/models`;
}

async function probeExtraKeysForProvider(
  config: RelayProviderConfig,
  runtimeKeys: RelayRuntimeKey[],
  primarySnap: RelayProviderProbeSnapshot,
  effectiveRate: number
): Promise<RelayKeyProbeSnapshot[]> {
  if (runtimeKeys.length === 0) return [];
  const origin = getOrigin(config.baseUrl);
  const primary = runtimeKeys.find((k) => k.isPrimary) ?? runtimeKeys[0];

  const primaryEntry: RelayKeyProbeSnapshot = {
    keyId: primary.id,
    label: primary.label,
    fingerprint: primary.fingerprint,
    isPrimary: true,
    reachable: primarySnap.reachable,
    balanceRmb: primarySnap.balanceRmb,
    usedRmb: primarySnap.usedRmb,
    rawBalanceDisplay: primarySnap.rawBalanceDisplay,
    rawUsedDisplay: primarySnap.rawUsedDisplay,
    usageRequests: primarySnap.usageSummary?.totalRequests ?? null,
    error: primarySnap.error,
  };

  const secondaryKeys = runtimeKeys.filter((k) => k.id !== primary.id);
  if (secondaryKeys.length === 0) {
    return [primaryEntry];
  }

  const extraSnaps = await Promise.all(
    secondaryKeys.map(async (rk): Promise<RelayKeyProbeSnapshot> => {
      const auth = { Authorization: `Bearer ${rk.apiKey}` };
      const base: RelayKeyProbeSnapshot = {
        keyId: rk.id,
        label: rk.label,
        fingerprint: rk.fingerprint,
        isPrimary: false,
        reachable: false,
      };

      if (config.protocol === 'deepseek') {
        const res = await fetchJsonSafe('https://api.deepseek.com/user/balance', auth, 6000);
        base.reachable = res.ok;
        if (res.ok && res.data) {
          const infos = (res.data as { balance_infos?: Array<{ currency?: string; total_balance?: string }> })
            .balance_infos ?? [];
          const cny = infos.find((i) => i.currency === 'CNY');
          const usd = infos.find((i) => i.currency === 'USD');
          if (cny) {
            const v = round2(Number(cny.total_balance) || 0);
            base.balanceRmb = v;
            base.rawBalanceDisplay = `¥${v}`;
          } else if (usd) {
            const u = Number(usd.total_balance) || 0;
            base.balanceRmb = round2(u * effectiveRate);
            base.rawBalanceDisplay = `$${round2(u)} (≈¥${round2(u * effectiveRate)})`;
          }
        } else {
          base.error = `HTTP ${res.status || '超时'}`;
        }
        return base;
      }

      if (config.protocol === 'zhihe') {
        const [bRes, uRes] = await Promise.all([
          fetchJsonSafe(`${origin}/v1/skills/balance`, auth, 6000),
          fetchJsonSafe(`${origin}/v1/skills/usage?days=30`, auth, 6000),
        ]);
        base.reachable = bRes.ok || uRes.ok;
        if (bRes.ok && bRes.data) {
          const b = bRes.data as { balance?: number; unit?: string; api_key_quota?: { used?: number } };
          if (typeof b.balance === 'number') {
            base.balanceRmb = round2(b.balance);
            base.rawBalanceDisplay = `¥${round2(b.balance)}`;
          }
          if (typeof b.api_key_quota?.used === 'number') {
            const used = round2(b.api_key_quota.used);
            base.usedRmb = used;
            base.rawUsedDisplay = `${used} ${b.unit || '算力'}`;
          }
        }
        if (uRes.ok && uRes.data) {
          const usg = parseZhiheUsageResponse(uRes.data);
          if (usg) base.usageRequests = usg.totalRequests;
        }
        if (!base.reachable) base.error = `HTTP ${bRes.status || '超时'}`;
        return base;
      }

      if (config.protocol === 'newapi') {
        const tRes = await fetchJsonSafe(`${origin}/api/usage/token/`, auth, 6000);
        if (tRes.ok && tRes.data) {
          const td = (tRes.data as {
            data?: {
              total_used?: number;
              total_available?: number;
              unlimited_quota?: boolean;
              user_quota?: {
                total_available?: number;
                total_used?: number;
              };
            };
          }).data;
          if (td) {
            base.reachable = true;
            const usedUsd = (Number(td.total_used) || 0) / 500_000;
            base.usedRmb = round2(usedUsd * effectiveRate);
            base.rawUsedDisplay = `$${round2(usedUsd)} (≈¥${round2(usedUsd * effectiveRate)})`;
            if (td.unlimited_quota) {
              if (td.user_quota && typeof td.user_quota.total_available === 'number') {
                const remUsd = td.user_quota.total_available / 500_000;
                base.balanceRmb = round2(remUsd * effectiveRate);
                base.rawBalanceDisplay = `$${round2(remUsd)} (≈¥${round2(remUsd * effectiveRate)})`;
              } else {
                base.rawBalanceDisplay = '不限额令牌';
              }
            } else if (typeof td.total_available === 'number') {
              const remUsd = td.total_available / 500_000;
              base.balanceRmb = round2(remUsd * effectiveRate);
              base.rawBalanceDisplay = `$${round2(remUsd)} (≈¥${round2(remUsd * effectiveRate)})`;
            }
            return base;
          }
        }
        // Fallback: verify key via /v1/models
        const mRes = await fetchJsonSafe(getV1ModelsUrl(config.baseUrl), auth, 5000);
        base.reachable = mRes.ok;
        base.rawBalanceDisplay = mRes.ok ? '可用（未开放单令牌余额）' : undefined;
        if (!mRes.ok) base.error = `HTTP ${mRes.status || tRes.status || '超时'}`;
        return base;
      }

      if (config.protocol === 'sub2api') {
        const uRes = await fetchJsonSafe(`${origin}/v1/usage`, auth, 10_000);
        if (uRes.ok && uRes.data) {
          const parsed = parseSub2ApiUsageResponse(uRes.data, effectiveRate);
          if (parsed) {
            base.reachable = true;
            base.balanceRmb = parsed.balanceRmb;
            base.usedRmb = parsed.usedRmb;
            base.rawBalanceDisplay = parsed.rawBalanceDisplay;
            base.rawUsedDisplay = parsed.rawUsedDisplay;
            if (parsed.usageSummary) {
              base.usageRequests = parsed.usageSummary.totalRequests;
            }
            return base;
          }
        }
        const mRes = await fetchJsonSafe(getV1ModelsUrl(config.baseUrl), auth, 6000);
        base.reachable = mRes.ok;
        base.rawBalanceDisplay = mRes.ok ? '可用（未返回额度）' : undefined;
        if (!mRes.ok) base.error = `HTTP ${uRes.status || mRes.status || '超时'}`;
        return base;
      }

      if (config.protocol === 'openrouter') {
        const kRes = await fetchJsonSafe('https://openrouter.ai/api/v1/auth/key', auth, 6000);
        base.reachable = kRes.ok;
        if (kRes.ok && kRes.data) {
          const d = (kRes.data as { data?: { limit?: number | null; usage?: number } }).data;
          if (d && typeof d.usage === 'number') {
            base.usedRmb = round2(d.usage * effectiveRate);
            base.rawUsedDisplay = `$${round2(d.usage)}`;
            if (typeof d.limit === 'number') {
              const rem = Math.max(0, d.limit - d.usage);
              base.balanceRmb = round2(rem * effectiveRate);
              base.rawBalanceDisplay = `$${round2(rem)} / $${round2(d.limit)}`;
            }
          }
        } else {
          base.error = `HTTP ${kRes.status || '超时'}`;
        }
        return base;
      }

      const mRes = await fetchJsonSafe(getV1ModelsUrl(config.baseUrl), auth, 5000);
      base.reachable = mRes.ok || primarySnap.reachable;
      return base;
    })
  );

  return [primaryEntry, ...extraSnaps];
}

export async function probeSingleRelayProvider(
  config: RelayProviderConfig,
  secret: RelaySecretRecord,
  runtimeKeys: RelayRuntimeKey[] = []
): Promise<RelayProviderProbeSnapshot> {
  const checkedAt = new Date().toISOString();
  const started = Date.now();
  const apiKey = secret.apiKey?.trim() || '';
  const accessToken = secret.accessToken?.trim() || '';
  const userId = secret.userId?.trim() || config.userId?.trim() || '';
  const rate = config.rmbPerUsdQuota > 0 ? config.rmbPerUsdQuota : 7.25;

  const baseSnap: RelayProviderProbeSnapshot = {
    providerId: config.id,
    checkedAt,
    reachable: false,
    latencyMs: 0,
    capabilities: {
      balance: 'unsupported',
      models: 'unsupported',
      pricing: config.manualModels?.length ? 'manual' : 'unsupported',
      usage: 'unsupported',
    },
    balanceRmb: null,
    usedRmb: null,
    totalRmb: null,
    rawBalanceDisplay: '暂不支持 Key 直查',
    modelCount: 0,
    models: [],
    modelPrices: mergeManualModels([], config),
  };

  // ---- 1. DeepSeek Official ----
  if (config.protocol === 'deepseek') {
    if (!apiKey) {
      return { ...baseSnap, error: '未配置 DeepSeek API Key' };
    }
    const auth = { Authorization: `Bearer ${apiKey}` };
    const [balRes, modRes] = await Promise.all([
      fetchJsonSafe('https://api.deepseek.com/user/balance', auth),
      fetchJsonSafe('https://api.deepseek.com/v1/models', auth),
    ]);

    baseSnap.latencyMs = Math.max(balRes.latencyMs, modRes.latencyMs);
    baseSnap.reachable = balRes.ok || modRes.ok;

    if (balRes.ok && balRes.data) {
      const balData = balRes.data as {
        is_available?: boolean;
        balance_infos?: Array<{ currency?: string; total_balance?: string }>;
      };
      const infos = balData.balance_infos ?? [];
      const cnyInfo = infos.find((i) => i.currency === 'CNY');
      const usdInfo = infos.find((i) => i.currency === 'USD');
      if (cnyInfo) {
        const cny = Number(cnyInfo.total_balance) || 0;
        baseSnap.balanceRmb = round2(cny);
        baseSnap.rawBalanceDisplay = `¥${round2(cny)}`;
        baseSnap.capabilities.balance = 'live';
      } else if (usdInfo) {
        const usd = Number(usdInfo.total_balance) || 0;
        baseSnap.balanceRmb = round2(usd * rate);
        baseSnap.rawBalanceDisplay = `$${round2(usd)} (≈¥${round2(usd * rate)})`;
        baseSnap.capabilities.balance = 'live';
      }
    }

    if (modRes.ok) {
      baseSnap.models = extractOpenAiModels(modRes.data);
      baseSnap.modelCount = baseSnap.models.length;
      baseSnap.capabilities.models = 'live';
    }

    baseSnap.modelPrices = mergeManualModels(toOfficialPriceItems(DEEPSEEK_OFFICIAL_PRICES, config), config);
    baseSnap.capabilities.pricing = 'live';
    baseSnap.capabilities.usage = 'unsupported';
    if (!baseSnap.reachable) {
      baseSnap.error = `DeepSeek 接口探测失败（HTTP ${balRes.status || modRes.status || '超时'}）`;
    }
    baseSnap.keySnapshots = await probeExtraKeysForProvider(config, runtimeKeys, baseSnap, rate);
    return baseSnap;
  }

  // ---- 2. OpenRouter (supports public model & price catalog even without API key) ----
  if (config.protocol === 'openrouter') {
    const auth: Record<string, string> = apiKey ? { Authorization: `Bearer ${apiKey}` } : {};
    const [credRes, keyRes, modRes] = await Promise.all([
      apiKey
        ? fetchJsonSafe('https://openrouter.ai/api/v1/credits', auth)
        : Promise.resolve({ ok: false, status: 0, data: null, latencyMs: 0 }),
      apiKey
        ? fetchJsonSafe('https://openrouter.ai/api/v1/auth/key', auth)
        : Promise.resolve({ ok: false, status: 0, data: null, latencyMs: 0 }),
      fetchJsonSafe('https://openrouter.ai/api/v1/models', auth, 10_000),
    ]);

    baseSnap.latencyMs = Math.max(credRes.latencyMs, keyRes.latencyMs, modRes.latencyMs);
    baseSnap.reachable = credRes.ok || keyRes.ok || modRes.ok;

    if (credRes.ok && credRes.data) {
      const d = (credRes.data as { data?: { total_credits?: number; total_usage?: number } }).data;
      if (d && typeof d.total_credits === 'number') {
        const totalUsd = d.total_credits;
        const usedUsd = Number(d.total_usage) || 0;
        const remUsd = Math.max(0, totalUsd - usedUsd);
        baseSnap.totalRmb = round2(totalUsd * rate);
        baseSnap.usedRmb = round2(usedUsd * rate);
        baseSnap.balanceRmb = round2(remUsd * rate);
        baseSnap.rawBalanceDisplay = `$${round2(remUsd)} (≈¥${round2(remUsd * rate)})`;
        baseSnap.rawUsedDisplay = `$${round2(usedUsd)}`;
        baseSnap.capabilities.balance = 'live';
        baseSnap.capabilities.usage = 'live';
      }
    } else if (keyRes.ok && keyRes.data) {
      const d = (keyRes.data as { data?: { limit?: number | null; usage?: number } }).data;
      if (d && typeof d.usage === 'number') {
        baseSnap.usedRmb = round2(d.usage * rate);
        baseSnap.rawUsedDisplay = `$${round2(d.usage)}`;
        if (typeof d.limit === 'number') {
          const rem = Math.max(0, d.limit - d.usage);
          baseSnap.balanceRmb = round2(rem * rate);
          baseSnap.totalRmb = round2(d.limit * rate);
          baseSnap.rawBalanceDisplay = `$${round2(rem)} / $${round2(d.limit)}`;
        } else {
          baseSnap.rawBalanceDisplay = `已用 $${round2(d.usage)}（未设上限）`;
        }
        baseSnap.capabilities.balance = 'live';
        baseSnap.capabilities.usage = 'live';
      }
    } else if (!apiKey) {
      baseSnap.rawBalanceDisplay = '未配 Key（已拉取公开实时价；配 sk-or-v1 Key 可查余额）';
    }

    if (modRes.ok) {
      const parsed = parseOpenRouterModelsResponse(modRes.data, config.id, config.name, rate);
      baseSnap.models = parsed.models;
      baseSnap.modelCount = parsed.models.length;
      baseSnap.modelPrices = mergeManualModels(parsed.prices, config);
      baseSnap.capabilities.models = 'live';
      baseSnap.capabilities.pricing = parsed.prices.length > 0 ? 'live' : baseSnap.capabilities.pricing;
    }

    if (!baseSnap.reachable) {
      baseSnap.error = `OpenRouter 探测失败（HTTP ${credRes.status || modRes.status || '超时'}）`;
    }
    baseSnap.keySnapshots = await probeExtraKeysForProvider(config, runtimeKeys, baseSnap, rate);
    return baseSnap;
  }

  // ---- 3. 智核 AI 超市 (LK888 / LK666 Native Skills API) ----
  if (config.protocol === 'zhihe') {
    if (!apiKey) {
      return { ...baseSnap, error: '未配置智核 AI API Key' };
    }
    const origin = getOrigin(config.baseUrl);
    const auth = { Authorization: `Bearer ${apiKey}` };
    const [balRes, usgRes, modRes] = await Promise.all([
      fetchJsonSafe(`${origin}/v1/skills/balance`, auth, 8000),
      fetchJsonSafe(`${origin}/v1/skills/usage?days=30`, auth, 8000),
      fetchJsonSafe(`${origin}/v1/skills/models`, auth, 10_000),
    ]);

    baseSnap.reachable = balRes.ok || modRes.ok || usgRes.ok;

    if (balRes.ok && balRes.data) {
      const b = balRes.data as {
        balance?: number;
        unit?: string;
        api_key_quota?: { limit?: number; used?: number };
      };
      if (typeof b.balance === 'number') {
        const bal = round2(b.balance);
        const used = round2(Number(b.api_key_quota?.used) || 0);
        baseSnap.balanceRmb = bal;
        baseSnap.usedRmb = used;
        baseSnap.totalRmb = round2(bal + used);
        baseSnap.rawBalanceDisplay = `¥${bal} (${bal} ${b.unit || '算力'})`;
        baseSnap.rawUsedDisplay = `${used} ${b.unit || '算力'}`;
        baseSnap.capabilities.balance = 'live';
        baseSnap.capabilities.usage = 'live';
      }
    }

    const usageSummary = usgRes.ok ? parseZhiheUsageResponse(usgRes.data) : undefined;
    if (usageSummary) {
      baseSnap.usageSummary = usageSummary;
      baseSnap.capabilities.usage = 'live';
    }

    let modelIds: string[] = [];
    if (modRes.ok && modRes.data) {
      const rawModels = Array.isArray(modRes.data)
        ? (modRes.data as Array<{ name?: string; id?: string }>)
        : Array.isArray((modRes.data as { models?: unknown[] }).models)
          ? ((modRes.data as { models: Array<{ name?: string; id?: string }> }).models)
          : Array.isArray((modRes.data as { data?: unknown[] }).data)
            ? ((modRes.data as { data: Array<{ name?: string; id?: string }> }).data)
            : [];
      modelIds = Array.from(
        new Set(rawModels.map((m) => (m.name || m.id || '').trim()).filter(Boolean))
      ).sort((a, b) => a.localeCompare(b));
      if (modelIds.length > 0) {
        baseSnap.models = modelIds;
        baseSnap.modelCount = modelIds.length;
        baseSnap.capabilities.models = 'live';
      }
    }

    // Fetch live channel pricing for recently used + flagship models (max 16, concurrency 4)
    const modelSet = new Set(modelIds);
    const priceTargets: string[] = [];
    for (const um of usageSummary?.byModel ?? []) {
      if (!priceTargets.includes(um.modelId)) priceTargets.push(um.modelId);
    }
    for (const m of ZHIHE_PRIORITY_PRICING_MODELS) {
      if ((modelSet.size === 0 || modelSet.has(m)) && !priceTargets.includes(m)) {
        priceTargets.push(m);
      }
      if (priceTargets.length >= 20) break;
    }

    const livePrices: RelayModelPrice[] = [];
    let cursor = 0;
    const workers = Array.from({ length: Math.min(4, priceTargets.length) }, async () => {
      while (cursor < priceTargets.length) {
        const idx = cursor;
        cursor += 1;
        const mId = priceTargets[idx];
        const pRes = await fetchJsonSafe(
          `${origin}/v1/skills/models/-/pricing?model=${encodeURIComponent(mId)}`,
          auth,
          6000
        );
        if (pRes.ok && pRes.data) {
          const parsedList = parseZhiheModelPricingList(pRes.data, mId, config.id, config.name);
          if (parsedList.length > 0) livePrices.push(...parsedList);
        }
      }
    });
    await Promise.all(workers);

    if (livePrices.length > 0) {
      baseSnap.modelPrices = mergeManualModels(livePrices, config);
      baseSnap.capabilities.pricing = 'live';
    }

    baseSnap.latencyMs = Date.now() - started;
    if (!baseSnap.reachable) {
      baseSnap.error = `智核 AI 探测失败（HTTP ${balRes.status || modRes.status || '超时'}）`;
    }
    baseSnap.keySnapshots = await probeExtraKeysForProvider(config, runtimeKeys, baseSnap, 1);
    return baseSnap;
  }

  // ---- 4. StarLink API (Public Channels + Pricing Catalog) ----
  if (config.protocol === 'starlink') {
    const origin = getOrigin(config.baseUrl);
    const pubRes = await fetchJsonSafe(
      `${origin}/api/v1/channels/public?timezone=Asia%2FShanghai`,
      {},
      10_000
    );
    baseSnap.latencyMs = pubRes.latencyMs;

    if (pubRes.ok && pubRes.data) {
      const parsed = parseStarLinkPublicChannels(pubRes.data, config.id, config.name, rate);
      baseSnap.reachable = true;
      baseSnap.models = parsed.models;
      baseSnap.modelCount = parsed.models.length;
      baseSnap.modelPrices = mergeManualModels(parsed.prices, config);
      baseSnap.capabilities.models = parsed.models.length > 0 ? 'live' : 'unsupported';
      baseSnap.capabilities.pricing = parsed.prices.length > 0 ? 'live' : baseSnap.capabilities.pricing;
      baseSnap.rawBalanceDisplay = '仅支持控制台查余额（模型与分组单价已实时同步）';
    } else {
      baseSnap.error = `StarLink 公开频道接口探测失败（HTTP ${pubRes.status || '超时'}）`;
    }
    return baseSnap;
  }

  // ---- 4a. Sub2API Gateway (e.g. Vibe-Subs: /v1/usage + /v1/models + /api/v1/channels/public-pricing + marketplace-catalog) ----
  if (config.protocol === 'sub2api') {
    const origin = getOrigin(config.baseUrl);
    const auth: Record<string, string> = apiKey ? { Authorization: `Bearer ${apiKey}` } : {};
    const [usageRes, modelsRes, pubPricingRes, catalogRes] = await Promise.all([
      apiKey
        ? fetchJsonSafe(`${origin}/v1/usage`, auth, 12_000)
        : Promise.resolve({ ok: false, status: 0, latencyMs: 0, data: null }),
      apiKey
        ? fetchJsonSafe(getV1ModelsUrl(config.baseUrl), auth, 10_000)
        : Promise.resolve({ ok: false, status: 0, latencyMs: 0, data: null }),
      fetchJsonSafe(
        `${origin}/api/v1/channels/public-pricing?timezone=Asia%2FShanghai`,
        {},
        12_000
      ),
      fetchJsonSafe(
        `${origin}/api/v1/channels/marketplace-catalog?timezone=Asia%2FShanghai`,
        {},
        15_000
      ),
    ]);

    baseSnap.latencyMs = Math.max(
      usageRes.latencyMs,
      modelsRes.latencyMs,
      pubPricingRes.latencyMs,
      catalogRes.latencyMs
    );
    baseSnap.reachable = usageRes.ok || modelsRes.ok || pubPricingRes.ok;

    if (usageRes.ok && usageRes.data) {
      const parsedUsage = parseSub2ApiUsageResponse(usageRes.data, rate);
      if (parsedUsage) {
        if (parsedUsage.balanceRmb !== null) {
          baseSnap.balanceRmb = parsedUsage.balanceRmb;
          baseSnap.capabilities.balance = 'live';
        }
        if (parsedUsage.usedRmb !== null) baseSnap.usedRmb = parsedUsage.usedRmb;
        if (parsedUsage.totalRmb !== null) baseSnap.totalRmb = parsedUsage.totalRmb;
        if (parsedUsage.rawBalanceDisplay) baseSnap.rawBalanceDisplay = parsedUsage.rawBalanceDisplay;
        if (parsedUsage.rawUsedDisplay) baseSnap.rawUsedDisplay = parsedUsage.rawUsedDisplay;
        if (parsedUsage.usageSummary) {
          baseSnap.usageSummary = parsedUsage.usageSummary;
          baseSnap.capabilities.usage = 'live';
        }
      }
    } else if (!apiKey) {
      baseSnap.rawBalanceDisplay = '未配置 API Key（配置后可直查 /v1/usage 实时余额）';
    } else if (usageRes.status === 401 || usageRes.status === 403) {
      baseSnap.rawBalanceDisplay = `当前主 Key 鉴权失败（HTTP ${usageRes.status}，请在配置中更新有效 Key）`;
    }

    const modelSet = new Set<string>();
    if (modelsRes.ok && modelsRes.data) {
      const list = (modelsRes.data as { data?: Array<{ id?: string }> }).data ?? [];
      for (const m of list) {
        const id = (m.id || '').trim();
        if (id) modelSet.add(id);
      }
    }

    if (pubPricingRes.ok && pubPricingRes.data) {
      const parsedPricing = parseSub2ApiPublicPricing(
        pubPricingRes.data,
        catalogRes.ok ? catalogRes.data : null,
        config.id,
        config.name,
        rate
      );
      for (const m of parsedPricing.models) modelSet.add(m);
      if (Object.keys(parsedPricing.groupRatios).length > 0) {
        baseSnap.groupRatios = parsedPricing.groupRatios;
      }
      if (parsedPricing.prices.length > 0) {
        baseSnap.modelPrices = mergeManualModels(parsedPricing.prices, config);
        baseSnap.capabilities.pricing = 'live';
      }
    }

    if (modelSet.size > 0) {
      baseSnap.models = Array.from(modelSet).sort((a, b) => a.localeCompare(b));
      baseSnap.modelCount = baseSnap.models.length;
      baseSnap.capabilities.models = 'live';
    }

    if (!baseSnap.reachable) {
      baseSnap.error = `Sub2API 探测失败（HTTP ${usageRes.status || pubPricingRes.status || '超时'}）`;
    }
    baseSnap.keySnapshots = await probeExtraKeysForProvider(config, runtimeKeys, baseSnap, rate);
    return baseSnap;
  }

  // ---- 4b. BYY MiniMax H3 (Native /api/open/v1/wallet & /models) ----
  if (config.protocol === 'byy') {
    const origin = getOrigin(config.baseUrl);
    if (!apiKey) {
      return {
        ...baseSnap,
        rawBalanceDisplay: '未配置 BYY API Key（在设置→API接入创建只读 Key 可直查余额）',
      };
    }
    const auth = { Authorization: `Bearer ${apiKey}` };
    const [walletRes, initialModelsRes] = await Promise.all([
      fetchJsonSafe(`${origin}/api/open/v1/wallet`, auth, 12_000),
      // BYY /api/open/v1/models routinely takes 6-10s because it computes full per-workspace pricing
      fetchJsonSafe(`${origin}/api/open/v1/models`, auth, 20_000),
    ]);
    let modelsRes = initialModelsRes;
    if (!modelsRes.ok) {
      // Retry once if the first call timed out under concurrent probe-all load
      modelsRes = await fetchJsonSafe(`${origin}/api/open/v1/models`, auth, 20_000);
    }
    baseSnap.latencyMs = Math.max(walletRes.latencyMs, modelsRes.latencyMs);
    baseSnap.reachable = walletRes.ok || modelsRes.ok;

    if (walletRes.ok && walletRes.data) {
      const w = walletRes.data as { available?: string | number; reserved?: string | number };
      const avail = Number(w.available);
      if (Number.isFinite(avail)) {
        const rmb = round2(avail * 0.01);
        baseSnap.balanceRmb = rmb;
        baseSnap.rawBalanceDisplay = `¥${rmb} (${avail} 积分)`;
        baseSnap.capabilities.balance = 'live';
      }
    }
    if (modelsRes.ok && modelsRes.data) {
      const parsed = parseByyModelsResponse(modelsRes.data, config.id, config.name);
      baseSnap.models = parsed.models;
      baseSnap.modelCount = parsed.models.length;
      baseSnap.modelPrices = mergeManualModels(parsed.prices, config);
      baseSnap.capabilities.models = parsed.models.length > 0 ? 'live' : 'unsupported';
      baseSnap.capabilities.pricing = parsed.prices.length > 0 ? 'live' : baseSnap.capabilities.pricing;
    } else {
      // Fallback to OpenAI-compat /api/openai/v1/models (lightweight, <1s) so model list stays populated
      const compatRes = await fetchJsonSafe(`${origin}/api/openai/v1/models`, auth, 10_000);
      if (compatRes.ok && compatRes.data) {
        const list = (compatRes.data as { data?: Array<{ id?: string }> }).data ?? [];
        const ids = Array.from(
          new Set(list.map((m) => (m.id || '').trim()).filter(Boolean))
        ).sort((a, b) => a.localeCompare(b));
        if (ids.length > 0) {
          baseSnap.models = ids;
          baseSnap.modelCount = ids.length;
          baseSnap.capabilities.models = 'live';
          baseSnap.reachable = true;
        }
      }
    }
    if (!baseSnap.reachable) {
      baseSnap.error = `BYY 接口探测失败（HTTP ${walletRes.status || modelsRes.status || '超时'}）`;
    }
    baseSnap.keySnapshots = await probeExtraKeysForProvider(config, runtimeKeys, baseSnap, 1);
    return baseSnap;
  }

  // ---- 4c. 聚好帧 H3 (Public /api/videos/capabilities live pricing) ----
  if (config.protocol === 'juhaozhen') {
    const origin = getOrigin(config.baseUrl);
    const capRes = await fetchJsonSafe(`${origin}/api/videos/capabilities`, {}, 8000);
    baseSnap.latencyMs = capRes.latencyMs;
    if (capRes.ok && capRes.data) {
      const parsed = parseJuhaozhenCapabilities(capRes.data, config.id, config.name);
      baseSnap.reachable = true;
      baseSnap.models = parsed.models;
      baseSnap.modelCount = parsed.models.length;
      baseSnap.modelPrices = mergeManualModels(parsed.prices, config);
      baseSnap.capabilities.models = parsed.models.length > 0 ? 'live' : 'unsupported';
      baseSnap.capabilities.pricing = parsed.prices.length > 0 ? 'live' : baseSnap.capabilities.pricing;
      baseSnap.rawBalanceDisplay = parsed.promoLabel
        ? `控制台查余额（当前 ${parsed.promoLabel}）`
        : '控制台查余额（实时单价已同步）';
    } else {
      baseSnap.error = `聚好帧 H3 探测失败（HTTP ${capRes.status || '超时'}）`;
    }
    return baseSnap;
  }

  // ---- 5. ElevenLabs ----
  if (config.protocol === 'elevenlabs') {
    if (!apiKey) {
      return {
        ...baseSnap,
        error: '未配置 ElevenLabs 官方 sk_... API Key（Skill 使用的网页短时 Token 无法直查订阅配额）',
      };
    }
    const auth = { 'xi-api-key': apiKey };
    const [subRes, modRes] = await Promise.all([
      fetchJsonSafe('https://api.elevenlabs.io/v1/user/subscription', auth),
      fetchJsonSafe('https://api.elevenlabs.io/v1/models', auth),
    ]);
    baseSnap.latencyMs = Math.max(subRes.latencyMs, modRes.latencyMs);
    baseSnap.reachable = subRes.ok || modRes.ok;

    if (subRes.ok && subRes.data) {
      const s = subRes.data as { character_count?: number; character_limit?: number; tier?: string };
      if (typeof s.character_limit === 'number') {
        const used = Number(s.character_count) || 0;
        const rem = Math.max(0, s.character_limit - used);
        baseSnap.rawBalanceDisplay = `剩余 ${rem.toLocaleString('zh-CN')} / ${s.character_limit.toLocaleString('zh-CN')} 字符${s.tier ? ` (${s.tier})` : ''}`;
        baseSnap.rawUsedDisplay = `已用 ${used.toLocaleString('zh-CN')} 字符`;
        baseSnap.capabilities.balance = 'live';
        baseSnap.capabilities.usage = 'live';
      }
    }
    if (modRes.ok && Array.isArray(modRes.data)) {
      const models = (modRes.data as Array<{ model_id?: string }>)
        .map((m) => m.model_id || '')
        .filter(Boolean);
      baseSnap.models = models;
      baseSnap.modelCount = models.length;
      baseSnap.capabilities.models = 'live';
    }
    if (!baseSnap.reachable) {
      baseSnap.error = `ElevenLabs 探测失败（HTTP ${subRes.status || '超时'}）`;
    }
    return baseSnap;
  }

  // ---- 6. NewAPI / OneAPI & Generic OpenAI ----
  const origin = getOrigin(config.baseUrl);
  const host = getHostname(config.baseUrl);
  const modelsUrl = getV1ModelsUrl(config.baseUrl);

  if (config.protocol === 'generic_openai' && host === 'rb.coolhs.com') {
    const officialCards: RelayModelPrice[] = SHUNYING_OFFICIAL_H3_PRICES.map((p) => ({
      modelId: p.modelId,
      variant: p.variant,
      providerId: config.id,
      providerName: config.name,
      pricingType: 'per_call',
      perCallRmb: p.perCallRmb,
      priceUnit: '次',
      rawCurrency: 'CNY',
      rawPerCallPrice: p.perCallRmb,
      groupName: p.groupName,
      source: 'official_table',
    }));
    if (apiKey) {
      const prRes = await fetchJsonSafe(`${origin}/api/v1/presets`, { Authorization: `Bearer ${apiKey}` }, 8000);
      baseSnap.latencyMs = prRes.latencyMs;
      baseSnap.reachable = prRes.ok;
      if (prRes.ok && prRes.data) {
        const items = Array.isArray(prRes.data)
          ? (prRes.data as Array<{ name?: string }>)
          : Array.isArray((prRes.data as { presets?: unknown[] }).presets)
            ? ((prRes.data as { presets: Array<{ name?: string }> }).presets)
            : [];
        baseSnap.models = items.map((x) => (x.name || '').trim()).filter(Boolean);
        baseSnap.modelCount = baseSnap.models.length || officialCards.length;
        baseSnap.capabilities.models = 'live';
      } else {
        baseSnap.error = `瞬映卡密校验失败（HTTP ${prRes.status || '超时'}）`;
      }
    } else {
      const t0 = Date.now();
      try {
        const docCheck = await fetch(`${origin}/docs.md`, { method: 'HEAD', signal: AbortSignal.timeout(6000) });
        baseSnap.reachable = docCheck.ok;
      } catch {
        baseSnap.reachable = false;
      }
      baseSnap.latencyMs = Date.now() - t0;
      baseSnap.models = officialCards.map((c) => c.modelId);
      baseSnap.modelCount = baseSnap.models.length;
      baseSnap.capabilities.models = 'live';
      baseSnap.rawBalanceDisplay = '卡密制（未配卡密；牧野小铺 ¥0.20/次）';
    }
    baseSnap.modelPrices = mergeManualModels(officialCards, config);
    baseSnap.capabilities.pricing = 'live';
    return baseSnap;
  }

  if (config.protocol === 'generic_openai' && !apiKey && !accessToken) {
    // Still attach verified official price tables if applicable
    if (host === 'api.xiaomimimo.com') {
      baseSnap.modelPrices = mergeManualModels(toOfficialPriceItems(MIMO_OFFICIAL_PRICES, config), config);
      baseSnap.capabilities.pricing = 'live';
    } else if (host === 'api.stepfun.com') {
      baseSnap.modelPrices = mergeManualModels(toOfficialPriceItems(STEPFUN_OFFICIAL_PRICES, config), config);
      baseSnap.capabilities.pricing = 'live';
    }
    return {
      ...baseSnap,
      error: '未配置 API Key（请点击配置补充或检查对应 Skill / 接口目录）',
    };
  }

  const keyAuth: Record<string, string> = apiKey ? { Authorization: `Bearer ${apiKey}` } : {};
  const accessHeaders: Record<string, string> = accessToken
    ? {
        Authorization: `Bearer ${accessToken}`,
        ...(userId ? { 'New-Api-User': userId, 'Rix-Api-User': userId } : {}),
      }
    : {};

  // Parallel read-only GET probes (NewAPI /api/status and /api/pricing work without API key!)
  const [statusRes, modelsRes, pricingRes, tokenUsageRes] = await Promise.all([
    config.protocol === 'newapi'
      ? fetchJsonSafe(`${origin}/api/status`, {}, 6000)
      : Promise.resolve({ ok: false, status: 0, data: null, latencyMs: 0 }),
    apiKey
      ? fetchJsonSafe(modelsUrl, keyAuth)
      : Promise.resolve({ ok: false, status: 0, data: null, latencyMs: 0 }),
    config.protocol === 'newapi'
      ? fetchJsonSafe(`${origin}/api/pricing`, accessToken ? accessHeaders : {})
      : Promise.resolve({ ok: false, status: 0, data: null, latencyMs: 0 }),
    config.protocol === 'newapi' && apiKey
      ? fetchJsonSafe(`${origin}/api/usage/token/`, keyAuth)
      : Promise.resolve({ ok: false, status: 0, data: null, latencyMs: 0 }),
  ]);

  let effectiveRate = rate;
  if (statusRes.ok && statusRes.data) {
    baseSnap.reachable = true;
    const parsedStatus = parseNewApiStatusResponse(statusRes.data);
    if (parsedStatus.docsLink) baseSnap.detectedDocsUrl = parsedStatus.docsLink;
    if (parsedStatus.detectedRate) {
      baseSnap.detectedRateRmbPerUsd = parsedStatus.detectedRate;
      // Only auto-apply detected rate when config still sits on generic default 7.25
      if (rate === 7.25) {
        effectiveRate = parsedStatus.detectedRate;
      }
    }
  }

  if (modelsRes.ok) {
    baseSnap.reachable = true;
    baseSnap.models = extractOpenAiModels(modelsRes.data);
    baseSnap.modelCount = baseSnap.models.length;
    baseSnap.capabilities.models = 'live';
  }

  if (pricingRes.ok && pricingRes.data) {
    const rawGroupRatio = (pricingRes.data as { group_ratio?: Record<string, number> }).group_ratio;
    if (rawGroupRatio && typeof rawGroupRatio === 'object') {
      const cleanRatios: Record<string, number> = {};
      for (const [k, v] of Object.entries(rawGroupRatio)) {
        const n = Number(v);
        if (k && Number.isFinite(n) && n > 0) cleanRatios[k] = n;
      }
      if (Object.keys(cleanRatios).length > 0) {
        baseSnap.groupRatios = cleanRatios;
      }
    }
    const parsedPrices = parseNewApiPricingResponse(
      pricingRes.data,
      config.id,
      config.name,
      effectiveRate
    );
    if (parsedPrices.length > 0) {
      baseSnap.reachable = true;
      baseSnap.modelPrices = mergeManualModels(parsedPrices, config);
      baseSnap.capabilities.pricing = 'live';
      if (baseSnap.modelCount === 0) {
        baseSnap.models = parsedPrices.map((p) => p.modelId);
        baseSnap.modelCount = baseSnap.models.length;
        baseSnap.capabilities.models = 'live';
      }
    }
  }

  // Attach verified official RMB tables for Xiaomi MiMo & StepFun
  if (host === 'api.xiaomimimo.com') {
    baseSnap.modelPrices = mergeManualModels(toOfficialPriceItems(MIMO_OFFICIAL_PRICES, config), config);
    baseSnap.capabilities.pricing = 'live';
  } else if (host === 'api.stepfun.com') {
    baseSnap.modelPrices = mergeManualModels(toOfficialPriceItems(STEPFUN_OFFICIAL_PRICES, config), config);
    baseSnap.capabilities.pricing = 'live';
  }

  // Balance & Usage via Access Token (most reliable for NewAPI/OneAPI)
  if (config.protocol === 'newapi' && accessToken) {
    const [userRes, logRes] = await Promise.all([
      fetchJsonSafe(`${origin}/api/user/self`, accessHeaders),
      fetchJsonSafe(`${origin}/api/log/self?p=0&page_size=50&type=2`, accessHeaders),
    ]);
    if (userRes.ok && userRes.data) {
      const u = (userRes.data as { data?: { quota?: number; used_quota?: number } }).data;
      if (u && typeof u.quota === 'number') {
        baseSnap.reachable = true;
        const remUsd = u.quota / 500_000;
        const usedUsd = (Number(u.used_quota) || 0) / 500_000;
        baseSnap.balanceRmb = round2(remUsd * effectiveRate);
        baseSnap.usedRmb = round2(usedUsd * effectiveRate);
        baseSnap.totalRmb = round2((remUsd + usedUsd) * effectiveRate);
        baseSnap.rawBalanceDisplay = `$${round2(remUsd)} (≈¥${round2(remUsd * effectiveRate)})`;
        baseSnap.rawUsedDisplay = `$${round2(usedUsd)}`;
        baseSnap.capabilities.balance = 'live';
        baseSnap.capabilities.usage = 'live';
      }
    } else if (userRes.status === 403 && userRes.data) {
      const errObj = userRes.data as { code?: string; message?: string };
      if (errObj.code === 'ACCESS_TOKEN_SCOPE_DENIED' || /scope|permission/i.test(errObj.message || '')) {
        baseSnap.error = `访问令牌权限不足（${errObj.message || '需勾选 profile:read 与 usage:read'}）`;
      }
    }
    if (logRes.ok && logRes.data) {
      const parsedLogs = parseNewApiUsageLogs(logRes.data, effectiveRate);
      if (parsedLogs) {
        baseSnap.usageSummary = {
          periodLabel: '最近 50 次调用明细',
          ...parsedLogs,
        };
        baseSnap.capabilities.usage = 'live';
      }
    }
  }

  // Balance fallback via NewAPI /api/usage/token/
  if (baseSnap.capabilities.balance !== 'live' && tokenUsageRes.ok && tokenUsageRes.data) {
    const td = (
      tokenUsageRes.data as {
        data?: {
          total_granted?: number;
          total_used?: number;
          total_available?: number;
          unlimited_quota?: boolean;
          user_quota?: {
            total_available?: number;
            total_used?: number;
          };
        };
      }
    ).data;
    if (td) {
      baseSnap.reachable = true;
      if (td.unlimited_quota) {
        const keyUsedUsd = (Number(td.total_used) || 0) / 500_000;
        if (td.user_quota && typeof td.user_quota.total_available === 'number') {
          const remUsd = td.user_quota.total_available / 500_000;
          const accUsedUsd = (Number(td.user_quota.total_used) || 0) / 500_000;
          const totalUsd = remUsd + accUsedUsd;
          baseSnap.balanceRmb = round2(remUsd * effectiveRate);
          baseSnap.usedRmb = round2(accUsedUsd * effectiveRate);
          baseSnap.totalRmb = round2(totalUsd * effectiveRate);
          baseSnap.rawBalanceDisplay = `$${round2(remUsd)} (≈¥${round2(remUsd * effectiveRate)})`;
          baseSnap.rawUsedDisplay = `账户 $${round2(accUsedUsd)} · 本Key $${round2(keyUsedUsd)}`;
          baseSnap.capabilities.balance = 'live';
          baseSnap.capabilities.usage = 'live';
        } else {
          baseSnap.usedRmb = round2(keyUsedUsd * effectiveRate);
          baseSnap.rawBalanceDisplay = '不限额令牌（跟随账户余额）';
          baseSnap.rawUsedDisplay = `$${round2(keyUsedUsd)} (≈¥${round2(keyUsedUsd * effectiveRate)})`;
          baseSnap.capabilities.balance = 'needs_access_token';
          baseSnap.capabilities.usage = 'live';
        }
      } else if (typeof td.total_available === 'number') {
        const remUsd = td.total_available / 500_000;
        const usedUsd = (Number(td.total_used) || 0) / 500_000;
        const totalUsd = (Number(td.total_granted) || 0) / 500_000;
        baseSnap.balanceRmb = round2(remUsd * effectiveRate);
        baseSnap.usedRmb = round2(usedUsd * effectiveRate);
        baseSnap.totalRmb = round2(totalUsd * effectiveRate);
        baseSnap.rawBalanceDisplay = `$${round2(remUsd)} (≈¥${round2(remUsd * effectiveRate)})`;
        baseSnap.rawUsedDisplay = `$${round2(usedUsd)} (≈¥${round2(usedUsd * effectiveRate)})`;
        baseSnap.capabilities.balance = 'live';
        baseSnap.capabilities.usage = 'live';
      }
    }
  }

  // Balance fallback via OpenAI-compatible dashboard billing endpoints
  if (baseSnap.capabilities.balance !== 'live' && config.protocol === 'newapi' && apiKey) {
    const [subRes, usgRes] = await Promise.all([
      fetchJsonSafe(`${origin}/v1/dashboard/billing/subscription`, keyAuth, 5000),
      fetchJsonSafe(
        `${origin}/v1/dashboard/billing/usage?start_date=${new Date(Date.now() - 30 * 86_400_000)
          .toISOString()
          .slice(0, 10)}&end_date=${new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)}`,
        keyAuth,
        5000
      ),
    ]);
    const hardLimit = Number((subRes.data as { hard_limit_usd?: number } | null)?.hard_limit_usd);
    const totalUsageCents = Number((usgRes.data as { total_usage?: number } | null)?.total_usage);
    if (subRes.ok && Number.isFinite(hardLimit) && hardLimit > 0 && hardLimit < 10_000_000) {
      baseSnap.reachable = true;
      const usedUsd = usgRes.ok && Number.isFinite(totalUsageCents) ? totalUsageCents / 100 : 0;
      const remUsd = Math.max(0, hardLimit - usedUsd);
      baseSnap.balanceRmb = round2(remUsd * effectiveRate);
      baseSnap.usedRmb = round2(usedUsd * effectiveRate);
      baseSnap.totalRmb = round2(hardLimit * effectiveRate);
      baseSnap.rawBalanceDisplay = `$${round2(remUsd)} (≈¥${round2(remUsd * effectiveRate)})`;
      baseSnap.rawUsedDisplay = `$${round2(usedUsd)} (≈¥${round2(usedUsd * effectiveRate)})`;
      baseSnap.capabilities.balance = 'live';
      baseSnap.capabilities.usage = usgRes.ok ? 'live' : 'needs_access_token';
    }
  }

  if (config.protocol === 'newapi' && baseSnap.capabilities.balance !== 'live') {
    baseSnap.capabilities.balance = 'needs_access_token';
    if (!apiKey && !accessToken && baseSnap.reachable) {
      baseSnap.rawBalanceDisplay = '未配 Key（已拉取公开实时价；配访问令牌可查余额）';
    } else if (baseSnap.rawBalanceDisplay === '暂不支持 Key 直查') {
      baseSnap.rawBalanceDisplay = '需配置系统访问令牌查余额';
    }
  }
  if (config.protocol === 'newapi' && baseSnap.capabilities.usage !== 'live') {
    baseSnap.capabilities.usage = 'needs_access_token';
  }

  baseSnap.latencyMs = Date.now() - started;
  if (!baseSnap.reachable) {
    baseSnap.error = `接口未响应或连接异常（/v1/models HTTP ${modelsRes.status || '超时/SSL错误'}）`;
  }
  baseSnap.keySnapshots = await probeExtraKeysForProvider(
    config,
    runtimeKeys,
    baseSnap,
    effectiveRate
  );
  return baseSnap;
}

async function readRelayCacheDisk(): Promise<RelayCacheDisk> {
  try {
    const raw = await fs.readFile(RELAY_CACHE_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<RelayCacheDisk>;
    return {
      discoveredAt: parsed.discoveredAt || new Date().toISOString(),
      snapshots: parsed.snapshots ?? {},
    };
  } catch {
    return { discoveredAt: new Date().toISOString(), snapshots: {} };
  }
}

async function writeRelayCacheDisk(data: RelayCacheDisk): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmp = `${RELAY_CACHE_PATH}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(data, null, 2), 'utf-8');
  await fs.rename(tmp, RELAY_CACHE_PATH);
}

function buildRelayMonitorPayload(
  entries: Array<{ config: RelayProviderConfig }>,
  snapshots: Record<string, RelayProviderProbeSnapshot>,
  discoveredAt: string
): RelayMonitorPayload {
  const providers = entries.map((e) => ({
    config: e.config,
    snapshot: snapshots[e.config.id] ?? null,
  }));

  let probedCount = 0;
  let healthyCount = 0;
  let lowBalanceCount = 0;
  let totalBalanceRmb = 0;
  const uniqueModels = new Set<string>();

  for (const p of providers) {
    if (p.snapshot) {
      probedCount += 1;
      if (p.snapshot.reachable) healthyCount += 1;
      if (typeof p.snapshot.balanceRmb === 'number') {
        totalBalanceRmb += p.snapshot.balanceRmb;
        if (p.snapshot.balanceRmb <= p.config.lowBalanceThresholdRmb) {
          lowBalanceCount += 1;
        }
      }
      for (const m of p.snapshot.models) uniqueModels.add(m.toLowerCase());
      for (const mp of p.snapshot.modelPrices) uniqueModels.add(mp.modelId.toLowerCase());
    }
  }

  return {
    discoveredAt,
    providers,
    totals: {
      providerCount: providers.length,
      probedCount,
      healthyCount,
      lowBalanceCount,
      totalBalanceRmb: round2(totalBalanceRmb),
      uniqueModelCount: uniqueModels.size,
    },
  };
}

export async function getRelayMonitorState(
  options?: RelayDiscoveryOptions
): Promise<RelayMonitorPayload> {
  const [entries, cache] = await Promise.all([
    listRelayProvidersWithSecrets(options),
    readRelayCacheDisk(),
  ]);
  const payload = buildRelayMonitorPayload(entries, cache.snapshots, cache.discoveredAt);
  if (options?.allowAutoDiscovery === false) {
    payload.disabledByPermission = true;
  }
  return payload;
}

export async function probeRelayById(
  providerId: string,
  options?: RelayDiscoveryOptions
): Promise<RelayMonitorPayload> {
  const [entries, cache] = await Promise.all([
    listRelayProvidersWithSecrets(options),
    readRelayCacheDisk(),
  ]);
  const target = entries.find((e) => e.config.id === providerId);
  if (!target) {
    throw new Error('未找到对应的中转站配置');
  }
  const snap = await probeSingleRelayProvider(target.config, target.secret, target.runtimeKeys);
  cache.snapshots[providerId] = snap;
  cache.discoveredAt = new Date().toISOString();
  await writeRelayCacheDisk(cache);
  return buildRelayMonitorPayload(entries, cache.snapshots, cache.discoveredAt);
}

export async function probeAllRelays(
  options?: RelayDiscoveryOptions
): Promise<RelayMonitorPayload> {
  const [entries, cache] = await Promise.all([
    listRelayProvidersWithSecrets(options),
    readRelayCacheDisk(),
  ]);

  const enabledEntries = entries.filter((e) => e.config.enabled);
  const concurrency = 4;
  let cursor = 0;

  async function worker() {
    while (cursor < enabledEntries.length) {
      const idx = cursor;
      cursor += 1;
      const item = enabledEntries[idx];
      const snap = await probeSingleRelayProvider(item.config, item.secret, item.runtimeKeys);
      cache.snapshots[item.config.id] = snap;
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, enabledEntries.length) }, () => worker()));
  cache.discoveredAt = new Date().toISOString();
  await writeRelayCacheDisk(cache);
  return buildRelayMonitorPayload(entries, cache.snapshots, cache.discoveredAt);
}
