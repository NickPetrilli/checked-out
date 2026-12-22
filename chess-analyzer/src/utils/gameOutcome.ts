// Who won a game and how it ended, in words for Game Review.

import { Chess } from 'chess.js';
import type { ParsedGame } from '../types/chess';
import { endingOf, type Ending } from './insights';

export type Color = 'w' | 'b';
export type UserResult = 'win' | 'loss' | 'draw';

export interface GameOutcome {
  /** null for draws and aborted games. */
  winner: Color | null;
  ending: Ending | 'aborted';
  /** Result as seen by the loaded user; null when they aren't one of the players. */
  user: UserResult | null;
  /** "1-0", "0-1", "½-½", or "" for an aborted game */
  score: string;
  /** e.g. "You won by resignation" */
  headline: string;
  /** What happened at the end, e.g. "Hikaru resigned" */
  endTitle: string;
  endDetail: string | null;
  /** The side whose clock ran out, if that ended the game. */
  flagged: Color | null;
}

const WON_BY: Partial<Record<Ending, string>> = {
  checkmate: ' by checkmate', resignation: ' by resignation', time: ' on time', abandoned: ' by abandonment',
};

const DRAWN_BY: Partial<Record<Ending, string>> = {
  repetition: ' by repetition', agreement: ' by agreement', stalemate: ' by stalemate',
  insufficient: ' by insufficient material', fiftyMove: ' by the 50-move rule',
  timeVsInsufficient: ' by timeout vs insufficient material',
};

const pgnTag = (pgn: string, tag: string) => pgn.match(new RegExp(`\\[${tag} "([^"]*)"\\]`))?.[1];

/** The game's outcome, or null for a Playground game that was never finished. */
export function gameOutcome(game: ParsedGame, username: string, finalFen: string): GameOutcome | null {
  const fromPlayground = game.id.startsWith('playground-');
  const me = (fromPlayground ? 'You' : username).toLowerCase();
  const isMe = (c: Color) => !!me && (c === 'w' ? game.white : game.black).toLowerCase() === me;
  const name = (c: Color) => (isMe(c) ? 'You' : c === 'w' ? game.white : game.black);

  const board  = new Chess(finalFen);
  const toMove = board.turn();
  const other  = (c: Color): Color => (c === 'w' ? 'b' : 'w');

  const tag = pgnTag(game.pgn, 'Result') ?? { white: '1-0', black: '0-1', draw: '1/2-1/2' }[game.result];
  let winner: Color | null = tag === '1-0' ? 'w' : tag === '0-1' ? 'b' : null;
  let drawn  = tag === '1/2-1/2';
  // The final position settles checkmate and stalemate, even when the PGN has no result (Free Play)
  const mated = board.isCheckmate();
  const stale = board.isStalemate();
  if (mated) { winner = other(toMove); drawn = false; }
  if (stale) { winner = null; drawn = true; }

  if (!winner && !drawn) {
    if (fromPlayground) return null;
    return {
      winner: null, ending: 'aborted', user: null, score: '', flagged: null,
      headline: 'Game aborted', endTitle: 'Game aborted', endDetail: 'The game was stopped early, so there is no result.',
    };
  }

  const ending = mated ? 'checkmate' : stale ? 'stalemate'
    : endingOf(game.termination ?? pgnTag(game.pgn, 'Termination'), drawn);
  const meColor: Color | null = isMe('w') ? 'w' : isMe('b') ? 'b' : null;

  if (!winner) {
    const flagged = ending === 'timeVsInsufficient' ? toMove : null;
    const title   = ending === 'stalemate' ? 'Stalemate'
      : flagged ? `${name(flagged)} ran out of time`
      : `Draw${DRAWN_BY[ending] ?? ''}`;
    const stuck = name(toMove);
    const detail: Partial<Record<Ending, string>> = {
      stalemate: `${stuck} ${stuck === 'You' ? 'have' : 'has'} no legal move but ${stuck === 'You' ? "aren't" : "isn't"} in check, so the game is a draw.`,
      repetition: 'The same position came up three times.',
      agreement: 'Both players agreed to a draw.',
      insufficient: 'Neither side has enough pieces left to checkmate.',
      fiftyMove: '50 moves passed without a capture or a pawn move.',
      timeVsInsufficient: `It's a draw because ${name(other(toMove)) === 'You' ? "you didn't" : `${name(other(toMove))} didn't`} have enough pieces left to checkmate.`,
    };
    return {
      winner: null, ending, user: meColor ? 'draw' : null, score: '½-½', flagged,
      headline: `Draw${DRAWN_BY[ending] ?? ''}`, endTitle: title, endDetail: detail[ending] ?? null,
    };
  }

  const loser = other(winner);
  const [W, L] = [name(winner), name(loser)];
  const by = WON_BY[ending] ?? '';
  const wins = W === 'You' ? 'You win' : `${W} wins`;
  const endTitle = {
    checkmate: 'Checkmate', resignation: `${L} resigned`, time: `${L} ran out of time`, abandoned: `${L} left the game`,
  }[ending as string] ?? `${W} won`;
  return {
    winner, ending, score: winner === 'w' ? '1-0' : '0-1',
    user: meColor ? (meColor === winner ? 'win' : 'loss') : null,
    headline: L === 'You' ? `You lost${by}` : `${W} won${by}`,
    endTitle,
    endDetail: ending === 'checkmate'
      ? `${L === 'You' ? 'Your' : `${L}'s`} king is in check and can't escape. ${wins}.`
      : `${wins}.`,
    flagged: ending === 'time' ? loser : null,
  };
}

/** Square of a side's king, or null. */
export function kingSquare(fen: string, color: Color): string | null {
  return new Chess(fen).findPiece({ type: 'k', color })[0] ?? null;
}
