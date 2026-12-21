// Background scanner: runs loaded games through Stockfish (several at once,
// stepping aside while Game Review is working) and saves the analysis, from
// which the Brilliants page reads brilliant / great moves.
//
// The scanner is a module-level singleton, so it keeps running while the user
// moves between pages. Already-analyzed games are skipped, so stopping and
// starting again picks up where it left off — even after a page reload.

import type { ParsedGame } from '../types/chess';
import { POOL_SIZE, pooledEngine } from './stockfish';
import { scanPositions, saveAnalysis } from './gameAnalysis';
import { getCachedAnalysis, getManyCachedAnalyses } from './analysisCache';
import { parsePlies } from './moveClassifier';

export type ScanStatus = 'idle' | 'running' | 'paused' | 'done' | 'error';

export interface ScanState {
  status: ScanStatus;
  /** Games this scan will analyze. */
  total: number;
  /** Games finished so far. */
  done: number;
  /** Games newly analyzed in this run. */
  analyzedThisRun: number;
  /** Positions analyzed, and in total, across the games under way. */
  currentPos: number;
  currentTotal: number;
  depth: number;
  /** Time per newly analyzed game, with several running at once (for the ETA). */
  avgGameMs: number | null;
  error: string | null;
}

export const SCAN_DEPTHS = [
  { depth: 10, label: 'Fast',     hint: 'Depth 10, quickest, less precise' },
  { depth: 12, label: 'Standard', hint: 'Depth 12, a good balance' },
  { depth: 15, label: 'Deep',     hint: 'Depth 15, same as Game Review, slowest' },
] as const;

export const DEFAULT_SCAN_DEPTH = 12;

/** How many games one scan takes on, newest first. Scanning again continues with the next ones. */
export const SCAN_LIMITS = [
  { limit: 25,       label: '25' },
  { limit: 100,      label: '100' },
  { limit: Infinity, label: 'All' },
] as const;

export const DEFAULT_SCAN_LIMIT = 25;

let state: ScanState = {
  status: 'idle',
  total: 0,
  done: 0,
  analyzedThisRun: 0,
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

/** Analyzes the newest `limit` games that haven't been analyzed yet. */
export async function startScan(
  games: ParsedGame[],
  depth = DEFAULT_SCAN_DEPTH,
  limit: number = DEFAULT_SCAN_LIMIT,
): Promise<void> {
  const token = ++runToken;
  const cancelled = () => token !== runToken;

  set({
    status: 'running', total: Math.min(games.length, limit), done: 0, analyzedThisRun: 0,
    currentPos: 0, currentTotal: 0, depth, error: null,
  });

  const cached = await getManyCachedAnalyses(games.map((g) => g.id));
  if (cancelled()) return;

  const queue = games.filter((g) => !cached.has(g.id)).slice(0, limit);
  set({ total: queue.length });

  try {
    await pooledEngine(0).ready();
  } catch (err) {
    if (!cancelled()) set({ status: 'error', error: err instanceof Error ? err.message : 'Chess engine failed to load.' });
    return;
  }

  // One game per engine, newest first
  const started  = performance.now();
  const underway = new Map<string, { pos: number; total: number }>();
  let next     = 0;
  let analyzed = 0;

  const showPositions = () => {
    let currentPos = 0;
    let currentTotal = 0;
    for (const g of underway.values()) {
      currentPos   += g.pos;
      currentTotal += g.total;
    }
    set({ currentPos, currentTotal });
  };

  await Promise.all(Array.from({ length: POOL_SIZE }, async (_, lane) => {
    while (next < queue.length && !cancelled()) {
      const game = queue[next++];

      // Game Review may have saved it since the scan began
      if (await getCachedAnalysis(game.id)) {
        if (!cancelled()) set({ done: state.done + 1 });
        continue;
      }

      let parsed: ReturnType<typeof parsePlies>;
      try {
        parsed = parsePlies(game.pgn);
      } catch {
        if (!cancelled()) set({ done: state.done + 1 }); // unparseable PGN: count it and move on
        continue;
      }

      const progress = { pos: 0, total: parsed.fens.length };
      underway.set(game.id, progress);
      const evals = await scanPositions(pooledEngine(lane), parsed.fens, {
        depth,
        isCancelled: cancelled,
        onPosition: () => { progress.pos++; showPositions(); },
      });
      if (!evals || cancelled()) return;

      if (evals.every(Boolean)) await saveAnalysis(game, parsed.plies, evals, depth);
      if (cancelled()) return;

      underway.delete(game.id);
      analyzed++;
      set({
        done: state.done + 1,
        analyzedThisRun: analyzed,
        avgGameMs: (performance.now() - started) / analyzed,
      });
    }
  }));
  if (cancelled()) return;

  set({ status: 'done', currentPos: 0, currentTotal: 0 });
}

/** Stops after the current position; finished games stay saved. */
export function pauseScan(): void {
  if (state.status !== 'running') return;
  runToken++;
  set({ status: 'paused', currentPos: 0, currentTotal: 0 });
}
