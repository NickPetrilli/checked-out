// Chess.com-style move classification.
//
// Chess.com does not publish its exact algorithm, but it does publish the
// rules it follows (expected-points thresholds and the conditions for
// Brilliant / Great / Miss). This module reproduces those rules on top of
// Stockfish output, so counts will be close to Chess.com's but not identical.

import { Chess } from 'chess.js';
import type { Move, Square, PieceSymbol } from 'chess.js';
import { isBookLine } from '../utils/openings';
import { STAGES, gradeStage, stageBoundaries, stageOfPly, type Stage, type StageGrades } from './gameStages';

// ── Types ────────────────────────────────────────────────────────────────────

export type MoveClass =
  | 'brilliant'
  | 'great'
  | 'best'
  | 'excellent'
  | 'good'
  | 'book'
  | 'tricky'
  | 'inaccuracy'
  | 'mistake'
  | 'miss'
  | 'blunder'
  | 'forced';

export interface Ply {
  san: string;
  uci: string;
  from: string;
  to: string;
  color: 'w' | 'b';
  moveNumber: number;
  fenBefore: string;
  fenAfter: string;
  captured?: PieceSymbol;
  promotion?: PieceSymbol;
}

export interface EngineLine {
  /** Centipawns from white's perspective (mate = ±(10 000 − n)). */
  score: number;
  /** First move of the line in UCI. */
  uci: string;
  /** Principal variation in UCI. */
  pv: string[];
}

export interface PositionEval {
  /** Evaluation of the position, white's perspective. */
  score: number;
  /** Top engine lines (MultiPV), best first. Empty for game-over positions. */
  lines: EngineLine[];
  depth: number;
}

export interface MoveAnalysis {
  classification: MoveClass;
  /** Mover's win % before the move (assuming best play). */
  winBefore: number;
  /** Mover's win % after the move that was played. */
  winAfter: number;
  /** Expected points lost, 0–1. */
  loss: number;
  /** Per-move accuracy, 0–100. */
  accuracy: number;
  /** Engine's best move in UCI / SAN (from the position before the move). */
  bestUci: string;
  bestSan: string | null;
  isSacrifice: boolean;
}

export interface ClassifyOptions {
  /** Ratings used to relax the Brilliant criteria for lower-rated players. */
  whiteRating?: number;
  blackRating?: number;
  /** Plies covered by the game's known opening line (Chess.com ECO), counted as Book. */
  bookPlies?: number;
}

// ── Expected points ──────────────────────────────────────────────────────────

/** Win probability (0–100) for white from a white-perspective centipawn score. */
export function winPct(cp: number): number {
  const c = Math.max(-1500, Math.min(1500, cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * c)) - 1);
}

function moverWin(cp: number, color: 'w' | 'b'): number {
  const w = winPct(cp);
  return color === 'w' ? w : 100 - w;
}

/** Per-move accuracy from win-% lost (Lichess formula, which Chess.com's CAPS closely tracks). */
export function moveAccuracy(winLoss: number): number {
  const acc = 103.1668 * Math.exp(-0.04354 * Math.max(0, winLoss)) - 3.1669;
  return Math.max(0, Math.min(100, acc));
}

// Expected-points thresholds published by Chess.com.
const EXCELLENT_MAX  = 0.02;
const GOOD_MAX       = 0.05;
const INACCURACY_MAX = 0.10;
const MISTAKE_MAX    = 0.20;

// ── Material / static exchange ───────────────────────────────────────────────

const VALUE: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const ATTACKER_ORDER: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };

/**
 * Static exchange evaluation: material the side to move can win by starting a
 * capture sequence on `square` (each side may stop capturing at any point).
 * Attackers come from chess.js `attackers()`; each capture is played for real,
 * so pinned pieces and check evasions are respected (illegal ones are skipped).
 */
function see(chess: Chess, square: Square, depth = 0): number {
  const target = chess.get(square);
  if (!target || depth > 12) return 0;

  const attackers = chess
    .attackers(square, chess.turn())
    .map((sq) => ({ sq, piece: chess.get(sq)!.type }))
    .sort((a, b) => ATTACKER_ORDER[a.piece] - ATTACKER_ORDER[b.piece]);

  for (const { sq, piece } of attackers) {
    let moved: Move;
    try {
      moved = chess.move({ from: sq, to: square, promotion: piece === 'p' ? 'q' : undefined });
    } catch {
      continue; // pinned, or doesn't address a check
    }
    const value = VALUE[target.type] + (moved.promotion ? VALUE[moved.promotion] - 1 : 0);
    const gain  = value - see(chess, square, depth + 1);
    chess.undo();
    return Math.max(0, gain);
  }
  return 0;
}

/** Highest SEE gain the side to move has against any of the opponent's pieces (pawns/king excluded). */
function maxThreat(chess: Chess): number {
  const attacker = chess.turn();
  const victim   = attacker === 'w' ? 'b' : 'w';
  let best = 0;
  for (const row of chess.board()) {
    for (const p of row) {
      if (!p || p.color !== victim || p.type === 'p' || p.type === 'k') continue;
      if (!chess.isAttacked(p.square, attacker)) continue;
      best = Math.max(best, see(chess, p.square));
    }
  }
  return best;
}

/** Same position with the other side to move (a "null move"), or null if illegal (side in check). */
function nullMove(fen: string): Chess | null {
  const parts = fen.split(' ');
  parts[1] = parts[1] === 'w' ? 'b' : 'w';
  parts[3] = '-'; // en passant square no longer valid
  try {
    const c = new Chess(parts.join(' '));
    return c;
  } catch {
    return null;
  }
}

export type SacrificeKind = 'none' | 'new' | 'existing';

/**
 * Detects whether a move gives up material: after the move the opponent can
 * win at least two points more than the move itself captured (e.g. a piece for
 * a pawn, or the exchange), and that loss isn't offset by an equal
 * counter-capture threat of our own.
 *
 * 'new'      — the move itself puts the material en prise (Bxh7+, Nxe5!! etc.)
 * 'existing' — the material was already en prise and the move ignores it
 *              (only brilliant if it clearly beats saving it; see classifyOne)
 */
export function sacrificeKind(ply: Ply): SacrificeKind {
  let after: Chess;
  try {
    after = new Chess(ply.fenAfter);
  } catch {
    return 'none';
  }
  const moveGain = (ply.captured ? VALUE[ply.captured] : 0) + (ply.promotion ? VALUE[ply.promotion] - 1 : 0);

  const opponentGain = maxThreat(after);
  const sacrificed   = opponentGain - moveGain;
  if (sacrificed < 2) return 'none';

  // If we in turn threaten to win as much material back, it's a trade, not a sacrifice.
  let ourThreat = 0;
  if (!after.inCheck()) {
    const nm = nullMove(ply.fenAfter);
    if (nm) ourThreat = maxThreat(nm);
  }
  if (sacrificed - ourThreat < 2) return 'none';

  // How much was already en prise before the move (opponent to move)?
  let threatBefore = 0;
  try {
    if (!new Chess(ply.fenBefore).inCheck()) {
      const nm = nullMove(ply.fenBefore);
      if (nm) threatBefore = maxThreat(nm);
    }
  } catch { /* treat as nothing hanging */ }

  return sacrificed > threatBefore + 1 ? 'new' : 'existing';
}

export function isSacrifice(ply: Ply): boolean {
  return sacrificeKind(ply) !== 'none';
}

/** True if the move grabs a piece that was simply hanging (an "obvious" capture). */
function isFreeCapture(ply: Ply): boolean {
  if (!ply.captured || VALUE[ply.captured] < 3) return false;
  try {
    const before = new Chess(ply.fenBefore);
    return see(before, ply.to as Square) >= VALUE[ply.captured] - 1;
  } catch {
    return false;
  }
}

// ── Helpers ──────────────────────────────────────────────────────────────────

export function uciToSan(fen: string, uci: string): string | null {
  if (!uci || uci.length < 4) return null;
  try {
    const c = new Chess(fen);
    const m = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] ?? undefined });
    return m?.san ?? null;
  } catch {
    return null;
  }
}

export function pvToSan(fen: string, pv: string[], max = 8): string[] {
  const out: string[] = [];
  try {
    const c = new Chess(fen);
    for (const uci of pv.slice(0, max)) {
      const m = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] ?? undefined });
      if (!m) break;
      out.push(m.san);
    }
  } catch { /* stop at first illegal move */ }
  return out;
}

export function moveToUci(m: Pick<Move, 'from' | 'to' | 'promotion'>): string {
  return `${m.from}${m.to}${m.promotion ?? ''}`;
}

export interface ParsedPgn {
  plies: Ply[];
  fens: string[];
  opening: string | null;
  /** Clock (seconds left) after each ply, from Chess.com's [%clk] comments; null when absent. */
  clocks: (number | null)[];
  /** Starting clock in seconds (from the TimeControl header), when known. */
  initialClock: number | null;
  /** e.g. "Hikaru won by resignation" */
  termination: string | null;
}

/** Parses a PGN into plies (with FENs before/after each move). */
export function parsePlies(pgn: string): ParsedPgn {
  const tmp = new Chess();
  tmp.loadPgn(pgn);
  const history  = tmp.history({ verbose: true });
  const headers  = tmp.header();
  const setupFen = headers['FEN'];
  const opening  = headers['Opening'] ?? null;

  const chess = new Chess();
  if (setupFen) chess.load(setupFen);

  const fens: string[] = [chess.fen()];
  const plies: Ply[]   = [];

  for (const move of history) {
    const fenBefore = chess.fen();
    const fullmove  = parseInt(fenBefore.split(' ')[5] ?? '1', 10);
    chess.move(move);
    plies.push({
      san: move.san,
      uci: moveToUci(move),
      from: move.from,
      to: move.to,
      color: move.color,
      moveNumber: fullmove,
      fenBefore,
      fenAfter: chess.fen(),
      captured: move.captured,
      promotion: move.promotion,
    });
    fens.push(chess.fen());
  }

  // Chess.com annotates every move with {[%clk 0:02:58.7]}
  const clkMatches = [...pgn.matchAll(/\[%clk\s+(\d+):(\d+):(\d+(?:\.\d+)?)\]/g)];
  const clocks: (number | null)[] = clkMatches.length === plies.length
    ? clkMatches.map((m) => Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]))
    : plies.map(() => null);

  const tc = headers['TimeControl'];
  const base = tc && !tc.includes('/') && tc !== '-' ? Number(tc.split('+')[0]) : NaN;

  return {
    plies, fens, opening, clocks,
    initialClock: Number.isFinite(base) ? base : null,
    termination: headers['Termination'] ?? null,
  };
}

/** Evaluation of a game-over position without asking the engine, or null if the game continues. */
export function terminalEval(fen: string): PositionEval | null {
  try {
    const c = new Chess(fen);
    if (c.isCheckmate()) {
      return { score: c.turn() === 'w' ? -10_000 : 10_000, lines: [], depth: 0 };
    }
    if (c.isStalemate() || c.isInsufficientMaterial()) {
      return { score: 0, lines: [], depth: 0 };
    }
  } catch { /* fall through */ }
  return null;
}

// ── Classification ───────────────────────────────────────────────────────────

/** Win % the opponent must lose by missing their one good reply (the same gap as Great). */
const TRICKY_GAP = 15;

/**
 * Tricky (!?): a move that isn't the engine's choice but costs little, and
 * leaves the opponent with a single good reply that isn't obvious. The caller
 * has already checked the cost; this looks at the reply.
 *
 * The opponent's best reply has to pass the same tests as a Great move (every
 * alternative throws away a big chunk of the result), and it can't be
 * something anyone would play: taking the piece that just moved, grabbing a
 * hanging piece, or getting out of check with few options.
 */
function isTricky(ply: Ply, after: PositionEval): boolean {
  const [reply, alternative] = after.lines;
  if (!reply || !alternative) return false;

  const opponent = ply.color === 'w' ? 'b' : 'w';
  const replyWin = moverWin(reply.score, opponent);
  const otherWin = moverWin(alternative.score, opponent);
  if (replyWin < 45 || otherWin > 65 || replyWin - otherWin < TRICKY_GAP) return false;

  const to = reply.uci.slice(2, 4);
  if (to === ply.to) return false;

  try {
    const pos = new Chess(ply.fenAfter);
    if (pos.inCheck() && pos.moves().length <= 3) return false;
    const victim = pos.get(to as Square);
    if (victim && VALUE[victim.type] >= 3 && see(pos, to as Square) >= VALUE[victim.type] - 1) return false;
  } catch {
    return false;
  }
  return true;
}

function classifyOne(
  plies: Ply[],
  evals: (PositionEval | null)[],
  i: number,
  prev: MoveAnalysis | null,
  opts: ClassifyOptions,
): MoveAnalysis | null {
  const ply    = plies[i];
  const before = evals[i];
  const after  = evals[i + 1];
  if (!before || !after) return null;

  const color     = ply.color;
  const best      = before.lines[0];
  const second    = before.lines[1];
  const bestUci   = best?.uci ?? '';
  const isBest    = bestUci !== '' && bestUci === ply.uci;

  const winBefore = moverWin(best ? best.score : before.score, color);
  const winAfter  = moverWin(after.score, color);
  const winLoss   = isBest ? 0 : Math.max(0, winBefore - winAfter);
  const loss      = winLoss / 100;
  const accuracy  = moveAccuracy(winLoss);
  const bestSan   = bestUci ? uciToSan(ply.fenBefore, bestUci) : null;

  const base = { winBefore, winAfter, loss, accuracy, bestUci, bestSan };

  // Forced: the only legal move.
  let legalCount = 2;
  let inCheck    = false;
  try {
    const pos = new Chess(ply.fenBefore);
    legalCount = pos.moves().length;
    inCheck    = pos.inCheck();
  } catch { /* ignore */ }
  if (legalCount === 1) return { ...base, classification: 'forced', isSacrifice: false };

  // Book: inside the game's Chess.com opening line, or a catalogued opening
  // line (the latter only if it isn't a real error).
  const sanHistory = plies.slice(0, i + 1).map((p) => p.san);
  if (i < (opts.bookPlies ?? 0) || (loss <= GOOD_MAX && isBookLine(sanHistory))) {
    return { ...base, classification: 'book', isSacrifice: false };
  }

  const rating    = (color === 'w' ? opts.whiteRating : opts.blackRating) ?? 1500;
  const nearBest  = loss <= (rating > 0 && rating < 1200 ? 0.03 : EXCELLENT_MAX);
  const secondWin = second ? moverWin(second.score, color) : null;

  // Brilliant: a sound sacrifice. Must be best or nearly best, leave you in a
  // good position, and you must not have been completely winning anyway.
  // (Cheap win-% conditions first; the sacrifice test is the expensive part.)
  // 80% ≈ +3.7: beyond that the game is won without needing the sacrifice.
  const notAlreadyWinning = (secondWin ?? winBefore) < 80;
  const goodAfter         = winAfter >= 50;
  const kind      = nearBest && notAlreadyWinning && goodAfter ? sacrificeKind(ply) : 'none';
  const sacrifice = kind !== 'none';
  // Leaving already-attacked material en prise only counts when it clearly
  // beats the alternatives (otherwise the piece was lost anyway, e.g. trapped).
  const brilliant = kind === 'new' || (kind === 'existing' && isBest && secondWin !== null && winBefore - secondWin >= 5);
  if (brilliant) return { ...base, classification: 'brilliant', isSacrifice: true };

  // Great: the only good move — every alternative throws away a big chunk of
  // the result — and it isn't an obvious recapture, free-piece grab, or a
  // near-forced escape from check (those are "only moves", not great finds).
  const forcedCheckEscape = inCheck && legalCount <= 3;
  if ((isBest || loss <= 0.01) && secondWin !== null && !forcedCheckEscape) {
    const prevPly     = i > 0 ? plies[i - 1] : null;
    const isRecapture = !!(ply.captured && prevPly?.captured && prevPly.to === ply.to);
    const critical    = winBefore - secondWin >= 15 && secondWin <= 65 && winBefore >= 45;
    if (critical && !isRecapture && !isFreeCapture(ply)) {
      return { ...base, classification: 'great', isSacrifice: sacrifice };
    }
  }

  if (isBest) return { ...base, classification: 'best', isSacrifice: sacrifice };

  let classification: MoveClass;
  if      (loss <= EXCELLENT_MAX)  classification = 'excellent';
  else if (loss <= GOOD_MAX)       classification = 'good';
  else if (loss <= INACCURACY_MAX) classification = 'inaccuracy';
  else if (loss <= MISTAKE_MAX)    classification = 'mistake';
  else                             classification = 'blunder';

  if (loss <= INACCURACY_MAX && isTricky(ply, after)) classification = 'tricky';

  // Miss: the opponent just erred and this move failed to punish it — you end
  // up no worse than before their error, but gave the opportunity back.
  if ((classification === 'mistake' || classification === 'blunder') && prev && prev.loss >= INACCURACY_MAX) {
    const moverWinBeforeTheirError = 100 - prev.winBefore;
    if (winAfter >= moverWinBeforeTheirError - 5) classification = 'miss';
  }

  return { ...base, classification, isSacrifice: sacrifice };
}

/** Classifies every ply of a game. Entries are null where evals are missing. */
export function classifyGame(
  plies: Ply[],
  evals: (PositionEval | null)[],
  opts: ClassifyOptions = {},
): (MoveAnalysis | null)[] {
  const out: (MoveAnalysis | null)[] = [];
  for (let i = 0; i < plies.length; i++) {
    out.push(classifyOne(plies, evals, i, i > 0 ? out[i - 1] : null, opts));
  }
  return out;
}

// ── Game summary ─────────────────────────────────────────────────────────────

export const CLASS_ORDER: MoveClass[] = [
  'brilliant', 'great', 'best', 'excellent', 'good', 'book',
  'tricky', 'inaccuracy', 'mistake', 'miss', 'blunder',
];

export interface SideSummary {
  accuracy: number | null;
  counts: Record<MoveClass, number>;
  /** Grade per stage; null where the stage wasn't reached or was too short. */
  stages: StageGrades;
}

function emptyCounts(): Record<MoveClass, number> {
  return {
    brilliant: 0, great: 0, best: 0, excellent: 0, good: 0, book: 0,
    tricky: 0, inaccuracy: 0, mistake: 0, miss: 0, blunder: 0, forced: 0,
  };
}

function stddev(xs: number[]): number {
  if (xs.length === 0) return 0;
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  return Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / xs.length);
}

interface RatedMove {
  classification: MoveClass;
  accuracy: number;
  weight: number;
  stage: Stage;
}

/**
 * Accuracy over a set of moves: average of a volatility-weighted mean and the
 * harmonic mean of per-move accuracies (Lichess method). Big swings in sharp
 * positions weigh more; a few blunders drag the harmonic mean down hard.
 */
function combinedAccuracy(moves: RatedMove[]): number | null {
  if (moves.length === 0) return null;
  const wSum     = moves.reduce((acc, m) => acc + m.weight, 0);
  const weighted = moves.reduce((acc, m) => acc + m.accuracy * m.weight, 0) / wSum;
  const harmonic = moves.length / moves.reduce((acc, m) => acc + 1 / Math.max(m.accuracy, 1), 0);
  return (weighted + harmonic) / 2;
}

/** Accuracy, class counts and stage grades per side. */
export function summarizeGame(
  plies: Ply[],
  evals: (PositionEval | null)[],
  analysis: (MoveAnalysis | null)[],
): { w: SideSummary; b: SideSummary } {
  const wins = evals.map((e) => (e ? winPct(e.score) : null));
  const windowSize = Math.max(2, Math.min(8, Math.floor(plies.length / 10)));
  const boundaries = stageBoundaries(plies);

  const moves: Record<'w' | 'b', RatedMove[]> = { w: [], b: [] };

  for (let i = 0; i < plies.length; i++) {
    const a = analysis[i];
    if (!a) continue;

    const lo = Math.max(0, i + 1 - Math.ceil(windowSize / 2));
    const window = wins.slice(lo, lo + windowSize).filter((x): x is number => x !== null);
    moves[plies[i].color].push({
      classification: a.classification,
      accuracy: a.accuracy,
      weight: Math.max(0.5, Math.min(12, stddev(window))),
      stage: stageOfPly(i, boundaries),
    });
  }

  function finish(side: RatedMove[]): SideSummary {
    const counts = emptyCounts();
    for (const m of side) counts[m.classification]++;

    const stages: StageGrades = { opening: null, middlegame: null, endgame: null };
    for (const stage of STAGES) {
      const inStage = side.filter((m) => m.stage === stage);
      stages[stage] = gradeStage(inStage.map((m) => m.classification), combinedAccuracy(inStage));
    }
    return { accuracy: combinedAccuracy(side), counts, stages };
  }

  return { w: finish(moves.w), b: finish(moves.b) };
}
