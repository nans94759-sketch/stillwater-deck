import { useId } from 'react';

/**
 * 止水台 · Stillwater Deck Brand Mark
 * Geometric "still-water mirror & terrace" emblem on a 32x32 optical grid:
 * - Upper orb: clarity & focus (鉴)
 * - Razor horizon line: still water surface (止水)
 * - Compressed stepped reflection bars: mirrored light & architectural terrace (台)
 */
export function BrandLogo({
  size = 28,
  className = '',
}: {
  size?: number;
  className?: string;
}) {
  const uid = useId().replace(/:/g, '');
  const bgId = `sw-bg-${uid}`;
  const orbId = `sw-orb-${uid}`;
  const rimId = `sw-rim-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`shrink-0 ${className}`}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={bgId} x1="4" y1="2" x2="28" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1D4ED8" />
          <stop offset="55%" stopColor="#172554" />
          <stop offset="100%" stopColor="#0B1224" />
        </linearGradient>
        <linearGradient id={orbId} x1="16" y1="6.5" x2="16" y2="16" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#BFDBFE" />
        </linearGradient>
        <linearGradient id={rimId} x1="0" y1="0" x2="32" y2="32" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#93C5FD" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#1E3A8A" stopOpacity="0.15" />
        </linearGradient>
      </defs>

      {/* Squircle frame */}
      <rect x="1" y="1" width="30" height="30" rx="8" fill={`url(#${bgId})`} />
      <rect
        x="1.5"
        y="1.5"
        width="29"
        height="29"
        rx="7.5"
        stroke={`url(#${rimId})`}
        strokeWidth="1"
      />

      {/* Upper half-orb (optically lifted above the horizon line) */}
      <path d="M10.5 16A5.5 5.5 0 0 1 21.5 16H10.5Z" fill={`url(#${orbId})`} />

      {/* Still-water horizon mirror line */}
      <rect x="5.5" y="17.25" width="21" height="1.6" rx="0.8" fill="#EFF6FF" />

      {/* Compressed stepped water reflection / terrace bars */}
      <rect x="8.5" y="20.6" width="15" height="1.5" rx="0.75" fill="#93C5FD" fillOpacity="0.78" />
      <rect x="11.5" y="23.6" width="9" height="1.4" rx="0.7" fill="#60A5FA" fillOpacity="0.52" />
      <rect x="13.75" y="26.4" width="4.5" height="1.3" rx="0.65" fill="#3B82F6" fillOpacity="0.32" />
    </svg>
  );
}
