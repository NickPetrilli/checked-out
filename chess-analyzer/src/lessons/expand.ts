import { Chess } from 'chess.js';
import type { LessonSource } from './types';

/** A challenge ready to play. */
export interface Challenge {
  /** Position the learner has to move in. */
  fen: string;
  /** Moves that led to this position. */
  setup: string[];
  /** The opponent's move that led here, and the position before it, so it can be shown being played. */
  intro: { fen: string; san: string; from: string; to: string } | null;
  /** Moves to find, alternating learner and opponent, starting with the learner. */
  solution: string[];
  /** Other accepted answers to the first move. */
  also: string[];
  prompt: string;
  why: string;
  /** The final challenge: the whole line from memory. */
  isRecap: boolean;
}

const split = (moves: string) => moves.split(' ').filter(Boolean);

/** Plays out a lesson's short notation. Throws if a move is illegal. */
export function expandLesson(lesson: LessonSource): Challenge[] {
  const challenges: Challenge[] = [];
  let line: string[] = [];

  const add = (setup: string[], solution: string[], rest: Pick<Challenge, 'also' | 'prompt' | 'why' | 'isRecap'>) => {
    const chess = new Chess();
    let intro: Challenge['intro'] = null;
    setup.forEach((san, i) => {
      const before = chess.fen();
      const m = chess.move(san);
      if (i === setup.length - 1) intro = { fen: before, san: m.san, from: m.from, to: m.to };
    });
    challenges.push({ fen: chess.fen(), setup, intro, solution, ...rest });
  };

  for (const [setup, solution, prompt, why, also] of lesson.challenges) {
    const setupMoves = setup.startsWith('>') ? [...line, ...split(setup.slice(1))] : split(setup);
    const answer = split(solution);
    line = [...setupMoves, ...answer];
    add(setupMoves, answer, { also: split(also ?? ''), prompt, why, isRecap: false });
  }

  // From memory: White starts on move one, Black after White's first move
  const recap = split(lesson.recap);
  const skip  = lesson.side === 'white' ? 0 : 1;
  add(recap.slice(0, skip), recap.slice(skip), {
    also: [],
    prompt: `Now put it together. Play the main line of this lesson from memory. I'll play ${lesson.side === 'white' ? 'Black' : 'White'}.`,
    why: 'You know the main line. Try it in your next game!',
    isRecap: true,
  });
  return challenges;
}
