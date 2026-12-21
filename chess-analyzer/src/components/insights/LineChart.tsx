import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

export interface LinePoint {
  t: number;
  y: number;
  /** Few games behind this point: drawn hollow and faint. */
  weak?: boolean;
  /** Tooltip text: the date, and what the point is made of. */
  title: string;
  detail: string;
}

interface LineChartProps {
  points: LinePoint[];
  /** Time range of the x-axis; share it between charts so they line up. */
  domain: [number, number];
  height: number;
  color: string;
  /** Dots on every point; otherwise only on the last one. */
  dots?: boolean;
  format: (y: number) => string;
  label: string;
}

const PAD = { top: 10, right: 12, bottom: 22, left: 40 };
const DAY_MS = 86_400_000;
const SURFACE = '#180d05'; // .glass-card over the page background

/** Round tick values covering [min, max]. */
function niceTicks(min: number, max: number, count: number): number[] {
  const span = Math.max(max - min, 1);
  const raw  = span / count;
  const mag  = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(1, [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw);
  const out: number[] = [];
  for (let v = Math.floor(min / step) * step; v < max + step; v += step) out.push(v);
  return out;
}

/** Month starts for long ranges, evenly spaced days for short ones. */
function dateTicks([from, to]: [number, number], max: number): { t: number; label: string }[] {
  const days = Math.round((to - from) / DAY_MS);
  if (days < 1) return [{ t: from, label: formatDay(from) }];
  if (days > 100) {
    const starts: number[] = [];
    const d = new Date(from);
    for (let m = new Date(d.getFullYear(), d.getMonth() + (d.getDate() === 1 ? 0 : 1), 1); m.getTime() <= to; m = new Date(m.getFullYear(), m.getMonth() + 1, 1)) {
      starts.push(m.getTime());
    }
    const every = Math.ceil(starts.length / max);
    return starts.filter((_, i) => i % every === 0).map((t) => {
      const x = new Date(t);
      const month = x.toLocaleDateString('en-US', { month: 'short' });
      return { t, label: x.getMonth() === 0 ? `${month} ’${String(x.getFullYear()).slice(2)}` : month };
    });
  }
  const step = Math.max(1, Math.ceil(days / Math.max(1, max - 1)));
  const out: { t: number; label: string }[] = [];
  const d = new Date(from);
  for (let i = 0; i <= days; i += step) {
    const t = new Date(d.getFullYear(), d.getMonth(), d.getDate() + i).getTime();
    out.push({ t, label: formatDay(t) });
  }
  return out;
}

function formatDay(t: number): string {
  return new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

/**
 * One line over time. Hover, tap or drag to read the nearest point; with the
 * keyboard, focus it and use the arrow keys.
 */
export default function LineChart({ points, domain, height, color, dots, format, label }: LineChartProps) {
  const [width, setWidth]   = useState(0);
  const [active, setActive] = useState<number | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);

  const measure = useCallback((el: HTMLDivElement | null) => {
    boxRef.current = el;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // A tapped tooltip stays until the next tap elsewhere
  const open = active !== null;
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setActive(null);
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);

  const geo = useMemo(() => {
    if (width === 0 || points.length === 0) return null;
    const plotW = Math.max(1, width - PAD.left - PAD.right);
    const plotH = height - PAD.top - PAD.bottom;
    const ys    = points.map((p) => p.y);
    const lo = Math.min(...ys), hi = Math.max(...ys);
    const ticks = niceTicks(lo, hi, 3);
    const y0 = ticks[0], y1 = ticks[ticks.length - 1];
    const span = domain[1] - domain[0];
    const x = (t: number) => PAD.left + (span > 0 ? (t - domain[0]) / span : 0.5) * plotW;
    const y = (v: number) => PAD.top + (1 - (v - y0) / (y1 - y0 || 1)) * plotH;
    const xy = points.map((p) => ({ x: x(p.t), y: y(p.y) }));
    return {
      xy,
      path: xy.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(''),
      yTicks: ticks.map((v) => ({ v, y: y(v) })),
      xTicks: dateTicks(domain, Math.max(2, Math.floor(plotW / 62))).map((d) => ({ ...d, x: x(d.t) })),
    };
  }, [points, domain, width, height]);

  // Filters can shrink the data under an open tooltip
  const current = active !== null && active < points.length ? active : null;

  function pick(clientX: number) {
    if (!geo || !boxRef.current) return;
    const px = clientX - boxRef.current.getBoundingClientRect().left;
    let best = 0;
    geo.xy.forEach((p, i) => { if (Math.abs(p.x - px) < Math.abs(geo.xy[best].x - px)) best = i; });
    setActive(best);
  }

  function handleKey(e: React.KeyboardEvent) {
    const last = points.length - 1;
    const from = current ?? last;
    const next =
      e.key === 'ArrowLeft'  ? Math.max(0, current === null ? last : from - 1) :
      e.key === 'ArrowRight' ? Math.min(last, from + 1) :
      e.key === 'Home' ? 0 :
      e.key === 'End'  ? last :
      e.key === 'Escape' ? null : undefined;
    if (next === undefined) return;
    e.preventDefault();
    setActive(next);
  }

  const at  = geo && current !== null ? geo.xy[current] : null;
  const tip = current !== null ? points[current] : null;

  return (
    <div
      ref={measure}
      role="group"
      aria-label={`${label}. Use the arrow keys to read each point.`}
      tabIndex={0}
      className="relative w-full rounded focus-visible:outline-2 focus-visible:outline-[var(--gold)]"
      style={{ height, touchAction: 'pan-y', cursor: 'crosshair', userSelect: 'none' }}
      onPointerDown={(e) => pick(e.clientX)}
      onPointerMove={(e) => pick(e.clientX)}
      onPointerLeave={(e) => { if (e.pointerType === 'mouse') setActive(null); }}
      onKeyDown={handleKey}
      onBlur={() => setActive(null)}
    >
      {geo && (
        <svg width={width} height={height} aria-hidden="true" className="block">
          {geo.yTicks.map(({ v, y }) => (
            <g key={v}>
              <line x1={PAD.left} x2={width - PAD.right} y1={y} y2={y} stroke="rgba(255,255,255,0.08)" />
              <text x={PAD.left - 8} y={y + 3.5} textAnchor="end" fontSize={11} fill="var(--text-secondary)" style={{ fontVariantNumeric: 'tabular-nums' }}>
                {v}
              </text>
            </g>
          ))}
          {geo.xTicks.map(({ t, x, label: text }) => (
            <text
              key={t}
              x={x}
              y={height - 5}
              textAnchor={x > width - 32 ? 'end' : 'middle'}
              fontSize={11}
              fill="var(--text-secondary)"
            >
              {text}
            </text>
          ))}
          {at && <line x1={at.x} x2={at.x} y1={PAD.top} y2={height - PAD.bottom} stroke="rgba(255,255,255,0.3)" />}
          <path d={geo.path} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          {geo.xy.map((p, i) => {
            const show = dots || i === geo.xy.length - 1 || i === current;
            if (!show) return null;
            const weak = points[i].weak;
            return (
              <circle
                key={points[i].t}
                cx={p.x}
                cy={p.y}
                r={i === current ? 5 : 4}
                fill={weak ? SURFACE : color}
                stroke={weak ? color : SURFACE}
                strokeWidth={2}
              />
            );
          })}
        </svg>
      )}

      {at && tip && (
        <div
          className="absolute rounded-lg px-2.5 py-1.5 text-xs pointer-events-none whitespace-nowrap"
          style={{
            // Beside the line, flipping sides so it never leaves the chart
            ...(at.x > width / 2 ? { right: width - at.x + 10 } : { left: at.x + 10 }),
            top: 0,
            backgroundColor: 'var(--bg-tertiary)',
            border: '1px solid rgba(212,168,67,0.3)',
            boxShadow: '0 6px 20px rgba(0,0,0,0.5)',
          }}
        >
          <div className="font-bold text-sm" style={{ color: 'var(--text-accent)' }}>{format(tip.y)}</div>
          <div style={{ color: 'var(--text-primary)' }}>{tip.title}</div>
          <div style={{ color: 'var(--text-primary)', opacity: 0.75 }}>{tip.detail}</div>
        </div>
      )}
      <span className="sr-only" aria-live="polite">
        {tip ? `${format(tip.y)}, ${tip.title}, ${tip.detail}` : ''}
      </span>
    </div>
  );
}
