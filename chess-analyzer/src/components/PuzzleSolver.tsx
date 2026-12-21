import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Chess } from 'chess.js';
import type { Move, Square } from 'chess.js';
import { Check, ChevronRight, Lightbulb, X as XIcon } from 'lucide-react';
import ChessBoard from './ChessBoard';
import ClassificationIcon from './ClassificationIcon';
import PromotionPicker from './PromotionPicker';
import { attemptMove, judgeMove, type AttemptedMove, type Puzzle } from '../services/puzzles';
import type { PuzzleResult } from '../services/puzzleProgress';
import { playMoveSound } from '../services/sounds';
import type { MoveClass } from '../services/moveClassifier';
import { loadSavedTheme } from '../utils/boardThemes';
import { loadSavedPieceSet } from '../utils/pieceSets';
import { CLASS_META, CLASS_PHRASE } from '../utils/classificationMeta';
import { formatTimeControl } from '../utils/timeControl';

const PIECE_NAME = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };

/** How long a wrong move stays on the board before it's taken back. */
const TAKE_BACK_MS = 900;

type Phase =
  | 'waiting'
  | 'checking'
  | 'wrong'        // wrong move still on the board
  | 'retry'        // wrong move taken back, waiting for another try
  | 'check-failed' // the engine couldn't check the move
  | 'correct'
  | 'solution';

interface Props {
  puzzle: Puzzle;
  /** Called once per puzzle: on the first wrong move, on "Show solution", or when solved. */
  onResult: (result: PuzzleResult) => void;
  /** `answered` is false when the puzzle was skipped untouched. */
  onNext: (answered: boolean) => void;
}

function MoveRow({ label, san, c, win }: { label: string; san: string; c: MoveClass; win: number }) {
  return (
    <div className="flex items-center gap-2" style={{ fontSize: 13 }}>
      <span style={{ color: 'var(--text-secondary)', width: 76, flexShrink: 0 }}>{label}</span>
      <ClassificationIcon c={c} size={18} />
      <span className="move-notation" style={{ color: CLASS_META[c].color, fontWeight: 700, fontSize: 15 }}>{san}</span>
      <span className="ml-auto tabular-nums" style={{ color: 'var(--text-primary)' }}>
        {Math.round(win)}% <span style={{ color: 'var(--text-secondary)' }}>to win</span>
      </span>
    </div>
  );
}

/** One puzzle: the board, feedback and buttons. Remount (via `key`) for each puzzle. */
export default function PuzzleSolver({ puzzle, onResult, onNext }: Props) {
  const [phase,     setPhase]     = useState<Phase>('waiting');
  const [tried,     setTried]     = useState<AttemptedMove | null>(null);
  const [result,    setResult]    = useState<PuzzleResult | null>(null);
  const [hinted,    setHinted]    = useState(false);
  const [selected,  setSelected]  = useState<string | null>(null);
  const [promotion, setPromotion] = useState<{ from: string; to: string } | null>(null);
  const [theme]    = useState(loadSavedTheme);
  const [pieceSet] = useState(loadSavedPieceSet);

  // Bumped to drop a pending engine check or take-back
  const token = useRef(0);
  useEffect(() => () => { token.current++; }, []);

  const chess    = useMemo(() => new Chess(puzzle.fen), [puzzle.fen]);
  const canMove  = phase === 'waiting' || phase === 'retry' || phase === 'check-failed';
  const finished = phase === 'correct' || phase === 'solution';
  const onBoard  = phase === 'waiting' || phase === 'retry' || phase === 'check-failed' ? null : tried;

  const legal = useMemo<Move[]>(
    () => (selected && canMove ? chess.moves({ square: selected as Square, verbose: true }) : []),
    [chess, selected, canMove],
  );
  const legalSquares = useMemo(
    () => legal.map((m) => ({ square: m.to, isCapture: m.isCapture() || m.isEnPassant() })),
    [legal],
  );

  const settle = (r: PuzzleResult) => {
    if (result) return;
    setResult(r);
    onResult(r);
  };

  const play = (move: AttemptedMove) => {
    const mine = ++token.current;
    playMoveSound(move.san);
    setSelected(null);
    setTried(move);

    const finish = (good: boolean) => {
      settle(!good ? 'failed' : hinted ? 'solved-with-hint' : 'solved');
      setPhase(good ? 'correct' : 'wrong');
      if (good) return;
      setTimeout(() => { if (token.current === mine) setPhase('retry'); }, TAKE_BACK_MS);
    };

    const verdict = judgeMove(puzzle, move);
    if (typeof verdict === 'boolean') {
      finish(verdict);
      return;
    }
    setPhase('checking');
    verdict.then(
      (good) => { if (token.current === mine) finish(good); },
      () => { if (token.current === mine) setPhase('check-failed'); },
    );
  };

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
    const move = attemptMove(puzzle, from, to);
    if (move) play(move);
    return !!move;
  };

  const select = useCallback((square: string) => {
    const piece = chess.get(square as Square);
    setSelected(piece && piece.color === chess.turn() ? square : null);
  }, [chess]);

  const hintSquare = puzzle.bestUci.slice(0, 2);

  const clickSquare = (square: string) => {
    if (!canMove) return;
    if (selected && legal.some((m) => m.to === square)) tryMove(selected, square);
    // A hint has already selected its piece, so tapping that piece shouldn't undo it
    else if (selected === square && !(hinted && square === hintSquare)) setSelected(null);
    else select(square);
  };

  const showHint = () => {
    setHinted(true);
    setSelected(hintSquare);
  };

  const showSolution = () => {
    const best = attemptMove(puzzle, puzzle.bestUci.slice(0, 2), puzzle.bestUci.slice(2, 4), puzzle.bestUci[4]);
    if (!best) return;
    token.current++;
    setSelected(null);
    setPromotion(null);
    playMoveSound(best.san);
    setTried(best);
    settle('failed');
    setPhase('solution');
  };

  // ── Text ───────────────────────────────────────────────────────────────────

  const { game } = puzzle;
  const side      = puzzle.color === 'w' ? 'White' : 'Black';
  const opponent  = puzzle.color === 'w' ? game.black : game.white;
  const oppRating = puzzle.color === 'w' ? game.blackRating : game.whiteRating;
  const isBest    = tried?.uci === puzzle.bestUci;
  const hintPiece = chess.get(hintSquare as Square);
  const wrong     = phase === 'wrong' || phase === 'retry';

  const accent = phase === 'correct' ? 'var(--move-best)' : wrong ? 'var(--move-blunder)' : 'var(--text-accent)';

  let headline: string;
  if (phase === 'checking')          headline = `Checking ${tried?.san}…`;
  else if (phase === 'check-failed') headline = `Couldn't check ${tried?.san}`;
  else if (phase === 'correct')      headline = `${tried?.san} is correct!`;
  else if (phase === 'solution')     headline = `The best move was ${puzzle.bestSan}`;
  else if (wrong)                    headline = tried?.uci === puzzle.playedUci
    ? `${tried.san} is what you played. Try again`
    : `${tried?.san} isn't it. Try again`;
  else                               headline = `Find a better move for ${side}`;

  let detail: string;
  if (phase === 'check-failed') detail = 'The chess engine had a problem. Try the move again or play another.';
  else if (finished && result === 'failed') detail = 'This one will come back later for another try.';
  else if (phase === 'correct') detail = isBest
    ? "That's the engine's top move."
    : `The engine's top choice was ${puzzle.bestSan}, but yours is about as good.`;
  else if (hinted && hintPiece) detail = `Hint: move the ${PIECE_NAME[hintPiece.type]} on ${hintSquare}.`;
  else detail = `In the game, ${puzzle.playedSan} ${CLASS_PHRASE[puzzle.kind].replace(/^is/, 'was')}.`;

  const badge = onBoard && phase !== 'checking'
    ? { square: onBoard.to, classification: (phase === 'wrong' ? 'miss' : isBest ? 'best' : 'excellent') as MoveClass }
    : null;

  const actionStyle = { minHeight: 44, paddingLeft: 8, paddingRight: 8 };

  return (
    <div className="flex flex-col gap-3 min-w-0">
      {/* Which game this is from */}
      <div className="flex items-center gap-2 px-3 sm:px-0 min-w-0" style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
        <ClassificationIcon c={puzzle.kind} size={20} />
        <span className="truncate">
          vs <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{opponent}</span>
          {oppRating > 0 && ` (${oppRating})`}
        </span>
        <span className="ml-auto shrink-0 tabular-nums">
          {[formatTimeControl(game.timeControl), game.date].filter(Boolean).join(' · ')}
        </span>
      </div>

      <div className="relative">
        <ChessBoard
          fen={onBoard?.fenAfter ?? puzzle.fen}
          onMove={tryMove}
          boardOrientation={puzzle.color === 'w' ? 'white' : 'black'}
          lastMoveSquares={onBoard ? [onBoard.from, onBoard.to] : puzzle.lastMove}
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
        {promotion && (
          <PromotionPicker
            color={puzzle.color}
            pieces={pieceSet.pieces ?? null}
            onCancel={() => setPromotion(null)}
            onPick={(piece) => {
              const move = attemptMove(puzzle, promotion.from, promotion.to, piece);
              setPromotion(null);
              if (move) play(move);
            }}
          />
        )}
      </div>

      <div className="flex flex-col gap-3 px-3 sm:px-0">
        <div
          role="status"
          aria-live="polite"
          style={{
            padding: '10px 12px', borderRadius: 8,
            backgroundColor: 'var(--bg-tertiary)',
            border: `1px solid color-mix(in srgb, ${accent} 40%, transparent)`,
            boxShadow: `inset 3px 0 0 ${accent}`,
          }}
        >
          <div className="flex items-center gap-2" style={{ color: accent, fontWeight: 700, fontSize: 15 }}>
            {finished && <Check className="w-4 h-4 shrink-0" strokeWidth={3} aria-hidden="true" />}
            {wrong && <XIcon className="w-4 h-4 shrink-0" strokeWidth={3} aria-hidden="true" />}
            {phase === 'checking' && (
              <span
                aria-hidden="true"
                className="w-3.5 h-3.5 border-2 rounded-full animate-spin shrink-0"
                style={{ borderColor: 'var(--text-secondary)', borderTopColor: 'transparent' }}
              />
            )}
            <span>{headline}</span>
          </div>
          <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 4 }}>{detail}</p>
        </div>

        {/* Kept right under the feedback so Next stays in reach without scrolling */}
        {finished ? (
          <div className="grid grid-cols-2 gap-2">
            <Link
              to={`/analyzer?game=${encodeURIComponent(game.id)}&ply=${puzzle.ply}`}
              className="btn-secondary"
              style={actionStyle}
            >
              Game Review
            </Link>
            <button className="btn-primary" style={actionStyle} onClick={() => onNext(true)}>
              Next <ChevronRight className="w-4 h-4 ml-0.5" aria-hidden="true" />
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-2">
            <button className="btn-secondary" style={actionStyle} onClick={showHint} disabled={!canMove}>
              <Lightbulb className="w-4 h-4 mr-1" aria-hidden="true" /> Hint
            </button>
            <button className="btn-secondary" style={actionStyle} onClick={showSolution}>
              Show solution
            </button>
            <button className="btn-secondary" style={actionStyle} onClick={() => onNext(result !== null)}>
              Next <ChevronRight className="w-4 h-4 ml-0.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {finished && (
          <div className="glass-card explanation-fade-in flex flex-col gap-2 p-3" style={{ borderRadius: 8 }}>
            <MoveRow label="You played" san={puzzle.playedSan} c={puzzle.kind} win={puzzle.winPlayed} />
            <MoveRow label="Best move" san={puzzle.bestSan} c="best" win={puzzle.winBest} />
            {puzzle.bestLine.length > 1 && (
              <p className="move-notation" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                {puzzle.bestLine.join(' ')}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
