export interface EvalResult {
  /** Centipawns from white's perspective. ±(10 000 − n) = forced mate in n. */
  score: number;
  bestMove: string;
  /** Principal variation in UCI notation (empty if unavailable). */
  pv: string[];
}

export interface PVLine {
  rank: number;
  score: number;
  bestMove: string;
  pv: string[];
  depth: number;
}

export interface MultiPVResult {
  lines: PVLine[];
  depth: number;
}

// ── Score parsing ─────────────────────────────────────────────────────────────

/**
 * Parses the `score cp N` / `score mate N` part of a UCI info line and returns
 * it from white's perspective. Mate scores are encoded as ±(10 000 − n) so the
 * distance to mate survives (M1 = 9 999, M5 = 9 995, mated = −10 000).
 */
function parseScore(line: string, fen: string): number | null {
  const flip = fen.split(' ')[1] === 'b' ? -1 : 1;

  const cp = line.match(/score cp (-?\d+)/);
  if (cp) return flip * parseInt(cp[1], 10);

  const mate = line.match(/score mate (-?\d+)/);
  if (mate) {
    const n = parseInt(mate[1], 10);
    const stm = n > 0 ? 10_000 - n : -(10_000 + n); // n ≤ 0 → side to move is mated
    return flip * stm;
  }
  return null;
}

// ── Engine instance ───────────────────────────────────────────────────────────

/**
 * One Stockfish web worker with its own command queue. Commands are chained so
 * only one search runs at a time per worker. Separate instances run in
 * parallel on separate CPU cores (see the analysis pool below).
 */
function createEngine() {
  let worker: Worker | null = null;
  let initPromise: Promise<void> | null = null;
  let chain: Promise<void> = Promise.resolve();

  function waitForLine(w: Worker, predicate: (line: string) => boolean, timeoutMs = 30_000) {
    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        w.removeEventListener('message', handler);
        reject(new Error('Chess engine timed out during initialization.'));
      }, timeoutMs);

      const handler = ({ data }: MessageEvent<string>) => {
        if (typeof data === 'string' && predicate(data)) {
          clearTimeout(timer);
          w.removeEventListener('message', handler);
          resolve();
        }
      };
      w.addEventListener('message', handler);
    });
  }

  function ensureWorker(): Promise<void> {
    if (initPromise) return initPromise;

    initPromise = (async () => {
      const w = new Worker('/stockfish-18-lite-single.js');
      try {
        w.postMessage('uci');
        await waitForLine(w, (l) => l.trim() === 'uciok');
        w.postMessage('isready');
        await waitForLine(w, (l) => l.trim() === 'readyok');
        worker = w;
      } catch (err) {
        w.terminate();
        initPromise = null; // allow retry
        throw err;
      }
    })();

    return initPromise;
  }

  function enqueue<T>(task: () => Promise<T>): Promise<T> {
    const result = chain.then(task);
    chain = result.then(() => {}, () => {});
    return result;
  }

  function runEval(fen: string, limit: string): Promise<EvalResult> {
    return new Promise((resolve, reject) => {
      if (!worker) {
        reject(new Error('Chess engine is not ready.'));
        return;
      }
      const w = worker;
      let lastScore = 0;
      let lastPv: string[] = [];

      const handler = ({ data }: MessageEvent<string>) => {
        if (typeof data !== 'string') return;
        // Only a bound on the score: a search cut off by a node limit can end on one
        if (/\b(lower|upper)bound\b/.test(data)) return;

        const score = parseScore(data, fen);
        if (score !== null) lastScore = score;

        const pvMatch = data.match(/\bpv\s+(.+)/);
        if (pvMatch) lastPv = pvMatch[1].trim().split(/\s+/);

        const bmMatch = data.match(/^bestmove\s+(\S+)/);
        if (bmMatch) {
          w.removeEventListener('message', handler);
          resolve({ score: lastScore, bestMove: bmMatch[1] === '(none)' ? '' : bmMatch[1], pv: lastPv });
        }
      };

      w.addEventListener('message', handler);
      w.postMessage('setoption name UCI_LimitStrength value false');
      w.postMessage('setoption name MultiPV value 1');
      w.postMessage(`position fen ${fen}`);
      w.postMessage(`go ${limit}`);
    });
  }

  function runMultiPV(fen: string, depth: number, numLines: number): Promise<MultiPVResult> {
    return new Promise((resolve, reject) => {
      if (!worker) {
        reject(new Error('Chess engine is not ready.'));
        return;
      }
      const w = worker;
      const lineMap = new Map<number, PVLine>();
      let reachedDepth = 0;

      const handler = ({ data }: MessageEvent<string>) => {
        if (typeof data !== 'string') return;

        const multipvMatch = data.match(/\bmultipv\s+(\d+)/);
        if (multipvMatch) {
          const rank = parseInt(multipvMatch[1], 10);
          const depthMatch = data.match(/\bdepth\s+(\d+)/);
          const lineDepth = depthMatch ? parseInt(depthMatch[1], 10) : 0;
          const score = parseScore(data, fen) ?? 0;
          const pvMatch = data.match(/\bpv\s+(.+)/);
          const pv = pvMatch ? pvMatch[1].trim().split(/\s+/) : [];

          lineMap.set(rank, { rank, score, bestMove: pv[0] ?? '', pv, depth: lineDepth });
          if (lineDepth > reachedDepth) reachedDepth = lineDepth;
        }

        if (/^bestmove/.test(data)) {
          w.removeEventListener('message', handler);
          const sorted = Array.from(lineMap.values())
            .sort((a, b) => a.rank - b.rank)
            .slice(0, numLines);
          resolve({ lines: sorted, depth: reachedDepth });
        }
      };

      w.addEventListener('message', handler);
      w.postMessage('setoption name UCI_LimitStrength value false');
      w.postMessage(`setoption name MultiPV value ${numLines}`);
      w.postMessage(`position fen ${fen}`);
      w.postMessage(`go depth ${depth}`);
    });
  }

  function runBotMove(fen: string, elo: number, skillLevel: number): Promise<string> {
    return new Promise((resolve, reject) => {
      if (!worker) {
        reject(new Error('Chess engine is not ready.'));
        return;
      }
      const w = worker;

      const handler = ({ data }: MessageEvent<string>) => {
        if (typeof data !== 'string') return;
        const bmMatch = data.match(/^bestmove\s+(\S+)/);
        if (bmMatch) {
          w.removeEventListener('message', handler);
          resolve(bmMatch[1] === '(none)' ? '' : bmMatch[1]);
        }
      };

      w.addEventListener('message', handler);
      w.postMessage('setoption name UCI_LimitStrength value true');
      w.postMessage(`setoption name UCI_Elo value ${elo}`);
      w.postMessage(`setoption name Skill Level value ${skillLevel}`);
      w.postMessage('setoption name MultiPV value 1');
      w.postMessage(`position fen ${fen}`);
      w.postMessage('go movetime 100');
    });
  }

  return {
    ready: () => ensureWorker(),
    async evaluate(fen: string, depth = 15): Promise<EvalResult> {
      await ensureWorker();
      return enqueue(() => runEval(fen, `depth ${depth}`));
    },
    /**
     * Searches a fixed number of positions instead of to a fixed depth. Forcing
     * lines are narrow, so this gets far deeper into them (mates included).
     */
    async evaluateNodes(fen: string, nodes: number): Promise<EvalResult> {
      await ensureWorker();
      return enqueue(() => runEval(fen, `nodes ${nodes}`));
    },
    async evaluateMultiPV(fen: string, depth = 18, numLines = 5): Promise<MultiPVResult> {
      await ensureWorker();
      return enqueue(() => runMultiPV(fen, depth, numLines));
    },
    async botMove(fen: string, elo: number, skillLevel: number): Promise<string> {
      await ensureWorker();
      return enqueue(() => runBotMove(fen, elo, skillLevel));
    },
    destroy() {
      worker?.terminate();
      worker = null;
      initPromise = null;
      chain = Promise.resolve();
    },
  };
}

export type Engine = ReturnType<typeof createEngine>;

/** Engine shared by the Analyzer and Playground pages. */
export const mainEngine: Engine = createEngine();

// ── Analysis pool ─────────────────────────────────────────────────────────────

/**
 * How many engines whole-game analysis may use at once. Half the cores are left
 * for the page and the main engine; phones get fewer to limit heat.
 */
export const POOL_SIZE = (() => {
  const half = Math.floor((navigator.hardwareConcurrency || 2) / 2);
  const max  = window.matchMedia('(pointer: coarse)').matches ? 3 : 6;
  return Math.max(1, Math.min(max, half));
})();

const pool: Engine[] = [];

/** Engine number `lane` of the pool, started on first use. */
export function pooledEngine(lane: number): Engine {
  return (pool[lane] ??= createEngine());
}

// ── Public API (main engine) ──────────────────────────────────────────────────

/** Call this on Analyzer mount to pre-warm the engine and surface init errors early. */
export function ensureEngineReady(): Promise<void> {
  return mainEngine.ready();
}

export function evaluatePosition(fen: string, depth = 15): Promise<EvalResult> {
  return mainEngine.evaluate(fen, depth);
}

export function evaluateMultiPV(fen: string, depth = 18, numLines = 5): Promise<MultiPVResult> {
  return mainEngine.evaluateMultiPV(fen, depth, numLines);
}

export function getBotMove(fen: string, elo: number, skillLevel: number): Promise<string> {
  return mainEngine.botMove(fen, elo, skillLevel);
}

export function destroyEngine(): void {
  mainEngine.destroy();
}
