import { useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Flame, Puzzle as PuzzleIcon, Trophy } from 'lucide-react';
import LoadingGames from '../components/LoadingGames';
import { useChessGamesContext } from '../context/ChessGamesContext';
import { usePuzzles } from '../hooks/usePuzzles';
import { useScanState } from '../hooks/useBrilliants';
import PuzzleSolver from '../components/PuzzleSolver';
import PuzzleScanPanel from '../components/PuzzleScanPanel';
import { PUZZLE_KINDS, type Puzzle, type PuzzleKind } from '../services/puzzles';
import { loadProgress, pickNext, recordResult, type PuzzleResult } from '../services/puzzleProgress';
import { TIME_CLASS_LABEL, timeClassOf } from '../utils/timeControl';
import type { ParsedGame, TimeClass } from '../types/chess';

const KIND_LABEL: Record<PuzzleKind, string> = { blunder: 'Blunders', mistake: 'Mistakes', miss: 'Misses' };
const TIME_CLASSES: TimeClass[] = ['bullet', 'blitz', 'rapid', 'daily'];

interface Filters {
  kind: PuzzleKind | 'all';
  timeClass: TimeClass | 'all';
}

const NO_FILTERS: Filters = { kind: 'all', timeClass: 'all' };

function matches(p: Puzzle, f: Filters): boolean {
  return (f.kind === 'all' || p.kind === f.kind)
      && (f.timeClass === 'all' || timeClassOf(p.game) === f.timeClass);
}

// ── Pieces ───────────────────────────────────────────────────────────────────

function Message({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-4 px-4 py-10 text-center">
      <span aria-hidden="true" style={{ color: 'var(--gold)' }}>{icon}</span>
      <h2 className="font-bold text-lg" style={{ color: 'var(--text-accent)' }}>{title}</h2>
      {children}
    </div>
  );
}

function Stat({ label, value, icon }: { label: string; value: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-0.5 min-w-0">
      <span className="flex items-center gap-1 tabular-nums" style={{ fontSize: 18, fontWeight: 800, color: 'var(--text-accent)' }}>
        {icon}{value}
      </span>
      <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{label}</span>
    </div>
  );
}

const textStyle = { fontSize: 14, color: 'var(--text-secondary)', maxWidth: 340 };

// ── Trainer ──────────────────────────────────────────────────────────────────

function Trainer({ games, username }: { games: ParsedGame[]; username: string }) {
  const { puzzles, analyzedCount, loading } = usePuzzles(games, username);
  const scanning = useScanState().status === 'running';

  const [progress,      setProgress]      = useState(() => loadProgress(username));
  const [filters,       setFilters]       = useState<Filters>(NO_FILTERS);
  const [current,       setCurrent]       = useState<Puzzle | null>(null);
  const [round,         setRound]         = useState(0);
  const [skipped,       setSkipped]       = useState<string[]>([]);
  const [includeSolved, setIncludeSolved] = useState(false);

  const shown = useMemo(() => puzzles.filter((p) => matches(p, filters)), [puzzles, filters]);

  // Hold on to the chosen puzzle: a running scan keeps adding others.
  if (!current) {
    const first = pickNext(shown, progress, { skipped, includeSolved });
    if (first) setCurrent(first);
  }

  const solved = shown.filter((p) => progress.records[p.id]?.status === 'solved').length;
  const failed = shown.filter((p) => progress.records[p.id]?.status === 'failed').length;

  const handleResult = (result: PuzzleResult) => {
    if (current) setProgress(recordResult(username, current.id, result));
  };

  const handleNext = (answered: boolean) => {
    if (!current) return;
    const rest = skipped.filter((id) => id !== current.id);
    const nextSkipped = answered ? rest : [...rest, current.id];
    setSkipped(nextSkipped);
    setCurrent(pickNext(shown, progress, { avoidId: current.id, skipped: nextSkipped, includeSolved }));
    setRound((r) => r + 1);
  };

  const changeFilters = (patch: Partial<Filters>) => {
    const next = { ...filters, ...patch };
    setFilters(next);
    setIncludeSolved(false);
    if (current && !matches(current, next)) setCurrent(null);
  };

  const timeClasses = TIME_CLASSES.filter((tc) => puzzles.some((p) => timeClassOf(p.game) === tc));

  // ── Board area ─────────────────────────────────────────────────────────────

  let main: ReactNode;
  if (current) {
    main = (
      <PuzzleSolver key={`${current.id}:${round}`} puzzle={current} onResult={handleResult} onNext={handleNext} />
    );
  } else if (loading) {
    main = <p role="status" className="py-16 text-center" style={{ ...textStyle, maxWidth: 'none' }}>Loading your puzzles…</p>;
  } else if (puzzles.length === 0) {
    main = analyzedCount === 0 ? (
      <Message icon={<PuzzleIcon size={52} />} title={scanning ? 'Looking for your mistakes…' : 'No games scanned yet'}>
        <p style={textStyle}>
          {scanning
            ? 'Your first puzzle appears here as soon as a scanned game has a mistake in it.'
            : 'Scan your games to find your blunders, mistakes and misses. Each one becomes a puzzle: find a better move than the one you played.'}
        </p>
      </Message>
    ) : (
      <Message icon={<Trophy size={52} />} title="No mistakes found">
        <p style={textStyle}>
          The {analyzedCount === 1 ? 'game' : `${analyzedCount} games`} scanned so far had no blunders, mistakes or misses.
          {analyzedCount < games.length && ' Scan more games to find puzzles.'}
        </p>
      </Message>
    );
  } else if (shown.length === 0) {
    main = (
      <Message icon={<PuzzleIcon size={52} />} title="No puzzles match these filters">
        <button className="btn-secondary" style={{ minHeight: 44 }} onClick={() => changeFilters(NO_FILTERS)}>Clear filters</button>
      </Message>
    );
  } else {
    main = (
      <Message icon={<Trophy size={52} />} title={shown.length === 1 ? 'Puzzle solved!' : `All ${shown.length} puzzles solved!`}>
        <p style={textStyle}>
          {analyzedCount < games.length ? 'Scan more games for new puzzles, or go through these again.' : 'Load more games on the Home page for new puzzles, or go through these again.'}
        </p>
        <button className="btn-primary" style={{ minHeight: 44 }} onClick={() => setIncludeSolved(true)}>Practice again</button>
      </Message>
    );
  }

  const selectClass = 'input-premium w-full px-3 text-base sm:text-sm cursor-pointer';

  return (
    <div className="w-full mx-auto grid gap-4 sm:gap-6 grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start max-w-[640px] lg:max-w-[1000px]">
      {/* On wide screens, keep the board and its buttons within the window height */}
      <main className="w-full mx-auto min-w-0 lg:max-w-[clamp(360px,calc(100vh_-_290px),640px)] order-2 lg:order-1">
        {main}
      </main>

      <div className="contents lg:flex lg:flex-col lg:gap-4 lg:order-2">
        <section aria-label="Your progress" className="glass-card order-1 mx-3 sm:mx-0 px-3 py-2 lg:p-4 flex flex-col gap-2">
          <h1 className="sr-only lg:not-sr-only" style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-accent)' }}>
            Puzzles from your games
          </h1>
          <div className="grid grid-cols-4 gap-1">
            <Stat label="Solved" value={<>{solved}<span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>/{shown.length}</span></>} />
            <Stat label="To retry" value={failed} />
            <Stat label="Streak" value={progress.streak} icon={<Flame size={15} aria-hidden="true" style={{ color: progress.streak > 0 ? 'var(--move-mistake)' : 'var(--text-secondary)' }} />} />
            <Stat label="Best streak" value={progress.bestStreak} />
          </div>
          <div
            role="progressbar" aria-label="Puzzles solved" aria-valuemin={0} aria-valuemax={shown.length} aria-valuenow={solved}
            className="h-1 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-surface)' }}
          >
            <div
              className="h-full transition-all duration-300"
              style={{ width: `${shown.length > 0 ? (solved / shown.length) * 100 : 0}%`, backgroundColor: 'var(--brand-green)' }}
            />
          </div>
        </section>

        {puzzles.length > 0 && (
          <section aria-label="Filters" className="order-3 mx-3 sm:mx-0 grid grid-cols-2 gap-2">
            <select
              aria-label="Mistake type" className={selectClass} style={{ height: 44 }}
              value={filters.kind}
              onChange={(e) => changeFilters({ kind: e.target.value as Filters['kind'] })}
            >
              <option value="all">All types</option>
              {PUZZLE_KINDS.map((k) => (
                <option key={k} value={k}>{KIND_LABEL[k]} ({puzzles.filter((p) => matches(p, { ...filters, kind: k })).length})</option>
              ))}
            </select>
            <select
              aria-label="Time control" className={selectClass} style={{ height: 44 }}
              value={filters.timeClass}
              onChange={(e) => changeFilters({ timeClass: e.target.value as Filters['timeClass'] })}
            >
              <option value="all">All times</option>
              {timeClasses.map((tc) => (
                <option key={tc} value={tc}>{TIME_CLASS_LABEL[tc]} ({puzzles.filter((p) => matches(p, { ...filters, timeClass: tc })).length})</option>
              ))}
            </select>
          </section>
        )}

        <div className="order-4 mx-3 sm:mx-0">
          <PuzzleScanPanel games={games} analyzedCount={analyzedCount} />
        </div>
      </div>
    </div>
  );
}

// ── Page ─────────────────────────────────────────────────────────────────────

export default function Puzzles() {
  const { games, loading, username } = useChessGamesContext();

  if (games.length === 0 && loading) return <LoadingGames />;

  return (
    <div
      className="wood-grain flex flex-col flex-1 px-0 sm:px-6 py-3 sm:py-6 min-h-[calc(100dvh-var(--nav-h))]"
      style={{ backgroundColor: 'var(--bg-primary)' }}
    >
      {games.length === 0 ? (
        <div className="m-auto">
          <Message icon={<PuzzleIcon size={52} />} title="No games loaded">
            <p style={textStyle}>
              Fetch your Chess.com games on the Home page, then come back to practice the positions you got wrong.
            </p>
            <Link to="/" className="btn-primary" style={{ minHeight: 44 }}>Go to Home</Link>
          </Message>
        </div>
      ) : (
        <Trainer key={username.toLowerCase()} games={games} username={username} />
      )}
    </div>
  );
}
