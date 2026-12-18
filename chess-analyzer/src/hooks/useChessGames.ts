import { useState, useRef, useCallback } from 'react';
import { Chess } from 'chess.js';
import type { ChessComGame, ChessComProfile, ChessComStats, ParsedGame } from '../types/chess';
import { getRecentGames, getPlayerProfile, getPlayerStats } from '../services/chesscom';

function deriveResult(game: ChessComGame): ParsedGame['result'] {
  const { white, black } = game;
  if (white.result === 'win') return 'white';
  if (black.result === 'win') return 'black';
  return 'draw';
}

const COMPUTER_USERNAME_PATTERNS = /computer|stockfish|komodo|leela|bot\b|coach/i;
const COMPUTER_EVENT_PATTERNS    = /computer|coach|lesson|drill|puzzle/i;

function detectGameType(raw: ChessComGame, pgnHeaders: Record<string, string>): ParsedGame['gameType'] {
  const event = pgnHeaders['Event'] ?? '';
  if (COMPUTER_EVENT_PATTERNS.test(event)) return 'computer';

  const white = raw.white.username;
  const black = raw.black.username;
  if (COMPUTER_USERNAME_PATTERNS.test(white) || COMPUTER_USERNAME_PATTERNS.test(black)) {
    return 'computer';
  }

  return 'online';
}

/** "https://www.chess.com/openings/Sicilian-Defense-Najdorf-Variation-6.Be3" → "Sicilian Defense: Najdorf Variation" */
export function openingFromEcoUrl(url: string | undefined): string | undefined {
  if (!url) return undefined;
  const slug = url.split('/openings/')[1];
  if (!slug) return undefined;
  // Drop the trailing move list ("...-3.Nd2-h6-4.Bh4"), which starts at the first "-<digit>."
  const name = slug.split(/(?:-|\.{2,})\d+\.{1,3}/)[0].replace(/-/g, ' ').replace(/\.+$/, '').trim();
  if (!name) return undefined;
  // Chess.com slugs put the variation after the family name; add a colon after common family words
  return name.replace(/^(.*?(?:Opening|Defense|Game|Gambit|Attack|System))\s+(.+)$/, '$1: $2');
}

/**
 * How many plies Chess.com's opening line covers. The ECO URL ends with the
 * book moves: "...-3.Nd2-h6-4.Bh4-c5-5.e3" → through 5.e3 = 9 plies;
 * "...Variation...3...Bf5" → through 3...Bf5 = 6 plies. With no move list the
 * opening name alone covers the first move.
 */
export function bookPliesFromEcoUrl(url: string | undefined): number {
  if (!url) return 0;
  const slug = url.split('/openings/')[1] ?? '';
  const moves = [...slug.matchAll(/(\d+)(\.{1,3})([^-.]+)((?:-[^-.\d][^-.]*)?)/g)];
  if (moves.length === 0) return slug ? 1 : 0;
  const last = moves[moves.length - 1];
  const num = Number(last[1]);
  const blackMove = last[2].length === 3 || !!last[4]; // "3...Bf5" or "3.Nd2-h6"
  return (num - 1) * 2 + (blackMove ? 2 : 1);
}

function parseGame(raw: ChessComGame): ParsedGame {
  let date = new Date(raw.end_time * 1000).toISOString().slice(0, 10);
  let headers: Record<string, string> = {};
  let plies = 0;
  try {
    const chess = new Chess();
    chess.loadPgn(raw.pgn);
    plies = chess.history().length;
    const raw_headers = chess.header();
    headers = Object.fromEntries(
      Object.entries(raw_headers).filter((e): e is [string, string] => e[1] !== null),
    );
    const pgnDate = headers['Date'];
    if (pgnDate) date = pgnDate.replace(/\./g, '-');
  } catch {
    // fall back to end_time-derived date
  }

  const id = raw.url || `${raw.white.username}-${raw.black.username}-${date}`;

  return {
    id,
    white: raw.white.username,
    black: raw.black.username,
    whiteRating: raw.white.rating,
    blackRating: raw.black.rating,
    date,
    pgn: raw.pgn,
    timeControl: raw.time_control,
    result: deriveResult(raw),
    gameType: detectGameType(raw, headers),
    timeClass: raw.time_class,
    chesscomAccuracy: raw.accuracies,
    termination: headers['Termination'],
    openingName: openingFromEcoUrl(raw.eco ?? headers['ECOUrl']),
    bookPlies: bookPliesFromEcoUrl(raw.eco ?? headers['ECOUrl']),
    moveCount: Math.ceil(plies / 2),
    rules: raw.rules,
  };
}

interface UseChessGamesResult {
  games: ParsedGame[];
  loading: boolean;
  error: string | null;
  warning: string | null;
  profile: ChessComProfile | null;
  stats: ChessComStats | null;
  username: string;
  selectedGame: ParsedGame | null;
  fetchGames: (username: string, months: number) => Promise<void>;
  selectGame: (game: ParsedGame) => void;
  clearGames: () => void;
}

export default function useChessGames(): UseChessGamesResult {
  const [games, setGames] = useState<ParsedGame[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [profile, setProfile] = useState<ChessComProfile | null>(null);
  const [stats, setStats] = useState<ChessComStats | null>(null);
  const [username, setUsername] = useState('');
  const [selectedGame, setSelectedGame] = useState<ParsedGame | null>(null);

  const cache = useRef<Map<string, { games: ParsedGame[]; warning: string | null }>>(new Map());

  const fetchGames = useCallback(async (user: string, months: number) => {
    const key = `${user}-${months}`;
    const cached = cache.current.get(key);
    if (cached) {
      setGames(cached.games);
      setWarning(cached.warning);
      setUsername(user);
      return;
    }

    setLoading(true);
    setError(null);
    setWarning(null);
    setUsername(user);

    // Profile + ratings load alongside the games; failures here are non-fatal.
    void Promise.all([getPlayerProfile(user), getPlayerStats(user)]).then(([p, st]) => {
      setProfile(p);
      setStats(st);
    });

    try {
      const { games: raw, failedMonths } = await getRecentGames(user, months);
      const parsed = raw.map(parseGame);
      const warn = failedMonths.length > 0
        ? `Chess.com didn't return games for ${failedMonths.join(', ')}, so they're missing. Reload to try again.`
        : null;
      // Don't cache partial results, so a retry can fill the gap
      if (!warn) cache.current.set(key, { games: parsed, warning: null });
      setGames(parsed);
      setWarning(warn);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch games');
    } finally {
      setLoading(false);
    }
  }, []);

  const selectGame = useCallback((game: ParsedGame) => {
    setSelectedGame(game);
  }, []);

  const clearGames = useCallback(() => {
    setGames([]);
    setError(null);
    setWarning(null);
    setProfile(null);
    setStats(null);
    setUsername('');
    setSelectedGame(null);
    cache.current.clear();
  }, []);

  return { games, loading, error, warning, profile, stats, username, selectedGame, fetchGames, selectGame, clearGames };
}
