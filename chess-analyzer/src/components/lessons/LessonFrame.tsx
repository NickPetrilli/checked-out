import type { ReactNode } from 'react';
import { GraduationCap } from 'lucide-react';

/** Board on the left and the coach on the right; stacked on narrow screens. */
export function LessonFrame({ header, board, coach, footer }: Record<'header' | 'board' | 'coach' | 'footer', ReactNode>) {
  return (
    <div className="w-full mx-auto grid gap-3 sm:gap-6 grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start max-w-[640px] lg:max-w-[1060px]">
      {/* On wide screens, keep the board within the window height */}
      <div className="w-full mx-auto min-w-0 lg:max-w-[clamp(360px,calc(100vh_-_150px),660px)] order-2 lg:order-1">
        {board}
      </div>
      <div className="contents lg:flex lg:flex-col lg:gap-4 lg:order-2">
        <div className="order-1 px-3 sm:px-0 min-w-0">{header}</div>
        <div className="order-3 px-3 sm:px-0 min-w-0 flex flex-col gap-3">{coach}</div>
        <div className="order-4 px-3 sm:px-0 min-w-0 flex flex-col gap-3">{footer}</div>
      </div>
    </div>
  );
}

/** What the coach says, with a colored edge for right and wrong answers. */
export function CoachSays({ accent, title, children }: { accent?: string; title?: ReactNode; children?: ReactNode }) {
  const edge = accent ?? 'rgba(212,168,67,0.5)';
  return (
    <div className="flex items-start gap-2.5">
      <span
        aria-hidden="true"
        className="shrink-0 flex items-center justify-center rounded-full mt-1"
        style={{ width: 38, height: 38, background: 'linear-gradient(135deg, var(--brand-green), var(--brand-green-dark))', color: '#fff' }}
      >
        <GraduationCap size={21} />
      </span>
      <div
        role="status"
        aria-live="polite"
        className="flex-1 min-w-0 flex flex-col gap-1.5 px-3.5 py-3"
        style={{
          backgroundColor: 'var(--bg-tertiary)', borderRadius: '4px 12px 12px 12px',
          border: `1px solid color-mix(in srgb, ${edge} 55%, transparent)`,
          fontSize: 15, lineHeight: 1.45, color: 'var(--text-primary)',
        }}
      >
        {title && <p className="flex items-center gap-1.5 font-bold" style={{ color: accent ?? 'var(--text-accent)' }}>{title}</p>}
        {children}
      </div>
    </div>
  );
}
