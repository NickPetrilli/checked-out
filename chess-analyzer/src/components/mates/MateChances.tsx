import { useMemo } from 'react';
import { ChevronRight } from 'lucide-react';
import { pvToSan } from '../../services/moveClassifier';
import { LONGEST_MATE, type Color, type MateChance } from '../../services/mates';
import { formatEvalLabel } from '../../utils/evalBar';
import { numberedMoves, type SideNames } from '../../utils/mateText';

export type MateSearchState =
  | { status: 'idle' }
  | { status: 'searching'; done: number; total: number }
  | { status: 'failed' }
  | { status: 'done'; chances: MateChance[] };

const MONO = '"Roboto Mono", monospace';

/** "M3" in the colors of the side giving mate. */
export function MateBadge({ mateIn, side }: { mateIn: number; side: Color }) {
  return (
    <span
      className="shrink-0 tabular-nums text-center"
      style={{
        fontFamily: MONO, fontSize: 12, fontWeight: 700, minWidth: 34, padding: '2px 5px', borderRadius: 4,
        backgroundColor: side === 'w' ? '#f4f1ec' : '#1c1a18',
        color: side === 'w' ? '#1c1a18' : '#f4f1ec',
      }}
    >
      M{mateIn}
    </span>
  );
}

function outcomeText(c: MateChance, names: SideNames): string {
  const who = names.subject(c.side);
  if (c.result === 'missed')   return `${who} played ${c.playedSan}, and no forced mate was found after that.`;
  if (c.result === 'slower')   return `${who} played ${c.playedSan}, which still mates but takes ${c.slowerMateIn} more moves.`;
  if (c.result === 'played')   return `${who} went on to give checkmate.`;
  return 'The game ended before it was played.';
}

function ChanceRow({ chance, names, onOpen }: { chance: MateChance; names: SideNames; onOpen: () => void }) {
  const line = useMemo(() => numberedMoves(chance.fen, pvToSan(chance.fen, chance.line, 7)), [chance]);
  const { allowedBy } = chance;
  return (
    <li>
      <button
        onClick={onOpen}
        className="w-full flex items-center gap-2.5 text-left rounded-lg transition-colors cursor-pointer hover:bg-white/[0.05]"
        style={{ padding: '10px 10px', backgroundColor: 'var(--bg-tertiary)', border: '1px solid rgba(255,255,255,0.06)' }}
      >
        <span className="flex-1 min-w-0 flex flex-col gap-1">
          <span className="flex items-center gap-2" style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-accent)' }}>
            <MateBadge mateIn={chance.mateIn} side={chance.side} />
            Mate in {chance.mateIn}, move {chance.moveNumber}
          </span>
          <span style={{ fontFamily: MONO, fontSize: 12, lineHeight: 1.5, color: 'var(--text-primary)', overflowWrap: 'anywhere' }}>
            {line}{chance.line.length > 7 && ' …'}
          </span>
          <span style={{ fontSize: 12, lineHeight: 1.45, color: 'var(--text-secondary)' }}>
            {outcomeText(chance, names)}
            {allowedBy && ` ${names.possessive(allowedOf(chance))} ${allowedBy.san} allowed it${
              allowedBy.better ? `; ${allowedBy.better.san} (${formatEvalLabel(allowedBy.better.score)}) was better.` : '.'}`}
          </span>
        </span>
        <ChevronRight className="w-4 h-4 shrink-0" style={{ color: 'var(--text-secondary)' }} aria-hidden="true" />
      </button>
    </li>
  );
}

const allowedOf = (c: MateChance): Color => (c.side === 'w' ? 'b' : 'w');
const isMissed  = (c: MateChance) => c.result === 'missed' || c.result === 'slower';

interface Props {
  search: MateSearchState;
  names: SideNames;
  onOpen: (chance: MateChance) => void;
}

/** Every forced mate in the game: the ones each side missed, then the ones that were played. */
export default function MateChances({ search, names, onOpen }: Props) {
  if (search.status === 'idle') return null;

  if (search.status === 'searching') {
    return (
      <div role="status" className="p-4" style={{ fontSize: 13, lineHeight: 1.5, color: 'var(--text-secondary)' }}>
        <p>Searching deeper for forced mates… {search.done}/{search.total} positions</p>
        <div className="h-1 mt-2 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-surface)' }}>
          <div
            className="h-full transition-all duration-200"
            style={{ width: `${search.total ? (search.done / search.total) * 100 : 0}%`, backgroundColor: 'var(--brand-green)' }}
          />
        </div>
      </div>
    );
  }

  if (search.status === 'failed') {
    return (
      <p role="alert" className="p-4" style={{ fontSize: 13, lineHeight: 1.5, color: 'var(--text-secondary)' }}>
        The search for forced mates stopped because the chess engine had a problem. Open the game again to retry.
      </p>
    );
  }

  const { chances } = search;
  const groups = [
    ...names.order.map((side) => ({
      title: `Mates ${names.object(side)} missed`,
      items: chances.filter((c) => c.side === side && isMissed(c)),
      always: true,
    })),
    { title: 'Other forced mates', items: chances.filter((c) => !isMissed(c)), always: false },
  ];

  if (chances.length === 0) {
    return (
      <p className="p-4" style={{ fontSize: 13, lineHeight: 1.5, color: 'var(--text-secondary)' }}>
        No forced mate in {LONGEST_MATE} moves or fewer was found for either side.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-4 p-3">
      {groups.filter((g) => g.always || g.items.length > 0).map((g) => (
        <section key={g.title}>
          <h3 className="mb-1.5" style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)', overflowWrap: 'anywhere' }}>
            {g.title}
          </h3>
          {g.items.length === 0 ? (
            <p style={{ fontSize: 12, color: 'var(--text-secondary)' }}>None.</p>
          ) : (
            <ul className="list-none m-0 p-0 flex flex-col gap-2">
              {g.items.map((c) => <ChanceRow key={c.ply} chance={c} names={names} onOpen={() => onOpen(c)} />)}
            </ul>
          )}
        </section>
      ))}
    </div>
  );
}

/** One-line note under the coach bubble, on the moves that missed or allowed a mate. */
export function MateNote({ text, onOpen }: { text: string; onOpen: () => void }) {
  return (
    <div
      className="shrink-0 flex items-center justify-between gap-2"
      style={{
        margin: '0 12px 8px', padding: '8px 12px', borderRadius: 8, backgroundColor: 'var(--bg-tertiary)',
        border: '1px solid color-mix(in srgb, var(--gold) 35%, transparent)',
      }}
    >
      <p className="min-w-0" style={{ fontSize: 13, fontWeight: 600, lineHeight: 1.4, color: 'var(--text-primary)' }}>{text}</p>
      <button className="btn-primary shrink-0" style={{ fontSize: 11, padding: '4px 10px' }} onClick={onOpen}>
        Explore
      </button>
    </div>
  );
}
