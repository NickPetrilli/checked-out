import { Clock, Crown, Flag, LogOut } from 'lucide-react';
import type { Color, GameOutcome } from '../utils/gameOutcome';
import ResultSquare from './ResultSquare';

const TONE = { win: 'var(--brand-green)', loss: 'var(--move-blunder)', draw: '#8b8580' } as const;

/** Badge for a side's king once the game is over: a crown for the winner, how it ended for the loser. */
export function KingBadge({ outcome, color, size }: { outcome: GameOutcome; color: Color; size?: number }) {
  const dim  = size ?? '100%';
  const won  = outcome.winner === color;
  const tone = outcome.winner === null ? TONE.draw : won ? TONE.win : TONE.loss;
  const icon = { size: '62%', strokeWidth: 2.75 };
  const text = (t: string) => (
    <span style={{ fontSize: size ? size * 0.6 : '60cqw', fontWeight: 900, lineHeight: 1, fontFamily: 'system-ui, sans-serif' }}>{t}</span>
  );
  return (
    <span
      aria-hidden="true"
      className="inline-flex items-center justify-center rounded-full shrink-0"
      style={{
        width: dim, height: dim, backgroundColor: tone, color: '#fff',
        boxShadow: size ? undefined : '0 1px 4px rgba(0,0,0,0.55), 0 0 0 1.5px rgba(255,255,255,0.9)',
      }}
    >
      {outcome.flagged === color ? <Clock {...icon} />
        : outcome.winner === null ? text('½')
        : won ? <Crown {...icon} fill="#fff" />
        : outcome.ending === 'checkmate' ? text('#')
        : outcome.ending === 'abandoned' ? <LogOut {...icon} />
        : <Flag {...icon} fill="#fff" />}
    </span>
  );
}

/** One line with the result, shown throughout the review. */
export function ResultBar({ outcome, className = '' }: { outcome: GameOutcome; className?: string }) {
  const tone = outcome.user ? TONE[outcome.user] : TONE.draw;
  return (
    <div
      className={`shrink-0 flex items-center gap-2 px-3 py-2 min-h-10 ${className}`}
      style={{
        borderBottom: '1px solid rgba(255,255,255,0.06)',
        backgroundImage: `linear-gradient(color-mix(in srgb, ${tone} 16%, transparent), color-mix(in srgb, ${tone} 16%, transparent))`,
      }}
    >
      {outcome.user && <ResultSquare pr={outcome.user} />}
      <span className="flex-1 min-w-0" style={{ fontSize: 13, fontWeight: 700, lineHeight: 1.3, color: 'var(--text-accent)', overflowWrap: 'anywhere' }}>
        <span className="sr-only">Result: </span>{outcome.headline}
      </span>
      {outcome.score && (
        <span className="shrink-0 tabular-nums" style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>{outcome.score}</span>
      )}
    </div>
  );
}

/** Shown at the last move: how the game ended. */
export function GameEndCard({ outcome }: { outcome: GameOutcome }) {
  const tone = outcome.user ? TONE[outcome.user] : TONE.draw;
  // The side the ending happened to: the loser, or whoever ran out of time
  const side: Color = outcome.flagged ?? (outcome.winner === 'w' ? 'b' : 'w');
  return (
    <div
      role="status"
      className="shrink-0 flex items-center gap-2.5"
      style={{
        margin: '8px 12px 0', padding: '10px 12px', borderRadius: 8,
        backgroundColor: `color-mix(in srgb, ${tone} 14%, var(--bg-tertiary))`,
        border: `1px solid color-mix(in srgb, ${tone} 45%, transparent)`,
      }}
    >
      {outcome.ending !== 'aborted' && <KingBadge outcome={outcome} color={side} size={28} />}
      <div className="min-w-0">
        <p style={{ fontSize: 14, fontWeight: 700, lineHeight: 1.3, color: 'var(--text-accent)', overflowWrap: 'anywhere' }}>{outcome.endTitle}</p>
        {outcome.endDetail && (
          <p style={{ fontSize: 12, lineHeight: 1.45, color: 'var(--text-secondary)', overflowWrap: 'anywhere' }}>{outcome.endDetail}</p>
        )}
      </div>
    </div>
  );
}
