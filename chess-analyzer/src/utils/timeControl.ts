import type { ParsedGame, TimeClass } from '../types/chess';

/** "180" → "3 min", "180+2" → "3 | 2", "1/86400" → "1 day" — matches Chess.com's labels. */
export function formatTimeControl(tc: string): string {
  if (!tc || tc === '-') return '';
  if (tc.includes('/')) {
    const secs = Number(tc.split('/')[1]);
    const days = Math.round(secs / 86400);
    return `${days} day${days !== 1 ? 's' : ''}`;
  }
  const [base, inc] = tc.split('+').map(Number);
  const min = base / 60;
  const baseLabel = min >= 1 ? `${Number.isInteger(min) ? min : min.toFixed(1)}` : `${base}s`;
  if (inc) return `${baseLabel} | ${inc}`;
  return min >= 1 ? `${baseLabel} min` : baseLabel;
}

/** Chess.com's split: bullet < 3 min, blitz < 10 min, rapid ≥ 10 min (base + 40 × increment). */
export function timeClassOf(game: Pick<ParsedGame, 'timeClass' | 'timeControl'>): TimeClass | null {
  if (game.timeClass) return game.timeClass;
  const tc = game.timeControl;
  if (!tc || tc === '-') return null;
  if (tc.includes('/')) return 'daily';
  const [base, inc = 0] = tc.split('+').map(Number);
  const est = base + 40 * inc;
  if (est < 180) return 'bullet';
  if (est < 600) return 'blitz';
  return 'rapid';
}

/** Seconds → "2:58" / "0:09.4" (tenths under 20s, like Chess.com) / "1:02:03". */
export function formatClock(secs: number): string {
  if (secs < 20) {
    const s = Math.max(0, secs);
    return `0:${s < 10 ? '0' : ''}${s.toFixed(1)}`;
  }
  const t = Math.floor(secs);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

export const TIME_CLASS_LABEL: Record<TimeClass, string> = {
  bullet: 'Bullet', blitz: 'Blitz', rapid: 'Rapid', daily: 'Daily',
};
