import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Check, CheckCircle2, Globe, Loader2, MapPin, ShieldCheck, Sparkles } from 'lucide-react';
import {
  DEFAULT_SCAN_PERMISSIONS,
  SCAN_PERMISSION_DESCRIPTORS,
  resolveScanPermissions,
  type DashboardSettings,
  type LocalScanPermissions,
  type WeatherCity,
} from '../../shared/types';
import { api } from '../lib/api';
import { AppSearchField, AppSwitch, Badge, Button, Modal } from './ui';

interface RegionPresetGroup {
  id: string;
  label: string;
  cities: WeatherCity[];
}

const REGION_PRESET_GROUPS: RegionPresetGroup[] = [
  {
    id: 'hot',
    label: '热门城市',
    cities: [
      { id: 'beijing', name: '北京', region: '中国 · 北京市', latitude: 39.9042, longitude: 116.4074, timezone: 'Asia/Shanghai' },
      { id: 'shanghai', name: '上海', region: '中国 · 上海市', latitude: 31.2304, longitude: 121.4737, timezone: 'Asia/Shanghai' },
      { id: 'tokyo', name: '东京', region: '日本 · 东京都', latitude: 35.6762, longitude: 139.6503, timezone: 'Asia/Tokyo' },
      { id: 'singapore', name: '新加坡', region: '新加坡', latitude: 1.3521, longitude: 103.8198, timezone: 'Asia/Singapore' },
      { id: 'hongkong', name: '香港', region: '中国 · 香港', latitude: 22.3193, longitude: 114.1694, timezone: 'Asia/Hong_Kong' },
      { id: 'taipei', name: '台北', region: '中国 · 台湾', latitude: 25.033, longitude: 121.5654, timezone: 'Asia/Taipei' },
      { id: 'seoul', name: '首尔', region: '韩国 · 首尔', latitude: 37.5665, longitude: 126.978, timezone: 'Asia/Seoul' },
      { id: 'london', name: '伦敦', region: '英国 · 英格兰', latitude: 51.5072, longitude: -0.1276, timezone: 'Europe/London' },
      { id: 'new-york', name: '纽约', region: '美国 · 纽约州', latitude: 40.7128, longitude: -74.006, timezone: 'America/New_York' },
      { id: 'san-francisco', name: '旧金山', region: '美国 · 加利福尼亚州', latitude: 37.7749, longitude: -122.4194, timezone: 'America/Los_Angeles' },
      { id: 'sydney', name: '悉尼', region: '澳大利亚 · 新南威尔士州', latitude: -33.8688, longitude: 151.2093, timezone: 'Australia/Sydney' },
      { id: 'paris', name: '巴黎', region: '法国 · 法兰西岛', latitude: 48.8566, longitude: 2.3522, timezone: 'Europe/Paris' },
    ],
  },
  {
    id: 'east-asia',
    label: '东亚',
    cities: [
      { id: 'beijing', name: '北京', region: '中国 · 北京市', latitude: 39.9042, longitude: 116.4074, timezone: 'Asia/Shanghai' },
      { id: 'shanghai', name: '上海', region: '中国 · 上海市', latitude: 31.2304, longitude: 121.4737, timezone: 'Asia/Shanghai' },
      { id: 'guangzhou', name: '广州', region: '中国 · 广东省', latitude: 23.1291, longitude: 113.2644, timezone: 'Asia/Shanghai' },
      { id: 'shenzhen', name: '深圳', region: '中国 · 广东省', latitude: 22.5431, longitude: 114.0579, timezone: 'Asia/Shanghai' },
      { id: 'hangzhou', name: '杭州', region: '中国 · 浙江省', latitude: 30.2741, longitude: 120.1551, timezone: 'Asia/Shanghai' },
      { id: 'chengdu', name: '成都', region: '中国 · 四川省', latitude: 30.5728, longitude: 104.0668, timezone: 'Asia/Shanghai' },
      { id: 'nanjing', name: '南京', region: '中国 · 江苏省', latitude: 32.0603, longitude: 118.7969, timezone: 'Asia/Shanghai' },
      { id: 'wuhan', name: '武汉', region: '中国 · 湖北省', latitude: 30.5928, longitude: 114.3055, timezone: 'Asia/Shanghai' },
      { id: 'xian', name: '西安', region: '中国 · 陕西省', latitude: 34.3416, longitude: 108.9398, timezone: 'Asia/Shanghai' },
      { id: 'hongkong', name: '香港', region: '中国 · 香港', latitude: 22.3193, longitude: 114.1694, timezone: 'Asia/Hong_Kong' },
      { id: 'taipei', name: '台北', region: '中国 · 台湾', latitude: 25.033, longitude: 121.5654, timezone: 'Asia/Taipei' },
      { id: 'tokyo', name: '东京', region: '日本 · 东京都', latitude: 35.6762, longitude: 139.6503, timezone: 'Asia/Tokyo' },
      { id: 'osaka', name: '大阪', region: '日本 · 大阪府', latitude: 34.6937, longitude: 135.5023, timezone: 'Asia/Tokyo' },
      { id: 'seoul', name: '首尔', region: '韩国 · 首尔', latitude: 37.5665, longitude: 126.978, timezone: 'Asia/Seoul' },
    ],
  },
  {
    id: 'sea-oceania',
    label: '东南亚·大洋洲',
    cities: [
      { id: 'singapore', name: '新加坡', region: '新加坡', latitude: 1.3521, longitude: 103.8198, timezone: 'Asia/Singapore' },
      { id: 'bangkok', name: '曼谷', region: '泰国 · 曼谷', latitude: 13.7563, longitude: 100.5018, timezone: 'Asia/Bangkok' },
      { id: 'kuala-lumpur', name: '吉隆坡', region: '马来西亚 · 吉隆坡', latitude: 3.139, longitude: 101.6869, timezone: 'Asia/Kuala_Lumpur' },
      { id: 'ho-chi-minh', name: '胡志明市', region: '越南 · 胡志明市', latitude: 10.8231, longitude: 106.6297, timezone: 'Asia/Ho_Chi_Minh' },
      { id: 'hanoi', name: '河内', region: '越南 · 河内', latitude: 21.0278, longitude: 105.8342, timezone: 'Asia/Bangkok' },
      { id: 'jakarta', name: '雅加达', region: '印度尼西亚 · 雅加达', latitude: -6.2088, longitude: 106.8456, timezone: 'Asia/Jakarta' },
      { id: 'bali', name: '巴厘岛', region: '印度尼西亚 · 巴厘', latitude: -8.6705, longitude: 115.2126, timezone: 'Asia/Makassar' },
      { id: 'manila', name: '马尼拉', region: '菲律宾 · 马尼拉', latitude: 14.5995, longitude: 120.9842, timezone: 'Asia/Manila' },
      { id: 'sydney', name: '悉尼', region: '澳大利亚 · 新南威尔士州', latitude: -33.8688, longitude: 151.2093, timezone: 'Australia/Sydney' },
      { id: 'melbourne', name: '墨尔本', region: '澳大利亚 · 维多利亚州', latitude: -37.8136, longitude: 144.9631, timezone: 'Australia/Melbourne' },
      { id: 'auckland', name: '奥克兰', region: '新西兰 · 奥克兰', latitude: -36.8485, longitude: 174.7633, timezone: 'Pacific/Auckland' },
    ],
  },
  {
    id: 'europe',
    label: '欧洲',
    cities: [
      { id: 'london', name: '伦敦', region: '英国 · 英格兰', latitude: 51.5072, longitude: -0.1276, timezone: 'Europe/London' },
      { id: 'paris', name: '巴黎', region: '法国 · 法兰西岛', latitude: 48.8566, longitude: 2.3522, timezone: 'Europe/Paris' },
      { id: 'berlin', name: '柏林', region: '德国 · 柏林', latitude: 52.52, longitude: 13.405, timezone: 'Europe/Berlin' },
      { id: 'munich', name: '慕尼黑', region: '德国 · 巴伐利亚', latitude: 48.1351, longitude: 11.582, timezone: 'Europe/Berlin' },
      { id: 'amsterdam', name: '阿姆斯特丹', region: '荷兰 · 北荷兰', latitude: 52.3676, longitude: 4.9041, timezone: 'Europe/Amsterdam' },
      { id: 'zurich', name: '苏黎世', region: '瑞士 · 苏黎世', latitude: 47.3769, longitude: 8.5417, timezone: 'Europe/Zurich' },
      { id: 'milan', name: '米兰', region: '意大利 · 伦巴第', latitude: 45.4642, longitude: 9.19, timezone: 'Europe/Rome' },
      { id: 'rome', name: '罗马', region: '意大利 · 拉齐奥', latitude: 41.9028, longitude: 12.4964, timezone: 'Europe/Rome' },
      { id: 'madrid', name: '马德里', region: '西班牙 · 马德里', latitude: 40.4168, longitude: -3.7038, timezone: 'Europe/Madrid' },
      { id: 'barcelona', name: '巴塞罗那', region: '西班牙 · 加泰罗尼亚', latitude: 41.3874, longitude: 2.1686, timezone: 'Europe/Madrid' },
      { id: 'stockholm', name: '斯德哥尔摩', region: '瑞典 · 斯德哥尔摩', latitude: 59.3293, longitude: 18.0686, timezone: 'Europe/Stockholm' },
      { id: 'vienna', name: '维也纳', region: '奥地利 · 维也纳', latitude: 48.2082, longitude: 16.3738, timezone: 'Europe/Vienna' },
    ],
  },
  {
    id: 'americas-other',
    label: '北美·其他',
    cities: [
      { id: 'new-york', name: '纽约', region: '美国 · 纽约州', latitude: 40.7128, longitude: -74.006, timezone: 'America/New_York' },
      { id: 'san-francisco', name: '旧金山', region: '美国 · 加利福尼亚州', latitude: 37.7749, longitude: -122.4194, timezone: 'America/Los_Angeles' },
      { id: 'los-angeles', name: '洛杉矶', region: '美国 · 加利福尼亚州', latitude: 34.0522, longitude: -118.2437, timezone: 'America/Los_Angeles' },
      { id: 'seattle', name: '西雅图', region: '美国 · 华盛顿州', latitude: 47.6062, longitude: -122.3321, timezone: 'America/Los_Angeles' },
      { id: 'boston', name: '波士顿', region: '美国 · 马萨诸塞州', latitude: 42.3601, longitude: -71.0589, timezone: 'America/New_York' },
      { id: 'chicago', name: '芝加哥', region: '美国 · 伊利诺伊州', latitude: 41.8781, longitude: -87.6298, timezone: 'America/Chicago' },
      { id: 'vancouver', name: '温哥华', region: '加拿大 · 不列颠哥伦比亚', latitude: 49.2827, longitude: -123.1207, timezone: 'America/Vancouver' },
      { id: 'toronto', name: '多伦多', region: '加拿大 · 安大略', latitude: 43.6532, longitude: -79.3832, timezone: 'America/Toronto' },
      { id: 'dubai', name: '迪拜', region: '阿联酋 · 迪拜', latitude: 25.2048, longitude: 55.2708, timezone: 'Asia/Dubai' },
      { id: 'sao-paulo', name: '圣保罗', region: '巴西 · 圣保罗', latitude: -23.5505, longitude: -46.6333, timezone: 'America/Sao_Paulo' },
      { id: 'mexico-city', name: '墨西哥城', region: '墨西哥 · 墨西哥城', latitude: 19.4326, longitude: -99.1332, timezone: 'America/Mexico_City' },
    ],
  },
];

function normalizeNameForMatch(name: string): string {
  const lower = (name || '').trim().toLowerCase();
  if (/[\u4e00-\u9fff]/.test(lower)) {
    const stripped = lower.replace(/(特别行政区|自治区|自治州|新区|省|市|区|县)$/, '');
    if (stripped.length >= 2) return stripped;
  }
  return lower;
}

function isSameCity(a: WeatherCity, b: WeatherCity): boolean {
  if (a.id === b.id) return true;
  const aNorm = normalizeNameForMatch(a.name);
  const bNorm = normalizeNameForMatch(b.name);
  if (!aNorm || aNorm !== bNorm) return false;
  return Math.abs(a.latitude - b.latitude) < 0.25 && Math.abs(a.longitude - b.longitude) < 0.25;
}

function buildUpdatedSavedCities(
  existing: WeatherCity[],
  chosen: WeatherCity
): { activeCityId: string; savedCities: WeatherCity[] } {
  const match = existing.find((c) => isSameCity(c, chosen));
  if (match) {
    return { activeCityId: match.id, savedCities: existing };
  }
  return {
    activeCityId: chosen.id,
    savedCities: [chosen, ...existing],
  };
}

export function FirstRunOnboardingModal({
  open,
  settings,
  isReopen = false,
  onClose,
  onConfirm,
}: {
  open: boolean;
  settings: DashboardSettings;
  isReopen?: boolean;
  onClose: () => void;
  onConfirm: (payload: {
    scanPermissions: LocalScanPermissions;
    activeCityId: string;
    savedCities: WeatherCity[];
    onboardingCompleted: boolean;
  }) => Promise<void>;
}) {
  const [draft, setDraft] = useState<LocalScanPermissions>(() =>
    isReopen ? resolveScanPermissions(settings) : { ...DEFAULT_SCAN_PERMISSIONS }
  );
  const initialCity =
    settings.savedCities?.find((c) => c.id === settings.activeCityId) ??
    settings.savedCities?.[0] ??
    REGION_PRESET_GROUPS[0].cities[0];

  const [selectedCity, setSelectedCity] = useState<WeatherCity>(initialCity);
  const [activeRegionTab, setActiveRegionTab] = useState<string>('hot');
  const [cityQuery, setCityQuery] = useState('');
  const [searchingCities, setSearchingCities] = useState(false);
  const [searchResults, setSearchResults] = useState<WeatherCity[]>([]);
  const [searchError, setSearchError] = useState('');
  const [saving, setSaving] = useState(false);
  const searchSeqRef = useRef(0);

  useEffect(() => {
    if (!open) return;
    setDraft(isReopen ? resolveScanPermissions(settings) : { ...DEFAULT_SCAN_PERMISSIONS });
    const nextCity =
      settings.savedCities?.find((c) => c.id === settings.activeCityId) ??
      settings.savedCities?.[0] ??
      REGION_PRESET_GROUPS[0].cities[0];
    setSelectedCity(nextCity);
    setCityQuery('');
    setSearchResults([]);
    setSearchError('');
  }, [open, isReopen, settings]);

  useEffect(() => {
    if (!open) return;
    const trimmed = cityQuery.trim();
    if (!trimmed) {
      searchSeqRef.current += 1;
      setSearchingCities(false);
      setSearchResults([]);
      setSearchError('');
      return;
    }

    const seq = ++searchSeqRef.current;
    setSearchingCities(true);
    setSearchError('');

    const timer = window.setTimeout(async () => {
      try {
        const res = await api.searchCities(trimmed);
        if (seq !== searchSeqRef.current) return;
        setSearchResults(res.results ?? []);
      } catch (err) {
        if (seq !== searchSeqRef.current) return;
        setSearchResults([]);
        setSearchError(err instanceof Error ? err.message : '搜索城市失败');
      } finally {
        if (seq === searchSeqRef.current) {
          setSearchingCities(false);
        }
      }
    }, 220);

    return () => window.clearTimeout(timer);
  }, [open, cityQuery]);

  async function handleSearchSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = cityQuery.trim();
    if (!trimmed) return;
    const seq = ++searchSeqRef.current;
    setSearchingCities(true);
    setSearchError('');
    try {
      const res = await api.searchCities(trimmed);
      if (seq !== searchSeqRef.current) return;
      setSearchResults(res.results ?? []);
    } catch (err) {
      if (seq !== searchSeqRef.current) return;
      setSearchResults([]);
      setSearchError(err instanceof Error ? err.message : '搜索城市失败');
    } finally {
      if (seq === searchSeqRef.current) {
        setSearchingCities(false);
      }
    }
  }

  const enabledCount = Object.values(draft).filter(Boolean).length;

  async function submitChoice(nextPerms: LocalScanPermissions) {
    setSaving(true);
    try {
      const cityState = buildUpdatedSavedCities(settings.savedCities ?? [], selectedCity);
      await onConfirm({
        scanPermissions: nextPerms,
        activeCityId: cityState.activeCityId,
        savedCities: cityState.savedCities,
        onboardingCompleted: true,
      });
    } finally {
      setSaving(false);
    }
  }

  function applyRecommended() {
    const next = { ...DEFAULT_SCAN_PERMISSIONS };
    for (const item of SCAN_PERMISSION_DESCRIPTORS) {
      next[item.key] = item.recommended;
    }
    setDraft(next);
  }

  function applyAllOff() {
    setDraft({ ...DEFAULT_SCAN_PERMISSIONS });
  }

  function handleSelectCity(city: WeatherCity) {
    setSelectedCity(city);
    setCityQuery('');
    setSearchResults([]);
    setSearchError('');
  }

  const activeGroup =
    REGION_PRESET_GROUPS.find((g) => g.id === activeRegionTab) ?? REGION_PRESET_GROUPS[0];
  const hasSearchQuery = cityQuery.trim().length > 0;

  return (
    <Modal
      open={open}
      title="欢迎使用止水台 · 初始化与本地授权"
      onClose={() => {
        if (saving) return;
        if (isReopen) {
          onClose();
        } else {
          void submitChoice({ ...DEFAULT_SCAN_PERMISSIONS });
        }
      }}
      widthClass="max-w-3xl"
      dialogClassName="max-h-[88vh]"
      bodyClassName="flex-1 min-h-0 flex flex-col overflow-hidden p-0 text-foreground"
    >
      <div className="flex-1 min-h-0 overflow-y-auto px-5 sm:px-6 py-4 space-y-4">
        {/* Privacy Guarantee Header */}
        <div className="rounded-2xl border border-emerald-500/25 bg-emerald-500/8 px-4 py-3 flex items-start gap-3">
          <ShieldCheck className="h-5 w-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
          <div className="space-y-1 text-xs leading-relaxed">
            <div className="font-semibold text-foreground">本地优先 · 授权才扫描</div>
            <p className="text-muted">
              所有数据 100% 仅保存在你本机。为保护隐私，止水台默认<strong>不静默读取</strong>
              任何本地目录、浏览器书签、GitHub 或 API 密钥；请按需勾选希望接入的模块，之后可随时在「工作台设置 → 隐私与扫描授权」调整。
            </p>
          </div>
        </div>

        {/* City & Weather Location Selector */}
        <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <MapPin className="h-4 w-4 text-accent shrink-0" />
              <span className="text-xs font-semibold text-foreground">所在城市与实时天气</span>
              <span className="inline-flex items-center gap-1 text-[11px] text-muted">
                <Globe className="h-3 w-3" />
                支持全球任意城市与地区
              </span>
            </div>
            <div className="inline-flex items-center gap-1.5 rounded-full border border-[var(--accent-border)] bg-[var(--accent-soft)]/60 px-2.5 py-0.5 text-xs">
              <Check className="h-3 w-3 text-accent shrink-0" />
              <span className="font-semibold text-foreground">已选：{selectedCity.name}</span>
              {selectedCity.region && (
                <span className="text-[11px] text-muted">{selectedCity.region}</span>
              )}
            </div>
          </div>

          <form onSubmit={(e) => void handleSearchSubmit(e)} className="flex items-center gap-2">
            <AppSearchField
              ariaLabel="搜索全球城市"
              value={cityQuery}
              onChange={setCityQuery}
              placeholder="输入任意城市名、地区或英文（如：上海、东京、新加坡、London、New York）"
              fullWidth
            />
            {searchingCities && (
              <Loader2 className="h-4 w-4 animate-spin text-muted shrink-0" />
            )}
          </form>

          {hasSearchQuery ? (
            <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] p-2 max-h-44 overflow-y-auto">
              {searchingCities && searchResults.length === 0 ? (
                <div className="py-4 text-center text-xs text-muted">
                  正在检索“{cityQuery.trim()}”...
                </div>
              ) : searchError ? (
                <div className="py-3 px-2 text-center text-xs text-rose-500">
                  {searchError}
                </div>
              ) : searchResults.length === 0 ? (
                <div className="py-4 px-2 text-center text-xs text-muted">
                  未找到“{cityQuery.trim()}”，可尝试输入完整城市名、所属省份或英文名
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {searchResults.map((c) => {
                    const active = isSameCity(c, selectedCity);
                    return (
                      <button
                        key={`${c.id}-${c.latitude.toFixed(2)}-${c.longitude.toFixed(2)}`}
                        type="button"
                        disabled={saving}
                        onClick={() => handleSelectCity(c)}
                        className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left text-xs transition-colors cursor-pointer ${
                          active
                            ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-foreground'
                            : 'border-[var(--border-default)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)] text-foreground'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="font-semibold truncate">{c.name}</div>
                          <div className="text-[11px] text-muted truncate">
                            {c.region || `${c.latitude.toFixed(2)}, ${c.longitude.toFixed(2)}`}
                          </div>
                        </div>
                        {active && <Check className="h-3.5 w-3.5 text-accent shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {REGION_PRESET_GROUPS.map((group) => {
                  const active = group.id === activeGroup.id;
                  return (
                    <button
                      key={group.id}
                      type="button"
                      onClick={() => setActiveRegionTab(group.id)}
                      className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                        active
                          ? 'bg-[var(--accent-soft)] text-accent border border-[var(--accent-border)]'
                          : 'bg-[var(--bg-canvas)] text-muted border border-transparent hover:text-foreground'
                      }`}
                    >
                      {group.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap gap-1.5">
                {activeGroup.cities.map((c) => {
                  const active = isSameCity(c, selectedCity);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      disabled={saving}
                      onClick={() => handleSelectCity(c)}
                      title={c.region}
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs transition-colors cursor-pointer ${
                        active
                          ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-accent font-semibold'
                          : 'border-[var(--border-default)] bg-[var(--bg-canvas)] text-foreground hover:border-[var(--border-strong)]'
                      }`}
                    >
                      {active && <Check className="h-3 w-3 shrink-0" />}
                      <span>{c.name}</span>
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] text-muted">
                以上为常用城市快捷入口，更多全球城市与地区请直接在上方搜索栏输入直达（也可随时在「天气与环境」页增删关注城市）。
              </p>
            </div>
          )}
        </div>

        {/* Quick Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" size="sm" onClick={applyRecommended} disabled={saving}>
              <Sparkles className="h-3.5 w-3.5 text-accent" />
              一键勾选推荐（软件 + 书签 + Skills）
            </Button>
            <Button variant="ghost" size="sm" onClick={applyAllOff} disabled={saving}>
              全部保持关闭
            </Button>
          </div>
          <span className="text-[11px] text-muted">
            按模块最小授权，拒绝后台偷扫
          </span>
        </div>

        {/* 8 Granular Local Scan Switches */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {SCAN_PERMISSION_DESCRIPTORS.map((item) => {
            const checked = draft[item.key];
            return (
              <div
                key={item.key}
                onClick={() =>
                  !saving && setDraft((prev) => ({ ...prev, [item.key]: !prev[item.key] }))
                }
                className={`rounded-xl border px-3.5 py-3 transition-colors cursor-pointer select-none flex items-start justify-between gap-3 ${
                  checked
                    ? 'border-[var(--accent-border)] bg-[var(--accent-soft)]/35'
                    : 'border-[var(--border-default)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]'
                }`}
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-semibold text-foreground">{item.label}</span>
                    <Badge tone={item.privacyTag === '低敏感' ? 'success' : 'warning'}>
                      {item.privacyTag}
                    </Badge>
                  </div>
                  <p className="text-[11px] leading-relaxed text-muted">{item.description}</p>
                </div>
                <div
                  className="shrink-0 pt-0.5"
                  onClick={(e) => e.stopPropagation()}
                >
                  <AppSwitch
                    checked={checked}
                    disabled={saving}
                    onChange={(val) =>
                      setDraft((prev) => ({ ...prev, [item.key]: val }))
                    }
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Footer Actions */}
      <div className="shrink-0 px-5 sm:px-6 py-3.5 border-t border-separator bg-overlay flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-muted tabular-nums">
          当前已授权 {enabledCount} / {SCAN_PERMISSION_DESCRIPTORS.length} 项本地能力 · 城市：{selectedCity.name}
        </span>
        <div className="flex flex-wrap items-center gap-2">
          {isReopen ? (
            <Button variant="ghost" size="sm" onClick={onClose} disabled={saving}>
              取消
            </Button>
          ) : (
            <Button
              variant="ghost"
              size="sm"
              disabled={saving}
              onClick={() => void submitChoice({ ...DEFAULT_SCAN_PERMISSIONS })}
            >
              暂不授权，保持纯净空白
            </Button>
          )}
          <Button
            variant="primary"
            size="sm"
            disabled={saving}
            onClick={() => void submitChoice(draft)}
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            {saving ? '初始化中...' : '确认授权并进入止水台'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
