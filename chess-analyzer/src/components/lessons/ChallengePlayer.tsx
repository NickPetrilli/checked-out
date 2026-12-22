import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Chess, type Square } from 'chess.js';
import { Check, ChevronRight, Lightbulb, X as XIcon } from 'lucide-react';
import ChessBoard from '../ChessBoard';
import { CoachSays, LessonFrame } from './LessonFrame';
import type { Challenge } from '../../lessons/expand';
import type { LessonSide } from '../../lessons';
import type { ChallengeResult } from '../../services/lessonProgress';
import { playMoveSound, playSound } from '../../services/sounds';
import { loadSavedTheme } from '../../utils/boardThemes';
import { loadSavedPieceSet } from '../../utils/pieceSets';

const PIECE_NAME = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };

const INTRO_MS     = 500; // before the opponent's last move is shown
const REPLY_MS     = 600; // before the opponent answers
const TAKE_BACK_MS = 900; // how long a wrong move stays on the board

type Phase =
  | 'intro'    // about to show the opponent's last move
  | 'waiting'
  | 'wrong'    // wrong move still on the board
  | 'replying' // opponent is about to answer
  | 'done';

interface Position { fen: string; san: string; from: string; to: string }

interface Props {
  challenge: Challenge;
  side: LessonSide;
  isLast: boolean;
  /** Called once, when the challenge is finished. */
  onResult: (result: ChallengeResult) => void;
  onNext: () => void;
  header: ReactNode;
  footer: ReactNode;
}

function playFrom(fen: string, move: string | { from: string; to: string; promotion: string }): Position | null {
  try {
    const chess = new Chess(fen);
    const m = chess.move(move);
    return { fen: chess.fen(), san: m.san, from: m.from, to: m.to };
  } catch {
    return null;
  }
}

/** "1. e4 e5 2. Nf3" */
function numbered(moves: string[]): string {
  return moves.map((san, i) => (i % 2 === 0 ? `${i / 2 + 1}. ${san}` : san)).join(' ');
}

/** One challenge: board, coach and buttons. Remount (via `key`) for each one. */
export default function ChallengePlayer({ challenge, side, isLast, onResult, onNext, header, footer }: Props) {
  const { fen, intro, solution, also } = challenge;

  const [phase,    setPhase]    = useState<Phase>(intro ? 'intro' : 'waiting');
  /** Moves of the solution on the board. */
  const [step,     setStep]     = useState(0);
  /** A move that isn't part of the solution: a wrong one, or another accepted answer. */
  const [other,    setOther]    = useState<Position | null>(null);
  const [missed,   setMissed]   = useState<string | null>(null);
  const [helped,   setHelped]   = useState(false);
  /** The coach played the last move for the learner. */
  const [told,     setTold]     = useState(false);
  const [hinted,   setHinted]   = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [theme]    = useState(loadSavedTheme);
  const [pieceSet] = useState(loadSavedPieceSet);

  /** The position after each move of the solution. */
  const line = useMemo(() => {
    const out: Position[] = [];
    let at = fen;
    for (const san of solution) {
      const next = playFrom(at, san);
      if (!next) break;
      out.push(next);
      at = next.fen;
    }
    return out;
  }, [fen, solution]);

  const base    = step === 0 ? fen : line[step - 1].fen;
  const chess   = useMemo(() => new Chess(base), [base]);
  const canMove = phase === 'waiting';
  const target  = line[step];

  const finish = (withHelp: boolean) => {
    setPhase('done');
    onResult(withHelp ? 'helped' : 'solved');
    if (challenge.isRecap) playSound('correct');
  };

  /** Plays the next move of the solution: found by the learner, or shown by the coach. */
  const advance = (withHelp: boolean, shownByCoach = false) => {
    setTold(shownByCoach);
    playMoveSound(target.san);
    setSelected(null);
    setHinted(false);
    setMissed(null);
    setHelped(withHelp);
    setStep(step + 1);
    if (step + 1 >= line.length) finish(withHelp);
    else setPhase('replying');
  };

  // Everything that happens on its own after a pause
  useEffect(() => {
    if (phase === 'intro' && intro) {
      const t = setTimeout(() => { playMoveSound(intro.san, true); setPhase('waiting'); }, INTRO_MS);
      return () => clearTimeout(t);
    }
    if (phase === 'wrong') {
      const t = setTimeout(() => { setOther(null); setPhase('waiting'); }, TAKE_BACK_MS);
      return () => clearTimeout(t);
    }
    if (phase === 'replying') {
      const t = setTimeout(() => {
        playMoveSound(line[step].san, true);
        setStep(step + 1);
        setPhase('waiting');
      }, REPLY_MS);
      return () => clearTimeout(t);
    }
  }, [phase, intro, line, step]);

  /** Returns true if the move was played (false makes a dragged piece snap back). */
  const tryMove = (from: string, to: string): boolean => {
    if (!canMove) return false;
    const move = playFrom(base, { from, to, promotion: 'q' });
    if (!move) return false;
    if (move.san === target.san) {
      advance(helped);
      return true;
    }
    playMoveSound(move.san);
    setSelected(null);
    setOther(move);
    if (step === 0 && also.includes(move.san)) {
      finish(helped);
    } else {
      setMissed(move.san);
      setHelped(true);
      setPhase('wrong');
    }
    return true;
  };

  const select = useCallback((square: string) => {
    const piece = chess.get(square as Square);
    setSelected(piece && piece.color === chess.turn() ? square : null);
  }, [chess]);

  const legalSquares = useMemo(
    () => (selected && canMove
      ? chess.moves({ square: selected as Square, verbose: true }).map((m) => ({ square: m.to, isCapture: m.isCapture() || m.isEnPassant() }))
      : []),
    [chess, selected, canMove],
  );

  const clickSquare = (square: string) => {
    if (!canMove) return;
    if (selected && legalSquares.some((m) => m.square === square)) tryMove(selected, square);
    // A hint has already selected its piece, so tapping that piece shouldn't undo it
    else if (selected === square && !(hinted && square === target.from)) setSelected(null);
    else select(square);
  };

  const showHint = () => {
    setHinted(true);
    setHelped(true);
    setSelected(target.from);
  };

  // ── What's on the board ────────────────────────────────────────────────────

  const shown: Position | null = other ?? (step > 0 ? line[step - 1] : intro && { ...intro, fen });
  const boardFen = phase === 'intro' && intro ? intro.fen : shown?.fen ?? fen;
  const played   = phase === 'intro' ? challenge.setup.slice(0, -1) : [...challenge.setup, ...solution.slice(0, step)];

  const badge = (phase === 'wrong' || phase === 'done') && shown
    ? { square: shown.to, classification: phase === 'wrong' ? 'miss' as const : other ? 'excellent' as const : 'best' as const }
    : null;

  // ── What the coach says ────────────────────────────────────────────────────

  let coach: ReactNode;
  if (phase === 'done') {
    const last  = solution[solution.length - 1];
    const title = other ? `${other.san} is good too!` : told ? `The move is ${last}` : `${last} is correct!`;
    coach = (
      <CoachSays
        accent="var(--move-best)"
        title={<><Check size={17} strokeWidth={3} aria-hidden="true" /> {title}</>}
      >
        {other && <p>The move this lesson follows is <strong>{solution[0]}</strong>.</p>}
        <p>{challenge.why}</p>
      </CoachSays>
    );
  } else if (missed) {
    coach = (
      <CoachSays
        accent="var(--move-blunder)"
        title={<><XIcon size={17} strokeWidth={3} aria-hidden="true" /> {missed} isn't the move here</>}
      >
        <p>{hinted ? hintText() : challenge.prompt}</p>
      </CoachSays>
    );
  } else {
    coach = (
      <CoachSays title={step === 0 ? undefined : told ? `The move was ${line[step - (phase === 'replying' ? 1 : 2)].san}. Your turn again.` : 'Good! Keep going.'}>
        <p>{challenge.prompt}</p>
        {hinted && <p style={{ color: 'var(--gold)', fontWeight: 600 }}>{hintText()}</p>}
      </CoachSays>
    );
  }

  function hintText(): string {
    const piece = chess.get(target.from as Square);
    return `Hint: move the ${piece ? PIECE_NAME[piece.type] : 'piece'} on ${target.from}.`;
  }

  const buttonStyle = { minHeight: 44 };

  return (
    <LessonFrame
      header={header}
      footer={footer}
      board={
        <ChessBoard
          fen={boardFen}
          onMove={tryMove}
          boardOrientation={side}
          lastMoveSquares={phase !== 'intro' && shown ? [shown.from, shown.to] : null}
          classificationBadge={badge}
          selectedSquare={canMove ? selected : null}
          legalMoveSquares={legalSquares}
          onSquareClick={clickSquare}
          onDragBegin={select}
          onDragEnd={() => setSelected(null)}
          pieces={pieceSet.pieces}
          darkSquareStyle={{ backgroundColor: theme.dark }}
          lightSquareStyle={{ backgroundColor: theme.light }}
        />
      }
      coach={
        <>
          {coach}
          {phase === 'done' ? (
            <button className="btn-primary w-full" style={buttonStyle} onClick={onNext}>
              {isLast ? 'Finish lesson' : 'Next challenge'} <ChevronRight size={17} className="ml-0.5" aria-hidden="true" />
            </button>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <button className="btn-secondary" style={buttonStyle} onClick={showHint} disabled={!canMove || hinted}>
                <Lightbulb size={16} className="mr-1" aria-hidden="true" /> Hint
              </button>
              <button className="btn-secondary" style={buttonStyle} onClick={() => advance(true, true)} disabled={!canMove}>
                Show move
              </button>
            </div>
          )}
          {played.length > 0 && (
            <p className="move-notation" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{numbered(played)}</p>
          )}
        </>
      }
    />
  );
}
