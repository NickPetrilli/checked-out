import { useEffect, useMemo, useState } from 'react';
import type { ParsedGame } from '../types/chess';
import {
  getCachedAnalysis, getManyCachedAnalyses, onAnalysisSaved,
  type CachedAnalysis,
} from '../services/analysisCache';
import { puzzlesFrom, type Puzzle } from '../services/puzzles';
import { userColorIn } from './useBrilliants';

function puzzlesFor(game: ParsedGame, rec: CachedAnalysis, username: string): Puzzle[] {
  const color = userColorIn(game, username);
  return color ? puzzlesFrom(game, rec, color) : [];
}

const nextTask = () => new Promise<void>((resolve) => setTimeout(resolve));

/**
 * Puzzles from the loaded games' saved analyses. The first time, each game's
 * mistakes have to be worked out, so they arrive in batches to keep the page
 * responsive. New ones are added live as the scanner or Game Review save games.
 */
export function usePuzzles(games: ParsedGame[], username: string) {
  const [byGame, setByGame] = useState<Map<string, Puzzle[]>>(new Map());
  const [loading, setLoading] = useState(true);

  const gameById = useMemo(() => new Map(games.map((g) => [g.id, g])), [games]);

  useEffect(() => {
    let alive = true;
    (async () => {
      const recs = await getManyCachedAnalyses([...gameById.keys()]);
      let batch: [string, Puzzle[]][] = [];
      let sliceStart  = performance.now();
      let lastPublish = sliceStart;
      const publish = () => {
        const done = batch;
        batch = [];
        lastPublish = performance.now();
        setByGame((prev) => new Map([...prev, ...done]));
      };
      for (const [id, rec] of recs) {
        if (!alive) return;
        batch.push([id, puzzlesFor(gameById.get(id)!, rec, username)]);
        if (performance.now() - sliceStart > 16) {
          if (performance.now() - lastPublish > 300) publish();
          await nextTask();
          sliceStart = performance.now();
        }
      }
      if (!alive) return;
      publish();
      setLoading(false);
    })();
    return () => { alive = false; };
  }, [gameById, username]);

  useEffect(
    () =>
      onAnalysisSaved(async (id) => {
        const game = gameById.get(id);
        if (!game) return;
        const rec = await getCachedAnalysis(id);
        if (!rec) return;
        const puzzles = puzzlesFor(game, rec, username);
        setByGame((prev) => new Map(prev).set(id, puzzles));
      }),
    [gameById, username],
  );

  const puzzles = useMemo(
    () => [...byGame].filter(([id]) => gameById.has(id)).flatMap(([, ps]) => ps),
    [byGame, gameById],
  );

  return { puzzles, analyzedCount: byGame.size, loading };
}
