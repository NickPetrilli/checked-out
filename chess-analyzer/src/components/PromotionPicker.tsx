import { defaultPieces } from 'react-chessboard';
import type { PieceRenderObject } from 'react-chessboard';

const CHOICES = [
  ['q', 'queen'], ['r', 'rook'], ['b', 'bishop'], ['n', 'knight'],
] as const;

export type PromotionPiece = (typeof CHOICES)[number][0];

interface Props {
  color: 'w' | 'b';
  /** Custom piece renderers; null uses the board's default set. */
  pieces: PieceRenderObject | null;
  onPick: (piece: PromotionPiece) => void;
  onCancel: () => void;
}

/** Overlay for choosing the promotion piece. The parent must be `position: relative`. */
export default function PromotionPicker({ color, pieces, onPick, onCancel }: Props) {
  return (
    <div
      className="absolute inset-0 z-30 flex items-center justify-center"
      style={{ backgroundColor: 'rgba(0,0,0,0.45)', borderRadius: 4 }}
      onClick={onCancel}
    >
      <div
        role="dialog"
        aria-label="Choose promotion piece"
        className="flex gap-1 p-2 rounded-xl"
        style={{ background: 'rgba(18,10,4,0.95)', border: '1px solid rgba(212,168,67,0.25)', boxShadow: '0 12px 40px rgba(0,0,0,0.7)' }}
        onClick={(e) => e.stopPropagation()}
      >
        {CHOICES.map(([code, name]) => {
          const Piece = (pieces ?? defaultPieces)[`${color}${code.toUpperCase()}`];
          return (
            <button
              key={code}
              onClick={() => onPick(code)}
              aria-label={`Promote to ${name}`}
              className="rounded-lg transition-colors cursor-pointer hover:bg-white/10"
              style={{ width: 64, height: 64, padding: 4 }}
            >
              <Piece />
            </button>
          );
        })}
      </div>
    </div>
  );
}
