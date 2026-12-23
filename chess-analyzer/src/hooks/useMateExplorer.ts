import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess, DEFAULT_POSITION } from 'chess.js';
import type { Move, Square } from 'chess.js';
import { studyAttack, studyDefence, type Defence, type Reply } from '../services/mateDefence';
import { mateScore, otherSide, turnOf, type Color, type Mate, type MateChance } from '../services/mates';
import { moveToUci, terminalEval } from '../services/moveClassifier';
import { playMoveSound, playSound } from '../services/sounds';

/** Pause before the opponent answers, so your own move registers first. */
const REPLY_DELAY_MS = 550;

export interface Step {
  uci: string;
  san: string;
  from: string;
  to: string;
  color: Color;
  moveNumber: number;
  /** Position after the move. */
  fen: string;
  /** Set on the attacker's own tries: the mate there was, and the line that went on from there. */
  insteadOf?: { mateIn: number | null; line: Step[] };
  /** A defence the user picked, so not necessarily the best one. */
  picked?: boolean;
}

/** Turns UCI moves into steps, stopping at the first one that isn't legal. */
function stepsFrom(fen: string, ucis: string[]): Step[] {
  const chess = new Chess(fen);
  const steps: Step[] = [];
  try {
    for (const uci of ucis) {
      const moveNumber = chess.moveNumber();
      const m = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
      steps.push({ uci: moveToUci(m), san: m.san, from: m.from, to: m.to, color: m.color, moveNumber, fen: m.after });
    }
  } catch { /* keep what was legal */ }
  return steps;
}

/** What follows a reply, if it's a mate. After an escape there is no line to show. */
const matingPv = (r: Reply | undefined) => (r && r.mateIn !== null ? r.pv : undefined);

interface State {
  chance: MateChance | null;
  /** The moves tried so far, followed by the best play from there when it's known. */
  line: Step[];
  /** How many of them are on the board. */
  at: number;
  /** The defender should answer the move on the board. */
  replying: boolean;
}

const CLOSED: State = { chance: null, line: [], at: 0, replying: false };

/**
 * Plays through a forced mate. The user moves for the attacker, the engine
 * answers with the best defence, and any other defence can be tried instead.
 */
export default function useMateExplorer(soundFlipped: boolean) {
  const [state, setState] = useState<State>(CLOSED);
  const [studies,  setStudies]  = useState<Record<string, Defence>>({});
  /** Positions with the attacker to move where no mate was found: the evaluation. */
  const [noMate,   setNoMate]   = useState<Record<string, number>>({});
  const [failed,   setFailed]   = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [promotion, setPromotion] = useState<{ from: string; to: string } | null>(null);

  const { chance, line, at, replying } = state;
  const attacker = chance?.side ?? 'w';
  const startFen = chance?.fen ?? DEFAULT_POSITION;
  const fen      = at > 0 ? line[at - 1].fen : startFen;
  const chess    = useMemo(() => new Chess(fen), [fen]);
  const toMove   = turnOf(fen);
  const mated    = chess.isCheckmate();
  const over     = mated || !!terminalEval(fen);
  const defending = !over && toMove !== attacker;

  /**
   * Moves the attacker still needs from step `i` on, or null if the line doesn't
   * run to checkmate. The line may go through a weaker defence the user picked,
   * so its length only counts where the best defence hasn't been worked out.
   */
  const last      = line.at(-1);
  const endsMated = !!last && last.color === attacker && last.san.endsWith('#');
  const mateLeft  = (i: number): number | null => {
    if (i === 0 && chance) return chance.mateIn;
    const attacking = (i > 0 ? otherSide(line[i - 1].color) : attacker) === attacker;
    const after     = attacking ? line[i]?.fen : line[i - 1].fen;
    const studied   = after ? studies[after]?.mateIn : null;
    if (studied) return attacking ? studied + 1 : studied;
    return endsMated ? Math.ceil((line.length - i) / 2) : null;
  };

  const close = useCallback(() => setState(CLOSED), []);

  // ── The defence to look at: the one to play now, or the one just played ─────

  const defenceAt  = defending ? at : mated ? at - 2 : over ? null : at - 1;
  const defenceFen = defenceAt !== null && defenceAt > 0 ? line[defenceAt - 1].fen : null;
  const study      = defenceFen ? studies[defenceFen] ?? null : null;

  // The first defence is studied ahead of time, while the user looks at the board
  const studyFen = defenceFen ?? (at === 0 && line[0] && !line[0].san.endsWith('#') ? line[0].fen : null);
  const known = useRef<Mate | null>(null);
  useEffect(() => {
    const i = line.findIndex((s) => s.fen === studyFen);
    const left = i >= 0 && endsMated && !line[i + 1]?.picked ? Math.ceil((line.length - i - 1) / 2) : null;
    known.current = left ? { side: attacker, mateIn: left, line: line.slice(i + 1).map((s) => s.uci) } : null;
  }, [line, studyFen, endsMated, attacker]);

  const finished = useRef(new Set<string>());
  useEffect(() => {
    if (!studyFen || finished.current.has(studyFen)) return;
    let cancelled = false;
    studyDefence(studyFen, known.current, {
      isCancelled: () => cancelled,
      onUpdate: (d) => {
        if (d.complete) finished.current.add(studyFen);
        setStudies((prev) => ({ ...prev, [studyFen]: d }));
      },
    }).catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [studyFen]);

  // ── The defender answers ───────────────────────────────────────────────────

  const best = study?.best ?? null;
  const bestPv = matingPv(study?.replies.find((r) => r.uci === best));

  const answer = useCallback((from: number, uci: string, pv: string[] | undefined, picked = false) => {
    setState((s) => {
      const start = from > 0 ? s.line[from - 1].fen : startFen;
      const keep  = s.line[from]?.uci === uci;
      const [reply, ...rest] = stepsFrom(start, [uci, ...(pv ?? [])]);
      return {
        ...s,
        line: keep ? s.line : [...s.line.slice(0, from), { ...reply, picked }, ...rest],
        at: from + 1,
        replying: false,
      };
    });
    setSelected(null);
  }, [startFen]);

  const waiting = replying && defending;
  useEffect(() => {
    if (!waiting || !best) return;
    const timer = setTimeout(() => {
      const [step] = stepsFrom(fen, [best]);
      if (step) playMoveSound(step.san, (step.color === 'b') !== soundFlipped);
      answer(at, best, bestPv);
    }, REPLY_DELAY_MS);
    return () => clearTimeout(timer);
  }, [waiting, best, bestPv, fen, at, answer, soundFlipped]);

  // ── Off the known line, find out whether the attacker still has a mate ──────

  // A reply already found to escape settles it
  const playedReply = !defending && defenceAt !== null && at > 0 ? study?.replies.find((r) => r.uci === line[at - 1].uci) : undefined;
  const escaped     = playedReply?.mateIn === null ? playedReply.score : noMate[fen];
  const unknown     = !!chance && !over && !defending && !line[at] && escaped === undefined;
  useEffect(() => {
    if (!unknown) return;
    let cancelled = false;
    studyAttack(fen).then((look) => {
      if (cancelled) return;
      if (look.mate?.side === attacker) {
        const rest = stepsFrom(fen, look.mate.line);
        setState((s) => (s.line.length === at ? { ...s, line: [...s.line, ...rest] } : s));
      } else {
        setNoMate((prev) => ({ ...prev, [fen]: look.score }));
      }
    }).catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [unknown, fen, at, attacker]);

  // ── Moves by the user ──────────────────────────────────────────────────────

  const play = (uci: string) => {
    const [step] = stepsFrom(fen, [uci]);
    if (!step) return;
    playMoveSound(step.san, (step.color === 'b') !== soundFlipped);
    setSelected(null);
    setPromotion(null);
    if (defending) {
      answer(at, step.uci, matingPv(study?.replies.find((r) => r.uci === step.uci)), true);
      return;
    }
    const onLine = line[at]?.uci === step.uci;
    setState({
      chance,
      line: onLine ? line : [...line.slice(0, at), { ...step, insteadOf: { mateIn: mateLeft(at), line: line.slice(at) } }],
      at: at + 1,
      replying: true,
    });
  };

  /** Swaps the defender's last (or next) move for another one. */
  const tryReply = (reply: Reply) => {
    if (defenceAt === null || defenceAt < 1) return;
    playMoveSound(reply.san, (otherSide(attacker) === 'b') !== soundFlipped);
    answer(defenceAt, reply.uci, matingPv(reply), true);
  };

  const goTo = (i: number) => {
    const next = Math.max(0, Math.min(i, line.length));
    if (next === at) return;
    if (next === at + 1) playMoveSound(line[at].san, (line[at].color === 'b') !== soundFlipped);
    else playSound('move');
    setSelected(null);
    setPromotion(null);
    // Going back past one of the user's own tries brings back the line it left
    const tried = line.findIndex((s, k) => k >= next && s.insteadOf);
    const back  = tried >= 0 && tried < at ? [...line.slice(0, tried), ...line[tried].insteadOf!.line] : line;
    setState({ chance, line: back, at: next, replying: false });
  };

  const canMove = !over && !waiting;
  const legal = useMemo<Move[]>(
    () => (selected && canMove ? chess.moves({ square: selected as Square, verbose: true }) : []),
    [chess, selected, canMove],
  );

  /** Returns true if the move was played (false makes a dragged piece snap back). */
  const tryMove = (from: string, to: string): boolean => {
    if (!canMove) return false;
    const options = chess.moves({ square: from as Square, verbose: true }).filter((m) => m.to === to);
    if (options.length === 0) return false;
    if (options[0].promotion) {
      setSelected(null);
      setPromotion({ from, to });
      return false; // the picker completes the move
    }
    play(moveToUci(options[0]));
    return true;
  };

  const select = (square: string) => {
    const piece = chess.get(square as Square);
    setSelected(canMove && piece?.color === toMove ? square : null);
  };

  const clickSquare = (square: string) => {
    if (selected && legal.some((m) => m.to === square)) tryMove(selected, square);
    else if (selected === square) setSelected(null);
    else select(square);
  };

  // ── What to show ───────────────────────────────────────────────────────────

  const left   = mated ? 0 : mateLeft(at) ?? (defending && study?.forced ? study.mateIn : null);
  const played = at > 0 ? line[at - 1] : null;
  const score  = left !== null ? mateScore(attacker, left)
    : escaped ?? study?.replies.find((r) => r.uci === (defending ? best : played?.uci))?.score;

  return {
    chance,
    open: (c: MateChance) => {
      setState({ chance: c, line: stepsFrom(c.fen, c.line), at: 0, replying: false });
      setSelected(null);
      setPromotion(null);
      setFailed(false);
    },
    close,
    attacker, line, at, fen, score,
    /** Moves left to mate, or null if there's no mate or it isn't known yet. */
    mateLeft: left,
    mated,
    drawn: over && !mated,
    defending,
    waiting,
    failed,
    /** No forced mate here, and that has been checked. */
    noMate: !over && !defending && !line[at] && escaped !== undefined,
    played,
    /** The attacker's move before the defence being shown. */
    attack: defenceAt !== null && defenceAt > 0 ? line[defenceAt - 1] : null,
    /** The defence played, if it has been. */
    reply: defenceAt !== null && defenceAt < at ? line[defenceAt] : null,
    study,
    play, tryReply, goTo,
    /** Back to the attacker's last decision. */
    takeBack: () => goTo(defending || played?.color === attacker ? at - 1 : at - 2),
    board: {
      lastMove: played ? [played.from, played.to] as [string, string] : null,
      arrow: !defending && !over && line[at] ? { from: line[at].from, to: line[at].to } : null,
      selected,
      legal: legal.map((m) => ({ square: m.to, isCapture: m.isCapture() || m.isEnPassant() })),
      canMove, tryMove, select, clickSquare,
      deselect: () => setSelected(null),
      promotion: promotion && {
        color: toMove,
        pick: (piece: string) => play(`${promotion.from}${promotion.to}${piece}`),
        cancel: () => setPromotion(null),
      },
    },
  };
}

export type MateExplorerState = ReturnType<typeof useMateExplorer>;
