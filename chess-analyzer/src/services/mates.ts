// Finds the forced mates in a game: the ones a player missed, and the ones that
// were played, with the move that allowed each.
//
// Game Review's depth-15 search sees most short mates but not the longer ones,
// so this searches the positions where a side is winning much further.

import { Chess } from 'chess.js';
import type { EvalResult } from './stockfish';
import { moveToUci, uciToSan, type EngineLine, type Ply, type PositionEval } from './moveClassifier';

export type Color = 'w' | 'b';

/** Bump when the scan changes (saved games are then searched again). */
export const MATE_SCAN_VERSION = 1;

/** Longer forced mates than this are left out: nobody plays them on purpose. */
export const LONGEST_MATE = 8;
/** A slower mate only counts as a missed chance if the quick one was this short… */
const SLOWER_MAX_MATE = 5;
/** …and it took at least this many extra moves. */
const SLOWER_MIN_EXTRA = 2;

/** Positions searched per move. The first look is enough for most short mates. */
const NODES_FIRST  = 60_000;
const NODES_DEEP   = 500_000;
/** Before saying a mate was missed or allowed. */
const NODES_VERIFY = 1_000_000;

/** Centipawns at which a side is far enough ahead for a longer mate to be likely. */
const WINNING = 250;

/** A forced mate whose line has been played through to checkmate. */
export interface Mate {
  /** The side giving mate. */
  side: Color;
  /** Moves the mating side still has to play. */
  mateIn: number;
  /** Moves in UCI from the position up to and including checkmate. */
  line: string[];
}

/** What came of a forced mate in the game. */
export type MateResult =
  | 'missed'    // the move played let it go
  | 'slower'    // still winning by force, but a much quicker mate was there
  | 'played'    // it ended in checkmate
  | 'unplayed'; // the game ended first (resignation, time…)

export interface MateChance {
  /** Index of the position, and of the move played from it. */
  ply: number;
  side: Color;
  moveNumber: number;
  fen: string;
  mateIn: number;
  /** The whole mating line in UCI. */
  line: string[];
  result: MateResult;
  /** What was played instead; null if the game ended here. */
  playedSan: string | null;
  /** Mate still left after the move played, when `result` is "slower". */
  slowerMateIn: number | null;
  /** The defender's move that made the mate possible, and what would have held out better. */
  allowedBy: {
    ply: number;
    san: string;
    better: { uci: string; san: string; score: number } | null;
  } | null;
}

export interface MateScan {
  version: number;
  chances: MateChance[];
}

// ── Reading engine results ───────────────────────────────────────────────────

/** The side giving mate and in how many moves, or null if the score isn't a mate. */
export function mateFromScore(score: number): { side: Color; mateIn: number } | null {
  if (Math.abs(score) < 9_900) return null;
  return { side: score > 0 ? 'w' : 'b', mateIn: 10_000 - Math.abs(score) };
}

export function mateScore(side: Color, mateIn: number): number {
  return side === 'w' ? 10_000 - mateIn : mateIn - 10_000;
}

export const turnOf = (fen: string) => fen.split(' ')[1] as Color;
export const otherSide = (c: Color): Color => (c === 'w' ? 'b' : 'w');

export function playUci(chess: Chess, uci: string) {
  return chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
}

/** Whether a move that kept the mate still made it much longer than it had to be. */
function isSlower(mateIn: number, left: number): boolean {
  return mateIn <= SLOWER_MAX_MATE && left - (mateIn - 1) >= SLOWER_MIN_EXTRA;
}

export type Search = (fen: string, nodes: number) => Promise<EvalResult>;

/**
 * Turns an engine result into a mate whose line really ends in checkmate. The
 * engine sometimes cuts its line short; the rest is then searched for.
 */
async function provenMate(fen: string, res: EvalResult, search: Search): Promise<Mate | null> {
  const mate = mateFromScore(res.score);
  if (!mate) return null;
  const chess = new Chess(fen);
  const line: string[] = [];
  let pv = res.pv;
  try {
    for (let tries = 0; tries < 4; tries++) {
      for (const uci of pv) line.push(moveToUci(playUci(chess, uci)));
      if (chess.isCheckmate()) {
        if (chess.turn() === mate.side) return null;
        const toMove = turnOf(fen) === mate.side ? 1 : 0;
        return { side: mate.side, mateIn: (line.length + toMove) / 2, line };
      }
      if (chess.isGameOver()) return null;
      const rest = await search(chess.fen(), NODES_DEEP);
      if (mateFromScore(rest.score)?.side !== mate.side || rest.pv.length === 0) return null;
      pv = rest.pv;
    }
  } catch { /* illegal move in the line */ }
  return null;
}

export interface Look {
  score: number;
  pv: string[];
  mate: Mate | null;
}

/** Searches a position for up to `nodes`, stopping early once a short mate turns up. */
export async function lookForMate(search: Search, fen: string, nodes: number): Promise<Look> {
  let res = await search(fen, Math.min(nodes, NODES_FIRST));
  const quick = mateFromScore(res.score);
  if (nodes > NODES_FIRST && !(quick && quick.mateIn <= 3)) res = await search(fen, nodes);
  return { score: res.score, pv: res.pv, mate: await provenMate(fen, res, search) };
}

// ── Scanning a game ──────────────────────────────────────────────────────────

export interface MateScanOptions {
  /** One search function per engine; positions are shared out between them. */
  searches: Search[];
  onProgress?: (done: number, total: number) => void;
  isCancelled?: () => boolean;
}

/**
 * Finds every forced mate in an evaluated game. Also returns the evaluations
 * with what the deeper search found worked in, so the rest of the review agrees
 * with it. Returns null if cancelled.
 */
export async function scanForMates(
  plies: Ply[],
  fens: string[],
  evals: (PositionEval | null)[],
  { searches, onProgress, isCancelled }: MateScanOptions,
): Promise<{ scan: MateScan; evals: (PositionEval | null)[] } | null> {
  const n = fens.length;
  const looks: (Look | null)[] = new Array(n).fill(null);
  const mates: (Mate | null)[] = new Array(n).fill(null);
  // A finished position has no lines
  const over = fens.map((_, i) => evals[i]?.lines.length === 0);

  /** Runs jobs on all engines; each takes the next one when it's free. */
  const share = async (jobs: number[], run: (i: number, search: Search) => Promise<void>, onEach?: () => void) => {
    let next = 0;
    await Promise.all(searches.map(async (search) => {
      while (next < jobs.length && !isCancelled?.()) {
        await run(jobs[next++], search);
        onEach?.();
      }
    }));
  };

  const look = async (i: number, nodes: number, search: Search) => {
    const found = await lookForMate(search, fens[i], nodes);
    looks[i] = found;
    if (found.mate && (!mates[i] || found.mate.mateIn < mates[i]!.mateIn)) mates[i] = found.mate;
  };

  // 1. Search on from every position where somebody is winning, or is about to be
  const edge = (i: number) => Math.abs(evals[i]?.score ?? 0);
  const worthwhile = (i: number) => Math.max(edge(i), edge(Math.max(0, i - 1)), edge(Math.min(n - 1, i + 1))) >= WINNING;
  const jobs = fens.map((_, i) => i).filter((i) => !over[i] && worthwhile(i));
  let done = 0;
  onProgress?.(0, jobs.length);
  await share(jobs, (i, search) => look(i, NODES_DEEP, search), () => {
    if (!isCancelled?.()) onProgress?.(++done, jobs.length);
  });
  if (isCancelled?.()) return null;

  // 2. Neighbouring positions have to agree. If a move keeps the mate, the
  //    position before it has one that is at most a move longer…
  const offer = (i: number, mate: Mate) => {
    if (!over[i] && (!mates[i] || mates[i]!.side !== mate.side || mates[i]!.mateIn > mate.mateIn)) mates[i] = mate;
  };
  const spreadBack = () => {
    for (let i = n - 2; i >= 0; i--) {
      const side = turnOf(fens[i]);
      const after = mates[i + 1];
      if (over[i + 1] && evals[i + 1]!.score === mateScore(side, 0)) offer(i, { side, mateIn: 1, line: [plies[i].uci] });
      else if (after?.side === side) offer(i, { side, mateIn: after.mateIn + 1, line: [plies[i].uci, ...after.line] });
    }
  };
  spreadBack();
  //    …and after any defence the mate is still there, and no longer than before.
  for (let i = 0; i < n - 1; i++) {
    const mate = mates[i];
    if (!mate || over[i + 1]) continue;
    const defending = turnOf(fens[i]) !== mate.side;
    if (plies[i].uci === mate.line[0]) {
      offer(i + 1, { side: mate.side, mateIn: defending ? mate.mateIn : mate.mateIn - 1, line: mate.line.slice(1) });
    } else if (defending && !(mates[i + 1]?.side === mate.side && mates[i + 1]!.mateIn <= mate.mateIn)) {
      await look(i + 1, NODES_VERIFY, searches[0]);
      if (isCancelled?.()) return null;
    }
  }
  spreadBack();

  // 3. Before saying a move missed or allowed a mate, look much harder
  const mateFor = (i: number, side: Color) => (mates[i]?.side === side ? mates[i]! : null);
  const doubtful = new Set<number>();
  for (let i = 0; i < n - 1; i++) {
    const side = turnOf(fens[i]);
    const mine = mateFor(i, side);
    if (mine && !over[i + 1]) {
      const left = mateFor(i + 1, side);
      if (left ? isSlower(mine.mateIn, left.mateIn) : mine.mateIn <= LONGEST_MATE) doubtful.add(i + 1);
    }
    const theirs = mateFor(i + 1, otherSide(side));
    if (theirs && theirs.mateIn <= LONGEST_MATE && !mateFor(i, otherSide(side))) doubtful.add(i);
  }
  await share([...doubtful], (i, search) => look(i, NODES_VERIFY, search));
  if (isCancelled?.()) return null;
  spreadBack();

  return {
    scan: { version: MATE_SCAN_VERSION, chances: findChances(plies, fens, mates, looks, over) },
    evals: evals.map((e, i) => (e ? withLook(e, fens[i], mates[i], doubtful.has(i) ? looks[i] : null) : e)),
  };
}

/** A saved evaluation with a deeper search's result put first. */
function withLook(e: PositionEval, fen: string, mate: Mate | null, look: Look | null): PositionEval {
  if (e.lines.length === 0) return e;
  const best: EngineLine | null = mate
    ? { score: mateScore(mate.side, mate.mateIn), uci: mate.line[0], pv: mate.line }
    : look && look.pv.length > 0 && !mateFromScore(look.score)
      ? { score: look.score, uci: look.pv[0], pv: look.pv.slice(0, 10) }
      : null;
  if (!best || (best.uci === e.lines[0].uci && best.score === e.score)) return e;
  // Older lines that claim to beat the deeper one were wrong
  const sign = turnOf(fen) === 'w' ? 1 : -1;
  const rest = e.lines.filter((l) => l.uci !== best.uci && sign * l.score <= sign * best.score);
  return { ...e, score: best.score, lines: [best, ...rest] };
}

function findChances(
  plies: Ply[],
  fens: string[],
  mates: (Mate | null)[],
  looks: (Look | null)[],
  over: boolean[],
): MateChance[] {
  const chances: MateChance[] = [];

  for (const side of ['w', 'b'] as const) {
    const has = (i: number) => mates[i]?.side === side;
    let i = 0;
    while (i < fens.length) {
      if (!has(i)) { i++; continue; }

      // A stretch of the game in which this side could force mate throughout
      const start = i;
      while (i < fens.length && has(i)) i++;
      const end = i; // first position without it

      const allowing = start > 0 ? plies[start - 1] : null;
      const allowedBy: MateChance['allowedBy'] = allowing && allowing.color !== side
        ? { ply: start - 1, san: allowing.san, better: betterDefence(fens[start - 1], allowing.uci, looks[start - 1]) }
        : null;

      const chance = (at: number, result: MateResult, slowerMateIn: number | null = null): MateChance => ({
        ply: at,
        side,
        moveNumber: Number(fens[at].split(' ')[5]),
        fen: fens[at],
        mateIn: mates[at]!.mateIn,
        line: mates[at]!.line,
        result,
        playedSan: plies[at]?.san ?? null,
        slowerMateIn,
        allowedBy,
      });

      const found: MateChance[] = [];
      for (let at = start; at < end; at++) {
        if (turnOf(fens[at]) !== side || at >= plies.length) continue;
        const { mateIn } = mates[at]!;
        const left = at + 1 < end ? mates[at + 1]!.mateIn : null;
        if (left !== null) {
          if (isSlower(mateIn, left)) found.push(chance(at, 'slower', left));
        } else if (!(over[at + 1] && new Chess(fens[at + 1]).isCheckmate())) {
          found.push(chance(at, 'missed'));
        }
      }
      // Nothing went wrong for the attacker: show how the mate came about
      if (found.length === 0) {
        let at = start;
        while (at < end && (turnOf(fens[at]) !== side || mates[at]!.mateIn > LONGEST_MATE)) at++;
        const result = end === fens.length ? 'unplayed' : new Chess(fens[end]).isCheckmate() ? 'played' : null;
        if (at < end && result) found.push(chance(at, result));
      }
      chances.push(...found.filter((c) => c.mateIn <= LONGEST_MATE));
    }
  }
  return chances.sort((a, b) => a.ply - b.ply);
}

function betterDefence(fen: string, playedUci: string, look: Look | null) {
  const uci = look?.pv[0];
  if (!look || !uci || uci === playedUci || mateFromScore(look.score)) return null;
  const san = uciToSan(fen, uci);
  return san ? { uci, san, score: look.score } : null;
}
