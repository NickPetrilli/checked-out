import axios from 'axios';
import type { ChessComGame, ChessComProfile, ChessComStats } from '../types/chess';
import { isSettled, readMonth, writeMonth } from './gameStore';

const BASE_URL = 'https://api.chess.com/pub';

// ── Fetch helper with 429 retry ───────────────────────────────────────────────

async function get<T>(url: string): Promise<T> {
  const attempt = () => axios.get<T>(url).then((r) => r.data);
  try {
    return await attempt();
  } catch (err) {
    if (axios.isAxiosError(err) && err.response?.status === 429) {
      await new Promise((r) => setTimeout(r, 2_000));
      return attempt(); // throws on second failure — caller handles it
    }
    throw err;
  }
}

function apiError(err: unknown, fallback: string): never {
  if (axios.isAxiosError(err)) {
    const status = err.response?.status;
    if (status === 404) throw new Error('Player not found on Chess.com. Check the username.');
    if (status === 429) throw new Error('Chess.com rate limit exceeded. Please wait a moment and try again.');
    if (status && status >= 500) throw new Error('Chess.com is currently unavailable. Try again later.');
    if (err.code === 'ERR_NETWORK' || err.code === 'ECONNABORTED')
      throw new Error('Network error. Check your internet connection.');
  }
  throw new Error(fallback);
}

// ── Public API ────────────────────────────────────────────────────────────────

export async function getPlayerProfile(username: string): Promise<ChessComProfile | null> {
  try {
    return await get<ChessComProfile>(`${BASE_URL}/player/${username}`);
  } catch (err) {
    console.error(`Failed to fetch profile for "${username}":`, err);
    return null;
  }
}

export async function getGameArchives(username: string): Promise<string[]> {
  try {
    const data = await get<{ archives: string[] }>(
      `${BASE_URL}/player/${username}/games/archives`,
    );
    return data.archives;
  } catch (err) {
    apiError(err, 'Failed to load game archives');
  }
}

export async function getPlayerStats(username: string): Promise<ChessComStats | null> {
  try {
    return await get<ChessComStats>(`${BASE_URL}/player/${username}/stats`);
  } catch (err) {
    console.error(`Failed to fetch stats for "${username}":`, err);
    return null;
  }
}

export async function getGamesForMonth(archiveUrl: string): Promise<ChessComGame[]> {
  const data = await get<{ games: ChessComGame[] }>(archiveUrl);
  return data.games ?? [];
}

/** ".../games/2026/12" → "December 2026" */
function archiveLabel(url: string): string {
  const m = url.match(/(\d{4})\/(\d{2})$/);
  if (!m) return url;
  return new Date(Number(m[1]), Number(m[2]) - 1, 1).toLocaleString('en-US', { month: 'long', year: 'numeric' });
}

export interface RecentGamesResult {
  games: ChessComGame[];
  /** Months Chess.com failed to return (e.g. "December 2026"). */
  failedMonths: string[];
  /** Archive URLs of the months that loaded. */
  archives: string[];
}

/** Chess.com may block apps that send many requests at once. */
const MAX_PARALLEL = 4;

/** One month, from this browser when it's already saved and can't have changed. */
async function loadMonth(url: string): Promise<ChessComGame[]> {
  const saved = await readMonth(url);
  if (saved && isSettled(saved)) return saved.games;
  try {
    const games = await getGamesForMonth(url);
    void writeMonth(url, games);
    return games;
  } catch (err) {
    if (saved) return saved.games; // slightly old beats missing
    throw err;
  }
}

export async function getRecentGames(username: string, months: number): Promise<RecentGamesResult> {
  const archives = await getGameArchives(username);
  const recent = archives.slice(-months);
  const results: (ChessComGame[] | null)[] = new Array(recent.length).fill(null);
  let next = 0;
  await Promise.all(Array.from({ length: MAX_PARALLEL }, async () => {
    while (next < recent.length) {
      const i = next++;
      try {
        results[i] = await loadMonth(recent[i]);
      } catch (err) {
        console.error(`Failed to fetch games from "${recent[i]}":`, err);
      }
    }
  }));

  const failedMonths = recent.filter((_, i) => !results[i]).map(archiveLabel);
  const games = results.flatMap((r) => r ?? []);
  if (games.length === 0 && failedMonths.length > 0) {
    throw new Error(`Chess.com couldn't return games for ${failedMonths.join(', ')}. Try again in a moment.`);
  }
  return { games: games.reverse(), failedMonths, archives: recent.filter((_, i) => results[i]) };
}

/** The last session's games from this browser alone, or null if any month is missing. */
export async function getSavedGames(archives: string[]): Promise<ChessComGame[] | null> {
  const months = await Promise.all(archives.map(readMonth));
  if (months.length === 0 || months.some((m) => !m)) return null;
  return months.flatMap((m) => m!.games).reverse();
}
