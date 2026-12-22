import { useMemo, useState } from 'react';
import { Chessboard } from 'react-chessboard';
import type { Arrow, PieceDropHandlerArgs, PieceHandlerArgs, PieceRenderObject, SquareRenderer } from 'react-chessboard';
import ClassificationIcon from './ClassificationIcon';
import type { MoveClass } from '../services/moveClassifier';
import useIsPhone from '../hooks/useIsPhone';

// Dark square when (file_index + rank_index) is even: a1=dark, b1=light, etc.
function isDark(sq: string): boolean {
  return (sq.charCodeAt(0) - 97 + parseInt(sq[1]) - 1) % 2 === 0;
}

interface ChessBoardProps {
  fen?: string;
  onMove?: (from: string, to: string) => boolean;
  bestMoveArrow?: { from: string; to: string } | null;
  darkSquareStyle?: React.CSSProperties;
  lightSquareStyle?: React.CSSProperties;
  boardOrientation?: 'white' | 'black';
  /** Squares [from, to] of the last played move — rendered with a yellow overlay */
  lastMoveSquares?: [string, string] | null;
  /** Badge shown on the destination square of the current move when classified */
  classificationBadge?: { square: string; classification: MoveClass } | null;
  /** Extra badges, e.g. on the kings when the game is over; top-left, clear of the classification badge */
  cornerBadges?: { square: string; badge: React.ReactNode }[];
  /** Square of the currently selected piece — rendered with a green overlay */
  selectedSquare?: string | null;
  /** Legal destination squares for the selected piece */
  legalMoveSquares?: { square: string; isCapture: boolean }[];
  /** Called when the user clicks a square (for click-to-move) */
  onSquareClick?: (square: string) => void;
  /** Called when the user starts dragging a piece (square it came from) */
  onDragBegin?: (square: string) => void;
  /** Called when a drag ends without completing a valid move */
  onDragEnd?: () => void;
  /** Custom piece renderers — null/undefined uses the react-chessboard default */
  pieces?: PieceRenderObject | null;
}

export default function ChessBoard({
  fen,
  onMove,
  bestMoveArrow,
  darkSquareStyle,
  lightSquareStyle,
  boardOrientation = 'white',
  lastMoveSquares,
  classificationBadge,
  cornerBadges,
  selectedSquare,
  legalMoveSquares,
  onSquareClick,
  onDragBegin,
  onDragEnd,
  pieces,
}: ChessBoardProps) {
  const isPhone = useIsPhone();

  // Right-click highlights (Chess.com style). Stored with the FEN they belong
  // to, so they clear automatically when the position changes.
  const [marks, setMarks] = useState<{ fen: string | undefined; squares: string[] }>({ fen, squares: [] });
  const markedSquares = useMemo(() => (marks.fen === fen ? marks.squares : []), [marks, fen]);

  function toggleMark(square: string) {
    setMarks((prev) => {
      const cur = prev.fen === fen ? prev.squares : [];
      return { fen, squares: cur.includes(square) ? cur.filter((q) => q !== square) : [...cur, square] };
    });
  }

  function handleSquareClick(square: string) {
    if (markedSquares.length) setMarks({ fen, squares: [] });
    onSquareClick?.(square);
  }

  function handleDrop({ sourceSquare, targetSquare }: PieceDropHandlerArgs): boolean {
    // Touching a piece starts a drag right away, so a tap ends as a drop on the
    // same square. Treat it as a click to make tap-to-move work on phones.
    if (targetSquare === sourceSquare) {
      handleSquareClick(sourceSquare);
      return false;
    }
    if (!targetSquare || !onMove) {
      onDragEnd?.();
      return false;
    }
    const success = onMove(sourceSquare, targetSquare);
    if (!success) onDragEnd?.();
    return success;
  }

  function handlePieceDrag({ square }: PieceHandlerArgs) {
    if (square) onDragBegin?.(square);
  }

  const arrows: Arrow[] = bestMoveArrow
    ? [{ startSquare: bestMoveArrow.from, endSquare: bestMoveArrow.to, color: 'rgba(0, 128, 0, 0.8)' }]
    : [];

  // Only badges need squareStyles — highlights and selection are rendered inside squareRenderer
  // so they always appear above the board theme colors but beneath the piece.
  const squareStyles = useMemo((): Record<string, React.CSSProperties> => ({}), []);

  const squareRenderer: SquareRenderer = useMemo(
    () =>
      ({ square, children }) => {
        const badge = classificationBadge?.square === square
          ? classificationBadge.classification
          : null;
        const corner = cornerBadges?.find((b) => b.square === square)?.badge;
        const lm        = legalMoveSquares?.find(m => m.square === square) ?? null;
        const isLastMove = lastMoveSquares != null &&
          (lastMoveSquares[0] === square || lastMoveSquares[1] === square);
        const isSelected = selectedSquare === square;
        const isMarked   = markedSquares.includes(square);
        const dotColor   = isDark(square) ? 'rgba(0,0,0,0.3)' : 'rgba(0,0,0,0.2)';

        return (
          <div
            style={{ position: 'relative', width: '100%', height: '100%' }}
          >
            {/* Right-click highlight */}
            {isMarked && (
              <div
                aria-hidden="true"
                style={{
                  position: 'absolute', inset: 0, zIndex: 1, pointerEvents: 'none',
                  backgroundColor: 'rgba(235, 97, 80, 0.8)',
                }}
              />
            )}

            {/* Last-move highlight — rendered before children so piece sits on top */}
            {isLastMove && !isSelected && (
              <div
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  inset: 0,
                  backgroundColor: isDark(square)
                    ? 'rgba(170, 162, 58, 0.45)'
                    : 'rgba(205, 210, 106, 0.45)',
                  pointerEvents: 'none',
                  zIndex: 0,
                }}
              />
            )}

            {/* Selected-piece highlight */}
            {isSelected && (
              <div
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  inset: 0,
                  backgroundColor: 'rgba(20, 85, 30, 0.5)',
                  pointerEvents: 'none',
                  zIndex: 0,
                }}
              />
            )}

            {children}

            {/* Classification badge (Analyzer) — top-right corner, overhanging like chess.com */}
            {badge && (
              <div
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  // Overhang the top-right corner, except on the board's top/right edge
                  top: square[1] === (boardOrientation === 'white' ? '8' : '1') ? '1%' : '-14%',
                  right: square[0] === (boardOrientation === 'white' ? 'h' : 'a') ? '1%' : '-14%',
                  width: '46%',
                  aspectRatio: '1',
                  zIndex: 10,
                  pointerEvents: 'none',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  containerType: 'inline-size',
                }}
              >
                <ClassificationIcon c={badge} fluid raised title={false} />
              </div>
            )}

            {/* Corner badge — top-left, overhanging except on the board's edge */}
            {corner && (
              <div
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  top: square[1] === (boardOrientation === 'white' ? '8' : '1') ? '1%' : '-14%',
                  left: square[0] === (boardOrientation === 'white' ? 'a' : 'h') ? '1%' : '-14%',
                  width: '46%',
                  aspectRatio: '1',
                  zIndex: 10,
                  pointerEvents: 'none',
                  containerType: 'inline-size',
                }}
              >
                {corner}
              </div>
            )}

            {/* Legal move dot — empty destination square */}
            {lm && !lm.isCapture && (
              <div
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  top: '50%',
                  left: '50%',
                  transform: 'translate(-50%, -50%)',
                  width: '33%',
                  height: '33%',
                  borderRadius: '50%',
                  backgroundColor: dotColor,
                  pointerEvents: 'none',
                  zIndex: 2,
                }}
              />
            )}

            {/* Legal move ring — capture destination square */}
            {lm?.isCapture && (
              <div
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  inset: 0,
                  borderRadius: '50%',
                  border: `8px solid ${dotColor}`,
                  pointerEvents: 'none',
                  boxSizing: 'border-box',
                  zIndex: 2,
                }}
              />
            )}
          </div>
        );
      },
    [classificationBadge, cornerBadges, legalMoveSquares, lastMoveSquares, selectedSquare, boardOrientation, markedSquares],
  );

  return (
    <div
      className={`w-full ${onMove ? 'board-live' : 'board-static'}`}
      // A long press is not a right-click: don't mark the square or cancel the drag
      onContextMenuCapture={(e) => {
        if ((e.nativeEvent as PointerEvent).pointerType !== 'touch') return;
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <Chessboard
        options={{
          position: fen ?? 'start',
          boardOrientation,
          onPieceDrop: onMove ? handleDrop : undefined,
          // On phones, a view-only board shouldn't grab the finger that's scrolling
          allowDragging: !!onMove || !isPhone,
          // Not an onClick in squareRenderer: the library cancels clicks after a touch
          onSquareClick: ({ square }) => handleSquareClick(square),
          onPieceDrag: onDragBegin ? handlePieceDrag : undefined,
          arrows,
          squareStyles,
          onSquareRightClick: ({ square }) => toggleMark(square),
          squareRenderer,
          showNotation: true,
          // Notation contrast colors: each square type uses the inverse wood tone
          lightSquareNotationStyle: { color: 'rgba(107, 83, 55, 0.75)', fontSize: 10, fontWeight: 600 },
          darkSquareNotationStyle:  { color: 'rgba(240, 217, 181, 0.75)', fontSize: 10, fontWeight: 600 },
          animationDurationInMs: 150,
          ...(pieces           && { pieces }),
          ...(darkSquareStyle  && { darkSquareStyle }),
          ...(lightSquareStyle && { lightSquareStyle }),
        }}
      />
    </div>
  );
}
