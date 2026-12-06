export type GarmentIconKind =
  | 'tshirt'
  | 'longsleeve'
  | 'sweater'
  | 'sunshirt'
  | 'jacket'
  | 'coat'
  | 'puffer'
  | 'shorts'
  | 'trousers'
  | 'warm_pants'
  | 'umbrella'
  | 'mask'
  | 'thermometer'
  | 'wind'
  | 'sunglasses'
  | 'comfort';

const PHOTO_ICONS: Partial<Record<GarmentIconKind, { src: string; alt: string }>> = {
  tshirt: { src: '/clothing/tshirt.png', alt: '短袖 T 恤' },
  longsleeve: { src: '/clothing/longsleeve.png', alt: '长袖针织卫衣' },
  sweater: { src: '/clothing/sweater.png', alt: '高领厚毛衣' },
  sunshirt: { src: '/clothing/sunshirt.png', alt: '轻薄防晒开衫' },
  jacket: { src: '/clothing/jacket.png', alt: '风衣 / 休闲夹克' },
  coat: { src: '/clothing/coat.png', alt: '毛呢大衣' },
  puffer: { src: '/clothing/puffer.png', alt: '羽绒服' },
  shorts: { src: '/clothing/shorts.png', alt: '休闲短裤' },
  trousers: { src: '/clothing/trousers.png', alt: '牛仔长裤' },
  warm_pants: { src: '/clothing/warm_pants.png', alt: '加绒保暖裤' },
  umbrella: { src: '/clothing/umbrella.png', alt: '晴雨折叠伞' },
  mask: { src: '/clothing/mask.png', alt: '防护口罩' },
};

const SVG_BADGE_STYLE: Record<'thermometer' | 'wind' | 'sunglasses' | 'comfort', string> = {
  thermometer: 'bg-rose-500/12 text-rose-600 dark:text-rose-300',
  wind: 'bg-cyan-500/14 text-cyan-600 dark:text-cyan-300',
  sunglasses: 'bg-amber-500/15 text-amber-600 dark:text-amber-300',
  comfort: 'bg-emerald-500/14 text-emerald-600 dark:text-emerald-300',
};

export function ClothingIcon({
  kind,
  size = 'md',
}: {
  kind: GarmentIconKind;
  size?: 'sm' | 'md';
}) {
  const photo = PHOTO_ICONS[kind];
  if (photo) {
    const dimCls = size === 'sm' ? 'h-11 w-11' : 'h-14 w-14';
    return (
      <img
        src={photo.src}
        alt={photo.alt}
        loading="lazy"
        draggable={false}
        className={`shrink-0 object-contain select-none drop-shadow-[0_2px_4px_rgba(15,23,42,0.12)] ${dimCls}`}
      />
    );
  }

  const svgKind = (
    kind === 'thermometer' || kind === 'wind' || kind === 'sunglasses' || kind === 'comfort'
      ? kind
      : 'comfort'
  ) as 'thermometer' | 'wind' | 'sunglasses' | 'comfort';

  const boxCls = size === 'sm' ? 'h-10 w-10 rounded-lg' : 'h-14 w-14 rounded-xl';
  const svgCls = size === 'sm' ? 'h-5 w-5' : 'h-6 w-6';

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center ${boxCls} ${SVG_BADGE_STYLE[svgKind]}`}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={svgCls}
      >
        {svgKind === 'thermometer' && (
          <>
            <path
              d="M14 14.76V5a2 2 0 1 0-4 0v9.76a3.5 3.5 0 1 0 4 0Z"
              fill="currentColor"
              fillOpacity="0.15"
            />
            <circle cx="12" cy="17.5" r="1.4" fill="currentColor" />
            <path d="M12 10v6" />
          </>
        )}
        {svgKind === 'wind' && (
          <>
            <path d="M3 8h11.5a2.5 2.5 0 1 0-2.5-2.5" />
            <path d="M3 12h15.5a2.5 2.5 0 1 1-2.5 2.5" />
            <path d="M3 16h8.5a2 2 0 1 1-2 2" />
          </>
        )}
        {svgKind === 'sunglasses' && (
          <>
            <path
              d="M3 10h7l-.8 4.2a2.5 2.5 0 0 1-2.4 2H5.6a2.5 2.5 0 0 1-2.4-2L3 10Z"
              fill="currentColor"
              fillOpacity="0.18"
            />
            <path
              d="M14 10h7l-.2 4.2a2.5 2.5 0 0 1-2.4 2h-1.2a2.5 2.5 0 0 1-2.4-2L14 10Z"
              fill="currentColor"
              fillOpacity="0.18"
            />
            <path d="M10 11h4M3 10l1.5-3.5M21 10l-1.5-3.5" />
          </>
        )}
        {svgKind === 'comfort' && (
          <>
            <circle cx="12" cy="12" r="4.2" fill="currentColor" fillOpacity="0.18" />
            <path d="M12 3v2M12 19v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M3 12h2M19 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
          </>
        )}
      </svg>
    </span>
  );
}
