import type {
  PlanItem,
  ProjectProgress,
  TaskItem,
  TaskPriority,
  TaskStatus,
  WeatherPayload,
} from '../../shared/types';
import type { GarmentIconKind } from '../components/ClothingIcon';

export function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, idx);
  return `${value >= 10 || idx === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`;
}

export function formatShortDate(iso: string): string {
  if (!iso) return '未设置';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function formatMonthDay(dateStr: string): string {
  if (!dateStr) return '';
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  return `${d.getMonth() + 1}/${d.getDate()} ${weekdays[d.getDay()]}`;
}

export function computeProjectPercent(
  project: ProjectProgress,
  linkedTasks?: TaskItem[]
): number {
  if (project.progressMode === 'manual') {
    return Math.max(0, Math.min(100, Math.round(project.manualProgress)));
  }
  const tasks = linkedTasks ?? [];
  const totalItems = project.milestones.length + tasks.length;
  if (totalItems === 0) {
    return Math.max(0, Math.min(100, Math.round(project.manualProgress)));
  }
  const doneMilestones = project.milestones.filter((m) => m.done).length;
  const doneTasks = tasks.filter((t) => t.status === 'done').length;
  return Math.round(((doneMilestones + doneTasks) / totalItems) * 100);
}

export function computePlanPercent(plan: PlanItem): number {
  if (plan.keyResults.length === 0) {
    return plan.status === 'completed' ? 100 : 0;
  }
  const sum = plan.keyResults.reduce((acc, kr) => acc + Math.max(0, Math.min(100, kr.progress)), 0);
  return Math.round(sum / plan.keyResults.length);
}

export function hasValidWeatherData(weather: WeatherPayload | null): boolean {
  return Boolean(
    weather &&
      weather.current.weatherCode >= 0 &&
      (weather.hourly.length > 0 || weather.daily.length > 0)
  );
}

export function getWeatherInfo(code: number): { label: string; kind: 'sun' | 'cloud' | 'fog' | 'rain' | 'snow' | 'storm' | 'unknown' } {
  if (code === 0) return { label: '晴朗', kind: 'sun' };
  if (code === 1 || code === 2) return { label: '多云间晴', kind: 'cloud' };
  if (code === 3) return { label: '阴天', kind: 'cloud' };
  if (code === 45 || code === 48) return { label: '雾 / 霾', kind: 'fog' };
  if ([51, 53, 55, 56, 57].includes(code)) return { label: '毛毛雨', kind: 'rain' };
  if ([61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return { label: '降雨', kind: 'rain' };
  if ([71, 73, 75, 77, 85, 86].includes(code)) return { label: '降雪', kind: 'snow' };
  if ([95, 96, 99].includes(code)) return { label: '雷阵雨', kind: 'storm' };
  return { label: '暂无数据', kind: 'unknown' };
}

export interface ClothingAdvice {
  level: string;
  headline: string;
  layers: {
    inner: string;
    innerIcon: GarmentIconKind;
    outer: string;
    outerIcon: GarmentIconKind;
    bottom: string;
    bottomIcon: GarmentIconKind;
  };
  tips: Array<{
    label: string;
    detail: string;
    tone: 'neutral' | 'accent' | 'warning';
    icon: GarmentIconKind;
  }>;
}

export function computeClothingAdvice(weather: WeatherPayload): ClothingAdvice {
  const feels = weather.current.apparentTemperature;
  const today = weather.daily[0];
  const tempMin = today?.tempMin ?? weather.current.temperature;
  const tempMax = today?.tempMax ?? weather.current.temperature;
  const diurnalRange = Math.round((tempMax - tempMin) * 10) / 10;
  const wind = weather.current.windSpeed;
  const humidity = weather.current.humidity;
  const maxRainProb = Math.max(
    today?.precipitationProbabilityMax ?? 0,
    ...weather.hourly.slice(0, 6).map((h) => h.precipitationProbability)
  );
  const isRaining = weather.current.precipitation > 0 || [51, 53, 55, 61, 63, 65, 80, 81, 82, 95, 96, 99].includes(weather.current.weatherCode);
  const aqi = weather.airQuality?.usAqi;
  const uv = weather.airQuality?.uvIndex;

  let level = '舒适微凉';
  let headline = '长袖打底 + 轻薄外套，室内外穿脱方便';
  let inner = '纯棉长袖 T 恤 / 衬衫';
  let innerIcon: GarmentIconKind = 'longsleeve';
  let outer = '轻风衣 / 针织开衫 / 卫衣';
  let outerIcon: GarmentIconKind = 'jacket';
  let bottom = '休闲长裤 / 牛仔裤';
  let bottomIcon: GarmentIconKind = 'trousers';

  if (feels >= 30) {
    level = '炎热酷暑';
    headline = '轻薄透气短打，注意防暑补水';
    inner = '冰丝/纯棉短袖 T 恤、背心';
    innerIcon = 'tshirt';
    outer = '户外可选超轻防晒衣';
    outerIcon = 'sunshirt';
    bottom = '短裤 / 轻薄阔腿裤';
    bottomIcon = 'shorts';
  } else if (feels >= 24) {
    level = '温暖偏热';
    headline = '短袖单穿即可，空调房可备薄衫';
    inner = '短袖 T 恤 / 薄款 Polo 衫';
    innerIcon = 'tshirt';
    outer = '无需外套（空调房备极薄开衫）';
    outerIcon = 'sunshirt';
    bottom = '薄款长裤 / 休闲短裤';
    bottomIcon = feels >= 27 ? 'shorts' : 'trousers';
  } else if (feels >= 18) {
    level = '舒适宜人';
    headline = '长袖单穿或短袖叠穿薄外套刚刚好';
    inner = '短袖 / 薄长袖衬衫';
    innerIcon = 'tshirt';
    outer = '轻薄夹克 / 针织开衫（早晚可加）';
    outerIcon = 'jacket';
    bottom = '休闲长裤 / 牛仔裤';
    bottomIcon = 'trousers';
  } else if (feels >= 12) {
    level = '偏凉微寒';
    headline = '长袖打底 + 夹克/风衣，早晚注意保暖';
    inner = '长袖打底衫 / 薄针织衫 / 卫衣';
    innerIcon = 'longsleeve';
    outer = '风衣 / 休闲夹克 / 薄西装';
    outerIcon = 'jacket';
    bottom = '牛仔裤 / 厚实休闲长裤';
    bottomIcon = 'trousers';
  } else if (feels >= 6) {
    level = '寒冷';
    headline = '保暖内搭 + 厚外套，注意颈部与脚踝防风';
    inner = '保暖内衣 + 毛衣 / 加绒卫衣';
    innerIcon = 'sweater';
    outer = '毛呢大衣 / 轻薄羽绒服 / 冲锋衣';
    outerIcon = 'coat';
    bottom = '厚长裤 / 加绒休闲裤';
    bottomIcon = 'warm_pants';
  } else {
    level = '严寒冰冷';
    headline = '全套冬装出动，重点防风保暖';
    inner = '发热保暖内衣 + 厚羊毛衫';
    innerIcon = 'sweater';
    outer = '中长款羽绒服 / 厚棉服 + 围巾';
    outerIcon = 'puffer';
    bottom = '加绒秋裤 + 防风厚长裤';
    bottomIcon = 'warm_pants';
  }

  const tips: ClothingAdvice['tips'] = [];

  if (diurnalRange >= 8) {
    tips.push({
      label: `昼夜温差 ${diurnalRange}°C`,
      detail: `今日 ${tempMin}° ~ ${tempMax}°，建议「洋葱式叠穿」，早晚出门加外套。`,
      tone: 'accent',
      icon: 'thermometer',
    });
  }

  if (isRaining || maxRainProb >= 40) {
    tips.push({
      label: isRaining ? '当前有雨' : `降水概率 ${maxRainProb}%`,
      detail: '建议随身带折叠伞，优先选防泼水外套与不易湿透的鞋款。',
      tone: 'accent',
      icon: 'umbrella',
    });
  }

  if (wind >= 20) {
    tips.push({
      label: `风力偏大 ${wind} km/h`,
      detail: '体感会比气温更凉，外层优先选防风夹克或冲锋衣。',
      tone: 'warning',
      icon: 'wind',
    });
  } else if (humidity >= 75 && feels < 16) {
    tips.push({
      label: `湿度 ${humidity}% · 偏湿冷`,
      detail: '空气偏潮，内层选亲肤透气面料、外层适当加厚更舒服。',
      tone: 'neutral',
      icon: 'thermometer',
    });
  }

  if (aqi !== undefined && aqi > 100) {
    tips.push({
      label: `AQI ${aqi} · 建议口罩`,
      detail: '空气质量偏弱，通勤外出建议备上防护口罩。',
      tone: 'warning',
      icon: 'mask',
    });
  }

  if (uv !== undefined && uv >= 6) {
    tips.push({
      label: `紫外线较强 UV ${uv}`,
      detail: '户外活动建议搭配防晒帽、墨镜或防晒外套。',
      tone: 'warning',
      icon: 'sunglasses',
    });
  }

  if (tips.length === 0) {
    tips.push({
      label: '出行条件舒适',
      detail: '风速温和、无明显恶劣天气，按常规日常穿搭即可。',
      tone: 'neutral',
      icon: 'comfort',
    });
  }

  return {
    level,
    headline,
    layers: { inner, innerIcon, outer, outerIcon, bottom, bottomIcon },
    tips,
  };
}

export function daysUntil(dateStr: string): number | null {
  if (!dateStr) return null;
  const target = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(target.getTime())) return null;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

export function getVisibleSelectableTasks(opts: {
  filtered: TaskItem[];
  view: 'board' | 'table';
  statusFilter: 'all' | TaskStatus;
  showBacklogBody: boolean;
  collapsed: Record<TaskPriority, boolean>;
}): TaskItem[] {
  const { filtered, view, statusFilter, showBacklogBody, collapsed } = opts;
  if (view === 'board') {
    return showBacklogBody ? filtered : filtered.filter((t) => t.status !== 'backlog');
  }
  return filtered.filter((t) => {
    const matchesBacklogVisibility =
      statusFilter === 'backlog' ? t.status === 'backlog' : t.status !== 'backlog';
    return matchesBacklogVisibility && !collapsed[t.priority];
  });
}

export function pruneSelectedSet(prev: Set<string>, visibleIds: Set<string>): Set<string> {
  let changed = false;
  for (const id of prev) {
    if (!visibleIds.has(id)) {
      changed = true;
      break;
    }
  }
  if (!changed) return prev;
  const next = new Set<string>();
  for (const id of prev) {
    if (visibleIds.has(id)) next.add(id);
  }
  return next;
}
