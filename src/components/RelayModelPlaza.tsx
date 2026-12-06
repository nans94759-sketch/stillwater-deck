import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpDown,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  Filter,
  Layers,
  LayoutGrid,
  RefreshCw,
  Search,
  Server,
  Settings2,
  Table2,
  Tag,
  X,
} from 'lucide-react';
import type {
  RelayPricingType,
  RelayProtocol,
  RelayProviderConfig,
  RelayProviderWithSnapshot,
} from '../../shared/types';
import {
  buildRelayModelCatalog,
  CANONICAL_CAPABILITY_TAGS,
  computePriceForGroup,
  formatSmartMoney,
  formatTokenUnitPrice,
  getStationBadgeClass,
  recomputeCrossRelayCheapest,
  repriceCatalogItemForGroup,
  type ModelPriceMode,
  type RelayCatalogItem,
  type TokenPriceUnit,
  VENDOR_BADGE_META,
} from '../../shared/relayModelCatalog';
import {
  AppCheckbox,
  AppFilterPills,
  AppSearchField,
  AppSelect,
  AppTabs,
  Badge,
  Button,
  Card,
  EmptyState,
  Modal,
} from './ui';

type ViewMode = 'grid' | 'table';
type SortMode = 'price_asc' | 'price_desc' | 'name_asc';

const PROTOCOL_SHORT: Record<RelayProtocol, string> = {
  deepseek: 'DeepSeek 官方',
  openrouter: 'OpenRouter',
  zhihe: '智核原生',
  starlink: 'StarLink',
  sub2api: 'Sub2API',
  byy: 'BYY H3',
  juhaozhen: '聚好帧 H3',
  newapi: 'NewAPI',
  elevenlabs: 'ElevenLabs',
  generic_openai: 'OpenAI 兼容',
};

function formatCompactBalance(balanceRmb: number | null | undefined): string | null {
  if (balanceRmb === null || balanceRmb === undefined || !Number.isFinite(balanceRmb)) return null;
  if (balanceRmb >= 100) return `¥${balanceRmb.toFixed(0)}`;
  if (balanceRmb >= 10) return `¥${balanceRmb.toFixed(1)}`;
  return `¥${balanceRmb.toFixed(2)}`;
}

function formatShortBalanceStatus(balanceRmb: number | null | undefined, rawDisplay: string): string {
  const num = formatCompactBalance(balanceRmb);
  if (num) return num;
  if (rawDisplay.startsWith('未配 Key')) return '未配 Key';
  if (rawDisplay.includes('控制台查余额')) return '控制台查余额';
  if (rawDisplay.includes('卡密')) return '卡密按次';
  if (rawDisplay.includes('暂不支持')) return '不支持直查';
  if (rawDisplay.includes('需配置')) return '需配令牌';
  return rawDisplay || '未探测';
}

function formatRateLabel(cfg: RelayProviderConfig): string {
  if (cfg.protocol === 'zhihe') return '1 算力 = ¥1';
  if (cfg.protocol === 'byy') return '1 积分 = ¥0.01';
  if (cfg.protocol === 'juhaozhen') return '1 积分 = ¥0.02';
  if (cfg.baseUrl.includes('rb.coolhs.com')) return '卡密 ¥0.20/次';
  if (
    cfg.protocol === 'deepseek' ||
    cfg.baseUrl.includes('stepfun.com') ||
    cfg.baseUrl.includes('xiaomimimo.com')
  ) {
    return '官方人民币';
  }
  return `汇率 ¥${cfg.rmbPerUsdQuota}/$1`;
}

function renderPricingBlock(
  item: RelayCatalogItem,
  priceMode: ModelPriceMode,
  tokenUnit: TokenPriceUnit,
  compact = false
) {
  const { price, hasPrice, isFree } = item;
  const rawCur: 'USD' | 'CNY' = price.rawCurrency === 'USD' ? 'USD' : 'CNY';

  if (!hasPrice) {
    return (
      <div className={compact ? 'text-xs text-[var(--text-muted)]' : 'space-y-0.5'}>
        {!compact && <div className="text-[11px] font-medium text-[var(--text-muted)]">支持调用</div>}
        <div className="text-xs text-[var(--text-muted)]">未公开单价（可在配置补充）</div>
      </div>
    );
  }

  if (isFree) {
    return (
      <div className={compact ? 'text-xs font-semibold text-emerald-600 dark:text-emerald-300' : 'space-y-0.5'}>
        {!compact && <div className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">限时免费</div>}
        <div className="text-sm font-semibold tabular-nums text-emerald-600 dark:text-emerald-300">
          ¥0 <span className="text-[11px] font-normal text-[var(--text-muted)]">/ {price.pricingType === 'per_call' ? price.priceUnit || '次' : tokenUnit.toUpperCase()}</span>
        </div>
      </div>
    );
  }

  if (price.pricingType === 'per_call') {
    const isPerSec = price.perSecondRmb !== undefined;
    const unitLabel = price.priceUnit || '请求';
    const showRaw = priceMode === 'raw' && price.rawPerCallPrice !== undefined;
    const primaryText = showRaw
      ? formatSmartMoney(price.rawPerCallPrice, rawCur)
      : formatSmartMoney(price.perCallRmb, 'CNY');

    let subNote = '';
    if (isPerSec) {
      subNote = `${formatSmartMoney(price.perSecondRmb, 'CNY')}/秒 · 按5秒折算`;
    } else if (showRaw && rawCur === 'USD' && price.perCallRmb !== undefined) {
      subNote = `实付折合 ${formatSmartMoney(price.perCallRmb, 'CNY')}`;
    } else if (!showRaw && rawCur === 'USD' && price.rawPerCallPrice !== undefined) {
      subNote = `站点原价 ${formatSmartMoney(price.rawPerCallPrice, 'USD')} · ¥${item.providerRate}/$1`;
    }

    return (
      <div className="space-y-0.5 tabular-nums">
        {!compact && (
          <div
            className={`text-[11px] font-medium ${
              isPerSec
                ? 'text-violet-600 dark:text-violet-400'
                : 'text-fuchsia-600 dark:text-fuchsia-400'
            }`}
          >
            {isPerSec ? '按秒计费' : unitLabel === '张' ? '按张计费' : '按次计费'}
          </div>
        )}
        <div className="flex items-baseline gap-1">
          <span className={`${compact ? 'text-xs' : 'text-[15px]'} font-semibold text-[var(--text-primary)]`}>
            {primaryText}
          </span>
          <span className="text-[11px] text-[var(--text-muted)]">/ {unitLabel}</span>
        </div>
        {subNote && <div className="text-[10px] text-[var(--text-muted)]">{subNote}</div>}
      </div>
    );
  }

  // Token pricing
  const showRaw = priceMode === 'raw' && price.rawInputPrice !== undefined;
  const inText = showRaw
    ? formatTokenUnitPrice(price.rawInputPrice, tokenUnit, rawCur)
    : formatTokenUnitPrice(price.inputRmbPerM, tokenUnit, 'CNY');
  const outText = showRaw
    ? formatTokenUnitPrice(price.rawOutputPrice, tokenUnit, rawCur)
    : formatTokenUnitPrice(price.outputRmbPerM, tokenUnit, 'CNY');
  const unitTag = tokenUnit === '1k' ? '/ 1K' : '/ 1M';

  let subNote = '';
  if (showRaw && rawCur === 'USD' && price.inputRmbPerM !== undefined) {
    subNote = `实付折合 入 ${formatTokenUnitPrice(price.inputRmbPerM, tokenUnit, 'CNY')} · 出 ${formatTokenUnitPrice(price.outputRmbPerM, tokenUnit, 'CNY')}`;
  } else if (!showRaw && rawCur === 'USD' && price.rawInputPrice !== undefined) {
    subNote = `原价 入 ${formatTokenUnitPrice(price.rawInputPrice, tokenUnit, 'USD')} · 出 ${formatTokenUnitPrice(price.rawOutputPrice, tokenUnit, 'USD')}`;
  }

  return (
    <div className="space-y-0.5 tabular-nums">
      {!compact && <div className="text-[11px] font-medium text-sky-600 dark:text-sky-400">按量计费</div>}
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span className={`${compact ? 'text-xs' : 'text-[13px]'} font-semibold text-[var(--text-primary)]`}>
          <span className="font-normal text-[var(--text-muted)] mr-0.5">入</span>
          {inText}
        </span>
        <span className={`${compact ? 'text-xs' : 'text-[13px]'} font-semibold text-[var(--text-primary)]`}>
          <span className="font-normal text-[var(--text-muted)] mr-0.5">出</span>
          {outText}
        </span>
        <span className="text-[10px] text-[var(--text-muted)]">{unitTag}</span>
      </div>
      {subNote && <div className="text-[10px] text-[var(--text-muted)] truncate">{subNote}</div>}
    </div>
  );
}

export function RelayModelPlaza({
  providers,
  selectedProviderId,
  onSelectProviderId,
  probingId,
  onProbeOne,
  onOpenConfig,
  onOpenUrl,
  onNotify,
}: {
  providers: RelayProviderWithSnapshot[];
  selectedProviderId: string;
  onSelectProviderId: (id: string) => void;
  probingId: string | null;
  onProbeOne: (id: string) => Promise<void>;
  onOpenConfig: (cfg: RelayProviderConfig) => void;
  onOpenUrl: (url: string) => void;
  onNotify: (msg: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [selectedVendor, setSelectedVendor] = useState<string>('all');
  const [selectedTag, setSelectedTag] = useState<string>('all');
  const [selectedGroup, setSelectedGroup] = useState<string>('all');
  const [pricingTypeFilter, setPricingTypeFilter] = useState<'all' | RelayPricingType>('all');
  const [onlyPriced, setOnlyPriced] = useState(false);
  const [onlyAliased, setOnlyAliased] = useState(false);

  const [priceMode, setPriceMode] = useState<ModelPriceMode>('rmb');
  const [tokenUnit, setTokenUnit] = useState<TokenPriceUnit>('1m');
  const [sortMode, setSortMode] = useState<SortMode>('price_asc');
  const [viewMode, setViewMode] = useState<ViewMode>('grid');
  const [groupByStation, setGroupByStation] = useState<boolean>(true);

  const [visibleLimit, setVisibleLimit] = useState<number>(48);
  const [expandedStationIds, setExpandedStationIds] = useState<Record<string, boolean>>({});
  const [vendorsOpen, setVendorsOpen] = useState(true);
  const [tagsOpen, setTagsOpen] = useState(true);
  const [groupsExpanded, setGroupsExpanded] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [detailItem, setDetailItem] = useState<RelayCatalogItem | null>(null);
  const pendingGroupRef = useRef<string | null>(null);

  const { items: allItems, peersByModelId } = useMemo(
    () => buildRelayModelCatalog(providers),
    [providers]
  );

  // Reset pagination & station-specific group filter when station changes (unless switching directly into a chosen group)
  useEffect(() => {
    setSelectedGroup(pendingGroupRef.current ?? 'all');
    pendingGroupRef.current = null;
    setVisibleLimit(48);
  }, [selectedProviderId]);

  useEffect(() => {
    setVisibleLimit(48);
  }, [query, selectedVendor, selectedTag, selectedGroup, pricingTypeFilter, onlyPriced, onlyAliased, sortMode]);

  const providerMap = useMemo(() => {
    const map = new Map<string, RelayProviderWithSnapshot>();
    for (const p of providers) map.set(p.config.id, p);
    return map;
  }, [providers]);

  const selectedProvider = useMemo(
    () => (selectedProviderId !== 'all' ? providerMap.get(selectedProviderId) ?? null : null),
    [providerMap, selectedProviderId]
  );

  const aliasedTotalCount = useMemo(
    () => allItems.filter((item) => item.isAliased).length,
    [allItems]
  );

  // Base items scoped by query + pricingType + onlyPriced + onlyAliased (used to compute live facet counts)
  const searchScopedItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    const tokens = q ? q.split(/\s+/).filter(Boolean) : [];
    return allItems.filter((item) => {
      if (onlyPriced && !item.hasPrice) return false;
      if (onlyAliased && !item.isAliased) return false;
      if (pricingTypeFilter !== 'all') {
        if (!item.hasPrice || item.pricingType !== pricingTypeFilter) return false;
      }
      if (tokens.length > 0) {
        const hay = [
          item.modelId,
          item.canonicalModelId,
          item.realModelName,
          item.aliasNote || '',
          item.variant || '',
          item.providerName,
          item.vendor,
          item.groupName || '',
          item.groups.map((g) => g.name).join(' '),
          item.tags.join(' '),
          item.endpoints.join(' '),
          item.description || '',
        ]
          .join(' ')
          .toLowerCase();
        if (!tokens.every((t) => hay.includes(t))) return false;
      }
      return true;
    });
  }, [allItems, query, pricingTypeFilter, onlyPriced, onlyAliased]);

  // Station facet list (always shows all configured stations, with live matched count)
  const stationFacets = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of searchScopedItems) {
      if (selectedVendor !== 'all' && item.vendor !== selectedVendor) continue;
      if (selectedTag !== 'all' && !item.tags.includes(selectedTag)) continue;
      counts.set(item.providerId, (counts.get(item.providerId) ?? 0) + 1);
    }
    return providers
      .map((p) => ({
        provider: p,
        count: counts.get(p.config.id) ?? 0,
      }))
      .sort((a, b) => {
        if ((b.count > 0 ? 1 : 0) !== (a.count > 0 ? 1 : 0)) {
          return (b.count > 0 ? 1 : 0) - (a.count > 0 ? 1 : 0);
        }
        return 0;
      });
  }, [providers, searchScopedItems, selectedVendor, selectedTag]);

  // Items scoped to selected station (for vendor/tag/group facets)
  const stationScopedItems = useMemo(() => {
    if (selectedProviderId === 'all') return searchScopedItems;
    return searchScopedItems.filter((item) => item.providerId === selectedProviderId);
  }, [searchScopedItems, selectedProviderId]);

  const groupFacets = useMemo(() => {
    const map = new Map<
      string,
      { name: string; ratio?: number; description?: string; count: number }
    >();
    for (const item of stationScopedItems) {
      if (selectedVendor !== 'all' && item.vendor !== selectedVendor) continue;
      if (selectedTag !== 'all' && !item.tags.includes(selectedTag)) continue;
      const seen = new Set<string>();
      for (const g of item.groups) {
        if (!g.name || seen.has(g.name)) continue;
        seen.add(g.name);
        const cur = map.get(g.name);
        if (cur) {
          cur.count += 1;
          if (!cur.description && g.description) cur.description = g.description;
        } else {
          map.set(g.name, { name: g.name, ratio: g.ratio, description: g.description, count: 1 });
        }
      }
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-CN'));
  }, [stationScopedItems, selectedVendor, selectedTag]);

  const vendorFacets = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of stationScopedItems) {
      if (selectedTag !== 'all' && !item.tags.includes(selectedTag)) continue;
      if (selectedGroup !== 'all' && !item.groups.some((g) => g.name === selectedGroup)) continue;
      counts.set(item.vendor, (counts.get(item.vendor) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => {
        if (a.name === '其他') return 1;
        if (b.name === '其他') return -1;
        return b.count - a.count || a.name.localeCompare(b.name, 'zh-CN');
      });
  }, [stationScopedItems, selectedTag, selectedGroup]);

  const tagFacets = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of stationScopedItems) {
      if (selectedVendor !== 'all' && item.vendor !== selectedVendor) continue;
      if (selectedGroup !== 'all' && !item.groups.some((g) => g.name === selectedGroup)) continue;
      for (const t of item.tags) {
        counts.set(t, (counts.get(t) ?? 0) + 1);
      }
    }
    return CANONICAL_CAPABILITY_TAGS.map((name) => ({
      name,
      count: counts.get(name) ?? 0,
    })).filter((t) => t.count > 0);
  }, [stationScopedItems, selectedVendor, selectedGroup]);

  // Final filtered, group-repriced & sorted list
  const filteredItems = useMemo(() => {
    let out = stationScopedItems.filter((item) => {
      if (selectedVendor !== 'all' && item.vendor !== selectedVendor) return false;
      if (selectedTag !== 'all' && !item.tags.includes(selectedTag)) return false;
      if (selectedGroup !== 'all' && !item.groups.some((g) => g.name === selectedGroup)) return false;
      return true;
    });

    if (selectedGroup !== 'all') {
      out = recomputeCrossRelayCheapest(
        out.map((item) => repriceCatalogItemForGroup(item, selectedGroup))
      );
    }

    out.sort((a, b) => {
      if (sortMode === 'name_asc') {
        return a.modelId.localeCompare(b.modelId) || a.sortCostRmb - b.sortCostRmb;
      }
      if (sortMode === 'price_desc') {
        if (a.hasPrice !== b.hasPrice) return a.hasPrice ? -1 : 1;
        return b.sortCostRmb - a.sortCostRmb || a.modelId.localeCompare(b.modelId);
      }
      // price_asc: priced first, lowest RMB cost first
      if (a.hasPrice !== b.hasPrice) return a.hasPrice ? -1 : 1;
      return a.sortCostRmb - b.sortCostRmb || a.modelId.localeCompare(b.modelId);
    });
    return out;
  }, [stationScopedItems, selectedVendor, selectedTag, selectedGroup, sortMode]);

  const uniqueModelCount = useMemo(() => {
    const s = new Set<string>();
    for (const item of filteredItems) s.add(item.canonicalModelId.toLowerCase());
    return s.size;
  }, [filteredItems]);

  // Grouped-by-station buckets (when viewing All Stations with groupByStation ON)
  const groupedSections = useMemo(() => {
    if (selectedProviderId !== 'all' || !groupByStation) return [];
    const order = new Map<string, number>();
    providers.forEach((p, idx) => order.set(p.config.id, idx));

    const bucketMap = new Map<string, RelayCatalogItem[]>();
    for (const item of filteredItems) {
      const arr = bucketMap.get(item.providerId) ?? [];
      arr.push(item);
      bucketMap.set(item.providerId, arr);
    }

    return Array.from(bucketMap.entries())
      .map(([providerId, items]) => ({
        provider: providerMap.get(providerId)!,
        items,
      }))
      .filter((s) => Boolean(s.provider))
      .sort((a, b) => (order.get(a.provider.config.id) ?? 999) - (order.get(b.provider.config.id) ?? 999));
  }, [selectedProviderId, groupByStation, filteredItems, providers, providerMap]);

  const hasActiveFilters =
    selectedProviderId !== 'all' ||
    selectedVendor !== 'all' ||
    selectedTag !== 'all' ||
    selectedGroup !== 'all' ||
    pricingTypeFilter !== 'all' ||
    onlyPriced ||
    onlyAliased ||
    Boolean(query.trim());

  function resetAllFilters() {
    setQuery('');
    onSelectProviderId('all');
    setSelectedVendor('all');
    setSelectedTag('all');
    setSelectedGroup('all');
    setPricingTypeFilter('all');
    setOnlyPriced(false);
    setOnlyAliased(false);
  }

  async function copyText(text: string, label: string, flashId: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(flashId);
      setTimeout(() => setCopiedKey((cur) => (cur === flashId ? null : cur)), 1500);
      onNotify(`已复制${label}：${text}`);
    } catch {
      onNotify('复制失败');
    }
  }

  function renderModelCard(item: RelayCatalogItem, hideStationBadge = false) {
    const vMeta = VENDOR_BADGE_META[item.vendor] ?? VENDOR_BADGE_META['其他'];
    const isCopied = copiedKey === item.key;

    return (
      <div
        key={item.key}
        className="group rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 hover:border-[var(--border-strong)] hover:shadow-xs transition-all flex flex-col justify-between gap-3"
      >
        <div className="space-y-2.5">
          {/* Card Header: Vendor icon + Model ID + Copy */}
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2.5 min-w-0">
              <div
                className={`h-9 w-9 shrink-0 rounded-lg flex items-center justify-center text-[11px] font-bold tracking-tight ${vMeta.bg} ${vMeta.text}`}
                title={item.vendor}
              >
                {vMeta.short}
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className="font-mono text-[13px] font-semibold text-[var(--text-primary)] break-all leading-snug"
                    title={`中转站调用名：${item.modelId}`}
                  >
                    {item.modelId}
                  </span>
                  {item.variant && (
                    <span className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[var(--text-secondary)]">
                      {item.variant}
                    </span>
                  )}
                </div>
                {item.isAliased && (
                  <div
                    className="mt-1 flex flex-wrap items-center gap-1"
                    title={
                      item.aliasNote
                        ? `别名识别：${item.aliasNote}（调用时请仍使用中转站名 ${item.modelId}）`
                        : `实际真实模型：${item.realModelName}`
                    }
                  >
                    <span className="inline-flex items-center gap-1 rounded border border-amber-500/25 bg-amber-500/10 px-1.5 py-0.5 text-[10px] text-amber-800 dark:text-amber-300 max-w-full">
                      <span className="shrink-0 opacity-75">实为</span>
                      <span className="font-mono font-semibold truncate">{item.realModelName}</span>
                    </span>
                  </div>
                )}
                <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">{item.vendor}</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void copyText(item.modelId, '模型 ID', item.key)}
              title="复制模型 ID"
              className="shrink-0 rounded-md p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
            >
              {isCopied ? (
                <Check className="h-3.5 w-3.5 text-emerald-500" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
            </button>
          </div>

          {/* Station Badge + Cheapest + Capability Tags */}
          <div className="flex flex-wrap items-center gap-1.5">
            {!hideStationBadge && (
              <button
                type="button"
                onClick={() => onSelectProviderId(item.providerId)}
                title={`点击只看「${item.providerName}」的模型`}
                className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-medium cursor-pointer transition-opacity hover:opacity-85 ${getStationBadgeClass(item.providerId)}`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    item.providerReachable ? 'bg-emerald-500' : 'bg-rose-400'
                  }`}
                />
                <span className="truncate max-w-[140px]">{item.providerName}</span>
              </button>
            )}
            {item.isCheapestAcrossRelays && (
              <span className="inline-flex items-center gap-0.5 rounded-md bg-emerald-500/12 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="h-2.5 w-2.5" />
                跨站最低
              </span>
            )}
            {item.peerRelayCount > 1 && (
              <button
                type="button"
                onClick={() => setDetailItem(item)}
                className="inline-flex items-center rounded-md bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)] hover:text-[var(--accent)] cursor-pointer"
              >
                {item.peerRelayCount} 站比价
              </button>
            )}
            {item.tags.map((t) => (
              <span
                key={t}
                className="rounded-md bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)]"
              >
                {t}
              </span>
            ))}
          </div>

          {/* Description */}
          {item.description && (
            <p className="text-[11px] leading-relaxed text-[var(--text-secondary)] line-clamp-2">
              {item.description}
            </p>
          )}

          {/* Pricing Block */}
          <div className="pt-0.5">{renderPricingBlock(item, priceMode, tokenUnit, false)}</div>
        </div>

          {/* Footer: Group / Endpoint + Detail */}
        <div className="space-y-1.5 border-t border-[var(--border-default)]/70 pt-2.5 text-[11px] text-[var(--text-muted)]">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0 truncate">
              {item.groups.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setDetailItem(item)}
                  className="inline-flex items-center gap-1 max-w-full truncate text-left hover:text-[var(--accent)] cursor-pointer"
                  title={
                    item.hasMultiGroupPricing
                      ? `当前按「${item.activeGroup?.name || item.groups[0].name}」倍率折算，点击查看全部 ${item.groups.length} 个分组的实付差价`
                      : item.groupName || item.groups.map((g) => g.name).join(', ')
                  }
                >
                  <span className="shrink-0">
                    {selectedGroup !== 'all' ? '当前分组' : '按'}
                  </span>
                  <span
                    className={`truncate font-medium ${
                      selectedGroup !== 'all'
                        ? 'text-[var(--accent)]'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    {(item.activeGroup ?? item.groups[0]).name}
                    {(item.activeGroup ?? item.groups[0]).ratio !== undefined
                      ? ` ${(item.activeGroup ?? item.groups[0]).ratio}x`
                      : ''}
                  </span>
                  {item.hasMultiGroupPricing && selectedGroup === 'all' && (
                    <span className="shrink-0 rounded bg-sky-500/10 px-1 py-0.25 text-[10px] font-medium text-sky-700 dark:text-sky-300 tabular-nums">
                      {item.groupRatioRange
                        ? `${item.groups.length}组 ${item.groupRatioRange[0]}~${item.groupRatioRange[1]}x`
                        : `${item.groups.length}组差价`}
                    </span>
                  )}
                  {!item.hasMultiGroupPricing && item.groups.length > 1 && (
                    <span className="shrink-0 text-[10px] text-[var(--text-muted)]">
                      +{item.groups.length - 1}
                    </span>
                  )}
                </button>
              ) : (
                <span>
                  端点 <span className="font-mono text-[var(--text-secondary)]">{item.endpoints[0]}</span>
                </span>
              )}
            </div>
            {item.groups.length > 0 && (
              <span className="shrink-0 font-mono text-[10px] text-[var(--text-muted)] truncate max-w-[92px]">
                {item.endpoints[0]}
              </span>
            )}
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="truncate tabular-nums text-[10px]" title={item.providerBalanceDisplay}>
              {item.providerReachable ? (
                <span className="inline-flex items-center gap-1">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  {formatCompactBalance(item.providerBalanceRmb)
                    ? `余 ${formatCompactBalance(item.providerBalanceRmb)}`
                    : item.providerLatencyMs > 0
                      ? `${item.providerLatencyMs}ms`
                      : '在线'}
                </span>
              ) : (
                <span className="text-rose-500">未连通</span>
              )}
            </span>
            <button
              type="button"
              onClick={() => setDetailItem(item)}
              className="inline-flex items-center gap-0.5 text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--accent)] cursor-pointer shrink-0"
            >
              详情
              <ChevronRight className="h-3 w-3" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  function renderTableView(rows: RelayCatalogItem[], hideStationCol = false) {
    return (
      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)]/60 text-[var(--text-secondary)]">
                <th className="px-3.5 py-2.5 font-medium">中转站命名 / 真实模型</th>
                {!hideStationCol && <th className="px-3.5 py-2.5 font-medium">所属中转站</th>}
                <th className="px-3.5 py-2.5 font-medium">标签 / 分组</th>
                <th className="px-3.5 py-2.5 font-medium">
                  {priceMode === 'rmb' ? '实付折合 RMB' : '站点原价'} ({tokenUnit.toUpperCase()})
                </th>
                <th className="px-3.5 py-2.5 font-medium">站点余额</th>
                <th className="px-3.5 py-2.5 font-medium text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-default)]">
              {rows.map((item) => {
                const vMeta = VENDOR_BADGE_META[item.vendor] ?? VENDOR_BADGE_META['其他'];
                return (
                  <tr key={item.key} className="hover:bg-[var(--bg-subtle)]/35">
                    <td className="px-3.5 py-2.5">
                      <div className="flex items-center gap-2">
                        <span
                          className={`h-6 w-6 shrink-0 rounded flex items-center justify-center text-[10px] font-bold ${vMeta.bg} ${vMeta.text}`}
                        >
                          {vMeta.short}
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono font-medium text-[var(--text-primary)]">
                              {item.modelId}
                            </span>
                            {item.variant && (
                              <span className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[10px]">
                                {item.variant}
                              </span>
                            )}
                            {item.isCheapestAcrossRelays && <Badge tone="success">跨站最低</Badge>}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-[var(--text-muted)]">
                            <span>{item.vendor}</span>
                            {item.isAliased && (
                              <span
                                className="inline-flex items-center gap-1 rounded border border-amber-500/25 bg-amber-500/10 px-1.5 py-0.25 text-[10px] text-amber-800 dark:text-amber-300"
                                title={item.aliasNote || item.realModelName}
                              >
                                <span className="opacity-75">实为</span>
                                <span className="font-mono font-semibold">{item.realModelName}</span>
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    </td>
                    {!hideStationCol && (
                      <td className="px-3.5 py-2.5">
                        <button
                          type="button"
                          onClick={() => onSelectProviderId(item.providerId)}
                          className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium cursor-pointer ${getStationBadgeClass(item.providerId)}`}
                        >
                          {item.providerName}
                        </button>
                      </td>
                    )}
                    <td className="px-3.5 py-2.5">
                      <div className="flex flex-wrap gap-1">
                        {item.tags.map((t) => (
                          <span
                            key={t}
                            className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)]"
                          >
                            {t}
                          </span>
                        ))}
                      </div>
                      {item.groupName && (
                        <div className="mt-0.5 text-[10px] text-[var(--text-muted)] truncate max-w-[180px]">
                          {item.groupName}
                        </div>
                      )}
                    </td>
                    <td className="px-3.5 py-2.5">
                      {renderPricingBlock(item, priceMode, tokenUnit, true)}
                    </td>
                    <td className="px-3.5 py-2.5 tabular-nums text-[var(--text-secondary)] max-w-[160px] truncate">
                      {item.providerBalanceDisplay}
                    </td>
                    <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => void copyText(item.modelId, '模型 ID', item.key)}
                        >
                          <Copy className="h-3 w-3" />
                          复制
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => setDetailItem(item)}>
                          详情
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    );
  }

  const detailPeers = useMemo(() => {
    if (!detailItem) return [];
    return peersByModelId.get(detailItem.canonicalModelId.trim().toLowerCase()) ?? [];
  }, [detailItem, peersByModelId]);

  const detailProviderObj = detailItem ? providerMap.get(detailItem.providerId) : undefined;

  return (
    <div className="space-y-4">
      {/* Top Centered Search Bar (HeroUI SearchField) */}
      <AppSearchField
        ariaLabel="搜索模型名称、中转站、供应商、分组、端点或标签"
        value={query}
        onChange={setQuery}
        placeholder="搜索模型名称、中转站、供应商、分组、端点或标签（如 gpt-image / claude / deepseek / veo / 视频）..."
        className="w-full"
      />

      {/* Main 2-Column Layout: Left Facet Rail + Right Model Plaza */}
      <div className="grid grid-cols-1 lg:grid-cols-[268px_minmax(0,1fr)] gap-4 items-start">
        {/* LEFT FILTER SIDEBAR */}
        <div className="space-y-3 lg:sticky lg:top-3 lg:max-h-[calc(100vh-5rem)] lg:overflow-y-auto lg:pr-1 pb-6">
          {/* 1. 中转站区分（核心过滤器） */}
          <Card className="p-3 space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold text-[var(--text-primary)]">
              <span className="inline-flex items-center gap-1.5">
                <Server className="h-3.5 w-3.5 text-[var(--accent)]" />
                按中转站区分
              </span>
              <span className="text-[11px] font-normal text-[var(--text-muted)] tabular-nums">
                {providers.length} 站
              </span>
            </div>

            <div className="space-y-1 max-h-[220px] overflow-y-auto pr-0.5">
              <button
                type="button"
                onClick={() => onSelectProviderId('all')}
                className={`w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs transition-colors cursor-pointer ${
                  selectedProviderId === 'all'
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
                }`}
              >
                <span className="inline-flex items-center gap-1.5 truncate">
                  <Layers className="h-3.5 w-3.5 shrink-0" />
                  全部中转站
                </span>
                <span className="shrink-0 rounded-full bg-[var(--bg-surface)]/80 px-1.5 py-0.5 text-[10px] tabular-nums">
                  {stationFacets.reduce((sum, s) => sum + s.count, 0)}
                </span>
              </button>

              {stationFacets.map(({ provider, count }) => {
                const { config, snapshot } = provider;
                const active = selectedProviderId === config.id;
                const bal = formatCompactBalance(snapshot?.balanceRmb);
                return (
                  <button
                    key={config.id}
                    type="button"
                    onClick={() => onSelectProviderId(active ? 'all' : config.id)}
                    className={`w-full flex items-center justify-between gap-1.5 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer ${
                      active
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
                    }`}
                    title={`${config.name} · ${snapshot?.rawBalanceDisplay || '未探测'}`}
                  >
                    <span className="flex items-center gap-1.5 min-w-0">
                      <span
                        className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                          snapshot?.reachable
                            ? 'bg-emerald-500'
                            : snapshot
                              ? 'bg-rose-400'
                              : 'bg-zinc-400'
                        }`}
                      />
                      <span className="truncate">{config.name}</span>
                    </span>
                    <span className="flex items-center gap-1 shrink-0 tabular-nums">
                      {bal && (
                        <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-medium">
                          {bal}
                        </span>
                      )}
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-[10px] ${
                          active
                            ? 'bg-[var(--accent)]/15 text-[var(--accent)]'
                            : 'bg-[var(--bg-subtle)] text-[var(--text-muted)]'
                        }`}
                      >
                        {count}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </Card>

          {/* 2. 模型标签与计费方式（高频筛选前置，无需长滚） */}
          <Card className="p-3 space-y-2.5">
            <button
              type="button"
              onClick={() => setTagsOpen((v) => !v)}
              className="w-full flex items-center justify-between text-xs font-semibold text-[var(--text-primary)] cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5">
                <Tag className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                模型标签与计费
              </span>
              <ChevronDown
                className={`h-3.5 w-3.5 text-[var(--text-muted)] transition-transform ${
                  tagsOpen ? '' : '-rotate-90'
                }`}
              />
            </button>
            {tagsOpen && (
              <div className="space-y-2.5">
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSelectedTag('all')}
                    className={`rounded-full border px-2.5 py-1 text-[11px] cursor-pointer ${
                      selectedTag === 'all'
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] font-medium'
                        : 'border-[var(--border-default)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]'
                    }`}
                  >
                    全部标签
                  </button>
                  {tagFacets.map((t) => {
                    const active = selectedTag === t.name;
                    return (
                      <button
                        key={t.name}
                        type="button"
                        onClick={() => setSelectedTag(active ? 'all' : t.name)}
                        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] cursor-pointer ${
                          active
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] font-medium'
                            : 'border-[var(--border-default)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        <span>{t.name}</span>
                        <span className="text-[10px] tabular-nums opacity-70">{t.count}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="border-t border-[var(--border-default)]/70 pt-2.5 space-y-2">
                  <AppFilterPills
                    ariaLabel="按计费方式筛选模型"
                    value={pricingTypeFilter}
                    onChange={(v) => setPricingTypeFilter(v as 'all' | 'token' | 'per_call')}
                    items={[
                      { id: 'all', label: '全部计费' },
                      { id: 'token', label: '按量计费' },
                      { id: 'per_call', label: '按次/按秒' },
                    ]}
                  />
                  <AppCheckbox
                    checked={onlyPriced}
                    onChange={setOnlyPriced}
                    label="只看已有明确标价的模型"
                  />
                  {aliasedTotalCount > 0 && (
                    <div className="flex items-center justify-between gap-2">
                      <AppCheckbox
                        checked={onlyAliased}
                        onChange={setOnlyAliased}
                        label="只看擦边/别名映射"
                      />
                      <span className="rounded-full bg-amber-500/12 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-amber-700 dark:text-amber-300">
                        {aliasedTotalCount}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            )}
          </Card>

          {/* 3. 所有供应商 */}
          <Card className="p-3 space-y-2">
            <button
              type="button"
              onClick={() => setVendorsOpen((v) => !v)}
              className="w-full flex items-center justify-between text-xs font-semibold text-[var(--text-primary)] cursor-pointer"
            >
              <span>所有供应商</span>
              <ChevronDown
                className={`h-3.5 w-3.5 text-[var(--text-muted)] transition-transform ${
                  vendorsOpen ? '' : '-rotate-90'
                }`}
              />
            </button>
            {vendorsOpen && (
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setSelectedVendor('all')}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] transition-colors cursor-pointer ${
                    selectedVendor === 'all'
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] font-medium'
                      : 'border-[var(--border-default)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <span>所有供应商</span>
                  <span className="text-[10px] tabular-nums opacity-75">
                    {vendorFacets.reduce((s, v) => s + v.count, 0)}
                  </span>
                </button>
                {vendorFacets.map((v) => {
                  const active = selectedVendor === v.name;
                  const meta = VENDOR_BADGE_META[v.name] ?? VENDOR_BADGE_META['其他'];
                  return (
                    <button
                      key={v.name}
                      type="button"
                      onClick={() => setSelectedVendor(active ? 'all' : v.name)}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] transition-colors cursor-pointer ${
                        active
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] font-medium'
                          : 'border-[var(--border-default)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <span
                        className={`h-4 w-4 rounded-full flex items-center justify-center text-[9px] font-bold ${meta.bg} ${meta.text}`}
                      >
                        {meta.short.slice(0, 1)}
                      </span>
                      <span>{v.name}</span>
                      <span className="text-[10px] tabular-nums opacity-70">{v.count}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </Card>

          {/* 4. 分组与倍率（像 DragonAPI 的分组胶囊） */}
          {groupFacets.length > 0 && (
            <Card className="p-3 space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-[var(--text-primary)]">
                <span className="inline-flex items-center gap-1.5">
                  <Filter className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                  {selectedProvider ? '本站分组与倍率' : '热门分组'}
                </span>
                {selectedGroup !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setSelectedGroup('all')}
                    className="text-[10px] font-normal text-[var(--accent)] hover:underline cursor-pointer"
                  >
                    全部
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(groupsExpanded ? groupFacets : groupFacets.slice(0, 10)).map((g) => {
                  const active = selectedGroup === g.name;
                  return (
                    <button
                      key={g.name}
                      type="button"
                      onClick={() => setSelectedGroup(active ? 'all' : g.name)}
                      title={
                        g.description
                          ? `${g.name}${g.ratio !== undefined ? ` (${g.ratio}x)` : ''} · ${g.description}`
                          : `点击按「${g.name}」倍率实时重算该分组下全部模型单价`
                      }
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] transition-colors cursor-pointer ${
                        active
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] font-medium'
                          : 'border-[var(--border-default)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <span className="truncate max-w-[140px]">{g.name}</span>
                      {g.ratio !== undefined && (
                        <span className="text-[10px] font-mono opacity-75">x{g.ratio}</span>
                      )}
                    </button>
                  );
                })}
              </div>
              {groupFacets.length > 10 && (
                <button
                  type="button"
                  onClick={() => setGroupsExpanded((v) => !v)}
                  className="text-[11px] text-[var(--accent)] hover:underline cursor-pointer"
                >
                  {groupsExpanded ? '收起分组' : `展开全部分组 (${groupFacets.length})`}
                </button>
              )}
            </Card>
          )}
        </div>

        {/* RIGHT MAIN CONTENT */}
        <div className="space-y-3 min-w-0">
          {/* Active Station Banner (when filtering to one station) */}
          {selectedProvider && (
            <Card className="p-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-semibold ${getStationBadgeClass(selectedProvider.config.id)}`}
                  >
                    <span
                      className={`h-2 w-2 rounded-full ${
                        selectedProvider.snapshot?.reachable ? 'bg-emerald-500' : 'bg-rose-500'
                      }`}
                    />
                    {selectedProvider.config.name}
                  </span>
                  <Badge tone="neutral">{PROTOCOL_SHORT[selectedProvider.config.protocol]}</Badge>
                  <span className="text-xs text-[var(--text-secondary)] tabular-nums">
                    余额：<strong className="text-[var(--text-primary)]">{selectedProvider.snapshot?.rawBalanceDisplay || '未探测'}</strong>
                  </span>
                  <span className="text-xs text-[var(--text-muted)]">
                    · {formatRateLabel(selectedProvider.config)}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-muted)]">
                  <button
                    type="button"
                    onClick={() =>
                      void copyText(
                        selectedProvider.config.baseUrl,
                        'Base URL',
                        `url-${selectedProvider.config.id}`
                      )
                    }
                    className="inline-flex items-center gap-1 font-mono hover:text-[var(--accent)] cursor-pointer"
                    title="点击复制 API Base URL"
                  >
                    {selectedProvider.config.baseUrl}
                    <Copy className="h-3 w-3 opacity-70" />
                  </button>
                  <span>·</span>
                  <span>Key: <code className="font-mono">{selectedProvider.config.keyFingerprint}</code></span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={probingId === selectedProvider.config.id || probingId === '__all__'}
                  onClick={() => void onProbeOne(selectedProvider.config.id)}
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${
                      probingId === selectedProvider.config.id ? 'animate-spin' : ''
                    }`}
                  />
                  刷新本站
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => onOpenConfig(selectedProvider.config)}
                >
                  <Settings2 className="h-3.5 w-3.5" />
                  汇率/标价
                </Button>
                {selectedProvider.config.consoleUrl && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => onOpenUrl(selectedProvider.config.consoleUrl)}
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    控制台
                  </Button>
                )}
              </div>
            </Card>
          )}

          {/* Top Toolbar (DragonAPI style: count + Standard/Recharge + /1M /1K + Sort + Grid/Table) */}
          <Card className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-semibold text-[var(--text-primary)] tabular-nums">
                {filteredItems.length} 条报价
              </span>
              <span className="text-[var(--text-muted)] tabular-nums">
                / {uniqueModelCount} 个去重模型
              </span>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] text-[var(--accent)] hover:bg-[var(--accent-soft)] cursor-pointer"
                >
                  <X className="h-3 w-3" />
                  重置筛选
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Group by Station vs Flat Compare (when viewing All Stations) */}
              {selectedProviderId === 'all' && (
                <AppTabs
                  ariaLabel="切换按站分区或跨站平铺"
                  value={groupByStation ? 'station' : 'flat'}
                  onChange={(v) => setGroupByStation(v === 'station')}
                  items={[
                    { id: 'station', label: '按站分区' },
                    { id: 'flat', label: '跨站平铺' },
                  ]}
                />
              )}

              {/* RMB Recharge vs Raw Currency */}
              <AppTabs
                ariaLabel="切换实付折合人民币或原始标价"
                value={priceMode}
                onChange={(v) => setPriceMode(v as ModelPriceMode)}
                items={[
                  { id: 'rmb', label: '实付 ¥' },
                  { id: 'raw', label: '原价' },
                ]}
              />

              {/* /1M vs /1K */}
              <AppTabs
                ariaLabel="切换 Token 计价单位"
                value={tokenUnit}
                onChange={(v) => setTokenUnit(v as TokenPriceUnit)}
                items={[
                  { id: '1m', label: '/1M' },
                  { id: '1k', label: '/1K' },
                ]}
              />

              {/* Sort */}
              <div className="inline-flex items-center gap-1.5">
                <ArrowUpDown className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                <AppSelect
                  ariaLabel="模型排序方式"
                  size="xs"
                  value={sortMode}
                  onChange={(v) => setSortMode(v as SortMode)}
                  className="min-w-[120px]"
                  triggerClassName="bg-[var(--bg-surface)]"
                  options={[
                    { value: 'price_asc', label: '价格低→高' },
                    { value: 'price_desc', label: '价格高→低' },
                    { value: 'name_asc', label: '名称 A-Z' },
                  ]}
                />
              </div>

              {/* Grid vs Table Toggle */}
              <AppTabs
                ariaLabel="切换卡片或表格视图"
                value={viewMode}
                onChange={(v) => setViewMode(v as ViewMode)}
                items={[
                  { id: 'grid', label: <LayoutGrid className="h-3.5 w-3.5" /> },
                  { id: 'table', label: <Table2 className="h-3.5 w-3.5" /> },
                ]}
              />
            </div>
          </Card>

          {/* Empty State */}
          {filteredItems.length === 0 ? (
            <EmptyState
              icon={<Search className="h-5 w-5" />}
              title="没有匹配到符合条件的模型"
              description="尝试清空关键词或放宽左侧的中转站、供应商、标签筛选条件；若是新站点尚未抓取模型，请先点击右上角「探测全部站点」。"
              action={
                hasActiveFilters ? (
                  <Button variant="secondary" onClick={resetAllFilters}>
                    重置全部筛选
                  </Button>
                ) : undefined
              }
            />
          ) : selectedProviderId === 'all' && groupByStation ? (
            /* GROUPED BY STATION VIEW (Clearly separates each relay!) */
            <div className="space-y-4">
              {groupedSections.map(({ provider, items }) => {
                const { config, snapshot } = provider;
                const isExpanded = Boolean(expandedStationIds[config.id]);
                const defaultPreviewCount = groupedSections.length <= 2 ? 12 : 6;
                const shownItems = isExpanded ? items : items.slice(0, defaultPreviewCount);
                const remaining = items.length - shownItems.length;

                return (
                  <div
                    key={config.id}
                    className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/35 p-3.5 space-y-3"
                  >
                    {/* Station Section Header */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-semibold ${getStationBadgeClass(config.id)}`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              snapshot?.reachable ? 'bg-emerald-500' : 'bg-rose-400'
                            }`}
                          />
                          {config.name}
                        </span>
                        <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                          {items.length} 条模型报价
                        </span>
                        <span
                          className="text-[11px] text-[var(--text-secondary)] tabular-nums"
                          title={snapshot?.rawBalanceDisplay || '未探测'}
                        >
                          · 余额：{formatShortBalanceStatus(snapshot?.balanceRmb, snapshot?.rawBalanceDisplay || '未探测')}
                        </span>
                        <span className="text-[11px] text-[var(--text-muted)]">
                          · {formatRateLabel(config)}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => onSelectProviderId(config.id)}
                        >
                          只看本站
                          <ChevronRight className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>

                    {viewMode === 'grid' ? (
                      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                        {shownItems.map((item) => renderModelCard(item, true))}
                      </div>
                    ) : (
                      renderTableView(shownItems, true)
                    )}

                    {remaining > 0 && (
                      <div className="flex items-center justify-center gap-2 pt-1">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() =>
                            setExpandedStationIds((prev) => ({ ...prev, [config.id]: true }))
                          }
                        >
                          展开本站剩余 {remaining} 个模型
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => onSelectProviderId(config.id)}
                        >
                          进入本站独立视图 →
                        </Button>
                      </div>
                    )}
                    {isExpanded && items.length > defaultPreviewCount && (
                      <div className="flex justify-center pt-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            setExpandedStationIds((prev) => ({ ...prev, [config.id]: false }))
                          }
                        >
                          收起至前 {defaultPreviewCount} 个
                        </Button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            /* FLAT VIEW (Single Station or Cross-Station Flat Compare) */
            <div className="space-y-3">
              {viewMode === 'grid' ? (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                  {filteredItems
                    .slice(0, visibleLimit)
                    .map((item) => renderModelCard(item, selectedProviderId !== 'all'))}
                </div>
              ) : (
                renderTableView(filteredItems.slice(0, visibleLimit), selectedProviderId !== 'all')
              )}

              {filteredItems.length > visibleLimit && (
                <div className="flex items-center justify-center gap-2 pt-1">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setVisibleLimit((v) => v + 48)}
                  >
                    加载更多（剩余 {filteredItems.length - visibleLimit} 条）
                  </Button>
                  {filteredItems.length <= 400 && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setVisibleLimit(filteredItems.length)}
                    >
                      全部显示
                    </Button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Model Detail & Cross-Relay Comparison Modal */}
      <Modal
        open={Boolean(detailItem)}
        title={
          detailItem
            ? detailItem.isAliased
              ? `模型详情：${detailItem.modelId}（实为 ${detailItem.realModelName}）`
              : `模型详情：${detailItem.modelId}`
            : ''
        }
        onClose={() => setDetailItem(null)}
        widthClass="max-w-3xl"
      >
        {detailItem && (
          <div className="space-y-4 text-xs">
            {/* Identity Header */}
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <code
                    className="rounded bg-[var(--bg-subtle)] px-2 py-1 font-mono text-sm font-semibold text-[var(--text-primary)]"
                    title="该中转站实际调用 ID"
                  >
                    {detailItem.modelId}
                  </code>
                  {detailItem.variant && <Badge tone="neutral">{detailItem.variant}</Badge>}
                  <Badge tone="neutral">{detailItem.vendor}</Badge>
                  {detailItem.tags.map((t) => (
                    <Badge key={t} tone="accent">
                      {t}
                    </Badge>
                  ))}
                </div>
                {detailItem.isAliased && (
                  <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/25 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-900 dark:text-amber-200">
                    <span className="font-medium">实际真实模型：</span>
                    <code className="rounded bg-[var(--bg-surface)]/80 px-1.5 py-0.5 font-mono font-semibold text-[var(--text-primary)]">
                      {detailItem.realModelName}
                    </code>
                    {detailItem.aliasNote && (
                      <span className="text-[10px] opacity-80">· {detailItem.aliasNote}</span>
                    )}
                    <span className="text-[10px] opacity-75">（API 调用请仍填中转站名）</span>
                  </div>
                )}
                {detailItem.description && (
                  <p className="text-[var(--text-secondary)] leading-relaxed">
                    {detailItem.description}
                  </p>
                )}
              </div>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void copyText(detailItem.modelId, '中转站调用名', `modal-${detailItem.key}`)}
              >
                <Copy className="h-3.5 w-3.5" />
                复制调用名
              </Button>
            </div>

            {/* Current Station Details */}
            <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/55 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-[var(--text-primary)]">当前中转站：</span>
                  <span
                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium ${getStationBadgeClass(detailItem.providerId)}`}
                  >
                    {detailItem.providerName}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      void copyText(
                        detailItem.providerBaseUrl,
                        'Base URL',
                        `modal-url-${detailItem.providerId}`
                      )
                    }
                  >
                    <Copy className="h-3 w-3" />
                    复制 Base URL
                  </Button>
                  {detailProviderObj?.config.consoleUrl && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => onOpenUrl(detailProviderObj.config.consoleUrl)}
                    >
                      <ExternalLink className="h-3 w-3" />
                      控制台
                    </Button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[11px]">
                <div className="rounded-lg bg-[var(--bg-surface)] p-2.5 border border-[var(--border-default)]/70">
                  <div className="text-[var(--text-muted)] mb-1">实付折合人民币（按站内汇率）</div>
                  {renderPricingBlock(detailItem, 'rmb', tokenUnit, true)}
                </div>
                <div className="rounded-lg bg-[var(--bg-surface)] p-2.5 border border-[var(--border-default)]/70">
                  <div className="text-[var(--text-muted)] mb-1">站点原始标价</div>
                  {renderPricingBlock(detailItem, 'raw', tokenUnit, true)}
                </div>
              </div>

              <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[var(--text-secondary)]">
                <span>
                  Base URL：<code className="font-mono text-[var(--text-primary)]">{detailItem.providerBaseUrl}</code>
                </span>
                <span>余额：{detailItem.providerBalanceDisplay}</span>
                <span>端点：{detailItem.endpoints.join(', ')}</span>
              </div>

              {detailItem.groups.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-[var(--border-default)]/60">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-[var(--text-primary)]">
                      本站各分组倍率与实付单价对照（共 {detailItem.groups.length} 组）
                    </span>
                    <span className="text-[10px] text-[var(--text-muted)]">
                      同一模型在不同分组下倍率与号池质量不同，点击分组可按该组倍率筛选重算
                    </span>
                  </div>
                  <div className="overflow-x-auto rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)]">
                    <table className="w-full border-collapse text-left text-[11px]">
                      <thead>
                        <tr className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)]/70 text-[var(--text-secondary)]">
                          <th className="px-2.5 py-1.5 font-medium">分组</th>
                          <th className="px-2.5 py-1.5 font-medium whitespace-nowrap">倍率</th>
                          <th className="px-2.5 py-1.5 font-medium">实付折合 RMB</th>
                          <th className="px-2.5 py-1.5 font-medium">站点原价</th>
                          <th className="px-2.5 py-1.5 font-medium text-right whitespace-nowrap">操作</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-default)]">
                        {detailItem.groups.map((g) => {
                          const gPrice = computePriceForGroup(detailItem.price, g);
                          const gItem: RelayCatalogItem = {
                            ...detailItem,
                            price: gPrice,
                            groupName: gPrice.groupName,
                          };
                          const isCurrentGroup =
                            (detailItem.activeGroup?.name ?? detailItem.groups[0].name) === g.name;
                          return (
                            <tr
                              key={g.name}
                              className={
                                isCurrentGroup
                                  ? 'bg-[var(--accent-soft)]/45'
                                  : 'hover:bg-[var(--bg-subtle)]/35'
                              }
                            >
                              <td className="px-2.5 py-1.5">
                                <div className="flex items-center gap-1.5">
                                  <span className="font-medium text-[var(--text-primary)]">
                                    {g.name}
                                  </span>
                                  {isCurrentGroup && <Badge tone="accent">当前计价</Badge>}
                                </div>
                                {g.description && (
                                  <div className="mt-0.5 text-[10px] text-[var(--text-muted)] line-clamp-1" title={g.description}>
                                    {g.description}
                                  </div>
                                )}
                              </td>
                              <td className="px-2.5 py-1.5 font-mono tabular-nums text-[var(--text-secondary)] whitespace-nowrap">
                                {g.ratio !== undefined ? `${g.ratio}x` : '独立价'}
                              </td>
                              <td className="px-2.5 py-1.5">
                                {renderPricingBlock(gItem, 'rmb', tokenUnit, true)}
                              </td>
                              <td className="px-2.5 py-1.5">
                                {renderPricingBlock(gItem, 'raw', tokenUnit, true)}
                              </td>
                              <td className="px-2.5 py-1.5 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (selectedProviderId !== detailItem.providerId) {
                                      pendingGroupRef.current = g.name;
                                      onSelectProviderId(detailItem.providerId);
                                    } else {
                                      setSelectedGroup(g.name);
                                    }
                                    setDetailItem(null);
                                  }}
                                  className="text-[var(--accent)] hover:underline cursor-pointer"
                                >
                                  按此组筛选
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>

            {/* Cross-Relay Comparison for same canonical real model */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h4 className="font-semibold text-[var(--text-primary)]">
                  跨中转站同款比价 · <code className="font-mono text-[var(--accent)]">{detailItem.realModelName}</code>（共 {detailPeers.length} 条）
                </h4>
                <span className="text-[11px] text-[var(--text-muted)] shrink-0">
                  按实付折合人民币从低到高排序
                </span>
              </div>

              <div className="overflow-x-auto rounded-lg border border-[var(--border-default)]">
                <table className="w-full border-collapse text-left text-[11px]">
                  <thead>
                    <tr className="bg-[var(--bg-subtle)]/70 text-[var(--text-secondary)] border-b border-[var(--border-default)]">
                      <th className="px-3 py-2 font-medium">中转站</th>
                      <th className="px-3 py-2 font-medium">站内调用名</th>
                      <th className="px-3 py-2 font-medium">分组 / 规格</th>
                      <th className="px-3 py-2 font-medium">实付折合 RMB</th>
                      <th className="px-3 py-2 font-medium whitespace-nowrap">余额</th>
                      <th className="px-3 py-2 font-medium text-right whitespace-nowrap">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-default)]">
                    {detailPeers.map((peer) => {
                      const isCurrent = peer.key === detailItem.key;
                      return (
                        <tr
                          key={peer.key}
                          className={isCurrent ? 'bg-[var(--accent-soft)]/50' : 'hover:bg-[var(--bg-subtle)]/35'}
                        >
                          <td className="px-3 py-2">
                            <div className="flex items-center gap-1.5">
                              <span className="font-medium text-[var(--text-primary)]">
                                {peer.providerName}
                              </span>
                              {peer.isCheapestAcrossRelays && <Badge tone="success">最低</Badge>}
                            </div>
                          </td>
                          <td className="px-3 py-2">
                            <div className="flex items-center gap-1">
                              <code className="font-mono text-[11px] text-[var(--text-primary)]">
                                {peer.modelId}
                              </code>
                              <button
                                type="button"
                                onClick={() => void copyText(peer.modelId, '调用名', `peer-${peer.key}`)}
                                title={`复制 ${peer.modelId}`}
                                className="rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
                              >
                                <Copy className="h-3 w-3" />
                              </button>
                            </div>
                          </td>
                          <td className="px-3 py-2 text-[var(--text-muted)]">
                            {peer.variant ? `[${peer.variant}] ` : ''}
                            {peer.groupName || '默认分组'}
                          </td>
                          <td className="px-3 py-2">
                            {renderPricingBlock(peer, 'rmb', tokenUnit, true)}
                          </td>
                          <td
                            className="px-3 py-2 tabular-nums text-[var(--text-secondary)] whitespace-nowrap"
                            title={peer.providerBalanceDisplay}
                          >
                            {formatShortBalanceStatus(peer.providerBalanceRmb, peer.providerBalanceDisplay)}
                          </td>
                          <td className="px-3 py-2 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => {
                                onSelectProviderId(peer.providerId);
                                setDetailItem(null);
                              }}
                              className="text-[var(--accent)] hover:underline cursor-pointer"
                            >
                              看此站
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
