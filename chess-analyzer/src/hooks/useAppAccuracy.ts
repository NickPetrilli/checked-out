import { useEffect, useMemo, useState } from 'react';
import type { ParsedGame } from '../types/chess';
import {
  getCachedAnalysis, getManyCachedAnalyses, onAnalysisSaved, type CachedAnalysis,
} from '../services/analysisCache';
import { ratingOpts } from '../services/gameAnalysis';
import { classifyGame, parsePlies, summarizeGame } from '../services/moveClassifier';

type BothSides = { w: number | null; b: number | null };

// Replaying a game to score it takes a few ms, so results are kept for the session.
const computed = new Map<string, { analyzedAt: number; acc: BothSides }>();

function accuracyFor(rec: CachedAnalysis, game: ParsedGame): BothSides {
  const hit = computed.get(rec.gameId);
  if (hit && hit.analyzedAt === rec.analyzedAt) return hit.acc;
  let acc: BothSides = { w: null, b: null };
  try {
    const { plies } = parsePlies(game.pgn);
    const s = summarizeGame(plies, rec.evals, classifyGame(plies, rec.evals, ratingOpts(game)));
    acc = { w: s.w.accuracy, b: s.b.accuracy };
  } catch (err) {
    console.warn(`Couldn't score stored analysis for ${rec.gameId}:`, err);
  }
  computed.set(rec.gameId, { analyzedAt: rec.analyzedAt, acc });
  return acc;
}

/**
 * The user's accuracy by game id, from this app's saved analyses, for games
 * Chess.com has no accuracy for. Same formula as Game Review. Scored in short
 * slices so the page stays responsive, and updated as new analyses are saved.
 */
export default function useAppAccuracy(games: ParsedGame[], username: string): ReadonlyMap<string, number> {
  const [found, setFound] = useState<{ games: ParsedGame[]; map: Map<string, number> } | null>(null);

  const missing = useMemo(
    () => new Map(games.filter((g) => !g.chesscomAccuracy).map((g) => [g.id, g])),
    [games],
  );

  useEffect(() => {
    if (missing.size === 0) return;
    let alive = true;
    const user = username.toLowerCase();
    const map = new Map<string, number>();

    const add = (rec: CachedAnalysis) => {
      const game = missing.get(rec.gameId);
      if (!game) return;
      const acc = accuracyFor(rec, game)[game.white.toLowerCase() === user ? 'w' : 'b'];
      if (acc !== null) map.set(rec.gameId, acc);
    };
    const publish = () => { if (alive) setFound({ games, map: new Map(map) }); };

    void (async () => {
      const recs = await getManyCachedAnalyses([...missing.keys()]);
      let sliceStart = performance.now();
      for (const rec of recs.values()) {
        if (!alive) return;
        add(rec);
        if (performance.now() - sliceStart > 12) {
          await new Promise((r) => setTimeout(r));
          sliceStart = performance.now();
        }
      }
      if (recs.size > 0) publish();
    })();

    const unsubscribe = onAnalysisSaved(async (id) => {
      if (!missing.has(id)) return;
      const rec = await getCachedAnalysis(id);
      if (!rec || !alive) return;
      add(rec);
      publish();
    });

    return () => { alive = false; unsubscribe(); };
  }, [games, missing, username]);

  // Ignore results that belong to a previously loaded set of games
  return useMemo(() => (found?.games === games ? found.map : new Map<string, number>()), [found, games]);
}
