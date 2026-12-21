// Downloaded games, kept in IndexedDB by month so they aren't fetched again on
// every visit, plus which player was loaded last so a page refresh can restore
// them without going back to Chess.com.

import type { ChessComGame } from '../types/chess';

const DB_NAME = 'checked-out-games';
const STORE   = 'months';

interface StoredMonth {
  /** Chess.com archive URL, ".../games/2026/12" */
  url: string;
  games: ChessComGame[];
  savedAt: number;
}

const DAY_MS = 86_400_000;
/** Finished months are still refreshed now and then, to pick up accuracies from later reviews. */
const REFRESH_AFTER_MS = 30 * DAY_MS;

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => { req.result.createObjectStore(STORE, { keyPath: 'url' }); };
    req.onsuccess = () => resolve(req.result);
    req.onerror   = () => { dbPromise = null; reject(req.error); };
  });
  return dbPromise;
}

async function run<T>(mode: IDBTransactionMode, op: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  return new Promise<T>((resolve, reject) => {
    const req = op(db.transaction(STORE, mode).objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror   = () => reject(req.error);
  });
}

/** Only what the app reads: the rest of a raw game roughly doubles its size. */
function slim(g: ChessComGame): ChessComGame {
  const player = (p: ChessComGame['white']) => ({ username: p.username, rating: p.rating, result: p.result });
  return {
    url: g.url, pgn: g.pgn, time_control: g.time_control, end_time: g.end_time, rated: g.rated,
    white: player(g.white), black: player(g.black),
    time_class: g.time_class, rules: g.rules, accuracies: g.accuracies, eco: g.eco,
  };
}

export async function readMonth(url: string): Promise<StoredMonth | null> {
  try {
    return (await run<StoredMonth | undefined>('readonly', (s) => s.get(url))) ?? null;
  } catch (err) {
    console.warn('Saved games could not be read:', err);
    return null;
  }
}

export async function writeMonth(url: string, games: ChessComGame[]): Promise<void> {
  try {
    await run('readwrite', (s) => s.put({ url, games: games.map(slim), savedAt: Date.now() }));
  } catch (err) {
    console.warn('Games could not be saved:', err);
  }
}

/** Whether a saved month can be used as is, because no more games can appear in it. */
export function isSettled(month: StoredMonth): boolean {
  const m = month.url.match(/(\d{4})\/(\d{2})$/);
  if (!m) return false;
  // Date.UTC months are 0-based, so this is the start of the following month
  const monthEnd = Date.UTC(Number(m[1]), Number(m[2]), 1);
  return month.savedAt > monthEnd + DAY_MS && Date.now() - month.savedAt < REFRESH_AFTER_MS;
}

// ── Last session ─────────────────────────────────────────────────────────────

const SESSION_KEY = 'checked-out-session';

export interface SavedSession {
  username: string;
  months: number;
  /** Archive URLs that made up the loaded games. */
  archives: string[];
}

export function readSession(): SavedSession | null {
  try {
    const s = JSON.parse(localStorage.getItem(SESSION_KEY) ?? 'null') as SavedSession | null;
    return s?.username && Array.isArray(s.archives) ? s : null;
  } catch {
    return null;
  }
}

export function writeSession(session: SavedSession): void {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch { /* a refresh just won't restore the games */ }
}

/** Forgets the player and their downloaded games. Saved engine analysis is kept. */
export async function clearSavedGames(): Promise<void> {
  localStorage.removeItem(SESSION_KEY);
  try {
    await run('readwrite', (s) => s.clear());
  } catch (err) {
    console.warn('Saved games could not be cleared:', err);
  }
}
