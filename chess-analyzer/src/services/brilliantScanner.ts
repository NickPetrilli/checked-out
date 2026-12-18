// Background scanner: runs every loaded game through Stockfish (on its own
// worker, so Game Review stays responsive) and saves the analysis, from which
// the Brilliants page reads brilliant / great moves.
//
// The scanner is a module-level singleton, so it keeps running while the user
// moves between pages. Already-analyzed games are skipped, so stopping and
// starting again picks up where it left off — even after a page reload.

import type { ParsedGame } from '../types/chess';
import { getScanEngine } from './stockfish';
import { analyzePositions, saveAnalysis } from './gameAnalysis';
import { getManyCachedAnalyses } from './analysisCache';
import { parsePlies } from './moveClassifier';

export type ScanStatus = 'idle' | 'running' | 'paused' | 'done' | 'error';

export interface ScanState {
  status: ScanStatus;
  /** Games in this scan (already-analyzed ones included). */
  total: number;
  /** Games analyzed (including those that were already cached). */
  done: number;
  /** Games newly analyzed in this run. */
  analyzedThisRun: number;
  /** Position progress inside the current game. */
  currentGameId: string | null;
  currentPos: number;
  currentTotal: number;
  depth: number;
  /** Average ms per newly analyzed game (for the ETA). */
  avgGameMs: number | null;
  error: string | null;
}

export const SCAN_DEPTHS = [
  { depth: 10, label: 'Fast',     hint: 'Depth 10, quickest, less precise' },
  { depth: 12, label: 'Standard', hint: 'Depth 12, a good balance' },
  { depth: 15, label: 'Deep',     hint: 'Depth 15, same as Game Review, slowest' },
] as const;

export const DEFAULT_SCAN_DEPTH = 12;

let state: ScanState = {
  status: 'idle',
  total: 0,
  done: 0,
  analyzedThisRun: 0,
  currentGameId: null,
  currentPos: 0,
  currentTotal: 0,
  depth: DEFAULT_SCAN_DEPTH,
  avgGameMs: null,
  error: null,
};

const listeners = new Set<() => void>();
let runToken = 0;

function set(patch: Partial<ScanState>) {
  state = { ...state, ...patch };
  for (const fn of listeners) fn();
}

export function getScanState(): ScanState {
  return state;
}

export function subscribeScan(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export async function startScan(games: ParsedGame[], depth = DEFAULT_SCAN_DEPTH): Promise<void> {
  const token = ++runToken;
  const cancelled = () => token !== runToken;

  set({
    status: 'running', total: games.length, done: 0, analyzedThisRun: 0,
    currentGameId: null, currentPos: 0, currentTotal: 0, depth, error: null,
  });

  const cached = await getManyCachedAnalyses(games.map((g) => g.id));
  if (cancelled()) return;

  const queue = games.filter((g) => !cached.has(g.id));
  set({ done: games.length - queue.length });

  const engine = getScanEngine();
  try {
    await engine.ready();
  } catch (err) {
    if (!cancelled()) set({ status: 'error', error: err instanceof Error ? err.message : 'Chess engine failed to load.' });
    return;
  }

  let totalMs = 0;
  let analyzed = 0;

  for (const game of queue) {
    if (cancelled()) return;

    let parsed: ReturnType<typeof parsePlies>;
    try {
      parsed = parsePlies(game.pgn);
    } catch {
      set({ done: state.done + 1 }); // unparseable PGN: count it and move on
      continue;
    }

    const started = performance.now();
    set({ currentGameId: game.id, currentPos: 0, currentTotal: parsed.fens.length });

    const evals = await analyzePositions(engine, parsed.fens, {
      depth,
      isCancelled: cancelled,
      onPosition: (i) => { if (!cancelled()) set({ currentPos: i + 1 }); },
    });
    if (!evals || cancelled()) return;

    if (evals.every(Boolean)) await saveAnalysis(game, parsed.plies, evals, depth);
    if (cancelled()) return;

    totalMs += performance.now() - started;
    analyzed++;
    set({
      done: state.done + 1,
      analyzedThisRun: analyzed,
      avgGameMs: totalMs / analyzed,
    });
  }

  set({ status: 'done', currentGameId: null, currentPos: 0, currentTotal: 0 });
}

/** Stops after the current position; finished games stay saved. */
export function pauseScan(): void {
  if (state.status !== 'running') return;
  runToken++;
  set({ status: 'paused', currentGameId: null, currentPos: 0, currentTotal: 0 });
}
