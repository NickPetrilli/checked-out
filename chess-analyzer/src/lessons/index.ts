// The lesson catalogue, and matching a game's opening name to its lesson.

import type { LessonSource } from './types';
import { openGames } from './openGames';
import { semiOpenGames } from './semiOpenGames';
import { queensPawn } from './queensPawn';
import { flankOpenings, indianDefenses } from './indianAndFlank';

export type { LessonLevel, LessonSide, LessonSource } from './types';

export interface LessonGroup {
  title: string;
  note: string;
  lessons: LessonSource[];
}

const [basics, ...openGameLessons] = openGames;

export const LESSON_GROUPS: LessonGroup[] = [
  { title: 'Start here',            note: 'New to openings? Begin with this one.',             lessons: [basics] },
  { title: 'Open Games',            note: '1.e4 e5: both sides meet in the center.',           lessons: openGameLessons },
  { title: 'Semi-Open Games',       note: '1.e4 with any other reply, such as the Sicilian.',  lessons: semiOpenGames },
  { title: "Queen's Pawn Openings", note: '1.d4: gambits, solid defenses and easy systems.',   lessons: queensPawn },
  { title: 'Indian & Other Defenses', note: 'Ways for Black to meet 1.d4 without 1...d5.',     lessons: indianDefenses },
  { title: 'Flank Openings',        note: 'White starts from the side: 1.c4, 1.Nf3 and more.', lessons: flankOpenings },
];

export const LESSONS: LessonSource[] = LESSON_GROUPS.flatMap((g) => g.lessons);

const BY_ID = new Map(LESSONS.map((l) => [l.id, l]));

export function lessonById(id: string | undefined): LessonSource | undefined {
  return id ? BY_ID.get(id) : undefined;
}

/** Challenges in a lesson, counting the one from memory at the end. */
export const challengeCount = (lesson: LessonSource) => lesson.challenges.length + 1;

// ── Opening name → lesson ────────────────────────────────────────────────────

/** Lower case, without accents or punctuation: "Queen's Gambit: Declined" → "queens gambit declined". */
export function plainText(text: string): string {
  return text
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Checked in order; the first match wins, so specific names come before general ones. */
const RULES: [RegExp, string][] = [
  // Named after their first moves, whatever follows
  [/^nimzowitsch larsen|^reti.*(nimzo|nimzowitsch) larsen/, 'nimzowitsch-larsen'],
  [/^kings indian attack|^reti.*kings indian attack/,       'kings-indian-attack'],
  [/^reti|^zukertort opening/,                              'reti-opening'],
  [/^birds? opening/,                                       'birds-opening'],
  [/^english/,                                              'english-opening'],
  // 1.e4 e5
  [/fried liver|traxler|^italian.*two knights(?!.*modern)/, 'two-knights'],
  [/^italian|^giuoco piano|^evans gambit/,                  'italian-game'],
  [/^ruy lopez/,                                            'ruy-lopez'],
  [/^scotch/,                                               'scotch-game'],
  [/^vienna/,                                               'vienna-game'],
  [/^kings gambit/,                                         'kings-gambit'],
  [/^(four|three) knights/,                                 'four-knights'],
  [/^bishops opening/,                                      'bishops-opening'],
  [/^petrovs?\b|^russian game/,                             'petrov-defense'],
  [/^philidor/,                                             'philidor-defense'],
  // 1.e4, other replies
  [/sicilian.*najdorf/,                                     'sicilian-najdorf'],
  [/sicilian.*dragon/,                                      'sicilian-dragon'],
  [/alapin.*sicilian|sicilian.*alapin/,                     'alapin-sicilian'],
  [/closed.*sicilian|sicilian.*(closed|grand prix)/,        'closed-sicilian'],
  [/sicilian/,                                              'sicilian-defense'],
  [/^french/,                                               'french-defense'],
  [/^caro kann/,                                            'caro-kann'],
  [/^scandinavian/,                                         'scandinavian-defense'],
  [/^pirc/,                                                 'pirc-defense'],
  [/^modern defense/,                                       'modern-defense'],
  [/^alekhines?\b/,                                         'alekhine-defense'],
  // 1.d4
  [/london/,                                                'london-system'],
  [/^colle|yusupov rubinstein|^queens pawn.*colle/,         'colle-system'],
  [/^catalan/,                                              'catalan-opening'],
  [/^trompowsky/,                                           'trompowsky-attack'],
  [/^semi slav/,                                            'semi-slav'],
  [/^slav/,                                                 'slav-defense'],
  [/^queens gambit declined|^tarrasch defense/,             'queens-gambit-declined'],
  [/^queens gambit accepted/,                               'queens-gambit-accepted'],
  [/^queens gambit/,                                        'queens-gambit'],
  [/grunfeld defense|^grunfeld/,                            'grunfeld-defense'],
  [/^nimzo indian/,                                         'nimzo-indian'],
  [/^queens indian/,                                        'queens-indian'],
  [/^benko/,                                                'benko-gambit'],
  [/benoni/,                                                'benoni-defense'],
  [/^dutch/,                                                'dutch-defense'],
  [/^kings indian|^indian game.*(east indian|spielmann|kings indian)/, 'kings-indian-defense'],
  // Too general for a lesson of their own
  [/^(kings|queens) pawn|^open game$/,                      'opening-basics'],
];

const matched = new Map<string, LessonSource | null>();

/** The lesson for an opening name from Chess.com or our own detection, or null if there isn't one. */
export function lessonForOpening(name: string | null | undefined): LessonSource | null {
  if (!name) return null;
  let lesson = matched.get(name);
  if (lesson === undefined) {
    const plain = plainText(name);
    lesson = lessonById(RULES.find(([re]) => re.test(plain))?.[1]) ?? null;
    matched.set(name, lesson);
  }
  return lesson;
}
