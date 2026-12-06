import { memo, useEffect, useState } from 'react';

function formatClock(d: Date): string {
  const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  return `${d.getMonth() + 1}月${d.getDate()}日 ${weekdays[d.getDay()]} ${String(
    d.getHours()
  ).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export const TopBarClock = memo(function TopBarClock() {
  const [nowText, setNowText] = useState(() => formatClock(new Date()));

  useEffect(() => {
    const updateClock = () => {
      const next = formatClock(new Date());
      setNowText((prev) => (prev === next ? prev : next));
    };
    const timer = setInterval(updateClock, 30_000);
    return () => clearInterval(timer);
  }, []);

  return (
    <span className="hidden md:inline whitespace-nowrap text-xs tabular-nums text-[var(--text-muted)]">
      {nowText}
    </span>
  );
});
