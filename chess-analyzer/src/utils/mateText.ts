// Wording for the forced mates in Game Review.

import type { Color } from '../services/mates';

/** How to refer to each side: "You" when it's the loaded user, else the player's name. */
export interface SideNames {
  /** Sides in the order to list them: the user first. */
  order: [Color, Color];
  /** "You" / "Hikaru", to start a sentence */
  subject: (c: Color) => string;
  /** "you" / "Hikaru", inside a sentence */
  object: (c: Color) => string;
  /** "Your" / "Hikaru's" */
  possessive: (c: Color) => string;
  isUser: (c: Color) => boolean;
}

export function sideNames(white: string, black: string, user: Color | null): SideNames {
  const name = (c: Color) => (c === 'w' ? white : black);
  return {
    order: user === 'b' ? ['b', 'w'] : ['w', 'b'],
    subject: (c) => (c === user ? 'You' : name(c)),
    object: (c) => (c === user ? 'you' : name(c)),
    possessive: (c) => (c === user ? 'Your' : `${name(c)}'s`),
    isUser: (c) => c === user,
  };
}

/** "24. Qxh7+ Kxh7 25. Rh3#" */
export function numberedMoves(fen: string, sans: string[]): string {
  const [, turn, , , , fullmove] = fen.split(' ');
  let n = Number(fullmove);
  let white = turn === 'w';
  return sans.map((san, i) => {
    const prefix = white ? `${n}. ` : i === 0 ? `${n}... ` : '';
    if (!white) n++;
    white = !white;
    return prefix + san;
  }).join(' ');
}
