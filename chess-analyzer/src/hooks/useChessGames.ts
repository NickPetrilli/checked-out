import { useState, useRef, useCallback, useEffect } from 'react';
import type { ChessComGame, ChessComProfile, ChessComStats, ParsedGame } from '../types/chess';
import { getRecentGames, getSavedGames, getPlayerProfile, getPlayerStats } from '../services/chesscom';
import { clearSavedGames, readSession, writeSession } from '../services/gameStore';
import { readHeaders, readMoveCount, readSans } from '../utils/fastPgn';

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
  const headers = readHeaders(raw.pgn ?? '');
  const date = headers['Date']?.replace(/\./g, '-') ?? new Date(raw.end_time * 1000).toISOString().slice(0, 10);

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
    // A game from a set-up position may not start at move 1, so count its moves
    moveCount: headers['FEN'] ? Math.ceil(readSans(raw.pgn).length / 2) : readMoveCount(raw.pgn ?? ''),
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

/** Same games with the same accuracies, so nothing on screen needs to change. */
function sameGames(a: ParsedGame[], b: ParsedGame[]): boolean {
  return a.length === b.length && a.every((g, i) =>
    g.id === b[i].id && g.chesscomAccuracy?.white === b[i].chesscomAccuracy?.white);
}

export default function useChessGames(): UseChessGamesResult {
  const [games, setGames] = useState<ParsedGame[]>([]);
  // A saved session is restored on startup, so begin in the loading state
  const [loading, setLoading] = useState(() => readSession() !== null);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [profile, setProfile] = useState<ChessComProfile | null>(null);
  const [stats, setStats] = useState<ChessComStats | null>(null);
  const [username, setUsername] = useState(() => readSession()?.username ?? '');
  const [selectedGame, setSelectedGame] = useState<ParsedGame | null>(null);

  // Only the latest request may update the page
  const requestRef = useRef(0);

  /** `quiet` refreshes games that are already on screen: no spinner, and failures are ignored. */
  const load = useCallback(async (user: string, months: number, token: number, quiet: boolean) => {
    const current = () => requestRef.current === token;

    // Profile + ratings load alongside the games; failures here are non-fatal.
    void Promise.all([getPlayerProfile(user), getPlayerStats(user)]).then(([p, st]) => {
      if (!current()) return;
      setProfile(p);
      setStats(st);
    });

    try {
      const { games: raw, failedMonths, archives } = await getRecentGames(user, months);
      if (!current()) return;
      const parsed = raw.map(parseGame);
      if (failedMonths.length === 0) writeSession({ username: user, months, archives });
      if (quiet && failedMonths.length > 0) return;
      setGames((prev) => (sameGames(prev, parsed) ? prev : parsed));
      setWarning(failedMonths.length > 0
        ? `Chess.com didn't return games for ${failedMonths.join(', ')}, so they're missing. Load again to retry.`
        : null);
    } catch (err) {
      if (current() && !quiet) setError(err instanceof Error ? err.message : 'Failed to fetch games');
    } finally {
      if (current()) setLoading(false);
    }
  }, []);

  const fetchGames = useCallback(async (user: string, months: number) => {
    const token = ++requestRef.current;
    if (user.toLowerCase() !== username.toLowerCase()) {
      setGames([]);
      setProfile(null);
      setStats(null);
      setSelectedGame(null);
    }
    setLoading(true);
    setError(null);
    setWarning(null);
    setUsername(user);
    await load(user, months, token, false);
  }, [load, username]);

  // Restore the last player after a refresh: saved games first, then a quiet
  // check for anything played since.
  useEffect(() => {
    const session = readSession();
    if (!session) return;
    const token = ++requestRef.current;
    void (async () => {
      const saved = await getSavedGames(session.archives);
      if (requestRef.current !== token) return;
      if (saved) {
        setGames(saved.map(parseGame));
        setLoading(false);
      }
      await load(session.username, session.months, token, saved !== null);
    })();
  }, [load]);

  const selectGame = useCallback((game: ParsedGame) => {
    setSelectedGame(game);
  }, []);

  const clearGames = useCallback(() => {
    requestRef.current++;
    setLoading(false);
    setGames([]);
    setError(null);
    setWarning(null);
    setProfile(null);
    setStats(null);
    setUsername('');
    setSelectedGame(null);
    void clearSavedGames();
  }, []);

  return { games, loading, error, warning, profile, stats, username, selectedGame, fetchGames, selectGame, clearGames };
}
