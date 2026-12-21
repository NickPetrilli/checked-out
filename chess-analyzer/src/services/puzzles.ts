// Turns the user's own mistakes into "find a better move" puzzles.
//
// The saved analysis already has engine lines for every position, so no extra
// scan is needed. Finding a game's mistakes means replaying it, so the result
// is stored with the analysis the first time it's asked for.

import { Chess } from 'chess.js';
import type { ParsedGame } from '../types/chess';
import { CLASSIFIER_VERSION, putCachedAnalysis, type CachedAnalysis, type MistakeMove } from './analysisCache';
import { ratingOpts } from './gameAnalysis';
import {
  classifyGame, moveToUci, parsePlies, pvToSan, terminalEval, winPct,
  type MoveClass,
} from './moveClassifier';
import { evaluatePosition } from './stockfish';

export const PUZZLE_KINDS = ['blunder', 'mistake', 'miss'] as const;
export type PuzzleKind = MistakeMove['kind'];

export interface Puzzle extends MistakeMove {
  /** `<game id>#<ply>`: stable across re-scans, used as the progress key. */
  id: string;
  game: ParsedGame;
}

function isPuzzleKind(c: MoveClass): c is PuzzleKind {
  return (PUZZLE_KINDS as readonly MoveClass[]).includes(c);
}

function winFor(color: 'w' | 'b', cp: number): number {
  return color === 'w' ? winPct(cp) : 100 - winPct(cp);
}

/** Smallest win-% drop the classifier can call a mistake. */
const MISTAKE_MIN_DROP = 10;

/** Every mistake, blunder and miss in an analyzed game, by either side. */
export function findMistakes(game: ParsedGame, evals: CachedAnalysis['evals']): MistakeMove[] {
  let plies: ReturnType<typeof parsePlies>['plies'];
  try {
    plies = parsePlies(game.pgn).plies;
  } catch {
    return [];
  }
  // Saved analysis that doesn't line up with the game can't be trusted
  if (evals.length !== plies.length + 1) return [];

  const opts = ratingOpts(game);
  const out: MistakeMove[] = [];
  plies.forEach((p, i) => {
    const before = evals[i];
    const after  = evals[i + 1];
    const best   = before?.lines[0];
    if (!best || !after) return;
    if (winFor(p.color, best.score) - winFor(p.color, after.score) <= MISTAKE_MIN_DROP) return;

    // Classifying a whole game is slow. An error's class only depends on the
    // move itself and the one before it, so classify just those two.
    const from = Math.max(0, i - 1);
    const a = classifyGame(plies.slice(from, i + 1), evals.slice(from, i + 2), {
      ...opts, bookPlies: (opts.bookPlies ?? 0) - from,
    }).at(-1);
    if (!a || !isPuzzleKind(a.classification) || !a.bestSan) return;

    const second = before.lines[1];
    const prev   = plies[i - 1];
    out.push({
      ply: i,
      color: p.color,
      moveNumber: p.moveNumber,
      kind: a.classification,
      fen: p.fenBefore,
      lastMove: prev ? [prev.from, prev.to] : null,
      playedSan: p.san,
      playedUci: p.uci,
      bestSan: a.bestSan,
      bestUci: a.bestUci,
      bestLine: pvToSan(p.fenBefore, best.pv, 6),
      secondUci: second?.uci ?? null,
      winBest: a.winBefore,
      winSecond: second ? winFor(p.color, second.score) : null,
      winPlayed: a.winAfter,
    });
  });
  return out;
}

/** Puzzles for `color` from a saved analysis, working out (and saving) its mistakes if needed. */
export function puzzlesFrom(game: ParsedGame, rec: CachedAnalysis, color: 'w' | 'b'): Puzzle[] {
  let moves = rec.mistakes?.moves;
  if (!moves || rec.mistakes?.classifierVersion !== CLASSIFIER_VERSION) {
    moves = findMistakes(game, rec.evals);
    void putCachedAnalysis({ ...rec, mistakes: { classifierVersion: CLASSIFIER_VERSION, moves } });
  }
  return moves
    .filter((m) => m.color === color)
    .map((m) => ({ ...m, id: `${game.id}#${m.ply}`, game }));
}

// ── Checking an answer ───────────────────────────────────────────────────────

/** Win-% points an answer may fall short of the best move (allows for shallow-search noise). */
const TOLERANCE = 3;
const CHECK_DEPTH = 14;

export interface AttemptedMove {
  san: string;
  uci: string;
  from: string;
  to: string;
  fenAfter: string;
}

/** Plays a move in the puzzle position, or returns null if it's illegal. */
export function attemptMove(puzzle: Puzzle, from: string, to: string, promotion?: string): AttemptedMove | null {
  try {
    const c = new Chess(puzzle.fen);
    const m = c.move({ from, to, promotion });
    return { san: m.san, uci: moveToUci(m), from: m.from, to: m.to, fenAfter: c.fen() };
  } catch {
    return null;
  }
}

/**
 * Whether an answer is good enough. Same steps as Retry in Game Review: the
 * best move, then the stored second line, then a live engine check. Only the
 * last one is async.
 */
export function judgeMove(puzzle: Puzzle, move: AttemptedMove): boolean | Promise<boolean> {
  if (move.uci === puzzle.bestUci) return true;
  if (move.uci === puzzle.playedUci) return false;

  const closeEnough = (win: number) => puzzle.winBest - win <= TOLERANCE;
  if (move.uci === puzzle.secondUci && puzzle.winSecond !== null) return closeEnough(puzzle.winSecond);

  const over = terminalEval(move.fenAfter);
  if (over) return closeEnough(winFor(puzzle.color, over.score));

  return evaluatePosition(move.fenAfter, CHECK_DEPTH)
    .then((res) => closeEnough(winFor(puzzle.color, res.score)));
}
