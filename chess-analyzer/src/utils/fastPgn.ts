// Lightweight PGN reading for whole game collections. chess.js validates every
// move, which takes 10+ ms a game, so loading a year of games froze the page
// for over a minute. These helpers trust the PGN (Chess.com already validated
// it) and take well under a millisecond a game.
// For a single game that needs FENs or legal moves, use `parsePlies` instead.

type Color = 'w' | 'b';
type PieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';

export interface MoveSquares {
  from: string;
  to: string;
  piece: PieceType;
  color: Color;
}

/** The PGN's [Name "value"] tags. */
export function readHeaders(pgn: string): Record<string, string> {
  const headers: Record<string, string> = {};
  const end = pgn.search(/^\s*(?!\s|\[)/m); // the first line that isn't a tag starts the moves
  const head = end === -1 ? pgn : pgn.slice(0, end);
  for (const m of head.matchAll(/^\s*\[(\w+)\s+"((?:[^"\\]|\\.)*)"\s*\]/gm)) {
    headers[m[1]] = m[2].replace(/\\(.)/g, '$1');
  }
  return headers;
}

/** The moves in SAN, without comments, variations, move numbers or the result. */
export function readSans(pgn: string): string[] {
  let text = pgn.replace(/^\s*\[\w+\s+"(?:[^"\\]|\\.)*"\s*\]\s*$/gm, '').replace(/\{[^}]*\}/g, ' ');
  while (/\([^()]*\)/.test(text)) text = text.replace(/\([^()]*\)/g, ' ');
  return text.match(/O-O(?:-O)?|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?/g) ?? [];
}

// ── Replaying a game to find each move's squares ─────────────────────────────

// Squares are 0–63 with a1 = 0, b1 = 1 … h8 = 63. White pieces are upper case.
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w';
const STRAIGHT = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const DIAGONAL = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const ALL_DIRS = [...STRAIGHT, ...DIAGONAL];
const KNIGHT = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];

const toIndex = (sq: string) => sq.charCodeAt(0) - 97 + (sq.charCodeAt(1) - 49) * 8;
const toSquare = (i: number) => String.fromCharCode(97 + (i % 8)) + String(Math.floor(i / 8) + 1);

function readBoard(fen: string): { board: string[]; turn: Color } {
  const [rows, turn] = fen.split(' ');
  const board: string[] = new Array(64).fill('');
  rows.split('/').forEach((row, r) => {
    let file = 0;
    for (const ch of row) {
      if (ch >= '1' && ch <= '8') file += Number(ch);
      else board[(7 - r) * 8 + file++] = ch;
    }
  });
  return { board, turn: turn === 'b' ? 'b' : 'w' };
}

/** Squares holding `piece` that reach `target` along the given steps. */
function reaching(board: string[], target: number, piece: string, steps: number[][], slides: boolean): number[] {
  const found: number[] = [];
  for (const [df, dr] of steps) {
    let f = (target % 8) + df;
    let r = Math.floor(target / 8) + dr;
    while (f >= 0 && f < 8 && r >= 0 && r < 8) {
      const at = board[r * 8 + f];
      if (at === piece) found.push(r * 8 + f);
      if (at || !slides) break;
      f += df;
      r += dr;
    }
  }
  return found;
}

/** Whether a slider attacks `color`'s king: all that a move can newly expose. */
function kingExposed(board: string[], color: Color): boolean {
  const king = board.indexOf(color === 'w' ? 'K' : 'k');
  if (king < 0) return false;
  const [b, r, q] = color === 'w' ? ['b', 'r', 'q'] : ['B', 'R', 'Q'];
  return reaching(board, king, b, DIAGONAL, true).length > 0
    || reaching(board, king, r, STRAIGHT, true).length > 0
    || reaching(board, king, q, ALL_DIRS, true).length > 0;
}

const MOVES: Record<string, { steps: number[][]; slides: boolean }> = {
  N: { steps: KNIGHT, slides: false },
  B: { steps: DIAGONAL, slides: true },
  R: { steps: STRAIGHT, slides: true },
  Q: { steps: ALL_DIRS, slides: true },
  K: { steps: ALL_DIRS, slides: false },
};

/**
 * From and to squares of every move. Returns null when the game can't be
 * followed, such as Chess960 castling.
 */
export function readMoveSquares(pgn: string): MoveSquares[] | null {
  const { board, turn } = readBoard(readHeaders(pgn)['FEN'] ?? START);
  let color = turn;
  const out: MoveSquares[] = [];

  for (const san of readSans(pgn)) {
    const own = (p: string) => (color === 'w' ? p : p.toLowerCase());

    if (san.startsWith('O-O')) {
      const row  = color === 'w' ? 0 : 56;
      const long = san === 'O-O-O';
      const rook = row + (long ? 0 : 7);
      if (board[row + 4] !== own('K') || board[rook] !== own('R')) return null;
      board[row + 4] = board[rook] = '';
      board[row + (long ? 2 : 6)] = own('K');
      board[row + (long ? 3 : 5)] = own('R');
      out.push({ from: toSquare(row + 4), to: toSquare(row + (long ? 2 : 6)), piece: 'k', color });
    } else {
      const m = san.match(/^([KQRBN]?)([a-h]?)([1-8]?)(x?)([a-h][1-8])(?:=([QRBN]))?$/);
      if (!m) return null;
      const [, letter, file, rank, takes, dest, promo] = m;
      const to = toIndex(dest);
      let from: number;

      if (!letter) {
        const back = color === 'w' ? -8 : 8;
        if (takes) {
          from = Math.floor((to + back) / 8) * 8 + (file.charCodeAt(0) - 97);
          if (!board[to]) board[to + back] = ''; // en passant
        } else {
          from = board[to + back] ? to + back : to + 2 * back;
        }
        if (board[from] !== own('P')) return null;
      } else {
        const piece = own(letter);
        let options = reaching(board, to, piece, MOVES[letter].steps, MOVES[letter].slides).filter(
          (i) => (!file || i % 8 === file.charCodeAt(0) - 97) && (!rank || Math.floor(i / 8) === Number(rank) - 1),
        );
        // SAN leaves out the origin when the other piece is pinned
        if (options.length > 1) {
          options = options.filter((i) => {
            const next = [...board];
            next[to] = piece;
            next[i] = '';
            return !kingExposed(next, color);
          });
        }
        if (options.length !== 1) return null;
        from = options[0];
      }

      board[to] = promo ? own(promo) : board[from];
      board[from] = '';
      out.push({ from: toSquare(from), to: dest, piece: (letter || 'P').toLowerCase() as PieceType, color });
    }
    color = color === 'w' ? 'b' : 'w';
  }
  return out;
}

/** Full moves played, read from the last move number. */
export function readMoveCount(pgn: string): number {
  // The tail is enough: a move and its clock comment take about 30 characters
  const numbers = [...pgn.slice(-300).matchAll(/(?:^|\s)(\d+)\.+\s*(?=[KQRBNOa-h])/g)];
  return numbers.length > 0 ? Number(numbers[numbers.length - 1][1]) : 0;
}
