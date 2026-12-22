// Which lesson challenges the user has done, kept in this browser. Not tied to
// a Chess.com username, since lessons work without loading any games.

import { useSyncExternalStore } from 'react';
import { challengeCount, type LessonSource } from '../lessons';

/** 'solved' = right on the first try; 'helped' = after a wrong move, a hint or the answer. */
export type ChallengeResult = 'solved' | 'helped';

/** Lesson id → challenge index → result. */
export type LessonProgress = Record<string, Record<number, ChallengeResult>>;

const KEY = 'chess-lessons';

function read(): LessonProgress {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return saved && typeof saved === 'object' ? saved as LessonProgress : {};
  } catch {
    return {};
  }
}

let current = read();
const listeners = new Set<() => void>();

function save(next: LessonProgress) {
  current = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch (err) {
    console.warn('Could not save lesson progress:', err);
  }
  for (const fn of listeners) fn();
}

/** Records a result. Solving a challenge first try later on replaces an earlier 'helped'. */
export function recordChallenge(lessonId: string, index: number, result: ChallengeResult): void {
  const lesson = current[lessonId] ?? {};
  if (lesson[index] === 'solved' || lesson[index] === result) return;
  save({ ...current, [lessonId]: { ...lesson, [index]: result } });
}

export function resetLesson(lessonId: string): void {
  const next = { ...current };
  delete next[lessonId];
  save(next);
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

export function useLessonProgress(): LessonProgress {
  return useSyncExternalStore(subscribe, () => current);
}

/** Challenges done in a lesson, and how many of those were right first try. */
export function lessonStats(lesson: LessonSource, progress: LessonProgress) {
  const results = progress[lesson.id] ?? {};
  const total   = challengeCount(lesson);
  let done = 0;
  let firstTry = 0;
  for (let i = 0; i < total; i++) {
    if (results[i]) done++;
    if (results[i] === 'solved') firstTry++;
  }
  return { done, firstTry, total, complete: done === total };
}
