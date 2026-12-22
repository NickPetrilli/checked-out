import { useState } from 'react';
import { totalOf, type OpeningRow, type OpeningStats, type PlayerColor } from '../../utils/insights';
import { lessonForOpening, type LessonSource } from '../../lessons';
import LessonLink from '../lessons/LessonLink';
import RecordRow from './RecordRow';

const TOP_FAMILIES   = 8;
const TOP_VARIATIONS = 6;
const MAX_LESSONS    = 3;

/** Lessons for the variations played, most played first. */
function lessonsFor(row: OpeningRow): LessonSource[] {
  const found = row.variations.map((v) => lessonForOpening(`${row.family} ${v.variation ?? ''}`));
  return [...new Set(found)].filter((l) => l !== null).slice(0, MAX_LESSONS);
}

interface OpeningsCardProps {
  color: PlayerColor;
  stats: OpeningStats;
  /** `variation` undefined = every game of the family. */
  onOpenGames: (family: string, variation?: string | null) => void;
}

function MoreButton({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="game-row w-full rounded-lg text-xs font-semibold cursor-pointer"
      style={{ minHeight: 40, color: 'var(--gold)' }}
    >
      {children}
    </button>
  );
}

/** Openings played with one color, grouped by family; a family opens into its variations. */
export default function OpeningsCard({ color, stats, onOpenGames }: OpeningsCardProps) {
  const [showAll, setShowAll]   = useState(false);
  const [open, setOpen]         = useState<string | null>(null);
  const [allVars, setAllVars]   = useState<string | null>(null);

  const rows = showAll ? stats.rows : stats.rows.slice(0, TOP_FAMILIES);

  return (
    <div className="flex flex-col min-w-0">
      <h4 className="flex items-center gap-2 text-sm font-bold px-2 pb-1" style={{ color: 'var(--text-accent)' }}>
        <span
          aria-hidden="true"
          className="rounded-[2px]"
          style={{ width: 11, height: 11, backgroundColor: color === 'white' ? '#f4f1ec' : '#1c1a18', border: '1px solid rgba(255,255,255,0.35)' }}
        />
        As {color === 'white' ? 'White' : 'Black'}
      </h4>

      {rows.length === 0 && (
        <p className="text-sm px-2 py-4" style={{ color: 'var(--text-secondary)' }}>
          No {color === 'white' ? 'White' : 'Black'} games with a known opening.
        </p>
      )}

      {rows.map((row) => {
        const isOpen = open === row.family;
        const vars   = allVars === row.family ? row.variations : row.variations.slice(0, TOP_VARIATIONS);
        const n      = totalOf(row);
        return (
          <div key={row.family} style={{ borderTop: '1px solid rgba(255,255,255,0.05)' }}>
            <RecordRow
              label={row.family}
              record={row}
              expanded={isOpen}
              onClick={() => setOpen(isOpen ? null : row.family)}
            />
            {isOpen && (
              <div className="ml-4 pl-1 mb-2" style={{ borderLeft: '1px solid rgba(212,168,67,0.25)' }}>
                <MoreButton onClick={() => onOpenGames(row.family)}>
                  {n === 1 ? 'See the game' : `See all ${n.toLocaleString()} games`}
                </MoreButton>
                {lessonsFor(row).map((l) => <LessonLink key={l.id} lesson={l} />)}
                {(row.variations.length > 1 || row.variations[0].variation !== null) && vars.map((v) => (
                  <RecordRow
                    key={v.variation ?? ''}
                    label={v.variation ?? 'No named variation'}
                    record={v}
                    action="See the games"
                    onClick={() => onOpenGames(row.family, v.variation)}
                  />
                ))}
                {vars.length < row.variations.length && (
                  <MoreButton onClick={() => setAllVars(row.family)}>
                    Show all {row.variations.length} variations
                  </MoreButton>
                )}
              </div>
            )}
          </div>
        );
      })}

      {stats.rows.length > TOP_FAMILIES && (
        <MoreButton onClick={() => setShowAll(!showAll)}>
          {showAll ? 'Show fewer' : `Show all ${stats.rows.length} openings`}
        </MoreButton>
      )}
      {stats.unnamed > 0 && (
        <p className="text-xs px-2 pt-1" style={{ color: 'var(--text-secondary)' }}>
          {stats.unnamed} game{stats.unnamed !== 1 ? 's' : ''} without a named opening (including variants) not shown.
        </p>
      )}
    </div>
  );
}
