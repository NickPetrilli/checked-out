import { defaultPieces } from 'react-chessboard';
import { formatClock } from '../utils/timeControl';

interface PlayerBarProps {
  name: string;
  rating?: number;
  title?: string;
  avatarUrl?: string;
  /** Piece color this player has. */
  color: 'w' | 'b';
  isUser?: boolean;
  /** Opponent pieces this player has captured (from materialFromFen). */
  captured?: string[];
  /** Material lead (+N shown when > 0). */
  lead?: number;
  /** Remaining clock in seconds; omitted when unknown. */
  clock?: number | null;
  /** Highlights the clock (it's this player's move). */
  active?: boolean;
  /** Final result for this player, e.g. "1", and whether it was a win. */
  result?: { score: string; outcome: 'win' | 'loss' | 'draw' };
  /** Extra element shown after the name (e.g. a thinking spinner). */
  extra?: React.ReactNode;
}

/** Chess.com-style player strip: avatar, name, title, rating, captured pieces and clock. */
export default function PlayerBar({
  name, rating, title, avatarUrl, color, isUser, captured = [], lead = 0, clock, active, result, extra,
}: PlayerBarProps) {
  // Captured pieces are drawn in the opponent's color
  const capColor = color === 'w' ? 'b' : 'w';
  const groups: string[][] = [];
  for (const t of captured) {
    const last = groups[groups.length - 1];
    if (last && last[0] === t) last.push(t);
    else groups.push([t]);
  }

  return (
    <div className="flex items-center gap-2.5 py-1.5 phone:py-1 phone:px-2 w-full min-w-0">
      {avatarUrl ? (
        <img
          src={avatarUrl}
          alt=""
          className="w-9 h-9 rounded shrink-0 object-cover"
          style={{ border: '1px solid rgba(255,255,255,0.1)' }}
        />
      ) : (
        <div
          aria-hidden="true"
          className="w-9 h-9 rounded flex items-center justify-center text-sm font-bold shrink-0"
          style={{
            backgroundColor: color === 'w' ? 'rgba(240,217,181,0.16)' : 'rgba(30,28,25,0.85)',
            border: `1px solid ${color === 'w' ? 'rgba(240,217,181,0.25)' : 'rgba(255,255,255,0.08)'}`,
            color: 'var(--text-secondary)',
          }}
        >
          {name.charAt(0).toUpperCase()}
        </div>
      )}

      <div className="flex flex-col min-w-0 flex-1 gap-0.5">
        <div className="flex items-center gap-1.5 min-w-0">
          {title && (
            <span
              className="shrink-0 rounded-sm px-1 text-[10px] font-bold leading-[16px]"
              style={{ backgroundColor: '#7c2a2a', color: '#fff' }}
              title={title}
            >
              {title}
            </span>
          )}
          <span
            className="font-semibold text-sm truncate"
            style={{ color: isUser ? 'var(--text-accent)' : 'var(--text-primary)' }}
          >
            {name}
          </span>
          {rating !== undefined && rating > 0 && (
            <span className="text-xs tabular-nums shrink-0" style={{ color: 'var(--text-secondary)' }}>
              ({rating})
            </span>
          )}
          {extra}
        </div>

        {/* Captured pieces + material lead */}
        <div className="flex items-center h-4 min-w-0" aria-label={captured.length ? `Captured: ${captured.join(', ')}` : undefined}>
          {groups.map((g, gi) => (
            <span key={gi} className="flex items-center" style={{ marginRight: 4 }}>
              {g.map((t, k) => {
                const Piece = defaultPieces[`${capColor}${t.toUpperCase()}` as keyof typeof defaultPieces];
                return (
                  <span key={k} style={{ width: 16, height: 16, marginLeft: k ? -9 : 0, display: 'inline-block', opacity: 0.9 }}>
                    <Piece />
                  </span>
                );
              })}
            </span>
          ))}
          {lead > 0 && (
            <span className="text-xs font-semibold tabular-nums" style={{ color: 'var(--text-secondary)' }}>
              +{lead}
            </span>
          )}
        </div>
      </div>

      {result && (
        <span
          role="img"
          aria-label={result.outcome === 'win' ? 'Winner' : result.outcome === 'loss' ? 'Lost' : 'Draw'}
          title={result.outcome === 'win' ? 'Winner' : result.outcome === 'loss' ? 'Lost' : 'Draw'}
          className="shrink-0 rounded flex items-center justify-center tabular-nums font-bold"
          style={{
            width: 26, height: 26, fontSize: 15, color: '#fff',
            backgroundColor: result.outcome === 'win' ? 'var(--brand-green)' : result.outcome === 'loss' ? 'var(--move-blunder)' : '#8b8580',
          }}
        >
          {result.score}
        </span>
      )}

      {clock !== undefined && clock !== null && (
        <div
          className="shrink-0 rounded tabular-nums font-bold text-right"
          style={{
            minWidth: 86,
            padding: '5px 10px',
            fontSize: 18,
            fontFamily: '"Roboto Mono", monospace',
            backgroundColor: active ? (color === 'w' ? '#f4f1ec' : '#2b2622') : 'rgba(0,0,0,0.25)',
            color: active ? (color === 'w' ? '#1c1a18' : '#f4f1ec') : 'var(--text-secondary)',
            boxShadow: active ? '0 2px 8px rgba(0,0,0,0.4)' : 'none',
            opacity: active ? 1 : 0.75,
          }}
          aria-label={`${name} clock ${formatClock(clock)}`}
        >
          {formatClock(clock)}
        </div>
      )}
    </div>
  );
}
