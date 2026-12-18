// Runs Stockfish over every position of a game and persists the result.

import type { Engine } from './stockfish';
import type { ParsedGame } from '../types/chess';
import {
  classifyGame, parsePlies, terminalEval,
  type PositionEval, type Ply,
} from './moveClassifier';
import {
  CLASSIFIER_VERSION, EVAL_FORMAT_VERSION,
  putCachedAnalysis, notifyAnalysisSaved,
  type CachedAnalysis, type MoveHighlight,
} from './analysisCache';

/** Depth used by Game Review. */
export const REVIEW_DEPTH = 15;
/** Lines per position: the 2nd line is what lets us detect "Great" (only-move) moves. */
const MULTI_PV = 2;

export interface AnalyzeOptions {
  depth: number;
  onPosition?: (index: number, evals: (PositionEval | null)[]) => void;
  isCancelled?: () => boolean;
}

/**
 * Evaluates every FEN. Returns null if cancelled part-way.
 * Game-over positions are scored directly without the engine.
 */
export async function analyzePositions(
  engine: Engine,
  fens: string[],
  { depth, onPosition, isCancelled }: AnalyzeOptions,
): Promise<(PositionEval | null)[] | null> {
  const evals: (PositionEval | null)[] = new Array(fens.length).fill(null);

  for (let i = 0; i < fens.length; i++) {
    if (isCancelled?.()) return null;

    const terminal = terminalEval(fens[i]);
    if (terminal) {
      evals[i] = terminal;
    } else {
      try {
        const res = await engine.evaluateMultiPV(fens[i], depth, MULTI_PV);
        if (isCancelled?.()) return null;
        const lines = res.lines
          .filter((l) => l.bestMove)
          .map((l) => ({ score: l.score, uci: l.bestMove, pv: l.pv.slice(0, 10) }));
        evals[i] = { score: lines[0]?.score ?? 0, lines, depth: res.depth };
      } catch (err) {
        console.error(`Eval failed at position ${i}:`, err);
      }
    }
    onPosition?.(i, evals);
  }
  return evals;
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
): Promise<CachedAnalysis> {
  const rec: CachedAnalysis = {
    gameId: game.id,
    formatVersion: EVAL_FORMAT_VERSION,
    depth,
    analyzedAt: Date.now(),
    evals,
    highlights: buildHighlights(plies, evals, game),
    classifierVersion: CLASSIFIER_VERSION,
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
