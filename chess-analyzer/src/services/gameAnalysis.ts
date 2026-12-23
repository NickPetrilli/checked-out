// Runs Stockfish over every position of a game and persists the result.

import { POOL_SIZE, pooledEngine, type Engine } from './stockfish';
import type { ParsedGame } from '../types/chess';
import {
  classifyGame, parsePlies, terminalEval,
  type PositionEval, type Ply,
} from './moveClassifier';
import { scanForMates, type MateScan, type Search } from './mates';
import {
  CLASSIFIER_VERSION, EVAL_FORMAT_VERSION,
  putCachedAnalysis, notifyAnalysisSaved,
  type CachedAnalysis, type MoveHighlight,
} from './analysisCache';

/** Depth used by Game Review. */
export const REVIEW_DEPTH = 15;
/** Lines per position: the 2nd line is what lets us detect "Great" (only-move) moves. */
const MULTI_PV = 2;

type Evals = (PositionEval | null)[];

async function evaluateFen(engine: Engine, fen: string, depth: number): Promise<PositionEval | null> {
  const terminal = terminalEval(fen); // game over: scored without the engine
  if (terminal) return terminal;
  try {
    const res = await engine.evaluateMultiPV(fen, depth, MULTI_PV);
    const lines = res.lines
      .filter((l) => l.bestMove)
      .map((l) => ({ score: l.score, uci: l.bestMove, pv: l.pv.slice(0, 10) }));
    return { score: lines[0]?.score ?? 0, lines, depth: res.depth };
  } catch (err) {
    console.error(`Eval failed for "${fen}":`, err);
    return null;
  }
}

// Reviews in progress. The background scan waits while there are any.
let reviews = 0;
let onReviewsDone: (() => void)[] = [];
const reviewsDone = () => new Promise<void>((resolve) => { onReviewsDone.push(resolve); });

/** Runs `work` on the pooled engines with the background scan held back. */
export async function withScanPaused<T>(work: () => Promise<T>): Promise<T> {
  reviews++;
  try {
    return await work();
  } finally {
    if (--reviews === 0) {
      for (const resolve of onReviewsDone) resolve();
      onReviewsDone = [];
    }
  }
}

export interface ReviewOptions {
  depth: number;
  /** `evals` is filled from the start of the game up to the first position still being worked on. */
  onProgress?: (done: number, evals: Evals) => void;
  isCancelled?: () => boolean;
}

/**
 * Evaluates one game on all pooled engines, for Game Review. Each engine takes
 * runs of consecutive positions, because it reuses what it found on the
 * previous move; scattering single positions gives noisier results.
 * Returns null if cancelled part-way.
 */
export async function reviewPositions(
  fens: string[],
  { depth, onProgress, isCancelled }: ReviewOptions,
): Promise<Evals | null> {
  const results: (PositionEval | null | undefined)[] = new Array(fens.length).fill(undefined);
  const evals: Evals = new Array(fens.length).fill(null);
  let next = 0;
  let done = 0;
  let shown = 0;

  await withScanPaused(async () => {
    await Promise.all(Array.from({ length: POOL_SIZE }, async (_, lane) => {
      const engine = pooledEngine(lane);
      while (next < fens.length) {
        // Long runs first, short ones last, so the engines finish together
        const start = next;
        next = Math.min(fens.length, start + Math.max(4, Math.ceil((fens.length - start) / (POOL_SIZE * 2))));
        const end = next;
        for (let i = start; i < end; i++) {
          if (isCancelled?.()) return;
          results[i] = await evaluateFen(engine, fens[i], depth);
          done++;
          while (shown < fens.length && results[shown] !== undefined) {
            evals[shown] = results[shown] ?? null;
            shown++;
          }
          if (!isCancelled?.()) onProgress?.(done, evals);
        }
      }
    }));
  });
  return isCancelled?.() ? null : evals;
}

/**
 * Evaluates one game on one engine, for the background scan (which runs a game
 * per engine). Steps aside while a review is running. Returns null if cancelled.
 */
export async function scanPositions(
  engine: Engine,
  fens: string[],
  { depth, onPosition, isCancelled }: { depth: number; onPosition?: () => void; isCancelled?: () => boolean },
): Promise<Evals | null> {
  const evals: Evals = [];
  for (const fen of fens) {
    while (reviews > 0 && !isCancelled?.()) await reviewsDone();
    if (isCancelled?.()) return null;
    evals.push(await evaluateFen(engine, fen, depth));
    if (!isCancelled?.()) onPosition?.();
  }
  return isCancelled?.() ? null : evals;
}

/** One node-limited search function per pooled engine. */
export function pooledSearches(): Search[] {
  return Array.from({ length: POOL_SIZE }, (_, lane): Search => (
    (fen, nodes) => pooledEngine(lane).evaluateNodes(fen, nodes)
  ));
}

/**
 * Looks for forced mates in a reviewed game, on all pooled engines. The result
 * includes the evaluations, corrected where the deeper search saw more.
 * Returns null if cancelled.
 */
export function findMates(
  plies: Ply[],
  fens: string[],
  evals: Evals,
  opts: { onProgress?: (done: number, total: number) => void; isCancelled?: () => boolean },
) {
  return withScanPaused(() => scanForMates(plies, fens, evals, { ...opts, searches: pooledSearches() }));
}

export function ratingOpts(game: ParsedGame) {
  return { whiteRating: game.whiteRating, blackRating: game.blackRating, bookPlies: game.bookPlies };
}

export function buildHighlights(
  plies: Ply[],
  evals: (PositionEval | null)[],
  game: ParsedGame,
): MoveHighlight[] {
  const analysis = classifyGame(plies, evals, ratingOpts(game));
  const out: MoveHighlight[] = [];
  analysis.forEach((a, i) => {
    if (!a || (a.classification !== 'brilliant' && a.classification !== 'great')) return;
    const p = plies[i];
    out.push({
      ply: i,
      color: p.color,
      san: p.san,
      moveNumber: p.moveNumber,
      classification: a.classification,
      winAfter: a.winAfter,
      from: p.from,
      to: p.to,
      fenAfter: p.fenAfter,
    });
  });
  return out;
}

export async function saveAnalysis(
  game: ParsedGame,
  plies: Ply[],
  evals: (PositionEval | null)[],
  depth: number,
  mates?: MateScan,
): Promise<CachedAnalysis> {
  const rec: CachedAnalysis = {
    gameId: game.id,
    formatVersion: EVAL_FORMAT_VERSION,
    depth,
    analyzedAt: Date.now(),
    evals,
    highlights: buildHighlights(plies, evals, game),
    classifierVersion: CLASSIFIER_VERSION,
    ...(mates && { mates }),
  };
  await putCachedAnalysis(rec);
  notifyAnalysisSaved(game.id);
  return rec;
}

/** Returns the record's highlights, recomputing (and re-saving) them if the classifier changed. */
export async function ensureHighlights(rec: CachedAnalysis, game: ParsedGame): Promise<MoveHighlight[]> {
  if (rec.classifierVersion === CLASSIFIER_VERSION) return rec.highlights;
  try {
    const { plies } = parsePlies(game.pgn);
    const highlights = buildHighlights(plies, rec.evals, game);
    await putCachedAnalysis({ ...rec, highlights, classifierVersion: CLASSIFIER_VERSION });
    return highlights;
  } catch {
    return rec.highlights;
  }
}
