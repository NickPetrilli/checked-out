// What the defender can do after a move in the mate explorer: every legal reply,
// whether it still gets mated and how quickly, or whether it escapes.

import { Chess } from 'chess.js';
import { pooledSearches, withScanPaused } from './gameAnalysis';
import {
  lookForMate, mateScore, otherSide, turnOf,
  type Color, type Look, type Mate, type Search,
} from './mates';
import { moveToUci, terminalEval } from './moveClassifier';

export interface Reply {
  uci: string;
  san: string;
  /** Moves the attacker needs after this reply; null if there's no forced mate. */
  mateIn: number | null;
  /** White's perspective, like every score. */
  score: number;
  /** The play after this reply, in UCI. */
  pv: string[];
}

export interface Defence {
  /** The reply that holds out best. */
  best: string | null;
  /** True if every reply loses to a forced mate, null while that isn't known. */
  forced: boolean | null;
  /** Moves the attacker still needs against the best reply, when `forced`. */
  mateIn: number | null;
  /** Best defence first. Filled in as replies are checked. */
  replies: Reply[];
  complete: boolean;
}

const NODES_POSITION = 500_000;
const NODES_RETRY    = 1_000_000;

function replyNodes(mateIn: number | null): number {
  if (mateIn === null || mateIn > 4) return 200_000;
  return mateIn > 2 ? 120_000 : 60_000;
}

function mateInOne(chess: Chess): string | null {
  const mate = chess.moves({ verbose: true }).find((m) => m.san.endsWith('#'));
  return mate ? moveToUci(mate) : null;
}

/** Escapes first (the most useful one on top), then whatever delays mate longest. */
function byStrength(defender: Color) {
  const sign = defender === 'w' ? 1 : -1;
  return (a: Reply, b: Reply) => sign * (b.score - a.score);
}

async function checkReply(
  search: Search, fen: string, move: { uci: string; san: string }, attacker: Color, forcedIn: number | null,
): Promise<Reply> {
  const chess = new Chess(fen);
  const over  = terminalEval(fen);
  if (over || chess.isDraw()) return { ...move, mateIn: null, score: over?.score ?? 0, pv: [] };

  const quick = mateInOne(chess);
  if (quick) return { ...move, mateIn: 1, score: mateScore(attacker, 1), pv: [quick] };

  let look = await lookForMate(search, fen, replyNodes(forcedIn));
  // The mate is known to be forced, so if it didn't show up or looks longer, look harder
  if (forcedIn !== null && !(look.mate?.side === attacker && look.mate.mateIn <= forcedIn)) look = await lookForMate(search, fen, NODES_RETRY);
  if (look.mate?.side === attacker) {
    return { ...move, mateIn: look.mate.mateIn, score: mateScore(attacker, look.mate.mateIn), pv: look.mate.line };
  }
  // Still nothing: the mate is there all the same, only its line is unknown
  if (forcedIn !== null) return { ...move, mateIn: forcedIn, score: mateScore(attacker, forcedIn), pv: [] };
  return { ...move, mateIn: null, score: look.score, pv: look.pv.slice(0, 6) };
}

/**
 * Works out every defence in a position with the defender to move. `known` is
 * the mate already found there, if any. `onUpdate` gets the picture so far:
 * first the best reply, then the others as they are checked.
 */
export async function studyDefence(
  fen: string,
  known: Mate | null,
  { onUpdate, isCancelled }: { onUpdate: (d: Defence) => void; isCancelled: () => boolean },
): Promise<void> {
  const defender = turnOf(fen);
  const attacker = otherSide(defender);
  const searches = pooledSearches();

  await withScanPaused(async () => {
    let look: Look | null = null;
    if (!known) {
      look = await lookForMate(searches[0], fen, NODES_POSITION);
      if (isCancelled()) return;
    }
    const mate  = known ?? (look?.mate?.side === attacker ? look.mate : null);
    const first = mate?.line[0] ?? look?.pv[0] ?? null;
    const replies: Reply[] = [];
    // A drawn-out search can miss a mate, so "not forced" waits for the replies
    onUpdate({ best: first, forced: mate ? true : null, mateIn: mate?.mateIn ?? null, replies: [], complete: false });

    // The best reply is checked first: it's the one that gets played
    const moves = new Chess(fen).moves({ verbose: true })
      .map((m) => ({ uci: moveToUci(m), san: m.san, fen: m.after }))
      .sort((a, b) => Number(b.uci === first) - Number(a.uci === first));

    let next = 0;
    await Promise.all(searches.map(async (search) => {
      while (next < moves.length && !isCancelled()) {
        const { fen: after, ...move } = moves[next++];
        const reply = await checkReply(search, after, move, attacker, mate?.mateIn ?? null);
        if (isCancelled()) return;
        replies.push(reply);
        replies.sort(byStrength(defender));

        const complete = replies.length === moves.length;
        const escapes  = replies.some((r) => r.mateIn === null);
        const forced   = escapes ? false : complete || mate ? true : null;
        onUpdate({
          best: complete ? replies[0].uci : first,
          forced,
          mateIn: forced ? (complete ? replies[0].mateIn : mate?.mateIn ?? null) : null,
          replies: [...replies],
          complete,
        });
      }
    }));
  });
}

/** The attacker's best continuation from a position that isn't on a known line. */
export function studyAttack(fen: string): Promise<Look> {
  return withScanPaused(() => lookForMate(pooledSearches()[0], fen, NODES_POSITION));
}
