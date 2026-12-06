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
      { id: 'guangzhou', name: '广州', region: '中国 · 广东省', latitude: 23.1291, longitude: 113.2644, timezone: 'Asia/Shanghai' },
      { id: 'shenzhen', name: '深圳', region: '中国 · 广东省', latitude: 22.5431, longitude: 114.0579, timezone: 'Asia/Shanghai' },
      { id: 'hangzhou', name: '杭州', region: '中国 · 浙江省', latitude: 30.2741, longitude: 120.1551, timezone: 'Asia/Shanghai' },
      { id: 'chengdu', name: '成都', region: '中国 · 四川省', latitude: 30.5728, longitude: 104.0668, timezone: 'Asia/Shanghai' },
      { id: 'nanjing', name: '南京', region: '中国 · 江苏省', latitude: 32.0603, longitude: 118.7969, timezone: 'Asia/Shanghai' },
      { id: 'wuhan', name: '武汉', region: '中国 · 湖北省', latitude: 30.5928, longitude: 114.3055, timezone: 'Asia/Shanghai' },
      { id: 'xian', name: '西安', region: '中国 · 陕西省', latitude: 34.3416, longitude: 108.9398, timezone: 'Asia/Shanghai' },
      { id: 'chongqing', name: '重庆', region: '中国 · 重庆市', latitude: 29.563, longitude: 106.5516, timezone: 'Asia/Shanghai' },
      { id: 'suzhou', name: '苏州', region: '中国 · 江苏省', latitude: 31.299, longitude: 120.5853, timezone: 'Asia/Shanghai' },
      { id: 'changsha', name: '长沙', region: '中国 · 湖南省', latitude: 28.2282, longitude: 112.9388, timezone: 'Asia/Shanghai' },
    ],
  },
  {
    id: 'east-south',
    label: '华东·华南',
    cities: [
      { id: 'xiamen', name: '厦门', region: '中国 · 福建省', latitude: 24.4798, longitude: 118.0894, timezone: 'Asia/Shanghai' },
      { id: 'fuzhou', name: '福州', region: '中国 · 福建省', latitude: 26.0745, longitude: 119.2965, timezone: 'Asia/Shanghai' },
      { id: 'ningbo', name: '宁波', region: '中国 · 浙江省', latitude: 29.8683, longitude: 121.544, timezone: 'Asia/Shanghai' },
      { id: 'wenzhou', name: '温州', region: '中国 · 浙江省', latitude: 27.9943, longitude: 120.6994, timezone: 'Asia/Shanghai' },
      { id: 'wuxi', name: '无锡', region: '中国 · 江苏省', latitude: 31.4912, longitude: 120.3119, timezone: 'Asia/Shanghai' },
      { id: 'hefei', name: '合肥', region: '中国 · 安徽省', latitude: 31.8206, longitude: 117.2272, timezone: 'Asia/Shanghai' },
      { id: 'nanchang', name: '南昌', region: '中国 · 江西省', latitude: 28.6829, longitude: 115.8582, timezone: 'Asia/Shanghai' },
      { id: 'qingdao', name: '青岛', region: '中国 · 山东省', latitude: 36.0671, longitude: 120.3826, timezone: 'Asia/Shanghai' },
      { id: 'jinan', name: '济南', region: '中国 · 山东省', latitude: 36.6512, longitude: 117.1201, timezone: 'Asia/Shanghai' },
      { id: 'foshan', name: '佛山', region: '中国 · 广东省', latitude: 23.0215, longitude: 113.1214, timezone: 'Asia/Shanghai' },
      { id: 'dongguan', name: '东莞', region: '中国 · 广东省', latitude: 23.0205, longitude: 113.7518, timezone: 'Asia/Shanghai' },
      { id: 'sanya', name: '三亚', region: '中国 · 海南省', latitude: 18.2528, longitude: 109.5119, timezone: 'Asia/Shanghai' },
    ],
  },
  {
    id: 'north-central',
    label: '华北·华中·东北',
    cities: [
      { id: 'tianjin', name: '天津', region: '中国 · 天津市', latitude: 39.0842, longitude: 117.201, timezone: 'Asia/Shanghai' },
      { id: 'shijiazhuang', name: '石家庄', region: '中国 · 河北省', latitude: 38.0428, longitude: 114.5149, timezone: 'Asia/Shanghai' },
      { id: 'taiyuan', name: '太原', region: '中国 · 山西省', latitude: 37.8706, longitude: 112.5489, timezone: 'Asia/Shanghai' },
      { id: 'hohhot', name: '呼和浩特', region: '中国 · 内蒙古', latitude: 40.8426, longitude: 111.7492, timezone: 'Asia/Shanghai' },
      { id: 'zhengzhou', name: '郑州', region: '中国 · 河南省', latitude: 34.7466, longitude: 113.6254, timezone: 'Asia/Shanghai' },
      { id: 'luoyang', name: '洛阳', region: '中国 · 河南省', latitude: 34.6197, longitude: 112.454, timezone: 'Asia/Shanghai' },
      { id: 'shenyang', name: '沈阳', region: '中国 · 辽宁省', latitude: 41.8057, longitude: 123.4315, timezone: 'Asia/Shanghai' },
      { id: 'dalian', name: '大连', region: '中国 · 辽宁省', latitude: 38.914, longitude: 121.6147, timezone: 'Asia/Shanghai' },
      { id: 'changchun', name: '长春', region: '中国 · 吉林省', latitude: 43.8171, longitude: 125.3235, timezone: 'Asia/Shanghai' },
      { id: 'harbin', name: '哈尔滨', region: '中国 · 黑龙江省', latitude: 45.8038, longitude: 126.535, timezone: 'Asia/Shanghai' },
    ],
  },
  {
    id: 'west',
    label: '西南·西北',
    cities: [
      { id: 'kunming', name: '昆明', region: '中国 · 云南省', latitude: 24.8801, longitude: 102.8329, timezone: 'Asia/Shanghai' },
      { id: 'dali', name: '大理', region: '中国 · 云南省', latitude: 25.6065, longitude: 100.2676, timezone: 'Asia/Shanghai' },
      { id: 'lijiang', name: '丽江', region: '中国 · 云南省', latitude: 26.855, longitude: 100.2277, timezone: 'Asia/Shanghai' },
      { id: 'guiyang', name: '贵阳', region: '中国 · 贵州省', latitude: 26.647, longitude: 106.6302, timezone: 'Asia/Shanghai' },
      { id: 'nanning', name: '南宁', region: '中国 · 广西', latitude: 22.817, longitude: 108.3665, timezone: 'Asia/Shanghai' },
      { id: 'guilin', name: '桂林', region: '中国 · 广西', latitude: 25.2736, longitude: 110.29, timezone: 'Asia/Shanghai' },
      { id: 'lhasa', name: '拉萨', region: '中国 · 西藏', latitude: 29.65, longitude: 91.1, timezone: 'Asia/Shanghai' },
      { id: 'lanzhou', name: '兰州', region: '中国 · 甘肃省', latitude: 36.0611, longitude: 103.8343, timezone: 'Asia/Shanghai' },
      { id: 'xining', name: '西宁', region: '中国 · 青海省', latitude: 36.6171, longitude: 101.7782, timezone: 'Asia/Shanghai' },
      { id: 'yinchuan', name: '银川', region: '中国 · 宁夏', latitude: 38.4872, longitude: 106.2309, timezone: 'Asia/Shanghai' },
      { id: 'urumqi', name: '乌鲁木齐', region: '中国 · 新疆', latitude: 43.8256, longitude: 87.6168, timezone: 'Asia/Shanghai' },
    ],
  },
  {
    id: 'hk-tw-global',
    label: '港澳台·海外',
    cities: [
      { id: 'hongkong', name: '香港', region: '中国 · 香港', latitude: 22.3193, longitude: 114.1694, timezone: 'Asia/Hong_Kong' },
      { id: 'macau', name: '澳门', region: '中国 · 澳门', latitude: 22.1987, longitude: 113.5439, timezone: 'Asia/Macau' },
      { id: 'taipei', name: '台北', region: '中国 · 台湾', latitude: 25.033, longitude: 121.5654, timezone: 'Asia/Taipei' },
      { id: 'tokyo', name: '东京', region: '日本 · 东京都', latitude: 35.6762, longitude: 139.6503, timezone: 'Asia/Tokyo' },
      { id: 'seoul', name: '首尔', region: '韩国 · 首尔', latitude: 37.5665, longitude: 126.978, timezone: 'Asia/Seoul' },
      { id: 'singapore', name: '新加坡', region: '新加坡', latitude: 1.3521, longitude: 103.8198, timezone: 'Asia/Singapore' },
      { id: 'bangkok', name: '曼谷', region: '泰国 · 曼谷', latitude: 13.7563, longitude: 100.5018, timezone: 'Asia/Bangkok' },
      { id: 'kuala-lumpur', name: '吉隆坡', region: '马来西亚 · 吉隆坡', latitude: 3.139, longitude: 101.6869, timezone: 'Asia/Kuala_Lumpur' },
      { id: 'sydney', name: '悉尼', region: '澳大利亚 · 新南威尔士州', latitude: -33.8688, longitude: 151.2093, timezone: 'Australia/Sydney' },
      { id: 'london', name: '伦敦', region: '英国 · 英格兰', latitude: 51.5072, longitude: -0.1276, timezone: 'Europe/London' },
      { id: 'new-york', name: '纽约', region: '美国 · 纽约州', latitude: 40.7128, longitude: -74.006, timezone: 'America/New_York' },
      { id: 'san-francisco', name: '旧金山', region: '美国 · 加利福尼亚州', latitude: 37.7749, longitude: -122.4194, timezone: 'America/Los_Angeles' },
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
                支持全国省市县区及全球城市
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
              ariaLabel="搜索全国或全球城市"
              value={cityQuery}
              onChange={setCityQuery}
              placeholder="输入任意城市名、区县、省名或英文（如：西安、厦门、大理、义乌、东京、London）"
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
                以上为常用城市快捷入口，更多地级市、县区或海外城市请直接在上方搜索栏输入直达（也可随时在「天气与环境」页增删关注城市）。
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
