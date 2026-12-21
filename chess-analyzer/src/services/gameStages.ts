// Splits a game into opening, middlegame and endgame, and grades each stage.
//
// Boundaries come from the position, not from move numbers, using the same
// three signals Lichess uses to divide a game:
//   • how many queens, rooks, bishops and knights are left,
//   • whether a side's back rank has emptied out (development is over),
//   • how far the two armies have run into each other ("contact").

import type { MoveClass, Ply } from './moveClassifier';

export type Stage = 'opening' | 'middlegame' | 'endgame';

export const STAGES: Stage[] = ['opening', 'middlegame', 'endgame'];

export type StageGrades = Record<Stage, MoveClass | null>;

/** Ply index of the first move played in each later stage; null if never reached. */
export interface StageBoundaries {
  middlegame: number | null;
  endgame:    number | null;
}

/** The middlegame starts at or below this many pieces (both sides, kings and pawns excluded). */
const MIDDLEGAME_PIECES = 10;
/** The endgame starts at or below this many. */
const ENDGAME_PIECES = 6;
/** Fewer own pieces than this on a side's back rank (king included) means it has developed. */
const BACK_RANK_MIN = 4;
/** Contact score above which the position counts as a middlegame. */
const CONTACT_MAX = 150;

/** A side needs at least this many moves in a stage to be graded on it. */
export const MIN_STAGE_MOVES = 3;

/**
 * Contact inside one 2×2 block holding `w` white and `b` black men. `y` is the
 * block's lower rank (1–7). Mixed blocks score most, and men far from home
 * score more than men still on their starting squares.
 */
function blockContact(y: number, w: number, b: number): number {
  if (w === 0 && b === 0) return 0;
  if (b === 0) {
    if (w === 1) return 9 - y;
    if (w === 2) return y > 2 ? y : 0;
    return y > 1 ? y + 2 : 0;
  }
  if (w === 0) {
    if (b === 1) return 1 + y;
    if (b === 2) return y < 6 ? 8 - y : 0;
    return y < 7 ? 10 - y : 0;
  }
  if (w === 1 && b === 1) return 5 + Math.abs(4 - y);
  if (w === 2 && b === 1) return 3 + y;
  if (w === 1 && b === 2) return 11 - y;
  if (w === 3) return 4 + y;
  if (b === 3) return 12 - y;
  return 7;
}

interface PositionShape {
  pieces:   number;
  sparse:   boolean;
  contact:  number;
}

function shapeOf(fen: string): PositionShape {
  // rows[0] is rank 1; each cell is a FEN letter or ''.
  const rows = fen.split(' ')[0].split('/').reverse().map((row) =>
    [...row].flatMap((ch) => (/\d/.test(ch) ? Array<string>(Number(ch)).fill('') : [ch])),
  );
  const isWhite = (c: string) => c !== '' && c === c.toUpperCase();
  const isBlack = (c: string) => c !== '' && c === c.toLowerCase();

  const pieces = rows.flat().filter((c) => /[nbrq]/i.test(c)).length;
  const sparse =
    rows[0].filter(isWhite).length < BACK_RANK_MIN ||
    rows[7].filter(isBlack).length < BACK_RANK_MIN;

  let contact = 0;
  for (let r = 0; r < 7; r++) {
    for (let f = 0; f < 7; f++) {
      const block = [rows[r][f], rows[r][f + 1], rows[r + 1][f], rows[r + 1][f + 1]];
      contact += blockContact(r + 1, block.filter(isWhite).length, block.filter(isBlack).length);
    }
  }
  return { pieces, sparse, contact };
}

export function stageBoundaries(plies: Ply[]): StageBoundaries {
  let middlegame: number | null = null;
  for (let i = 0; i < plies.length; i++) {
    const { pieces, sparse, contact } = shapeOf(plies[i].fenBefore);
    if (pieces <= ENDGAME_PIECES) return { middlegame, endgame: i };
    if (middlegame === null && (pieces <= MIDDLEGAME_PIECES || sparse || contact > CONTACT_MAX)) middlegame = i;
  }
  return { middlegame, endgame: null };
}

export function stageOfPly(i: number, { middlegame, endgame }: StageBoundaries): Stage {
  if (endgame !== null && i >= endgame) return 'endgame';
  if (middlegame !== null && i >= middlegame) return 'middlegame';
  return 'opening';
}

// Lowest stage accuracy for each grade. In reviewed games a stage without a
// mistake scores 87 to 98, one with a mistake about 81 to 88, and one with a
// blunder about 67 to 83, so a single slip drops the grade by a step or two.
// Brilliant and Great describe single moves, so a stage tops out at Best.
const GRADES: [number, MoveClass][] = [
  [95, 'best'],
  [88, 'excellent'],
  [80, 'good'],
  [70, 'inaccuracy'],
  [55, 'mistake'],
  [0,  'blunder'],
];

/**
 * Grade for one side in one stage, from the classes and combined accuracy of
 * the moves it played there. Null (shown as a dash) with too few moves to
 * judge; Book when the side never left known theory.
 */
export function gradeStage(classes: MoveClass[], accuracy: number | null): MoveClass | null {
  if (classes.length < MIN_STAGE_MOVES || accuracy === null) return null;
  if (classes.every((c) => c === 'book')) return 'book';
  return GRADES.find(([min]) => accuracy >= min)![1];
}
