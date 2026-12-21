// Which puzzles the user has solved or failed, kept in localStorage per
// Chess.com username. Also decides which puzzle to serve next.

import type { Puzzle } from './puzzles';

export interface PuzzleRecord {
  status: 'solved' | 'failed';
  /** Value of `PuzzleProgress.answered` when this result was recorded. */
  at: number;
}

export interface PuzzleProgress {
  records: Record<string, PuzzleRecord>;
  /** Puzzles answered so far, right or wrong. Spaces out the failed ones. */
  answered: number;
  streak: number;
  bestStreak: number;
}

export type PuzzleResult = 'solved' | 'solved-with-hint' | 'failed';

/** A failed puzzle comes back after this many others (sooner if nothing else is left). */
export const RETRY_AFTER = 5;

const EMPTY: PuzzleProgress = { records: {}, answered: 0, streak: 0, bestStreak: 0 };

const keyFor = (username: string) => `chess-puzzles:${username.toLowerCase()}`;

export function loadProgress(username: string): PuzzleProgress {
  try {
    const saved = JSON.parse(localStorage.getItem(keyFor(username)) ?? 'null') as Partial<PuzzleProgress> | null;
    if (!saved || typeof saved.records !== 'object' || saved.records === null) return EMPTY;
    return { ...EMPTY, ...saved };
  } catch {
    return EMPTY;
  }
}

/** Records a result and returns the updated progress. A hint neither extends nor ends the streak. */
export function recordResult(username: string, puzzleId: string, result: PuzzleResult): PuzzleProgress {
  const prev     = loadProgress(username);
  const answered = prev.answered + 1;
  const streak   = result === 'failed' ? 0 : prev.streak + (result === 'solved' ? 1 : 0);
  const next: PuzzleProgress = {
    records: {
      ...prev.records,
      [puzzleId]: { status: result === 'failed' ? 'failed' : 'solved', at: answered },
    },
    answered,
    streak,
    bestStreak: Math.max(prev.bestStreak, streak),
  };
  try {
    localStorage.setItem(keyFor(username), JSON.stringify(next));
  } catch (err) {
    console.warn('Could not save puzzle progress:', err);
  }
  return next;
}

/** Stable pseudo-random order, so puzzles from one game aren't served back to back. */
function shuffleKey(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  return (h ^ (h >>> 13)) >>> 0;
}

export interface PickOptions {
  /** Puzzle just shown: only repeated if it's the only one left. */
  avoidId?: string;
  /** Skipped this session, oldest first: served after everything else. */
  skipped?: string[];
  /** Also serve solved puzzles, longest ago first. */
  includeSolved?: boolean;
}

/** Next puzzle: failed ones that are due, then new ones, then other failed ones, then skipped. */
export function pickNext(
  puzzles: Puzzle[],
  progress: PuzzleProgress,
  { avoidId, skipped = [], includeSolved = false }: PickOptions = {},
): Puzzle | null {
  const fresh:  { p: Puzzle; order: number }[] = [];
  const failed: { p: Puzzle; order: number }[] = [];
  const later:  { p: Puzzle; order: number }[] = [];
  const solved: { p: Puzzle; order: number }[] = [];
  let avoided: Puzzle | null = null;

  for (const p of puzzles) {
    const rec = progress.records[p.id];
    if (rec?.status === 'solved' && !includeSolved) continue;
    if (p.id === avoidId) { avoided = p; continue; }
    const skipIdx = skipped.indexOf(p.id);
    if (skipIdx >= 0)                   later.push({ p, order: skipIdx });
    else if (!rec)                      fresh.push({ p, order: shuffleKey(p.id) });
    else if (rec.status === 'failed')   failed.push({ p, order: rec.at });
    else                                solved.push({ p, order: rec.at });
  }

  const first = (xs: { p: Puzzle; order: number }[]) =>
    xs.reduce<{ p: Puzzle; order: number } | null>((a, b) => (a && a.order <= b.order ? a : b), null);

  const oldestFailed = first(failed);
  if (oldestFailed && progress.answered - oldestFailed.order >= RETRY_AFTER) return oldestFailed.p;
  return (first(fresh) ?? oldestFailed ?? first(later) ?? first(solved))?.p ?? avoided;
}
