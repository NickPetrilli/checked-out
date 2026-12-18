const START: Record<string, number> = { p: 8, n: 2, b: 2, r: 2, q: 1 };
const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9 };
const ORDER = ['p', 'n', 'b', 'r', 'q'] as const;

export interface MaterialInfo {
  /** Opponent pieces this side has captured, e.g. ['p','p','n'] (Chess.com order). */
  captured: Record<'w' | 'b', string[]>;
  /** Material lead for each side (0 for the side behind). */
  lead: Record<'w' | 'b', number>;
}

/** Captured pieces and material balance from a FEN (Chess.com's player-bar display). */
export function materialFromFen(fen: string): MaterialInfo {
  const counts: Record<'w' | 'b', Record<string, number>> = {
    w: { p: 0, n: 0, b: 0, r: 0, q: 0 },
    b: { p: 0, n: 0, b: 0, r: 0, q: 0 },
  };
  for (const ch of fen.split(' ')[0]) {
    const lower = ch.toLowerCase();
    if (!(lower in START)) continue;
    counts[ch === lower ? 'b' : 'w'][lower]++;
  }

  const capturedBy = (side: 'w' | 'b'): string[] => {
    const opp = side === 'w' ? 'b' : 'w';
    const out: string[] = [];
    for (const t of ORDER) {
      const missing = Math.max(0, START[t] - counts[opp][t]);
      for (let k = 0; k < missing; k++) out.push(t);
    }
    return out;
  };

  const material = (side: 'w' | 'b') => ORDER.reduce((sum, t) => sum + counts[side][t] * VALUE[t], 0);
  const diff = material('w') - material('b');

  return {
    captured: { w: capturedBy('w'), b: capturedBy('b') },
    lead: { w: Math.max(0, diff), b: Math.max(0, -diff) },
  };
}
