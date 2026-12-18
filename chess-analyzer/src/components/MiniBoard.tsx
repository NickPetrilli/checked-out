import { memo } from 'react';
import { defaultPieces } from 'react-chessboard';
import type { PieceRenderObject } from 'react-chessboard';
import ClassificationIcon from './ClassificationIcon';
import type { MoveClass } from '../services/moveClassifier';

interface MiniBoardProps {
  fen: string;
  orientation?: 'white' | 'black';
  lastMove?: [string, string] | null;
  badge?: { square: string; classification: MoveClass } | null;
  light: string;
  dark: string;
  pieces?: PieceRenderObject | null;
}

const FILES = 'abcdefgh';

/** Lightweight static board (no drag/animation) for thumbnails in lists. */
function MiniBoard({ fen, orientation = 'white', lastMove, badge, light, dark, pieces }: MiniBoardProps) {
  const set = pieces ?? defaultPieces;
  const rows = fen.split(' ')[0].split('/');

  // board[rank 8..1][file a..h]
  const board: (string | null)[][] = rows.map((row) => {
    const out: (string | null)[] = [];
    for (const ch of row) {
      if (/\d/.test(ch)) for (let k = 0; k < parseInt(ch, 10); k++) out.push(null);
      else out.push(ch === ch.toUpperCase() ? `w${ch.toUpperCase()}` : `b${ch.toUpperCase()}`);
    }
    return out;
  });

  const squares: React.ReactNode[] = [];
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const rank = orientation === 'white' ? r : 7 - r;
      const file = orientation === 'white' ? f : 7 - f;
      const sq   = `${FILES[file]}${8 - rank}`;
      const isDark = (file + rank) % 2 === 1;
      const code = board[rank]?.[file] ?? null;
      const Piece = code ? set[code as keyof typeof set] : null;
      const isLast = !!lastMove && (lastMove[0] === sq || lastMove[1] === sq);

      squares.push(
        <div key={sq} style={{ position: 'relative', backgroundColor: isDark ? dark : light }}>
          {isLast && (
            <div
              style={{
                position: 'absolute', inset: 0,
                backgroundColor: isDark ? 'rgba(170,162,58,0.55)' : 'rgba(205,210,106,0.6)',
              }}
            />
          )}
          {Piece && (
            <div style={{ position: 'absolute', inset: 0 }}>
              <Piece />
            </div>
          )}
          {badge?.square === sq && (
            <div
              style={{
                position: 'absolute', top: '-22%', right: '-22%', width: '58%', aspectRatio: '1',
                zIndex: 2, containerType: 'inline-size', display: 'flex',
              }}
            >
              <ClassificationIcon c={badge.classification} fluid raised title={false} />
            </div>
          )}
        </div>,
      );
    }
  }

  return (
    <div
      aria-hidden="true"
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(8, 1fr)',
        gridTemplateRows: 'repeat(8, 1fr)',
        aspectRatio: '1',
        width: '100%',
        borderRadius: 4,
        overflow: 'visible',
        boxShadow: '0 4px 14px rgba(0,0,0,0.45)',
      }}
    >
      {squares}
    </div>
  );
}

export default memo(MiniBoard);
