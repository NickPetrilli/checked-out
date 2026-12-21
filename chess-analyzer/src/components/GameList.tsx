import { useState, useMemo } from 'react';
import { Search, Plus, Minus, Equal } from 'lucide-react';
import type { ParsedGame, TimeClass } from '../types/chess';
import { useChessGamesContext } from '../context/ChessGamesContext';
import TimeClassIcon from './TimeClassIcon';
import { formatTimeControl, timeClassOf, TIME_CLASS_LABEL } from '../utils/timeControl';

const PAGE_SIZE = 50;

type ColorFilter    = 'all' | 'white' | 'black';
type ResultFilter   = 'all' | 'wins' | 'losses' | 'draws';
type GameTypeFilter = 'all' | 'online' | 'computer';
type TimeFilter     = 'all' | TimeClass;

interface GameListProps {
  games:        ParsedGame[];
  selectedGame: ParsedGame | null;
  onSelectGame: (game: ParsedGame) => void;
}

function resultLabel(result: ParsedGame['result']): string {
  if (result === 'white') return '1-0';
  if (result === 'black') return '0-1';
  return '½-½';
}

function playerResultFor(game: ParsedGame, username: string): 'win' | 'loss' | 'draw' {
  if (game.result === 'draw') return 'draw';
  const playingWhite = game.white.toLowerCase() === username.toLowerCase();
  return (game.result === 'white') === playingWhite ? 'win' : 'loss';
}

function formatDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

/** Chess.com archive result square: green +, red −, gray =. */
function ResultSquare({ pr }: { pr: 'win' | 'loss' | 'draw' }) {
  const bg = pr === 'win' ? 'var(--brand-green)' : pr === 'loss' ? 'var(--move-blunder)' : '#8b8580';
  const Icon = pr === 'win' ? Plus : pr === 'loss' ? Minus : Equal;
  return (
    <span
      className="inline-flex items-center justify-center rounded shrink-0"
      style={{ width: 18, height: 18, backgroundColor: bg, color: '#fff' }}
      title={pr === 'win' ? 'Won' : pr === 'loss' ? 'Lost' : 'Draw'}
    >
      <Icon size={13} strokeWidth={3.5} />
    </span>
  );
}

function PlayerLine({
  name, rating, color, score, winner, isUser,
}: {
  name: string; rating: number; color: 'w' | 'b'; score: string; winner: boolean; isUser: boolean;
}) {
  return (
    <div className="flex items-center gap-1.5 min-w-0">
      <span
        aria-hidden="true"
        className="shrink-0 rounded-[2px]"
        style={{
          width: 9, height: 9,
          backgroundColor: color === 'w' ? '#f4f1ec' : '#1c1a18',
          border: '1px solid rgba(255,255,255,0.25)',
        }}
      />
      <span
        className="truncate"
        style={{
          fontWeight: winner ? 700 : 500,
          color: isUser ? 'var(--text-accent)' : 'var(--text-primary)',
        }}
      >
        {name}
      </span>
      {rating > 0 && (
        <span className="text-xs shrink-0 tabular-nums" style={{ color: 'var(--text-secondary)' }}>({rating})</span>
      )}
      <span className="ml-auto pl-1 text-xs font-bold tabular-nums shrink-0" style={{ color: 'var(--text-secondary)' }}>
        {score}
      </span>
    </div>
  );
}

export default function GameList({ games, selectedGame, onSelectGame }: GameListProps) {
  const { username } = useChessGamesContext();
  const [colorFilter,    setColorFilter]    = useState<ColorFilter>('all');
  const [resultFilter,   setResultFilter]   = useState<ResultFilter>('all');
  const [gameTypeFilter, setGameTypeFilter] = useState<GameTypeFilter>('all');
  const [timeFilter,     setTimeFilter]     = useState<TimeFilter>('all');
  const [query,          setQuery]          = useState('');
  const [page, setPage] = useState(0);

  // Time classes actually present, so we only show useful filter chips
  const presentClasses = useMemo(() => {
    const set = new Set<TimeClass>();
    for (const g of games) {
      const tc = timeClassOf(g);
      if (tc) set.add(tc);
    }
    return (['bullet', 'blitz', 'rapid', 'daily'] as const).filter((t) => set.has(t));
  }, [games]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const u = username.toLowerCase();
    return games.filter((game) => {
      const playingWhite = game.white.toLowerCase() === u;
      if (colorFilter !== 'all') {
        if (colorFilter === 'white' && !playingWhite) return false;
        if (colorFilter === 'black' && playingWhite)  return false;
      }
      if (resultFilter !== 'all') {
        const pr = playerResultFor(game, username);
        if (resultFilter === 'wins'   && pr !== 'win')   return false;
        if (resultFilter === 'losses' && pr !== 'loss')  return false;
        if (resultFilter === 'draws'  && pr !== 'draw')  return false;
      }
      if (gameTypeFilter !== 'all' && game.gameType !== gameTypeFilter) return false;
      if (timeFilter !== 'all' && timeClassOf(game) !== timeFilter) return false;
      if (q) {
        const opponent = (playingWhite ? game.black : game.white).toLowerCase();
        const opening  = (game.openingName ?? '').toLowerCase();
        if (!opponent.includes(q) && !opening.includes(q)) return false;
      }
      return true;
    });
  }, [games, colorFilter, resultFilter, gameTypeFilter, timeFilter, query, username]);

  const totalPages = Math.ceil(filtered.length / PAGE_SIZE);
  const safePage   = Math.min(page, Math.max(0, totalPages - 1));
  const paginated  = filtered.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

  function handleFilterChange() { setPage(0); }

  if (games.length === 0) {
    return (
      <p className="text-center py-8 text-sm" style={{ color: 'var(--text-secondary)' }}>
        No games loaded.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-2 min-h-0 flex-1">
      {/* Search */}
      <label className="relative block shrink-0">
        <span className="sr-only">Search opponent or opening</span>
        <Search
          className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 pointer-events-none"
          style={{ color: 'var(--text-secondary)' }}
        />
        <input
          type="search"
          value={query}
          onChange={(e) => { setQuery(e.target.value); handleFilterChange(); }}
          placeholder="Search opponent or opening"
          className="w-full text-xs rounded pl-7 pr-2 py-1.5 phone:min-h-10 focus:outline-none focus:ring-1 focus:ring-[var(--brand-green)]"
          style={{
            backgroundColor: 'var(--bg-tertiary)',
            border: '1px solid rgba(255,255,255,0.08)',
            color: 'var(--text-primary)',
          }}
        />
      </label>

      {/* Time-class chips */}
      {presentClasses.length > 1 && (
        <div role="radiogroup" aria-label="Time control" className="flex gap-1 shrink-0">
          {(['all', ...presentClasses] as const).map((t) => {
            const active = timeFilter === t;
            return (
              <button
                key={t}
                role="radio"
                aria-checked={active}
                onClick={() => { setTimeFilter(t); handleFilterChange(); }}
                title={t === 'all' ? 'All time controls' : TIME_CLASS_LABEL[t]}
                className="flex items-center justify-center gap-1 rounded px-2 py-1 phone:min-h-10 text-xs font-semibold transition-colors flex-1"
                style={{
                  backgroundColor: active ? 'rgba(82,176,68,0.16)' : 'var(--bg-tertiary)',
                  border: `1px solid ${active ? 'rgba(82,176,68,0.35)' : 'rgba(255,255,255,0.06)'}`,
                  color: active ? 'var(--text-accent)' : 'var(--text-secondary)',
                }}
              >
                {t === 'all' ? 'All' : <TimeClassIcon tc={t} size={14} title={false} />}
                <span className="sr-only">{t === 'all' ? '' : TIME_CLASS_LABEL[t]}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Filter selects */}
      <div className="flex gap-1.5 flex-wrap shrink-0">
        <FilterSelect
          label="Color"
          value={colorFilter}
          options={[
            { value: 'all',   label: 'All colors' },
            { value: 'white', label: 'White' },
            { value: 'black', label: 'Black' },
          ]}
          onChange={(v) => { setColorFilter(v as ColorFilter); handleFilterChange(); }}
        />
        <FilterSelect
          label="Result"
          value={resultFilter}
          options={[
            { value: 'all',    label: 'All results' },
            { value: 'wins',   label: 'Wins' },
            { value: 'losses', label: 'Losses' },
            { value: 'draws',  label: 'Draws' },
          ]}
          onChange={(v) => { setResultFilter(v as ResultFilter); handleFilterChange(); }}
        />
        <FilterSelect
          label="Opponent type"
          value={gameTypeFilter}
          options={[
            { value: 'all',      label: 'All opponents' },
            { value: 'online',   label: 'Online' },
            { value: 'computer', label: 'vs Computer' },
          ]}
          onChange={(v) => { setGameTypeFilter(v as GameTypeFilter); handleFilterChange(); }}
        />
        <span className="ml-auto text-xs self-center tabular-nums phone:w-full" style={{ color: 'var(--text-secondary)' }}>
          {filtered.length.toLocaleString()} game{filtered.length !== 1 ? 's' : ''}
        </span>
      </div>

      {/* List */}
      {filtered.length === 0 ? (
        <p className="text-center py-8 text-sm" style={{ color: 'var(--text-secondary)' }}>
          No games match the current filters.
        </p>
      ) : (
        <ul
          className="overflow-y-auto overscroll-contain flex-1 min-h-0 rounded-lg"
          style={{ border: '1px solid rgba(255,255,255,0.07)' }}
          role="listbox"
          aria-label="Games"
        >
          {paginated.map((game, idx) => {
            const isSelected = selectedGame?.id === game.id;
            const pr  = playerResultFor(game, username);
            const tc  = timeClassOf(game);
            const u   = username.toLowerCase();
            const acc = game.chesscomAccuracy;
            const wScore = game.result === 'white' ? '1' : game.result === 'black' ? '0' : '½';
            const bScore = game.result === 'black' ? '1' : game.result === 'white' ? '0' : '½';
            return (
              <li
                key={game.id}
                role="option"
                aria-selected={isSelected}
                tabIndex={0}
                onClick={() => onSelectGame(game)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectGame(game);
                  }
                }}
                aria-label={`${game.white} vs ${game.black}, ${resultLabel(game.result)}, ${game.date}`}
                className="game-row flex gap-2.5 px-2.5 py-2 cursor-pointer text-sm focus:outline-none"
                data-selected={isSelected || undefined}
                style={{
                  borderLeft: `2px solid ${isSelected ? 'var(--brand-green)' : 'transparent'}`,
                  borderTop: idx > 0 ? '1px solid rgba(255,255,255,0.05)' : undefined,
                }}
              >
                {/* Time class */}
                <div className="flex flex-col items-center gap-1 pt-0.5 shrink-0" style={{ width: 18 }}>
                  {tc && <TimeClassIcon tc={tc} size={16} />}
                </div>

                <div className="flex flex-col gap-0.5 min-w-0 flex-1">
                  <PlayerLine
                    name={game.white} rating={game.whiteRating} color="w" score={wScore}
                    winner={game.result === 'white'} isUser={game.white.toLowerCase() === u}
                  />
                  <PlayerLine
                    name={game.black} rating={game.blackRating} color="b" score={bScore}
                    winner={game.result === 'black'} isUser={game.black.toLowerCase() === u}
                  />
                  <div className="flex items-center gap-1.5 text-[11px] mt-0.5 min-w-0" style={{ color: 'var(--text-secondary)' }}>
                    <span className="shrink-0">{formatTimeControl(game.timeControl)}</span>
                    {game.moveCount ? <><span>·</span><span className="shrink-0">{game.moveCount} moves</span></> : null}
                    <span>·</span>
                    <span className="truncate">{formatDate(game.date)}</span>
                  </div>
                  {acc && (
                    <div className="flex items-center gap-1 text-[11px] tabular-nums" style={{ color: 'var(--text-secondary)' }} title="Chess.com Game Review accuracy">
                      <span>Accuracy</span>
                      <span style={{ color: game.white.toLowerCase() === u ? 'var(--text-accent)' : undefined, fontWeight: 600 }}>
                        {acc.white.toFixed(1)}
                      </span>
                      <span>/</span>
                      <span style={{ color: game.black.toLowerCase() === u ? 'var(--text-accent)' : undefined, fontWeight: 600 }}>
                        {acc.black.toFixed(1)}
                      </span>
                    </div>
                  )}
                </div>

                {username && (
                  <div className="flex flex-col items-center justify-center shrink-0">
                    <ResultSquare pr={pr} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between gap-2 pt-1 shrink-0">
          <button
            onClick={() => setPage(safePage - 1)}
            disabled={safePage === 0}
            className="btn-secondary disabled:opacity-30"
            style={{ fontSize: 11, padding: '4px 10px' }}
          >
            ← Prev
          </button>
          <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            Page {safePage + 1} of {totalPages}
          </span>
          <button
            onClick={() => setPage(safePage + 1)}
            disabled={safePage >= totalPages - 1}
            className="btn-secondary disabled:opacity-30"
            style={{ fontSize: 11, padding: '4px 10px' }}
          >
            Next →
          </button>
        </div>
      )}
    </div>
  );
}

interface FilterSelectProps {
  label:   string;
  value:   string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
}

function FilterSelect({ label, value, options, onChange }: FilterSelectProps) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="text-xs rounded px-1.5 py-1 phone:min-h-10 phone:flex-1 phone:min-w-0 focus:outline-none"
      style={{
        backgroundColor: 'var(--bg-tertiary)',
        border: '1px solid rgba(255,255,255,0.08)',
        color: 'var(--text-secondary)',
      }}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>{o.label}</option>
      ))}
    </select>
  );
}
