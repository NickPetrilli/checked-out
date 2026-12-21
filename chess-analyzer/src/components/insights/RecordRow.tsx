import { ChevronRight } from 'lucide-react';
import { MIN_SAMPLE, scoreOf, totalOf, type WinDrawLoss } from '../../utils/insights';
import RecordBar from './RecordBar';

interface RecordRowProps {
  label: React.ReactNode;
  record: WinDrawLoss;
  /** Makes the row a button. */
  onClick?: () => void;
  expanded?: boolean;
  /** What tapping does, for screen readers. */
  action?: string;
}

/** One line of a results table: label, games, win/draw/loss bar and score. */
export default function RecordRow({ label, record, onClick, expanded, action }: RecordRowProps) {
  const n     = totalOf(record);
  const score = scoreOf(record);
  const few   = n < MIN_SAMPLE;

  const body = (
    <>
      <span className="flex items-baseline gap-3 min-w-0">
        <span className="min-w-0 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{label}</span>
        <span className="ml-auto shrink-0 text-sm font-bold tabular-nums" style={{ color: 'var(--text-accent)' }}>
          {score === null ? '–' : `${score.toFixed(0)}%`}
        </span>
      </span>
      <RecordBar record={record} />
      <span className="flex justify-between gap-2 text-[11px] tabular-nums" style={{ color: 'var(--text-secondary)' }}>
        <span>{few && n > 0 ? 'only ' : ''}{n.toLocaleString()} game{n !== 1 ? 's' : ''}</span>
        {n > 0 && (
          <span>
            {record.wins.toLocaleString()} won · {record.draws.toLocaleString()} drawn · {record.losses.toLocaleString()} lost
          </span>
        )}
      </span>
    </>
  );

  const dim = { opacity: few ? 0.5 : 1 };
  if (!onClick) return <div className="flex flex-col gap-1.5 py-2" style={dim}>{body}</div>;

  return (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={expanded}
      title={action}
      className="game-row flex items-center gap-2 w-full rounded-lg py-2 px-2 text-left cursor-pointer"
    >
      <ChevronRight
        size={16}
        aria-hidden="true"
        className="shrink-0 transition-transform duration-150"
        style={{ color: 'var(--text-secondary)', transform: expanded ? 'rotate(90deg)' : undefined }}
      />
      <span className="flex flex-col gap-1.5 flex-1 min-w-0" style={dim}>{body}</span>
    </button>
  );
}
