import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import type { WeatherAirQuality, WeatherCity, WeatherPayload } from '../shared/types.js';
import { resolveProjectRoot } from './store.js';
import { normalizeCitySearchToken, searchLocalWeatherCities } from './weatherCities.js';

const execFileAsync = promisify(execFile);

interface CacheEntry {
  expiresAt: number;
  payload: WeatherPayload;
}

const CACHE_TTL_MS = 15 * 60 * 1000;
const WEATHER_CACHE_PATH = path.join(resolveProjectRoot(), 'data', 'weather-cache.json');
const weatherCache = new Map<string, CacheEntry>();
let diskCacheLoaded = false;

let cachedProxyUrl: { expiresAt: number; url: string | null } | null = null;

async function detectMacSystemProxyUrl(): Promise<string | null> {
  const now = Date.now();
  if (cachedProxyUrl && cachedProxyUrl.expiresAt > now) {
    return cachedProxyUrl.url;
  }
  const envProxy =
    process.env.HTTPS_PROXY ||
    process.env.https_proxy ||
    process.env.HTTP_PROXY ||
    process.env.http_proxy ||
    process.env.ALL_PROXY ||
    process.env.all_proxy;
  if (envProxy?.trim()) {
    cachedProxyUrl = { expiresAt: now + 60_000, url: envProxy.trim() };
    return cachedProxyUrl.url;
  }
  try {
    const { stdout } = await execFileAsync('/usr/sbin/scutil', ['--proxy'], { timeout: 2500 });
    const httpsEnable = /HTTPSEnable\s*:\s*1/.test(stdout);
    const httpsHost = stdout.match(/HTTPSProxy\s*:\s*(\S+)/)?.[1];
    const httpsPort = stdout.match(/HTTPSPort\s*:\s*(\d+)/)?.[1];
    if (httpsEnable && httpsHost && httpsPort) {
      const url = `http://${httpsHost}:${httpsPort}`;
      cachedProxyUrl = { expiresAt: now + 60_000, url };
      return url;
    }
    const httpEnable = /HTTPEnable\s*:\s*1/.test(stdout);
    const httpHost = stdout.match(/HTTPProxy\s*:\s*(\S+)/)?.[1];
    const httpPort = stdout.match(/HTTPPort\s*:\s*(\d+)/)?.[1];
    if (httpEnable && httpHost && httpPort) {
      const url = `http://${httpHost}:${httpPort}`;
      cachedProxyUrl = { expiresAt: now + 60_000, url };
      return url;
    }
  } catch {
    // ignore
  }
  cachedProxyUrl = { expiresAt: now + 60_000, url: null };
  return null;
}

async function fetchJsonViaCurlProxy(url: string, proxyUrl: string, timeoutMs: number): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const child = spawn('/usr/bin/curl', ['--config', '-'], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error(`proxy curl timeout after ${timeoutMs}ms`));
    }, timeoutMs + 1500);
    child.stdout.on('data', (d) => {
      stdout += d.toString('utf8');
    });
    child.stderr.on('data', (d) => {
      stderr += d.toString('utf8');
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        reject(new Error(stderr.trim() || `curl exit ${code}`));
        return;
      }
      try {
        resolve(JSON.parse(stdout));
      } catch (e) {
        reject(new Error(`Invalid JSON via proxy: ${String(e)}`));
      }
    });
    const config = [
      `url = "${url}"`,
      `proxy = "${proxyUrl}"`,
      `header = "User-Agent: PersonalCommandDeck/1.0 (local)"`,
      `max-time = ${Math.max(3, Math.ceil(timeoutMs / 1000))}`,
      `silent`,
      `show-error`,
      `fail`,
      `location`,
    ].join('\n');
    child.stdin.write(config);
    child.stdin.end();
  });
}

function loadDiskCacheOnce(): void {
  if (diskCacheLoaded) return;
  diskCacheLoaded = true;
  try {
    if (!fsSync.existsSync(WEATHER_CACHE_PATH)) return;
    const raw = fsSync.readFileSync(WEATHER_CACHE_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as Record<string, CacheEntry>;
    for (const [k, entry] of Object.entries(parsed)) {
      if (entry?.payload?.city && entry.payload.current) {
        weatherCache.set(k, entry);
      }
    }
  } catch {
    // Ignore corrupted cache file
  }
}

async function persistDiskCache(): Promise<void> {
  try {
    await fs.mkdir(path.dirname(WEATHER_CACHE_PATH), { recursive: true });
    const obj: Record<string, CacheEntry> = {};
    for (const [k, v] of weatherCache.entries()) {
      obj[k] = v;
    }
    const tmp = `${WEATHER_CACHE_PATH}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(obj, null, 2), 'utf-8');
    await fs.rename(tmp, WEATHER_CACHE_PATH);
  } catch {
    // Non-fatal persistence failure
  }
}

async function fetchJsonWithTimeout(
  url: string,
  timeoutMs = 6000,
  options?: { allowSystemProxyFallback?: boolean; proxyTimeoutMs?: number }
): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'PersonalCommandDeck/1.0 (local)',
      },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.json();
  } catch (directErr) {
    if (options?.allowSystemProxyFallback) {
      const proxyUrl = await detectMacSystemProxyUrl();
      if (proxyUrl) {
        return await fetchJsonViaCurlProxy(url, proxyUrl, options.proxyTimeoutMs ?? timeoutMs);
      }
    }
    throw directErr;
  } finally {
    clearTimeout(timer);
  }
}

// ============================================================================
// Official China Meteorological Administration (中央气象台 nmc.cn) Fallback
// Fast (~150ms direct in China), free, zero API key, real-time + AQI + 7-day
// ============================================================================

export interface NmcWeatherResponse {
  code?: number;
  data?: {
    real?: {
      publish_time?: string;
      weather?: {
        temperature?: number;
        feelst?: number;
        humidity?: number;
        rain?: number;
        info?: string;
        img?: string;
      };
      wind?: {
        speed?: number; // m/s
        direct?: string;
        power?: string;
      };
      sunriseSunset?: {
        sunrise?: string;
        sunset?: string;
      };
    };
    air?: {
      forecasttime?: string;
      aqi?: number;
      text?: string;
    };
    predict?: {
      detail?: Array<{
        date?: string;
        precipitation?: number;
        day?: { weather?: { info?: string; img?: string; temperature?: string } };
        night?: { weather?: { info?: string; img?: string; temperature?: string } };
      }>;
    };
  };
}

const NMC_KNOWN_STATIONS: Record<string, string> = {
  杭州: 'HIieJ',
};
let nmcCityIndexCache: { expiresAt: number; map: Map<string, string> } | null = null;

function normalizeCnCityName(name: string): string {
  return (name || '').trim().replace(/(市|区|县|省|特别行政区)$/, '');
}

async function resolveNmcStationCode(city: WeatherCity): Promise<string | null> {
  const norm = normalizeCnCityName(city.name);
  if (!norm) return null;
  if (NMC_KNOWN_STATIONS[norm]) return NMC_KNOWN_STATIONS[norm];

  // Only query NMC directory for Chinese cities
  const isChina =
    /中国|china/i.test(city.region || '') ||
    /[\u4e00-\u9fff]/.test(city.name || '') ||
    (city.latitude >= 18 && city.latitude <= 54 && city.longitude >= 73 && city.longitude <= 136);
  if (!isChina) return null;

  const now = Date.now();
  if (nmcCityIndexCache && nmcCityIndexCache.expiresAt > now) {
    return nmcCityIndexCache.map.get(norm) ?? null;
  }

  try {
    const provinces = (await fetchJsonWithTimeout('http://www.nmc.cn/rest/province/all', 4000)) as Array<{
      code?: string;
      name?: string;
    }>;
    const map = new Map<string, string>(Object.entries(NMC_KNOWN_STATIONS));
    // Prioritize province matching city.region first to avoid unnecessary fan-out
    const regionText = `${city.region || ''} ${city.name || ''}`;
    const matchedProvs = provinces.filter(
      (p) => p.code && p.name && regionText.includes(normalizeCnCityName(p.name))
    );
    const toScan = matchedProvs.length > 0 ? matchedProvs : provinces.slice(0, 34);
    const results = await Promise.allSettled(
      toScan
        .filter((p): p is { code: string; name?: string } => Boolean(p.code))
        .map(async (p) => {
          const list = (await fetchJsonWithTimeout(
            `http://www.nmc.cn/rest/province/${encodeURIComponent(p.code)}`,
            4000
          )) as Array<{ code?: string; city?: string }>;
          return list;
        })
    );
    for (const r of results) {
      if (r.status !== 'fulfilled' || !Array.isArray(r.value)) continue;
      for (const item of r.value) {
        if (item.code && item.city) {
          map.set(normalizeCnCityName(item.city), item.code);
        }
      }
    }
    if (matchedProvs.length === 0) {
      nmcCityIndexCache = { expiresAt: now + 6 * 3600_000, map };
    }
    return map.get(norm) ?? null;
  } catch {
    return null;
  }
}

export function mapNmcWeatherToWmoCode(info?: string): number {
  const s = (info || '').trim();
  if (!s || s === '-' || s === '9999') return 2;
  if (/雷/.test(s)) return 95;
  if (/暴雨|大暴雨|特大暴雨/.test(s)) return 65;
  if (/大雨/.test(s)) return 65;
  if (/中雨/.test(s)) return 63;
  if (/小雨|阵雨|雨/.test(s)) return 61;
  if (/暴雪|大雪/.test(s)) return 75;
  if (/中雪|小雪|阵雪|雪/.test(s)) return 71;
  if (/雾|霾/.test(s)) return 45;
  if (/阴/.test(s)) return 3;
  if (/多云/.test(s)) return 2;
  if (/晴/.test(s)) return 0;
  return 2;
}

function parseNmcNumber(val: unknown, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n) || n >= 9990 || n <= -999) return fallback;
  return n;
}

function normalizeNmcTime(raw?: string): string {
  if (!raw || raw.includes('9999')) return '';
  return raw.trim().replace(' ', 'T');
}

export function parseNmcPayload(
  city: WeatherCity,
  raw: NmcWeatherResponse,
  openMeteoAqi?: WeatherAirQuality
): WeatherPayload {
  const d = raw.data;
  const real = d?.real;
  if (!real?.weather) {
    throw new Error('中央气象台返回数据缺少实况字段');
  }

  const now = new Date();
  const localHour = now.getHours();
  const isDay = localHour >= 6 && localHour < 18;
  const details = d?.predict?.detail ?? [];
  const todayDetail = details[0];
  const primaryInfo =
    real.weather.info && real.weather.info !== '-' && real.weather.info !== '9999'
      ? real.weather.info
      : isDay
        ? todayDetail?.day?.weather?.info
        : todayDetail?.night?.weather?.info || todayDetail?.day?.weather?.info;

  const temp = Math.round(parseNmcNumber(real.weather.temperature, 0) * 10) / 10;
  const feelst = Math.round(parseNmcNumber(real.weather.feelst, temp) * 10) / 10;
  const humidity = Math.round(parseNmcNumber(real.weather.humidity, 0));
  const windMs = parseNmcNumber(real.wind?.speed, 0);
  const windKmh = Math.round(windMs * 3.6 * 10) / 10;
  const rain = Math.round(parseNmcNumber(real.weather.rain, 0) * 10) / 10;
  const currentCode = mapNmcWeatherToWmoCode(primaryInfo);

  const sunrise0 = normalizeNmcTime(real.sunriseSunset?.sunrise);
  const sunset0 = normalizeNmcTime(real.sunriseSunset?.sunset);

  const daily: WeatherPayload['daily'] = details
    .filter((item): item is NonNullable<typeof item> & { date: string } => Boolean(item?.date))
    .slice(0, 7)
    .map((item, idx) => {
      const dayInfo = item.day?.weather?.info;
      const nightInfo = item.night?.weather?.info;
      const effInfo = dayInfo && dayInfo !== '9999' ? dayInfo : nightInfo;
      const tMax = Math.round(parseNmcNumber(item.day?.weather?.temperature, temp) * 10) / 10;
      const tMin = Math.round(parseNmcNumber(item.night?.weather?.temperature, temp - 5) * 10) / 10;
      const precipMm = parseNmcNumber(item.precipitation, 0);
      const rainCode = /雨|雪|雷/.test(`${dayInfo || ''}${nightInfo || ''}`);
      const rainProb =
        precipMm >= 5 ? 85 : precipMm > 0 ? 60 : rainCode ? 50 : 10;
      return {
        date: item.date,
        weatherCode: mapNmcWeatherToWmoCode(effInfo),
        tempMax: Math.max(tMax, tMin),
        tempMin: Math.min(tMax, tMin),
        precipitationProbabilityMax: rainProb,
        sunrise: idx === 0 ? sunrise0 : '',
        sunset: idx === 0 ? sunset0 : '',
      };
    });

  // Synthesize smooth 12-hour forecast curve anchored at current real temp & daily high/low
  const hourly: WeatherPayload['hourly'] = [];
  const d0 = daily[0];
  const d1 = daily[1] ?? d0;
  for (let offset = 0; offset < 12; offset += 1) {
    const slot = new Date(now.getTime() + offset * 3600_000);
    const y = slot.getFullYear();
    const mo = String(slot.getMonth() + 1).padStart(2, '0');
    const da = String(slot.getDate()).padStart(2, '0');
    const hr = slot.getHours();
    const dateStr = `${y}-${mo}-${da}`;
    const refDay = d1 && dateStr === d1.date ? d1 : d0;
    let slotTemp = temp;
    if (offset > 0 && refDay) {
      const mid = (refDay.tempMax + refDay.tempMin) / 2;
      const amp = (refDay.tempMax - refDay.tempMin) / 2;
      // Peak around 14:00, trough around 05:00
      const diurnal = mid + amp * Math.cos(((hr - 14) / 24) * 2 * Math.PI);
      const blend = Math.min(1, offset / 3);
      slotTemp = Math.round((temp * (1 - blend) + diurnal * blend) * 10) / 10;
    }
    hourly.push({
      time: `${dateStr}T${String(hr).padStart(2, '0')}:00`,
      temperature: slotTemp,
      weatherCode: offset === 0 ? currentCode : refDay?.weatherCode ?? currentCode,
      precipitationProbability: refDay?.precipitationProbabilityMax ?? 0,
    });
  }

  let airQuality: WeatherAirQuality | undefined = openMeteoAqi;
  if (!airQuality && d?.air && typeof d.air.aqi === 'number' && d.air.aqi > 0 && d.air.aqi < 9990) {
    airQuality = {
      usAqi: Math.round(d.air.aqi),
      measuredAt: normalizeNmcTime(d.air.forecasttime),
    };
  }

  return {
    city,
    current: {
      temperature: temp,
      apparentTemperature: feelst,
      humidity,
      windSpeed: windKmh,
      weatherCode: currentCode,
      isDay,
      precipitation: rain,
    },
    airQuality,
    hourly,
    daily,
    fetchedAt: new Date().toISOString(),
    fromCache: false,
  };
}

export function mapWwoToWmoCode(wwoCode: number): number {
  if (wwoCode === 113) return 0;
  if (wwoCode === 116) return 2;
  if (wwoCode === 119 || wwoCode === 122) return 3;
  if ([143, 248, 260].includes(wwoCode)) return 45;
  if ([176, 263, 266, 281, 284, 293, 296].includes(wwoCode)) return 51;
  if ([299, 302, 305, 308, 311, 314, 353, 356, 359].includes(wwoCode)) return 63;
  if (
    [
      179, 182, 185, 227, 230, 317, 320, 323, 326, 329, 332, 335, 338, 350, 362, 365, 368, 371,
      374, 377,
    ].includes(wwoCode)
  ) {
    return 73;
  }
  if ([200, 386, 389, 392, 395].includes(wwoCode)) return 95;
  return 3;
}

export function parseWttr12hTime(date: string, raw?: string): string {
  if (!date || !raw) return '';
  const m = raw.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!m) return '';
  let hour = Number(m[1]);
  const minute = m[2];
  const period = m[3].toUpperCase();
  if (period === 'PM' && hour < 12) hour += 12;
  if (period === 'AM' && hour === 12) hour = 0;
  return `${date}T${String(hour).padStart(2, '0')}:${minute}`;
}

export interface WttrResponse {
  current_condition?: Array<{
    temp_C?: string;
    FeelsLikeC?: string;
    humidity?: string;
    windspeedKmph?: string;
    precipMM?: string;
    weatherCode?: string;
  }>;
  weather?: Array<{
    date?: string;
    maxtempC?: string;
    mintempC?: string;
    astronomy?: Array<{ sunrise?: string; sunset?: string }>;
    hourly?: Array<{
      time?: string;
      tempC?: string;
      weatherCode?: string;
      chanceofrain?: string;
    }>;
  }>;
}

export function parseWttrPayload(
  city: WeatherCity,
  raw: WttrResponse,
  airQuality?: WeatherAirQuality
): WeatherPayload {
  const cur = raw.current_condition?.[0];
  if (!cur) {
    throw new Error('wttr.in 返回数据缺少实时气象字段');
  }

  const days = raw.weather ?? [];
  const allHourly: WeatherPayload['hourly'] = [];
  for (const day of days) {
    if (!day.date) continue;
    for (const h of day.hourly ?? []) {
      const hh = String(Math.floor(Number(h.time ?? 0) / 100)).padStart(2, '0');
      allHourly.push({
        time: `${day.date}T${hh}:00`,
        temperature: Math.round(Number(h.tempC ?? 0) * 10) / 10,
        weatherCode: mapWwoToWmoCode(Number(h.weatherCode ?? 122)),
        precipitationProbability: Math.max(0, Math.min(100, Number(h.chanceofrain ?? 0))),
      });
    }
  }

  // Pick slots from roughly current local hour onward
  const now = new Date();
  const nowDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}T${String(now.getHours()).padStart(2, '0')}:00`;
  let startIdx = allHourly.findIndex((item) => item.time >= nowDate);
  if (startIdx < 0) startIdx = 0;
  if (startIdx > 0) startIdx -= 1; // include current 3h bracket
  const hourly = allHourly.slice(startIdx, startIdx + 12);

  const daily: WeatherPayload['daily'] = days
    .filter((d): d is NonNullable<typeof d> & { date: string } => Boolean(d.date))
    .map((d) => {
      const hourCodes = (d.hourly ?? []).map((h) => mapWwoToWmoCode(Number(h.weatherCode ?? 122)));
      const maxRain = Math.max(0, ...(d.hourly ?? []).map((h) => Number(h.chanceofrain ?? 0)));
      const astro = d.astronomy?.[0];
      return {
        date: d.date,
        weatherCode: hourCodes[Math.floor(hourCodes.length / 2)] ?? mapWwoToWmoCode(Number(cur.weatherCode ?? 122)),
        tempMax: Math.round(Number(d.maxtempC ?? 0) * 10) / 10,
        tempMin: Math.round(Number(d.mintempC ?? 0) * 10) / 10,
        precipitationProbabilityMax: Math.max(0, Math.min(100, Math.round(maxRain))),
        sunrise: parseWttr12hTime(d.date, astro?.sunrise),
        sunset: parseWttr12hTime(d.date, astro?.sunset),
      };
    });

  const localHour = now.getHours();
  return {
    city,
    current: {
      temperature: Math.round(Number(cur.temp_C ?? 0) * 10) / 10,
      apparentTemperature: Math.round(Number(cur.FeelsLikeC ?? cur.temp_C ?? 0) * 10) / 10,
      humidity: Math.round(Number(cur.humidity ?? 0)),
      windSpeed: Math.round(Number(cur.windspeedKmph ?? 0) * 10) / 10,
      weatherCode: mapWwoToWmoCode(Number(cur.weatherCode ?? 122)),
      isDay: localHour >= 6 && localHour < 18,
      precipitation: Math.round(Number(cur.precipMM ?? 0) * 10) / 10,
    },
    airQuality,
    hourly,
    daily,
    fetchedAt: new Date().toISOString(),
    fromCache: false,
  };
}

async function fetchAirQuality(city: WeatherCity): Promise<WeatherAirQuality | undefined> {
  const aqiParams = new URLSearchParams({
    latitude: String(city.latitude),
    longitude: String(city.longitude),
    timezone: city.timezone || 'auto',
    current:
      'us_aqi,european_aqi,pm2_5,pm10,carbon_monoxide,nitrogen_dioxide,sulphur_dioxide,ozone,uv_index',
  });
  const aqiUrl = `https://air-quality-api.open-meteo.com/v1/air-quality?${aqiParams.toString()}`;
  try {
    const res = (await fetchJsonWithTimeout(aqiUrl, 4500)) as {
      current?: {
        time?: string;
        us_aqi?: number;
        european_aqi?: number;
        pm2_5?: number;
        pm10?: number;
        carbon_monoxide?: number;
        nitrogen_dioxide?: number;
        sulphur_dioxide?: number;
        ozone?: number;
        uv_index?: number;
      };
    };
    const aq = res.current;
    if (!aq || typeof aq.us_aqi !== 'number') return undefined;
    return {
      usAqi: Math.round(aq.us_aqi),
      europeanAqi: typeof aq.european_aqi === 'number' ? Math.round(aq.european_aqi) : undefined,
      pm25: Math.round((aq.pm2_5 ?? 0) * 10) / 10,
      pm10: Math.round((aq.pm10 ?? 0) * 10) / 10,
      co: typeof aq.carbon_monoxide === 'number' ? Math.round(aq.carbon_monoxide) : undefined,
      no2: typeof aq.nitrogen_dioxide === 'number' ? Math.round(aq.nitrogen_dioxide * 10) / 10 : undefined,
      so2: typeof aq.sulphur_dioxide === 'number' ? Math.round(aq.sulphur_dioxide * 10) / 10 : undefined,
      o3: typeof aq.ozone === 'number' ? Math.round(aq.ozone * 10) / 10 : undefined,
      uvIndex: typeof aq.uv_index === 'number' ? Math.round(aq.uv_index * 10) / 10 : undefined,
      measuredAt: aq.time,
    };
  } catch {
    return undefined;
  }
}

export async function getWeatherForCity(
  city: WeatherCity,
  forceRefresh = false
): Promise<WeatherPayload> {
  loadDiskCacheOnce();
  const cacheKey = `${city.id}:${city.latitude.toFixed(3)},${city.longitude.toFixed(3)}`;
  const cached = weatherCache.get(cacheKey);
  if (!forceRefresh && cached && cached.expiresAt > Date.now()) {
    return { ...cached.payload, fromCache: true };
  }

  const params = new URLSearchParams({
    latitude: String(city.latitude),
    longitude: String(city.longitude),
    timezone: city.timezone || 'auto',
    current:
      'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,wind_speed_10m',
    hourly: 'temperature_2m,precipitation_probability,weather_code',
    daily:
      'weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,precipitation_probability_max',
    forecast_days: '7',
  });
  const url = `https://api.open-meteo.com/v1/forecast?${params.toString()}`;

  const aqiPromise = fetchAirQuality(city);

  try {
    const [raw, airQuality] = await Promise.all([
      fetchJsonWithTimeout(url, 4500) as Promise<{
        current?: {
          time?: string;
          temperature_2m?: number;
          apparent_temperature?: number;
          relative_humidity_2m?: number;
          wind_speed_10m?: number;
          weather_code?: number;
          is_day?: number;
          precipitation?: number;
        };
        hourly?: {
          time?: string[];
          temperature_2m?: number[];
          weather_code?: number[];
          precipitation_probability?: number[];
        };
        daily?: {
          time?: string[];
          weather_code?: number[];
          temperature_2m_max?: number[];
          temperature_2m_min?: number[];
          precipitation_probability_max?: number[];
          sunrise?: string[];
          sunset?: string[];
        };
      }>,
      aqiPromise,
    ]);

    const nowHourLocal = raw.current?.time?.slice(0, 13) || new Date().toISOString().slice(0, 13);
    const hourlyTimes = raw.hourly?.time ?? [];
    let startIdx = hourlyTimes.findIndex((t) => t.slice(0, 13) >= nowHourLocal);
    if (startIdx < 0) startIdx = 0;

    const hourly = hourlyTimes.slice(startIdx, startIdx + 12).map((time, offset) => {
      const idx = startIdx + offset;
      return {
        time,
        temperature: Math.round((raw.hourly?.temperature_2m?.[idx] ?? 0) * 10) / 10,
        weatherCode: raw.hourly?.weather_code?.[idx] ?? 0,
        precipitationProbability: raw.hourly?.precipitation_probability?.[idx] ?? 0,
      };
    });

    const dailyTimes = raw.daily?.time ?? [];
    const daily = dailyTimes.map((date, idx) => ({
      date,
      weatherCode: raw.daily?.weather_code?.[idx] ?? 0,
      tempMax: Math.round((raw.daily?.temperature_2m_max?.[idx] ?? 0) * 10) / 10,
      tempMin: Math.round((raw.daily?.temperature_2m_min?.[idx] ?? 0) * 10) / 10,
      precipitationProbabilityMax: raw.daily?.precipitation_probability_max?.[idx] ?? 0,
      sunrise: raw.daily?.sunrise?.[idx] ?? '',
      sunset: raw.daily?.sunset?.[idx] ?? '',
    }));

    const payload: WeatherPayload = {
      city,
      current: {
        temperature: Math.round((raw.current?.temperature_2m ?? 0) * 10) / 10,
        apparentTemperature: Math.round((raw.current?.apparent_temperature ?? 0) * 10) / 10,
        humidity: Math.round(raw.current?.relative_humidity_2m ?? 0),
        windSpeed: Math.round((raw.current?.wind_speed_10m ?? 0) * 10) / 10,
        weatherCode: raw.current?.weather_code ?? 0,
        isDay: (raw.current?.is_day ?? 1) === 1,
        precipitation: raw.current?.precipitation ?? 0,
      },
      airQuality: airQuality ?? cached?.payload.airQuality,
      hourly,
      daily,
      fetchedAt: new Date().toISOString(),
      fromCache: false,
    };

    weatherCache.set(cacheKey, {
      expiresAt: Date.now() + CACHE_TTL_MS,
      payload,
    });
    void persistDiskCache();
    return payload;
  } catch (openMeteoErr) {
    // Fallback #1 (China cities, ~150ms direct): Official China Meteorological Administration (nmc.cn)
    try {
      const stationCode = await resolveNmcStationCode(city);
      if (stationCode) {
        const nmcUrl = `http://www.nmc.cn/rest/weather?stationid=${encodeURIComponent(stationCode)}`;
        const [nmcRaw, airQuality] = await Promise.all([
          fetchJsonWithTimeout(nmcUrl, 5000) as Promise<NmcWeatherResponse>,
          aqiPromise,
        ]);
        const payload = parseNmcPayload(city, nmcRaw, airQuality);
        weatherCache.set(cacheKey, {
          expiresAt: Date.now() + CACHE_TTL_MS,
          payload,
        });
        void persistDiskCache();
        return payload;
      }
    } catch {
      // Proceed to global wttr.in fallback
    }

    // Fallback #2 (Global cities): free wttr.in JSON with macOS system proxy support
    try {
      const wttrUrl = `https://wttr.in/${city.latitude.toFixed(4)},${city.longitude.toFixed(4)}?format=j1`;
      const [wttrRaw, airQuality] = await Promise.all([
        fetchJsonWithTimeout(wttrUrl, 6000, {
          allowSystemProxyFallback: true,
          proxyTimeoutMs: 14000,
        }) as Promise<WttrResponse>,
        aqiPromise,
      ]);
      const payload = parseWttrPayload(city, wttrRaw, airQuality ?? cached?.payload.airQuality);
      weatherCache.set(cacheKey, {
        expiresAt: Date.now() + CACHE_TTL_MS,
        payload,
      });
      void persistDiskCache();
      return payload;
    } catch {
      // Fallback #3: last known memory or disk cached payload
      if (cached) {
        return {
          ...cached.payload,
          fromCache: true,
          error: '实时天气接口暂不可用，已回退至最近缓存数据',
        };
      }
      return {
        city,
        current: {
          temperature: 0,
          apparentTemperature: 0,
          humidity: 0,
          windSpeed: 0,
          weatherCode: -1,
          isDay: true,
          precipitation: 0,
        },
        hourly: [],
        daily: [],
        fetchedAt: new Date().toISOString(),
        fromCache: false,
        error: `无法连接气象服务 (${openMeteoErr instanceof Error ? openMeteoErr.message : '网络不可用'})`,
      };
    }
  }
}

interface OpenMeteoGeoItem {
  id: number;
  name: string;
  admin1?: string;
  country?: string;
  latitude: number;
  longitude: number;
  timezone?: string;
  population?: number;
  feature_code?: string;
}

const FEATURE_CODE_TIER: Record<string, number> = {
  PPLC: 6,
  PPLA: 5,
  PPLA2: 4,
  PPLA3: 3,
  PPLA4: 2,
  PPL: 1,
};

function isSameCityEntry(a: WeatherCity, b: WeatherCity): boolean {
  if (a.id === b.id) return true;
  const aNorm = normalizeCitySearchToken(a.name);
  const bNorm = normalizeCitySearchToken(b.name);
  if (!aNorm || aNorm !== bNorm) return false;
  return Math.abs(a.latitude - b.latitude) < 0.25 && Math.abs(a.longitude - b.longitude) < 0.25;
}

export function mergeAndDedupeCities(
  primary: WeatherCity[],
  secondary: WeatherCity[],
  limit = 12
): WeatherCity[] {
  const merged: WeatherCity[] = [];
  for (const item of [...primary, ...secondary]) {
    if (merged.some((existing) => isSameCityEntry(existing, item))) {
      continue;
    }
    merged.push(item);
    if (merged.length >= limit) break;
  }
  return merged;
}

async function queryOpenMeteoGeocoding(name: string): Promise<OpenMeteoGeoItem[]> {
  const params = new URLSearchParams({
    name,
    count: '12',
    language: 'zh',
    format: 'json',
  });
  const url = `https://geocoding-api.open-meteo.com/v1/search?${params.toString()}`;
  const raw = (await fetchJsonWithTimeout(url, 5000, {
    allowSystemProxyFallback: true,
    proxyTimeoutMs: 10000,
  })) as { results?: OpenMeteoGeoItem[] };
  return raw.results ?? [];
}

function isSettlementGeoItem(item: OpenMeteoGeoItem): boolean {
  const code = (item.feature_code || '').toUpperCase();
  if (code.startsWith('AIR') || code.startsWith('RSTN') || code.startsWith('HTL')) {
    return false;
  }
  if (/(机场|Airport)$/i.test((item.name || '').trim())) {
    return false;
  }
  return true;
}

export async function searchWeatherCities(query: string): Promise<WeatherCity[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const localResults = searchLocalWeatherCities(trimmed, 12);
  if (localResults.length >= 6) {
    return localResults;
  }

  const queries = [trimmed];
  if (/^[\u4e00-\u9fff]{2,}$/.test(trimmed) && !/[市县区镇州省盟旗]$/.test(trimmed)) {
    queries.push(`${trimmed}市`);
  }

  const settled = await Promise.allSettled(queries.map((q) => queryOpenMeteoGeocoding(q)));
  const allRejected = settled.every((r) => r.status === 'rejected');
  if (allRejected) {
    if (localResults.length > 0) {
      return localResults;
    }
    const firstErr = settled[0] as PromiseRejectedResult;
    throw firstErr.reason;
  }

  const queryNorm = normalizeCitySearchToken(trimmed);
  const rawItems: OpenMeteoGeoItem[] = [];
  for (const r of settled) {
    if (r.status === 'fulfilled') {
      for (const item of r.value) {
        if (isSettlementGeoItem(item)) {
          rawItems.push(item);
        }
      }
    }
  }

  rawItems.sort((a, b) => {
    const aExact = normalizeCitySearchToken(a.name) === queryNorm ? 1 : 0;
    const bExact = normalizeCitySearchToken(b.name) === queryNorm ? 1 : 0;
    if (bExact !== aExact) return bExact - aExact;

    const aTier = FEATURE_CODE_TIER[(a.feature_code || '').toUpperCase()] ?? 0;
    const bTier = FEATURE_CODE_TIER[(b.feature_code || '').toUpperCase()] ?? 0;
    if (bTier !== aTier) return bTier - aTier;

    return (b.population ?? 0) - (a.population ?? 0);
  });

  const remoteCities: WeatherCity[] = rawItems.map((item) => ({
    id: `city-${item.id}`,
    name: item.name,
    region: [item.country, item.admin1].filter(Boolean).join(' · '),
    latitude: item.latitude,
    longitude: item.longitude,
    timezone: item.timezone ?? 'auto',
  }));

  return mergeAndDedupeCities(localResults, remoteCities, 12);
}
