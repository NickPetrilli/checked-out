// IndexedDB cache of engine analysis, keyed by game id. Each game is analyzed
// once; Game Review and the brilliant-move scanner both read and write here, so
// a brilliant listed on the Brilliants page shows the same in Game Review.

import type { PositionEval } from './moveClassifier';
import type { MateScan } from './mates';

/** Bump when the stored eval format changes (invalidates every entry). */
export const EVAL_FORMAT_VERSION = 1;
/** Bump when classification rules change (recomputes stored highlights from evals). */
export const CLASSIFIER_VERSION = 6;

export interface MoveHighlight {
  ply: number;          // index into the game's plies
  color: 'w' | 'b';
  san: string;
  moveNumber: number;
  classification: 'brilliant' | 'great';
  winAfter: number;
  from: string;
  to: string;
  fenAfter: string;
}

/** A mistake, blunder or miss, with what the Puzzles page needs to replay it. */
export interface MistakeMove {
  ply: number;          // index into the game's plies
  color: 'w' | 'b';
  moveNumber: number;
  kind: 'blunder' | 'mistake' | 'miss';
  /** Position before the move, and the opponent's move that led to it. */
  fen: string;
  lastMove: [string, string] | null;
  playedSan: string;
  playedUci: string;
  bestSan: string;
  bestUci: string;
  /** Best line in SAN, starting with the best move. */
  bestLine: string[];
  /** Engine's second choice, when the analysis has one. */
  secondUci: string | null;
  /** Mover's win % (0–100) with the best move, the second choice, and the move played. */
  winBest: number;
  winSecond: number | null;
  winPlayed: number;
}

export interface CachedAnalysis {
  gameId: string;
  formatVersion: number;
  depth: number;
  analyzedAt: number;
  evals: (PositionEval | null)[];
  /** Brilliant + great moves for both sides, computed with `classifierVersion`. */
  highlights: MoveHighlight[];
  classifierVersion: number;
  /** Errors by both sides. Missing or outdated until the Puzzles page needs them (see puzzles.ts). */
  mistakes?: { classifierVersion: number; moves: MistakeMove[] };
  /** Forced mates in the game. Missing or outdated until Game Review looks for them (see mates.ts). */
  mates?: MateScan;
}

const DB_NAME = 'checked-out-analysis';
const STORE   = 'games';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'gameId' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror   = () => { dbPromise = null; reject(req.error); };
  });
  return dbPromise;
}

function tx<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t   = db.transaction(STORE, mode);
        const req = run(t.objectStore(STORE));
        req.onsuccess = () => resolve(req.result);
        req.onerror   = () => reject(req.error);
      }),
  );
}

export async function getCachedAnalysis(gameId: string): Promise<CachedAnalysis | null> {
  try {
    const rec = await tx<CachedAnalysis | undefined>('readonly', (s) => s.get(gameId));
    if (!rec || rec.formatVersion !== EVAL_FORMAT_VERSION) return null;
    return rec;
  } catch (err) {
    console.warn('Analysis cache read failed:', err);
    return null;
  }
}

export async function getManyCachedAnalyses(gameIds: string[]): Promise<Map<string, CachedAnalysis>> {
  const wanted = new Set(gameIds);
  const out = new Map<string, CachedAnalysis>();
  try {
    const all = await tx<CachedAnalysis[]>('readonly', (s) => s.getAll());
    for (const rec of all) {
      if (wanted.has(rec.gameId) && rec.formatVersion === EVAL_FORMAT_VERSION) out.set(rec.gameId, rec);
    }
  } catch (err) {
    console.warn('Analysis cache read failed:', err);
  }
  return out;
}

export async function putCachedAnalysis(rec: CachedAnalysis): Promise<void> {
  try {
    await tx('readwrite', (s) => s.put(rec));
  } catch (err) {
    console.warn('Analysis cache write failed:', err);
  }
}

export async function clearAnalysisCache(): Promise<void> {
  try {
    await tx('readwrite', (s) => s.clear());
  } catch (err) {
    console.warn('Analysis cache clear failed:', err);
  }
}

// ── Change notifications ─────────────────────────────────────────────────────
// Lets the Brilliants page refresh when Game Review (or the scanner) saves.

type Listener = (gameId: string) => void;
const listeners = new Set<Listener>();

export function onAnalysisSaved(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function notifyAnalysisSaved(gameId: string): void {
  for (const fn of listeners) fn(gameId);
}
