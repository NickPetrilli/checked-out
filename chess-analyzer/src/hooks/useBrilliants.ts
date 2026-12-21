import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { ParsedGame } from '../types/chess';
import { getScanState, subscribeScan, type ScanState } from '../services/brilliantScanner';
import {
  getCachedAnalysis, getManyCachedAnalyses, onAnalysisSaved,
  type MoveHighlight,
} from '../services/analysisCache';
import { ensureHighlights } from '../services/gameAnalysis';

export function useScanState(): ScanState {
  return useSyncExternalStore(subscribeScan, getScanState, getScanState);
}

export interface HighlightEntry {
  game: ParsedGame;
  highlight: MoveHighlight;
  /** Color the user played in this game (null if the user isn't in it). */
  userColor: 'w' | 'b' | null;
}

export function userColorIn(game: ParsedGame, username: string): 'w' | 'b' | null {
  const u = username.toLowerCase();
  if (game.white.toLowerCase() === u) return 'w';
  if (game.black.toLowerCase() === u) return 'b';
  return null;
}

/**
 * Brilliant / great moves found in the loaded games' saved analyses.
 * Updates live as Game Review or the scanner save new analyses.
 */
export function useHighlightIndex(games: ParsedGame[], username: string) {
  const [byGame, setByGame] = useState<Map<string, MoveHighlight[]>>(new Map());
  const [loading, setLoading] = useState(true);

  const gameById = useMemo(() => new Map(games.map((g) => [g.id, g])), [games]);

  // Initial load of everything already analyzed
  useEffect(() => {
    let alive = true;
    (async () => {
      const recs = await getManyCachedAnalyses(games.map((g) => g.id));
      const next = new Map<string, MoveHighlight[]>();
      let shownAt = performance.now();
      for (const [id, rec] of recs) {
        const game = gameById.get(id);
        if (game) next.set(id, await ensureHighlights(rec, game));
        if (!alive) return;
        // Highlights are recomputed after a rules change, which takes a while
        // for many games: show them as they come
        if (performance.now() - shownAt > 400) {
          setByGame(new Map(next));
          await new Promise((r) => setTimeout(r));
          shownAt = performance.now();
        }
      }
      if (alive) {
        setByGame(next);
        setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [games, gameById]);

  // Live updates
  useEffect(
    () =>
      onAnalysisSaved(async (id) => {
        const game = gameById.get(id);
        if (!game) return;
        const rec = await getCachedAnalysis(id);
        if (!rec) return;
        setByGame((prev) => new Map(prev).set(id, rec.highlights));
      }),
    [gameById],
  );

  const entries = useMemo(() => {
    const out: HighlightEntry[] = [];
    for (const [id, highlights] of byGame) {
      const game = gameById.get(id);
      if (!game) continue;
      const userColor = userColorIn(game, username);
      for (const h of highlights) out.push({ game, highlight: h, userColor });
    }
    // Newest games first, then by move order
    out.sort((a, b) => b.game.date.localeCompare(a.game.date) || a.highlight.ply - b.highlight.ply);
    return out;
  }, [byGame, gameById, username]);

  return { entries, analyzedCount: byGame.size, loading };
}
