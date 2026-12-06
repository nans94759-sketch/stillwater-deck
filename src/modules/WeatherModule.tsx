import { useState } from 'react';
import {
  CloudRain,
  Droplets,
  ExternalLink,
  Gauge,
  Map as MapIcon,
  MapPin,
  Plus,
  RefreshCw,
  Shirt,
  Sun,
  Sunrise,
  Sunset,
  Trash2,
  Wind,
} from 'lucide-react';
import type { WeatherCity, WeatherHourlyPoint, WeatherPayload } from '../../shared/types';
import { api } from '../lib/api';
import {
  computeClothingAdvice,
  formatMonthDay,
  getWeatherInfo,
  hasValidWeatherData,
} from '../lib/format';
import {
  AppAlert,
  AppSearchField,
  AppTabs,
  Badge,
  Button,
  Card,
  SectionHeader,
} from '../components/ui';
import { ClothingIcon } from '../components/ClothingIcon';
import { WeatherIcon } from '../components/WeatherIcon';

type WeatherMapLayer = 'rain' | 'wind' | 'temp' | 'clouds' | 'pm2p5';

const MAP_LAYERS: Array<{ id: WeatherMapLayer; label: string }> = [
  { id: 'rain', label: '降水雷达' },
  { id: 'wind', label: '实时风场' },
  { id: 'temp', label: '温度分布' },
  { id: 'clouds', label: '卫星云图' },
  { id: 'pm2p5', label: 'PM2.5 分布' },
];

function getAqiGrade(aqi: number): {
  label: string;
  advice: string;
  tone: 'success' | 'warning' | 'danger' | 'accent';
  badgeClass: string;
} {
  if (aqi <= 50) {
    return {
      label: '优',
      advice: '空气清新，非常适合户外活动与开窗通风。',
      tone: 'success',
      badgeClass: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
    };
  }
  if (aqi <= 100) {
    return {
      label: '良',
      advice: '空气质量可接受，极少数敏感人群宜减少剧烈户外运动。',
      tone: 'success',
      badgeClass: 'bg-lime-500/15 text-lime-700 dark:text-lime-300',
    };
  }
  if (aqi <= 150) {
    return {
      label: '轻度污染',
      advice: '敏感人群、儿童及老年人减少长时间高强度户外锻炼，建议适度防护。',
      tone: 'warning',
      badgeClass: 'bg-amber-500/15 text-amber-800 dark:text-amber-300',
    };
  }
  if (aqi <= 200) {
    return {
      label: '中度污染',
      advice: '外出建议佩戴防护口罩，室内可开启空气净化器。',
      tone: 'danger',
      badgeClass: 'bg-orange-500/15 text-orange-700 dark:text-orange-300',
    };
  }
  if (aqi <= 300) {
    return {
      label: '重度污染',
      advice: '尽量减少户外停留，关闭门窗并开启空气净化设备。',
      tone: 'danger',
      badgeClass: 'bg-rose-500/15 text-rose-700 dark:text-rose-300',
    };
  }
  return {
    label: '严重污染',
    advice: '避免一切非必要户外活动，严格做好室内空气净化。',
    tone: 'danger',
    badgeClass: 'bg-purple-500/15 text-purple-700 dark:text-purple-300',
  };
}

function getUvLabel(uv: number): string {
  if (uv < 3) return '弱';
  if (uv < 6) return '中等';
  if (uv < 8) return '较强';
  if (uv < 11) return '强';
  return '极强';
}

function HourlyTrendSvgChart({ hourly }: { hourly: WeatherHourlyPoint[] }) {
  if (hourly.length < 2) return null;
  const width = 760;
  const height = 148;
  const padL = 28;
  const padR = 28;
  const padT = 26;
  const padB = 28;
  const chartW = width - padL - padR;
  const chartH = height - padT - padB;

  const temps = hourly.map((p) => p.temperature);
  const minT = Math.min(...temps);
  const maxT = Math.max(...temps);
  const spanT = Math.max(2, maxT - minT);

  const points = hourly.map((pt, idx) => {
    const x = padL + (idx / (hourly.length - 1)) * chartW;
    const y = padT + (1 - (pt.temperature - minT) / spanT) * (chartH * 0.72);
    const rainH = Math.max(0, (pt.precipitationProbability / 100) * (chartH * 0.34));
    return { x, y, rainH, pt };
  });

  const linePath = points
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');
  const areaPath = `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${(padT + chartH).toFixed(
    1
  )} L ${points[0].x.toFixed(1)} ${(padT + chartH).toFixed(1)} Z`;

  return (
    <div className="w-full overflow-x-auto">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full min-w-[540px] h-[148px] select-none"
        role="img"
        aria-label="未来 12 小时温度与降水概率走势图"
      >
        <defs>
          <linearGradient id="tempAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.22" />
            <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {/* Baseline */}
        <line
          x1={padL}
          y1={padT + chartH}
          x2={width - padR}
          y2={padT + chartH}
          stroke="var(--border-default)"
          strokeWidth="1"
        />

        {/* Precipitation Probability Bars */}
        {points.map((p, i) =>
          p.rainH > 0 ? (
            <rect
              key={`rain-${i}`}
              x={p.x - 8}
              y={padT + chartH - p.rainH}
              width="16"
              height={p.rainH}
              rx="3"
              fill="#38BDF8"
              fillOpacity="0.32"
            />
          ) : null
        )}

        {/* Temperature Area + Curve */}
        <path d={areaPath} fill="url(#tempAreaGrad)" />
        <path
          d={linePath}
          fill="none"
          stroke="var(--accent)"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Nodes + Value Labels */}
        {points.map((p, i) => (
          <g key={`pt-${i}`}>
            <circle
              cx={p.x}
              cy={p.y}
              r="3.2"
              fill="var(--bg-surface)"
              stroke="var(--accent)"
              strokeWidth="2"
            />
            <text
              x={p.x}
              y={p.y - 9}
              textAnchor="middle"
              fontSize="10.5"
              fontWeight="600"
              fill="var(--text-primary)"
            >
              {p.pt.temperature}°
            </text>
            <text
              x={p.x}
              y={height - 8}
              textAnchor="middle"
              fontSize="10"
              fill="var(--text-muted)"
            >
              {p.pt.time.slice(11, 16)}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}

export function WeatherModule({
  weather,
  savedCities,
  activeCityId,
  onSelectCity,
  onAddCity,
  onRemoveCity,
  onRefresh,
  onNotify,
}: {
  weather: WeatherPayload | null;
  savedCities: WeatherCity[];
  activeCityId: string;
  onSelectCity: (cityId: string) => Promise<void>;
  onAddCity: (city: WeatherCity) => Promise<void>;
  onRemoveCity: (cityId: string) => Promise<void>;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string) => void;
}) {
  const [refreshing, setRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<WeatherCity[]>([]);
  const [mapLayer, setMapLayer] = useState<WeatherMapLayer>('rain');

  async function handleRefresh() {
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  }

  async function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    setSearching(true);
    try {
      const res = await api.searchCities(searchQuery.trim());
      setSearchResults(res.results);
      if (res.results.length === 0) {
        onNotify('未搜索到匹配城市，可尝试输入英文或完整城市名');
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '搜索城市失败');
    } finally {
      setSearching(false);
    }
  }

  const validWeather = weather && hasValidWeatherData(weather) ? weather : null;
  const info = validWeather ? getWeatherInfo(validWeather.current.weatherCode) : null;
  const clothing = validWeather ? computeClothingAdvice(validWeather) : null;
  const aq = validWeather?.airQuality;
  const aqiGrade = aq ? getAqiGrade(aq.usAqi) : null;

  const windyEmbedUrl = weather
    ? `https://embed.windy.com/embed2.html?lat=${weather.city.latitude.toFixed(
        3
      )}&lon=${weather.city.longitude.toFixed(3)}&detailLat=${weather.city.latitude.toFixed(
        3
      )}&detailLon=${weather.city.longitude.toFixed(
        3
      )}&width=650&height=400&zoom=7&level=surface&overlay=${mapLayer}&product=ecmwf&menu=&message=true&marker=true&calendar=now&pressure=true&type=map&location=coordinates&detail=&metricWind=km%2Fh&metricTemp=%C2%B0C&radarRange=-1`
    : '';

  const windyFullUrl = weather
    ? `https://www.windy.com/${weather.city.latitude.toFixed(
        3
      )}/${weather.city.longitude.toFixed(3)}?${mapLayer},${weather.city.latitude.toFixed(
        3
      )},${weather.city.longitude.toFixed(3)},7`
    : 'https://www.windy.com/';

  return (
    <div className="space-y-4">
      <SectionHeader
        title="天气与环境"
        description="基于开源免费的 Open-Meteo 气象与空气质量接口（免 API Key），集成实时气象雷达图、AQI / PM2.5 监测、12 小时曲线与 7 日预报。"
        action={
          <Button variant="secondary" onClick={handleRefresh} disabled={refreshing}>
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            刷新实况
          </Button>
        }
      />

      {/* Saved Cities Bar */}
      <div className="flex flex-wrap items-center gap-2">
        {savedCities.map((city) => {
          const active = city.id === activeCityId;
          return (
            <div
              key={city.id}
              className={`inline-flex items-center rounded-md border text-xs ${
                active
                  ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
              }`}
            >
              <button
                type="button"
                onClick={() => void onSelectCity(city.id)}
                className="flex items-center gap-1.5 px-3 py-1.5 font-medium cursor-pointer"
              >
                <MapPin className="h-3.5 w-3.5" />
                {city.name}
              </button>
              {savedCities.length > 1 && (
                <button
                  type="button"
                  aria-label={`移除 ${city.name}`}
                  onClick={() => void onRemoveCity(city.id)}
                  className="pr-2 text-[var(--text-muted)] hover:text-[var(--danger)] cursor-pointer"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              )}
            </div>
          );
        })}
      </div>

      {/* Add City Search */}
      <Card className="p-4 space-y-3">
        <form onSubmit={handleSearch} className="flex flex-wrap items-center gap-2">
          <AppSearchField
            ariaLabel="搜索全球城市并加入关注列表"
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder="搜索全国省市县区或全球城市（如：西安、厦门、大理、Tokyo、London）..."
            className="flex-1 min-w-[220px] max-w-md"
          />
          <Button type="submit" variant="secondary" disabled={searching || !searchQuery.trim()}>
            {searching ? '搜索中...' : '搜索城市'}
          </Button>
        </form>

        {searchResults.length > 0 && (
          <div className="flex flex-wrap gap-2 pt-1">
            {searchResults.map((c) => {
              const exists = savedCities.some((s) => s.id === c.id);
              return (
                <button
                  key={c.id}
                  type="button"
                  disabled={exists}
                  onClick={async () => {
                    await onAddCity(c);
                    setSearchResults([]);
                    setSearchQuery('');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs text-[var(--text-primary)] hover:border-[var(--accent-border)] disabled:opacity-50 cursor-pointer"
                >
                  <Plus className="h-3 w-3 text-[var(--accent)]" />
                  <span className="font-medium">{c.name}</span>
                  <span className="text-[var(--text-muted)]">{c.region}</span>
                </button>
              );
            })}
          </div>
        )}
      </Card>

      {weather?.error && (
        <AppAlert
          status="warning"
          title="气象数据提示"
          description={weather.error}
        />
      )}

      {validWeather && weather && (
        <>
          {/* Current Conditions */}
          <Card className="p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-6">
              <div className="flex items-center gap-5">
                <WeatherIcon code={weather.current.weatherCode} className="h-14 w-14" />
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-lg font-semibold text-[var(--text-primary)]">
                      {weather.city.name}
                    </h2>
                    <span className="text-xs text-[var(--text-muted)]">{weather.city.region}</span>
                    {aq && aqiGrade && (
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium tabular-nums ${aqiGrade.badgeClass}`}
                      >
                        AQI {aq.usAqi} · {aqiGrade.label}
                      </span>
                    )}
                    {weather.fromCache && <Badge tone="neutral">缓存</Badge>}
                  </div>
                  <div className="mt-1 flex items-baseline gap-3">
                    <span className="text-4xl font-semibold tabular-nums tracking-tight">
                      {weather.current.temperature}°C
                    </span>
                    <span className="text-base text-[var(--text-secondary)]">{info?.label}</span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-lg bg-[var(--bg-subtle)] px-3.5 py-2.5">
                  <div className="text-xs text-[var(--text-muted)]">体感温度</div>
                  <div className="mt-1 text-sm font-semibold tabular-nums">
                    {weather.current.apparentTemperature}°C
                  </div>
                </div>
                <div className="rounded-lg bg-[var(--bg-subtle)] px-3.5 py-2.5">
                  <div className="flex items-center gap-1 text-xs text-[var(--text-muted)]">
                    <Droplets className="h-3.5 w-3.5" />
                    相对湿度
                  </div>
                  <div className="mt-1 text-sm font-semibold tabular-nums">
                    {weather.current.humidity}%
                  </div>
                </div>
                <div className="rounded-lg bg-[var(--bg-subtle)] px-3.5 py-2.5">
                  <div className="flex items-center gap-1 text-xs text-[var(--text-muted)]">
                    <Wind className="h-3.5 w-3.5" />
                    当前风速
                  </div>
                  <div className="mt-1 text-sm font-semibold tabular-nums">
                    {weather.current.windSpeed} km/h
                  </div>
                </div>
                <div className="rounded-lg bg-[var(--bg-subtle)] px-3.5 py-2.5">
                  <div className="flex items-center gap-1 text-xs text-[var(--text-muted)]">
                    <CloudRain className="h-3.5 w-3.5" />
                    实时降水
                  </div>
                  <div className="mt-1 text-sm font-semibold tabular-nums">
                    {weather.current.precipitation} mm
                  </div>
                </div>
              </div>
            </div>
          </Card>

          {/* Clothing & Outing Advice Card */}
          {clothing && (
            <Card className="p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Shirt className="h-4 w-4 text-[var(--accent)]" />
                  <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                    今日穿衣与出行建议
                  </h3>
                  <Badge tone="accent">{clothing.level}</Badge>
                </div>
                <span className="text-xs font-medium text-[var(--text-secondary)]">
                  {clothing.headline}
                </span>
              </div>

              <div className="grid grid-cols-1 divide-y divide-[var(--border-default)]/70 rounded-xl bg-[var(--bg-subtle)]/55 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
                <div className="flex items-center gap-3.5 px-4 py-3">
                  <ClothingIcon kind={clothing.layers.innerIcon} />
                  <div className="min-w-0">
                    <div className="text-[11px] text-[var(--text-muted)]">内搭建议</div>
                    <div className="mt-0.5 text-xs font-medium text-[var(--text-primary)]">
                      {clothing.layers.inner}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-3.5 px-4 py-3">
                  <ClothingIcon kind={clothing.layers.outerIcon} />
                  <div className="min-w-0">
                    <div className="text-[11px] text-[var(--text-muted)]">外层建议</div>
                    <div className="mt-0.5 text-xs font-medium text-[var(--text-primary)]">
                      {clothing.layers.outer}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-3.5 px-4 py-3">
                  <ClothingIcon kind={clothing.layers.bottomIcon} />
                  <div className="min-w-0">
                    <div className="text-[11px] text-[var(--text-muted)]">下装建议</div>
                    <div className="mt-0.5 text-xs font-medium text-[var(--text-primary)]">
                      {clothing.layers.bottom}
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap gap-2.5">
                {clothing.tips.map((tip, idx) => (
                  <div
                    key={idx}
                    className={`flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-xs flex-1 min-w-[240px] ${
                      tip.tone === 'warning'
                        ? 'bg-amber-500/10 text-amber-900 dark:text-amber-200'
                        : tip.tone === 'accent'
                          ? 'bg-[var(--accent-soft)]/50 text-[var(--text-primary)]'
                          : 'bg-[var(--bg-subtle)]/65 text-[var(--text-secondary)]'
                    }`}
                  >
                    <ClothingIcon kind={tip.icon} size="sm" />
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <Badge tone={tip.tone}>{tip.label}</Badge>
                      <div className="leading-4.5">{tip.detail}</div>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          )}

          {/* Air Quality Monitoring Card */}
          {aq && aqiGrade && (
            <Card className="p-4 sm:p-5 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Gauge className="h-4 w-4 text-[var(--accent)]" />
                  <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                    空气质量监测（AQI）
                  </h3>
                  <span
                    className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold tabular-nums ${aqiGrade.badgeClass}`}
                  >
                    US AQI {aq.usAqi} · {aqiGrade.label}
                  </span>
                  {aq.europeanAqi !== undefined && (
                    <span className="text-[11px] tabular-nums text-[var(--text-muted)]">
                      EU AQI {aq.europeanAqi}
                    </span>
                  )}
                </div>
                {aq.measuredAt && (
                  <span className="text-[11px] tabular-nums text-[var(--text-muted)]">
                    监测时刻：{aq.measuredAt.replace('T', ' ')}
                  </span>
                )}
              </div>

              {/* AQI Spectrum Scale */}
              <div className="space-y-1.5">
                <div className="relative h-2 w-full rounded-full bg-gradient-to-r from-emerald-500 via-amber-400 via-60% to-rose-600">
                  <div
                    className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-[var(--text-primary)] shadow"
                    style={{ left: `${Math.max(2, Math.min(98, (aq.usAqi / 300) * 100))}%` }}
                    title={`当前 US AQI：${aq.usAqi}`}
                  />
                </div>
                <div className="flex items-center justify-between text-[10px] tabular-nums text-[var(--text-muted)]">
                  <span>0 优</span>
                  <span>50 良</span>
                  <span>100 轻度</span>
                  <span>150 中度</span>
                  <span>200 重度</span>
                  <span>300+</span>
                </div>
              </div>

              <p className="text-xs text-[var(--text-secondary)]">{aqiGrade.advice}</p>

              {/* Pollutant Grid */}
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
                <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)]/60 px-3 py-2">
                  <div className="text-[11px] text-[var(--text-muted)]">PM2.5 细颗粒物</div>
                  <div className="mt-0.5 text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                    {aq.pm25 ?? '--'} <span className="text-[10px] font-normal text-[var(--text-muted)]">μg/m³</span>
                  </div>
                </div>
                <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)]/60 px-3 py-2">
                  <div className="text-[11px] text-[var(--text-muted)]">PM10 可吸入颗粒</div>
                  <div className="mt-0.5 text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                    {aq.pm10 ?? '--'} <span className="text-[10px] font-normal text-[var(--text-muted)]">μg/m³</span>
                  </div>
                </div>
                <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)]/60 px-3 py-2">
                  <div className="text-[11px] text-[var(--text-muted)]">臭氧 O₃</div>
                  <div className="mt-0.5 text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                    {aq.o3 ?? '--'} <span className="text-[10px] font-normal text-[var(--text-muted)]">μg/m³</span>
                  </div>
                </div>
                <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)]/60 px-3 py-2">
                  <div className="text-[11px] text-[var(--text-muted)]">二氧化氮 NO₂</div>
                  <div className="mt-0.5 text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                    {aq.no2 ?? '--'} <span className="text-[10px] font-normal text-[var(--text-muted)]">μg/m³</span>
                  </div>
                </div>
                <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)]/60 px-3 py-2">
                  <div className="text-[11px] text-[var(--text-muted)]">二氧化硫 SO₂</div>
                  <div className="mt-0.5 text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                    {aq.so2 ?? '--'} <span className="text-[10px] font-normal text-[var(--text-muted)]">μg/m³</span>
                  </div>
                </div>
                <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)]/60 px-3 py-2">
                  <div className="flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
                    <Sun className="h-3 w-3" />
                    紫外线 UV
                  </div>
                  <div className="mt-0.5 text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                    {aq.uvIndex !== undefined ? `${aq.uvIndex} · ${getUvLabel(aq.uvIndex)}` : '--'}
                  </div>
                </div>
              </div>
            </Card>
          )}

          {/* Live Interactive Meteorological Map */}
          <Card className="p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <MapIcon className="h-4 w-4 text-[var(--accent)]" />
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                  实时气象图 · {weather.city.name}
                </h3>
                <AppTabs
                  ariaLabel="切换气象图层"
                  value={mapLayer}
                  onChange={(v) => setMapLayer(v as WeatherMapLayer)}
                  items={MAP_LAYERS.map((layer) => ({
                    id: layer.id,
                    label: layer.label,
                  }))}
                />
              </div>

              <a
                href={windyFullUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--accent)]"
              >
                全屏查看 Windy
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>

            <div className="overflow-hidden rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)]">
              <iframe
                key={`${weather.city.id}-${mapLayer}`}
                title={`${weather.city.name} 实时气象图`}
                src={windyEmbedUrl}
                className="h-[340px] sm:h-[380px] w-full border-0"
                loading="lazy"
                referrerPolicy="no-referrer"
              />
            </div>
          </Card>

          {/* 12-Hour Temperature & Rain Curve + Cards */}
          {weather.hourly.length > 0 && (
            <Card className="p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                  未来 12 小时温度与降水趋势
                </h3>
                <div className="flex items-center gap-3 text-[11px] text-[var(--text-muted)]">
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2 w-2 rounded-full bg-[var(--accent)]" />
                    气温曲线
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2 w-2 rounded-xs bg-sky-400/60" />
                    降水概率
                  </span>
                </div>
              </div>

              <HourlyTrendSvgChart hourly={weather.hourly} />

              <div className="grid grid-cols-3 gap-2 sm:grid-cols-6 lg:grid-cols-12">
                {weather.hourly.map((pt) => (
                  <div
                    key={pt.time}
                    className="flex flex-col items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2 py-2.5 text-center"
                  >
                    <span className="text-[11px] tabular-nums text-[var(--text-muted)]">
                      {pt.time.slice(11, 16)}
                    </span>
                    <WeatherIcon code={pt.weatherCode} className="h-4.5 w-4.5" />
                    <span className="text-xs font-semibold tabular-nums">{pt.temperature}°</span>
                    <span className="text-[10px] tabular-nums text-[var(--accent)]">
                      {pt.precipitationProbability}%
                    </span>
                  </div>
                ))}
              </div>
            </Card>
          )}

          {/* 7-Day Forecast */}
          {weather.daily.length > 0 && (
            <Card className="p-4 space-y-3">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">未来 7 日预报</h3>
              <div className="divide-y divide-[var(--border-default)]">
                {weather.daily.map((day, i) => {
                  const dInfo = getWeatherInfo(day.weatherCode);
                  return (
                    <div
                      key={day.date}
                      className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs sm:grid sm:grid-cols-12"
                    >
                      <div className="font-medium text-[var(--text-primary)] tabular-nums sm:col-span-3 whitespace-nowrap">
                        {i === 0 ? `今天 (${formatMonthDay(day.date)})` : formatMonthDay(day.date)}
                      </div>
                      <div className="flex items-center gap-1.5 text-[var(--text-secondary)] sm:col-span-3 whitespace-nowrap">
                        <WeatherIcon code={day.weatherCode} className="h-4 w-4 shrink-0" />
                        <span>{dInfo.label}</span>
                      </div>
                      <div className="tabular-nums text-[var(--accent)] sm:col-span-2 whitespace-nowrap">
                        降水 {day.precipitationProbabilityMax}%
                      </div>
                      <div className="hidden sm:flex sm:col-span-2 items-center gap-2 text-[11px] tabular-nums text-[var(--text-muted)] whitespace-nowrap">
                        <span className="inline-flex items-center gap-0.5">
                          <Sunrise className="h-3 w-3" />
                          {day.sunrise.slice(11, 16)}
                        </span>
                        <span className="inline-flex items-center gap-0.5">
                          <Sunset className="h-3 w-3" />
                          {day.sunset.slice(11, 16)}
                        </span>
                      </div>
                      <div className="text-right font-semibold tabular-nums text-[var(--text-primary)] sm:col-span-2 whitespace-nowrap">
                        {day.tempMin}° / {day.tempMax}°
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
