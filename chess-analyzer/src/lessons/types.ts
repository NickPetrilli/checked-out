export type LessonSide = 'white' | 'black';
export type LessonLevel = 'Beginner' | 'Intermediate' | 'Advanced';

/**
 * One challenge, in the short form the lesson files are written in:
 *
 *   setup     Moves from the starting position. A leading ">" continues from
 *             where the previous challenge ended.
 *   solution  The moves to find. With more than one, the learner plays the
 *             first, third, … and the opponent's replies are played for them.
 *   prompt    What the coach asks.
 *   why       What the coach explains once it's solved.
 *   also      Other moves accepted for the first move, separated by spaces.
 */
export type ChallengeSource = [setup: string, solution: string, prompt: string, why: string, also?: string];

export interface LessonSource {
  id: string;
  name: string;
  /** The side the learner plays. */
  side: LessonSide;
  level: LessonLevel;
  /** The moves that define the opening. */
  moves: string;
  tagline: string;
  about: string;
  ideas: string[];
  challenges: ChallengeSource[];
  /** The line to play from memory as the final challenge. */
  recap: string;
}
