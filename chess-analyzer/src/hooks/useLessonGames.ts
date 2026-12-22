import { useMemo } from 'react';
import type { ParsedGame } from '../types/chess';
import { lessonForOpening } from '../lessons';

/** The loaded games that belong to each lesson's opening, in the order they were loaded (newest first). */
export function useLessonGames(games: ParsedGame[]): Map<string, ParsedGame[]> {
  return useMemo(() => {
    const byLesson = new Map<string, ParsedGame[]>();
    for (const game of games) {
      if (game.rules && game.rules !== 'chess') continue;
      const lesson = lessonForOpening(game.openingName);
      if (!lesson) continue;
      const list = byLesson.get(lesson.id);
      if (list) list.push(game);
      else byLesson.set(lesson.id, [game]);
    }
    return byLesson;
  }, [games]);
}
