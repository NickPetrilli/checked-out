import { Equal, Minus, Plus } from 'lucide-react';

/** Chess.com archive result square: green +, red −, gray =. */
export default function ResultSquare({ pr, size = 18 }: { pr: 'win' | 'loss' | 'draw'; size?: number }) {
  const bg = pr === 'win' ? 'var(--brand-green)' : pr === 'loss' ? 'var(--move-blunder)' : '#8b8580';
  const Icon = pr === 'win' ? Plus : pr === 'loss' ? Minus : Equal;
  return (
    <span
      className="inline-flex items-center justify-center rounded shrink-0"
      style={{ width: size, height: size, backgroundColor: bg, color: '#fff' }}
      title={pr === 'win' ? 'Won' : pr === 'loss' ? 'Lost' : 'Draw'}
    >
      <Icon size={Math.round(size * 0.72)} strokeWidth={3.5} />
    </span>
  );
}
