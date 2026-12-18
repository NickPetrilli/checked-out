import { Zap, Timer, Sun } from 'lucide-react';
import type { TimeClass } from '../types/chess';

const META: Record<TimeClass, { label: string; color: string }> = {
  bullet: { label: 'Bullet', color: '#e3aa24' },
  blitz:  { label: 'Blitz',  color: '#f7c045' },
  rapid:  { label: 'Rapid',  color: '#81b64c' },
  daily:  { label: 'Daily',  color: '#f2a046' },
};

/** Chess.com-style time-class glyph (bullet, lightning, stopwatch, sun). */
export default function TimeClassIcon({ tc, size = 16, title = true }: { tc: TimeClass; size?: number; title?: boolean }) {
  const { label, color } = META[tc];
  let icon: React.ReactNode;
  if (tc === 'blitz')      icon = <Zap size={size} fill={color} strokeWidth={0} />;
  else if (tc === 'rapid') icon = <Timer size={size} strokeWidth={2.5} />;
  else if (tc === 'daily') icon = <Sun size={size} strokeWidth={2.5} />;
  else
    icon = (
      // Bullet: rounded nose + casing
      <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
        <g transform="rotate(45 12 12)" fill={color}>
          <path d="M12 2c2.6 2 4 5 4 8v4H8v-4c0-3 1.4-6 4-8z" />
          <rect x="8" y="15.5" width="8" height="6" rx="1" />
        </g>
      </svg>
    );
  return (
    <span
      role={title ? 'img' : undefined}
      aria-label={title ? label : undefined}
      aria-hidden={title ? undefined : true}
      title={title ? label : undefined}
      style={{ color, display: 'inline-flex', flexShrink: 0 }}
    >
      {icon}
    </span>
  );
}
