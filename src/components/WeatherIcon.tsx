import {
  Cloud,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  HelpCircle,
  Sun,
} from 'lucide-react';
import { getWeatherInfo } from '../lib/format';

export function WeatherIcon({
  code,
  className = 'h-5 w-5',
}: {
  code: number;
  className?: string;
}) {
  const { kind } = getWeatherInfo(code);
  switch (kind) {
    case 'sun':
      return <Sun className={`${className} text-amber-500`} />;
    case 'cloud':
      return <Cloud className={`${className} text-slate-500`} />;
    case 'fog':
      return <CloudFog className={`${className} text-slate-400`} />;
    case 'rain':
      return <CloudRain className={`${className} text-blue-500`} />;
    case 'snow':
      return <CloudSnow className={`${className} text-sky-400`} />;
    case 'storm':
      return <CloudLightning className={`${className} text-amber-600`} />;
    default:
      return <HelpCircle className={`${className} text-[var(--text-muted)]`} />;
  }
}
