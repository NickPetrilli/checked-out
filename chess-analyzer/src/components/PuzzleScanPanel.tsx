import { Pause, Search } from 'lucide-react';
import { useScanState } from '../hooks/useBrilliants';
import { pauseScan, startScan } from '../services/brilliantScanner';
import type { ParsedGame } from '../types/chess';

/** Starts or pauses the shared game scan (the same one the Brilliants page runs). */
export default function PuzzleScanPanel({ games, analyzedCount }: { games: ParsedGame[]; analyzedCount: number }) {
  const scan      = useScanState();
  const running   = scan.status === 'running';
  const remaining = Math.max(0, games.length - analyzedCount);

  // Count the game being analyzed too, so the bar moves on long scans
  const partial = running && scan.currentTotal > 0 ? scan.currentPos / scan.currentTotal : 0;
  const pct     = games.length > 0 ? Math.min(100, ((analyzedCount + partial) / games.length) * 100) : 0;
  const mins    = running && scan.avgGameMs ? Math.max(1, Math.round((scan.avgGameMs * (scan.total - scan.done)) / 60_000)) : null;

  return (
    <section aria-label="Scan games for puzzles" className="glass-card flex flex-col gap-3 p-4 text-left">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-accent)' }}>Scan your games</h2>
          <p className="tabular-nums" style={{ fontSize: 12, color: 'var(--text-secondary)' }} role="status">
            {analyzedCount} of {games.length} games scanned
            {running && ` · ${scan.done} of ${scan.total} in this scan`}
            {mins !== null && ` · about ${mins} min left`}
          </p>
        </div>
        {running ? (
          <button onClick={pauseScan} className="btn-secondary shrink-0" style={{ minHeight: 44 }}>
            <Pause className="w-4 h-4 mr-1.5" aria-hidden="true" /> Pause
          </button>
        ) : remaining > 0 && (
          <button onClick={() => void startScan(games)} className="btn-primary shrink-0" style={{ minHeight: 44 }}>
            <Search className="w-4 h-4 mr-1.5" aria-hidden="true" /> {analyzedCount > 0 ? 'Scan more' : 'Start scan'}
          </button>
        )}
      </div>

      <div className="h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-surface)' }}>
        <div className="h-full transition-all duration-300" style={{ width: `${pct}%`, backgroundColor: 'var(--brand-green)' }} />
      </div>

      {scan.status === 'error' && (
        <p role="alert" style={{ fontSize: 12, color: 'var(--move-miss)' }}>Scan stopped: {scan.error}</p>
      )}
      <p style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
        Each scan covers your newest 25 unscanned games, and is shared with the Brilliants page. Results are saved in this browser, so you can
        pause at any time and carry on later.
      </p>
    </section>
  );
}
