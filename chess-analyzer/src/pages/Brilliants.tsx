import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Pause, Play, RotateCw } from 'lucide-react';
import LoadingGames from '../components/LoadingGames';
import { useChessGamesContext } from '../context/ChessGamesContext';
import ClassificationIcon from '../components/ClassificationIcon';
import MiniBoard from '../components/MiniBoard';
import { useHighlightIndex, useScanState, type HighlightEntry } from '../hooks/useBrilliants';
import {
  startScan, pauseScan, SCAN_DEPTHS, DEFAULT_SCAN_DEPTH, SCAN_LIMITS, DEFAULT_SCAN_LIMIT,
} from '../services/brilliantScanner';
import { loadSavedTheme } from '../utils/boardThemes';
import { loadSavedPieceSet } from '../utils/pieceSets';
import type { ParsedGame } from '../types/chess';
import { formatTimeControl } from '../utils/timeControl';

type Tab = 'brilliant' | 'great';

function formatDuration(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

function userResult(game: ParsedGame, color: 'w' | 'b' | null): 'win' | 'loss' | 'draw' {
  if (game.result === 'draw' || !color) return 'draw';
  return (game.result === 'white') === (color === 'w') ? 'win' : 'loss';
}

const RESULT_STYLE = {
  win:  { label: 'Won',  color: 'var(--brand-green)' },
  loss: { label: 'Lost', color: 'var(--move-blunder)' },
  draw: { label: 'Draw', color: 'var(--text-secondary)' },
};

// ── Move card ────────────────────────────────────────────────────────────────

interface MoveCardProps {
  entry: HighlightEntry;
  onOpen: () => void;
  theme: ReturnType<typeof loadSavedTheme>;
  pieceSet: ReturnType<typeof loadSavedPieceSet>;
}

function MoveCard({ entry, onOpen, theme, pieceSet }: MoveCardProps) {
  const { game, highlight: h, userColor } = entry;
  const opponent = userColor === 'b' ? game.white : game.black;
  const oppRating = userColor === 'b' ? game.whiteRating : game.blackRating;
  const result   = RESULT_STYLE[userResult(game, userColor)];
  const notation = `${h.moveNumber}${h.color === 'w' ? '.' : '...'} ${h.san}`;

  return (
    <button
      onClick={onOpen}
      className="glass-card group flex flex-col gap-3 p-3 phone:p-2 phone:gap-2 min-w-0 text-left cursor-pointer transition-transform duration-150 hover:-translate-y-0.5"
      aria-label={`Open ${notation} against ${opponent} in Game Review`}
    >
      <div className="px-1 pt-1">
        <MiniBoard
          fen={h.fenAfter}
          orientation={userColor === 'b' ? 'black' : 'white'}
          lastMove={[h.from, h.to]}
          badge={{ square: h.to, classification: h.classification }}
          light={theme.light}
          dark={theme.dark}
          pieces={pieceSet.pieces}
        />
      </div>

      <div className="flex items-center gap-2 px-1">
        <ClassificationIcon c={h.classification} size={20} />
        <span
          style={{
            fontFamily: '"Roboto Mono", monospace', fontWeight: 800, fontSize: 16,
            color: h.classification === 'brilliant' ? 'var(--move-brilliant)' : 'var(--move-great)',
          }}
        >
          {notation}
        </span>
      </div>

      <div className="flex flex-col gap-0.5 px-1 pb-1" style={{ fontSize: 12 }}>
        <div className="flex items-center justify-between gap-2">
          <span className="truncate" style={{ color: 'var(--text-primary)' }}>
            vs <span style={{ fontWeight: 600 }}>{opponent}</span>
            {oppRating > 0 && <span style={{ color: 'var(--text-secondary)' }}> ({oppRating})</span>}
          </span>
          <span style={{ color: result.color, fontWeight: 700, flexShrink: 0 }}>{result.label}</span>
        </div>
        <div className="flex items-center justify-between gap-2" style={{ color: 'var(--text-secondary)' }}>
          <span>{game.date}</span>
          <span>{formatTimeControl(game.timeControl)}</span>
        </div>
      </div>
    </button>
  );
}

// ── Scan panel ───────────────────────────────────────────────────────────────

function ScanPanel({ games, analyzedCount }: { games: ParsedGame[]; analyzedCount: number }) {
  const scan = useScanState();
  const [limit, setLimit] = useState<number>(DEFAULT_SCAN_LIMIT);
  const [depth, setDepth] = useState<number>(scan.status === 'running' ? scan.depth : DEFAULT_SCAN_DEPTH);

  const running   = scan.status === 'running';
  const remaining = Math.max(0, scan.total - scan.done);
  const unscanned = games.length - analyzedCount;
  const pct       = scan.total > 0 ? (scan.done / scan.total) * 100 : 0;
  const eta       = running && scan.avgGameMs && remaining > 0 ? formatDuration(scan.avgGameMs * remaining) : null;

  return (
    <section
      aria-label="Brilliant move scan"
      className="glass-card w-full flex flex-col gap-3 p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <h3 style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-accent)' }}>Scan your games</h3>
          <p style={{ fontSize: 12, color: 'var(--text-secondary)', maxWidth: 460 }}>
            Every move gets the same check Game Review uses. Analyzed games are saved in this browser,
            so you can pause and pick up later, and opening one in Game Review is instant.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 phone:w-full">
          <label className="flex items-center gap-1.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
            Games
            <select
              value={String(limit)}
              onChange={(e) => setLimit(Number(e.target.value))}
              disabled={running}
              className="input-premium px-2 py-1.5 text-xs phone:min-h-[40px] cursor-pointer disabled:cursor-not-allowed"
            >
              {SCAN_LIMITS.map((l) => (
                <option key={l.label} value={String(l.limit)}>
                  {l.limit === Infinity ? 'All' : `Newest ${l.label}`}
                </option>
              ))}
            </select>
          </label>

          <div role="radiogroup" aria-label="Analysis depth" className="flex rounded-lg overflow-hidden phone:flex-1" style={{ border: '1px solid rgba(255,255,255,0.08)' }}>
            {SCAN_DEPTHS.map((d) => (
              <button
                key={d.depth}
                role="radio"
                aria-checked={depth === d.depth}
                title={d.hint}
                disabled={running}
                onClick={() => setDepth(d.depth)}
                className="px-2.5 py-1.5 phone:flex-1 phone:min-h-10 text-xs font-semibold transition-colors disabled:cursor-not-allowed"
                style={{
                  backgroundColor: depth === d.depth ? 'rgba(82,176,68,0.18)' : 'transparent',
                  color: depth === d.depth ? 'var(--brand-green)' : 'var(--text-secondary)',
                  opacity: running && depth !== d.depth ? 0.4 : 1,
                }}
              >
                {d.label}
              </button>
            ))}
          </div>

          {running ? (
            <button onClick={pauseScan} className="btn-secondary text-sm flex items-center gap-1.5">
              <Pause className="w-3.5 h-3.5" /> Pause
            </button>
          ) : (
            <button
              onClick={() => void startScan(games, depth, limit)}
              className="btn-primary text-sm flex items-center gap-1.5"
              disabled={unscanned === 0}
            >
              {scan.status === 'paused' ? <RotateCw className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              {scan.status === 'paused' ? 'Resume scan' : analyzedCount > 0 ? 'Scan more' : 'Start scan'}
            </button>
          )}
        </div>
      </div>

      {scan.status !== 'idle' && (
        <div role="status" aria-live="polite" className="flex flex-col gap-1.5">
          <div className="flex justify-between text-xs" style={{ color: 'var(--text-secondary)' }}>
            <span>
              {scan.status === 'done'   && (unscanned > 0 ? `Scan finished · ${unscanned} older ${unscanned === 1 ? 'game' : 'games'} not scanned yet` : `All ${games.length} games analyzed`)}
              {scan.status === 'paused' && `Paused · ${scan.done} of ${scan.total} games analyzed`}
              {scan.status === 'error'  && `Scan stopped: ${scan.error}`}
              {running                  && `${scan.done} of ${scan.total} games analyzed`}
            </span>
            <span className="tabular-nums">{eta ? `~${eta} left` : `${Math.round(pct)}%`}</span>
          </div>
          <div className="h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-surface)' }}>
            <div
              className="h-full transition-all duration-300"
              style={{
                width: `${pct}%`,
                background: 'linear-gradient(90deg, var(--move-brilliant), var(--brand-green))',
              }}
            />
          </div>
        </div>
      )}
    </section>
  );
}

// ── Page ─────────────────────────────────────────────────────────────────────

export default function Brilliants() {
  const { games, loading: loadingGames, username } = useChessGamesContext();
  const navigate = useNavigate();
  const { entries, analyzedCount, loading } = useHighlightIndex(games, username);
  const [tab, setTab] = useState<Tab>('brilliant');
  const [theme]    = useState(loadSavedTheme);
  const [pieceSet] = useState(loadSavedPieceSet);

  const mine      = useMemo(() => entries.filter((e) => e.userColor && e.highlight.color === e.userColor), [entries]);
  const brilliant = useMemo(() => mine.filter((e) => e.highlight.classification === 'brilliant'), [mine]);
  const great     = useMemo(() => mine.filter((e) => e.highlight.classification === 'great'), [mine]);
  const gamesWithBrilliant = useMemo(() => new Set(brilliant.map((e) => e.game.id)).size, [brilliant]);
  const shown = tab === 'brilliant' ? brilliant : great;

  const open = (e: HighlightEntry) =>
    navigate(`/analyzer?game=${encodeURIComponent(e.game.id)}&ply=${e.highlight.ply}`);

  if (games.length === 0 && loadingGames) return <LoadingGames />;

  if (games.length === 0) {
    return (
      <div
        className="wood-grain flex flex-col items-center justify-center gap-5 px-6 py-16 min-h-[calc(100dvh-var(--nav-h))] text-center"
        style={{ backgroundColor: 'var(--bg-primary)' }}
      >
        <ClassificationIcon c="brilliant" size={64} />
        <div className="flex flex-col gap-1.5">
          <p className="font-bold text-lg" style={{ color: 'var(--text-accent)' }}>No games loaded</p>
          <p className="text-sm max-w-xs" style={{ color: 'var(--text-secondary)' }}>
            Fetch your Chess.com games on the Home page, then come back to find your brilliant moves.
          </p>
        </div>
        <Link to="/" className="btn-primary text-sm">Go to Home</Link>
      </div>
    );
  }

  return (
    <div
      className="wood-grain flex flex-col items-center gap-6 px-6 py-10 phone:px-4 phone:pt-5 phone:pb-[calc(24px+env(safe-area-inset-bottom))] min-h-[calc(100dvh-var(--nav-h))]"
      style={{ backgroundColor: 'var(--bg-primary)' }}
    >
      <div className="w-full max-w-5xl flex flex-col gap-6 phone:gap-4">
        {/* Hero */}
        <section className="glass-card flex flex-wrap items-center gap-6 p-6 phone:gap-4 phone:p-4">
          <div className="brilliant-glow">
            <ClassificationIcon c="brilliant" size={76} />
          </div>
          <div className="flex flex-col gap-1 flex-1 min-w-[200px] phone:min-w-[180px]">
            <span style={{ fontSize: 12, fontWeight: 600, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--text-secondary)' }}>
              Brilliant moves
            </span>
            <span
              className="tabular-nums"
              style={{ fontSize: 56, fontWeight: 900, lineHeight: 1, color: 'var(--move-brilliant)', letterSpacing: '-0.03em' }}
              aria-live="polite"
            >
              {loading ? '…' : brilliant.length}
            </span>
            <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
              {loading ? 'Loading saved analysis…' : (
                <>
                  {username && <>by <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{username}</span> · </>}
                  across {gamesWithBrilliant} game{gamesWithBrilliant !== 1 ? 's' : ''} ·{' '}
                  {analyzedCount} of {games.length} loaded games analyzed
                </>
              )}
            </span>
          </div>
          <div className="flex gap-3 phone:w-full">
            <div className="flex flex-col items-center gap-1 rounded-xl px-4 py-3 phone:flex-row phone:justify-center phone:gap-2 phone:py-2 phone:w-full" style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)' }}>
              <ClassificationIcon c="great" size={22} />
              <span className="tabular-nums" style={{ fontSize: 22, fontWeight: 800, color: 'var(--move-great)' }}>{great.length}</span>
              <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Great</span>
            </div>
          </div>
        </section>

        <ScanPanel games={games} analyzedCount={analyzedCount} />

        {/* Tabs */}
        <div role="tablist" aria-label="Move type" className="flex gap-1">
          {([
            ['brilliant', `Brilliant (${brilliant.length})`],
            ['great',     `Great (${great.length})`],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              role="tab"
              aria-selected={tab === key}
              onClick={() => setTab(key)}
              className="flex items-center gap-2 px-3 py-1.5 phone:min-h-10 rounded-lg text-sm font-semibold transition-colors"
              style={{
                backgroundColor: tab === key ? 'rgba(255,255,255,0.06)' : 'transparent',
                color: tab === key ? 'var(--text-accent)' : 'var(--text-secondary)',
              }}
            >
              <ClassificationIcon c={key} size={16} title={false} />
              {label}
            </button>
          ))}
        </div>

        {/* Grid */}
        {shown.length > 0 ? (
          <div className="grid gap-4 grid-cols-[repeat(auto-fill,minmax(210px,1fr))] phone:gap-3 phone:grid-cols-[repeat(auto-fill,minmax(150px,1fr))]">
            {shown.map((e) => (
              <MoveCard
                key={`${e.game.id}-${e.highlight.ply}`}
                entry={e}
                onOpen={() => open(e)}
                theme={theme}
                pieceSet={pieceSet}
              />
            ))}
          </div>
        ) : (
          !loading && (
            <p className="text-sm text-center py-10" style={{ color: 'var(--text-secondary)' }}>
              {analyzedCount === 0
                ? 'No games analyzed yet. Start a scan to find your brilliant moves.'
                : `No ${tab} moves in the ${analyzedCount} analyzed game${analyzedCount !== 1 ? 's' : ''} yet.`}
            </p>
          )
        )}

        <p className="text-xs text-center" style={{ color: 'var(--text-secondary)', opacity: 0.5 }}>
          Chess.com doesn't share its Game Review labels through its API, so these come from Stockfish
          using Chess.com's published rules. Counts will be close to theirs, not identical.
        </p>
      </div>
    </div>
  );
}
