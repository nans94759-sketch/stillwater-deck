import { useState } from 'react';
import type { ScannedApp } from '../../shared/types';

const SIZE_CLASSES = {
  sm: 'h-7 w-7 text-[11px]',
  md: 'h-9 w-9 text-xs',
  lg: 'h-11 w-11 text-sm',
} as const;

const FALLBACK_TONES = [
  'bg-blue-500/12 text-blue-600 dark:text-blue-400',
  'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400',
  'bg-violet-500/12 text-violet-600 dark:text-violet-400',
  'bg-amber-500/12 text-amber-600 dark:text-amber-400',
  'bg-rose-500/12 text-rose-600 dark:text-rose-400',
  'bg-cyan-500/12 text-cyan-600 dark:text-cyan-400',
];

function toneForName(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return FALLBACK_TONES[hash % FALLBACK_TONES.length];
}

export function AppIcon({
  app,
  size = 'lg',
  className = '',
}: {
  app: Pick<ScannedApp, 'name' | 'path' | 'iconUrl'>;
  size?: keyof typeof SIZE_CLASSES;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const src = app.iconUrl || `/api/system/apps/icon?path=${encodeURIComponent(app.path)}`;

  if (failed) {
    const initial = (app.name.trim()[0] || '?').toUpperCase();
    return (
      <div
        className={`flex shrink-0 items-center justify-center rounded-[22%] font-semibold select-none ${SIZE_CLASSES[size]} ${toneForName(app.name)} ${className}`}
        aria-hidden="true"
      >
        {initial}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt=""
      aria-hidden="true"
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      className={`shrink-0 object-contain drop-shadow-[0_1px_2px_rgba(15,23,42,0.14)] select-none ${SIZE_CLASSES[size]} ${className}`}
    />
  );
}
