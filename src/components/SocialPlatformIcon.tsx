import { useId } from 'react';
import { findPlatformPreset } from '../../shared/socialCatalog';

export type SocialIconSize = 'xs' | 'sm' | 'md' | 'lg';

const SIZE_MAP: Record<SocialIconSize, { box: string; px: number }> = {
  xs: { box: 'h-4 w-4 rounded-[4px]', px: 16 },
  sm: { box: 'h-5 w-5 rounded-[5px]', px: 20 },
  md: { box: 'h-6 w-6 rounded-[6px]', px: 24 },
  lg: { box: 'h-8 w-8 rounded-[8px]', px: 32 },
};

export function SocialPlatformIcon({
  platform,
  label,
  size = 'md',
  className = '',
}: {
  platform: string;
  label?: string;
  size?: SocialIconSize;
  className?: string;
}) {
  const uid = useId().replace(/:/g, '');
  const preset = findPlatformPreset(platform) ?? (label ? findPlatformPreset(label) : undefined);
  const id = preset?.id ?? platform.trim().toLowerCase();
  const displayLabel = label || preset?.label || platform || '社媒';
  const { box } = SIZE_MAP[size];

  const renderSvg = () => {
    switch (id) {
      case 'xiaohongshu':
        return (
          <svg viewBox="0 0 24 24" className="h-full w-full" aria-hidden="true">
            <rect width="24" height="24" rx="5.5" fill="#FF2442" />
            <text
              x="12"
              y="12.6"
              textAnchor="middle"
              dominantBaseline="central"
              fill="#FFFFFF"
              fontSize="11.5"
              fontWeight="800"
              fontFamily="-apple-system, BlinkMacSystemFont, 'PingFang SC', 'Hiragino Sans GB', sans-serif"
            >
              红
            </text>
          </svg>
        );

      case 'wechat_mp':
        return (
          <svg viewBox="0 0 24 24" className="h-full w-full" aria-hidden="true">
            <rect width="24" height="24" rx="5.5" fill="#07C160" />
            <ellipse cx="9.6" cy="10.4" rx="5.3" ry="4.3" fill="#FFFFFF" />
            <polygon points="6.6,13.6 5.2,16.1 8.4,14.5" fill="#FFFFFF" />
            <circle cx="7.9" cy="9.9" r="0.75" fill="#07C160" />
            <circle cx="11.2" cy="9.9" r="0.75" fill="#07C160" />
            <ellipse
              cx="15.3"
              cy="14.2"
              rx="4.3"
              ry="3.5"
              fill="#FFFFFF"
              stroke="#07C160"
              strokeWidth="0.9"
            />
            <polygon points="17.3,16.9 18.8,18.9 15.8,17.5" fill="#FFFFFF" />
            <circle cx="13.9" cy="14" r="0.65" fill="#07C160" />
            <circle cx="16.7" cy="14" r="0.65" fill="#07C160" />
          </svg>
        );

      case 'wechat_channels':
        return (
          <svg viewBox="0 0 24 24" className="h-full w-full" aria-hidden="true">
            <rect width="24" height="24" rx="5.5" fill="#FA9D3B" />
            <path
              d="M7.2 12c0-2 1.6-3.3 3.2-2.2l3.2 2.2c1.6 1.1 3.2-.2 3.2-2.2 0-1.9-1.5-3.2-3.2-2.1L10.4 10c-1.7 1.1-3.2-.2-3.2 2z"
              fill="none"
              stroke="#FFFFFF"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M6.8 14.2c0 1.8 1.6 3.1 3.3 2l3.8-2.6c1.7-1.1 3.3.2 3.3 2"
              fill="none"
              stroke="#FFFFFF"
              strokeWidth="2.1"
              strokeLinecap="round"
              opacity="0.92"
            />
          </svg>
        );

      case 'douyin':
      case 'tiktok':
        return (
          <svg viewBox="0 0 24 24" className="h-full w-full" aria-hidden="true">
            <rect width="24" height="24" rx="5.5" fill="#111111" />
            <path
              d="M14.3 5.2c.6 1.5 1.8 2.5 3.4 2.7v2.3c-1.3-.05-2.5-.45-3.4-1.1v5.3c0 2.5-2 4.4-4.5 4.4-2.4 0-4.3-1.9-4.3-4.3 0-2.5 2-4.4 4.5-4.3v2.3c-1.1-.1-2.1.8-2.1 2 0 1.1.9 2 2 2 1.2 0 2.1-.9 2.1-2.2V5.2h2.3z"
              fill="#25F4EE"
              transform="translate(-0.7, -0.5)"
            />
            <path
              d="M14.3 5.2c.6 1.5 1.8 2.5 3.4 2.7v2.3c-1.3-.05-2.5-.45-3.4-1.1v5.3c0 2.5-2 4.4-4.5 4.4-2.4 0-4.3-1.9-4.3-4.3 0-2.5 2-4.4 4.5-4.3v2.3c-1.1-.1-2.1.8-2.1 2 0 1.1.9 2 2 2 1.2 0 2.1-.9 2.1-2.2V5.2h2.3z"
              fill="#FE2C55"
              transform="translate(0.7, 0.5)"
            />
            <path
              d="M14.3 5.2c.6 1.5 1.8 2.5 3.4 2.7v2.3c-1.3-.05-2.5-.45-3.4-1.1v5.3c0 2.5-2 4.4-4.5 4.4-2.4 0-4.3-1.9-4.3-4.3 0-2.5 2-4.4 4.5-4.3v2.3c-1.1-.1-2.1.8-2.1 2 0 1.1.9 2 2 2 1.2 0 2.1-.9 2.1-2.2V5.2h2.3z"
              fill="#FFFFFF"
            />
          </svg>
        );

      case 'bilibili':
        return (
          <svg viewBox="0 0 24 24" className="h-full w-full" aria-hidden="true">
            <rect width="24" height="24" rx="5.5" fill="#FB7299" />
            <path
              d="M8.6 6.1L10.3 7.8M15.4 6.1L13.7 7.8"
              stroke="#FFFFFF"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
            <rect
              x="5.3"
              y="8"
              width="13.4"
              height="10"
              rx="2.6"
              fill="none"
              stroke="#FFFFFF"
              strokeWidth="1.65"
            />
            <path
              d="M9.1 11.7v2.3M14.9 11.7v2.3"
              stroke="#FFFFFF"
              strokeWidth="1.7"
              strokeLinecap="round"
            />
          </svg>
        );

      case 'zhihu':
        return (
          <svg viewBox="0 0 24 24" className="h-full w-full" aria-hidden="true">
            <rect width="24" height="24" rx="5.5" fill="#0066FF" />
            <text
              x="12"
              y="12.6"
              textAnchor="middle"
              dominantBaseline="central"
              fill="#FFFFFF"
              fontSize="12.5"
              fontWeight="800"
              fontFamily="-apple-system, BlinkMacSystemFont, 'PingFang SC', 'Hiragino Sans GB', sans-serif"
            >
              知
            </text>
          </svg>
        );

      case 'weibo':
        return (
          <svg viewBox="0 0 24 24" className="h-full w-full" aria-hidden="true">
            <rect width="24" height="24" rx="5.5" fill="#E6162D" />
            <ellipse cx="10.8" cy="14.2" rx="5.6" ry="3.9" fill="#FFFFFF" />
            <circle cx="10.8" cy="14.2" r="2.1" fill="#E6162D" />
            <circle cx="10.2" cy="13.6" r="0.65" fill="#FFFFFF" />
            <path
              d="M14.8 8.3c1.6.1 2.9 1.4 3 3M15.2 6.1c2.7.2 4.8 2.3 5 5"
              fill="none"
              stroke="#FFD33D"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </svg>
        );

      case 'jike':
        return (
          <svg viewBox="0 0 24 24" className="h-full w-full" aria-hidden="true">
            <rect width="24" height="24" rx="5.5" fill="#FFE411" />
            <path
              d="M14.4 6.2v8.2c0 2.3-1.4 3.6-3.7 3.6-1.4 0-2.5-.5-3.2-1.3l1.7-1.9c.4.4.9.7 1.4.7.8 0 1.2-.5 1.2-1.4V6.2h2.6z"
              fill="#1E1E1E"
            />
          </svg>
        );

      case 'youtube':
        return (
          <svg viewBox="0 0 24 24" className="h-full w-full" aria-hidden="true">
            <rect width="24" height="24" rx="5.5" fill="#FF0000" />
            <polygon points="9.7,8 16.8,12 9.7,16" fill="#FFFFFF" />
          </svg>
        );

      case 'x':
        return (
          <svg viewBox="0 0 24 24" className="h-full w-full" aria-hidden="true">
            <rect width="24" height="24" rx="5.5" fill="#0F1419" />
            <path
              d="M13.5 10.9L18.4 5.3h-1.2l-4.2 4.8-3.4-4.8H5.5l5.1 7.4-5.1 5.9h1.2l4.5-5.1 3.6 5.1h4.1l-5.4-7.7zm-1.6 1.8l-.5-.7-4.1-5.8h1.8l3.3 4.7.5.7 4.3 6.1h-1.8l-3.5-5z"
              fill="#FFFFFF"
            />
          </svg>
        );

      case 'facebook':
        return (
          <svg viewBox="0 0 24 24" className="h-full w-full" aria-hidden="true">
            <rect width="24" height="24" rx="5.5" fill="#1877F2" />
            <path
              d="M13.5 19.5v-6.4h2.2l.35-2.5h-2.55V9c0-.73.22-1.23 1.28-1.23h1.37V5.53c-.24-.03-1.05-.1-1.99-.1-1.97 0-3.31 1.2-3.31 3.4v1.77H8.65v2.5h2.2v6.4h2.65z"
              fill="#FFFFFF"
            />
          </svg>
        );

      case 'instagram':
        return (
          <svg viewBox="0 0 24 24" className="h-full w-full" aria-hidden="true">
            <defs>
              <linearGradient id={`ig-${uid}`} x1="0%" y1="100%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#F58529" />
                <stop offset="50%" stopColor="#DD2A7B" />
                <stop offset="100%" stopColor="#8134AF" />
              </linearGradient>
            </defs>
            <rect width="24" height="24" rx="5.5" fill={`url(#ig-${uid})`} />
            <rect
              x="6"
              y="6"
              width="12"
              height="12"
              rx="3.4"
              fill="none"
              stroke="#FFFFFF"
              strokeWidth="1.7"
            />
            <circle cx="12" cy="12" r="2.8" fill="none" stroke="#FFFFFF" strokeWidth="1.7" />
            <circle cx="15.4" cy="8.6" r="0.9" fill="#FFFFFF" />
          </svg>
        );

      case 'reddit':
        return (
          <svg viewBox="0 0 24 24" className="h-full w-full" aria-hidden="true">
            <rect width="24" height="24" rx="5.5" fill="#FF4500" />
            <circle cx="12" cy="13.8" r="4.6" fill="#FFFFFF" />
            <circle cx="7.4" cy="12.2" r="1.4" fill="#FFFFFF" />
            <circle cx="16.6" cy="12.2" r="1.4" fill="#FFFFFF" />
            <path
              d="M12 9.2l1-3.3 2.7.6"
              fill="none"
              stroke="#FFFFFF"
              strokeWidth="1.3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx="16.5" cy="6.7" r="1.1" fill="#FFFFFF" />
            <circle cx="10.4" cy="13.5" r="0.85" fill="#FF4500" />
            <circle cx="13.6" cy="13.5" r="0.85" fill="#FF4500" />
            <path
              d="M10.2 15.8c.5.5 1.1.7 1.8.7s1.3-.2 1.8-.7"
              fill="none"
              stroke="#FF4500"
              strokeWidth="1.1"
              strokeLinecap="round"
            />
          </svg>
        );

      case 'linkedin':
        return (
          <svg viewBox="0 0 24 24" className="h-full w-full" aria-hidden="true">
            <rect width="24" height="24" rx="5.5" fill="#0A66C2" />
            <circle cx="7.9" cy="7.9" r="1.35" fill="#FFFFFF" />
            <rect x="6.7" y="10.4" width="2.4" height="7.4" rx="0.4" fill="#FFFFFF" />
            <path
              d="M11 10.4h2.3v1.05h.03c.32-.6 1.1-1.24 2.27-1.24 2.42 0 2.87 1.6 2.87 3.68v3.91h-2.4v-3.46c0-.83-.02-1.89-1.15-1.89-1.16 0-1.33.9-1.33 1.83v3.52H11v-7.4z"
              fill="#FFFFFF"
            />
          </svg>
        );

      default:
        return (
          <svg viewBox="0 0 24 24" className="h-full w-full" aria-hidden="true">
            <rect width="24" height="24" rx="5.5" fill="#64748B" />
            <circle cx="12" cy="12" r="5.5" fill="none" stroke="#FFFFFF" strokeWidth="1.5" />
            <path d="M6.7 12h10.6M12 6.5c1.6 1.7 1.6 9.3 0 11M12 6.5c-1.6 1.7-1.6 9.3 0 11" fill="none" stroke="#FFFFFF" strokeWidth="1.3" />
          </svg>
        );
    }
  };

  return (
    <span
      title={displayLabel}
      aria-label={displayLabel}
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden shadow-2xs ring-1 ring-black/8 dark:ring-white/15 ${box} ${className}`}
    >
      {renderSvg()}
    </span>
  );
}
