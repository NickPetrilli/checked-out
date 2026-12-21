// Estimated rating for a single game ("you played like a ...").
//
// Chess.com shows a similar number but doesn't publish how it is worked out,
// so this is our own estimate:
//
//   1. Turn the player's accuracy into a level with PLAYS_LIKE.
//   2. Do the same for the accuracy a player of their rating usually gets
//      (USUAL_ACCURACY).
//   3. Move their real rating by half of the difference.
//
// The real rating has to anchor the estimate because accuracy alone says
// little about strength: over about 2,000 games reviewed on Chess.com, median
// accuracy only rose from 71 around 500 to 78 around 2000, while games by
// equally rated players differed by 12 points either way. Going through the
// usual accuracy keeps the estimate centred, so a typical game comes out near
// the player's own rating at every level.
//
// Both curves are on the scale of summarizeGame's accuracy, which reads a few
// points higher than Chess.com's (more in games with low accuracy).
//
// Unrated games (Playground) have nothing to anchor to, so accuracy decides.

type Curve = [x: number, y: number][];

/** Rating → median accuracy, smoothed from those games and our own reviews of a sample of them. */
const USUAL_ACCURACY: Curve = [
  [100, 70], [600, 77], [1000, 80], [1500, 82], [2000, 83.5], [2500, 84.5], [2900, 86.5], [3300, 90],
];

/** Accuracy → level of play. A judgement call, steeper towards perfect play. */
const PLAYS_LIKE: Curve = [
  [40, 100], [60, 400], [73, 700], [80, 1200], [84, 1600], [90, 2150], [95, 2650], [100, 3200],
];

/** How far a full-length game moves the estimate from the real rating to the level played. */
const GAME_WEIGHT = 0.5;
/** Anchor for short unrated games: Chess.com's usual starting level. */
const UNRATED_ANCHOR = 1200;

/** Below either of these, a game is too short to rate. */
const MIN_MOVES = 10;
const MIN_OWN_MOVES = 6;
/** Moves after the opening book at which a game counts in full; shorter games move the estimate less. */
const FULL_GAME_MOVES = 20;

const MIN_RATING = 100;
const MAX_RATING = 3500;

function interpolate(curve: Curve, x: number): number {
  if (x <= curve[0][0]) return curve[0][1];
  for (let i = 1; i < curve.length; i++) {
    const [x1, y1] = curve[i];
    if (x <= x1) {
      const [x0, y0] = curve[i - 1];
      return y0 + ((x - x0) / (x1 - x0)) * (y1 - y0);
    }
  }
  return curve[curve.length - 1][1];
}

export interface GameRatingInput {
  /** Game accuracy, 0–100. */
  accuracy: number | null;
  /** Moves this player made. */
  moves: number;
  /** How many of those were book moves, which say nothing about the player's level. */
  bookMoves: number;
  /** Real ratings; 0 when unknown. */
  rating: number;
  opponentRating: number;
}

/** Estimated rating for one player in one game, to the nearest 50. Null if the game is too short. */
export function estimateGameRating({ accuracy, moves, bookMoves, rating, opponentRating }: GameRatingInput): number | null {
  const ownMoves = moves - bookMoves;
  if (accuracy === null || moves < MIN_MOVES || ownMoves < MIN_OWN_MOVES) return null;

  const length = Math.min(1, ownMoves / FULL_GAME_MOVES);
  const level  = interpolate(PLAYS_LIKE, accuracy);
  // Opponents are usually paired by rating, so theirs is the next best anchor.
  const anchor = rating > 0 ? rating : opponentRating;

  const estimate = anchor > 0
    ? anchor + GAME_WEIGHT * length * (level - interpolate(PLAYS_LIKE, interpolate(USUAL_ACCURACY, anchor)))
    : UNRATED_ANCHOR + length * (level - UNRATED_ANCHOR);

  return Math.round(Math.max(MIN_RATING, Math.min(MAX_RATING, estimate)) / 50) * 50;
}
