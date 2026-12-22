import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Equal, Minus, Plus, X } from 'lucide-react';
import type { GameFact, Outcome } from '../../utils/insights';
import { formatTimeControl } from '../../utils/timeControl';
import type { LessonSource } from '../../lessons';
import LessonLink from '../lessons/LessonLink';
import TimeClassIcon from '../TimeClassIcon';

const PAGE = 50;

const RESULT: Record<Outcome, { icon: typeof Plus; color: string; label: string }> = {
  win:  { icon: Plus,  color: 'var(--brand-green)',  label: 'Won' },
  loss: { icon: Minus, color: 'var(--move-blunder)', label: 'Lost' },
  draw: { icon: Equal, color: '#8b8580',             label: 'Draw' },
};

interface GamesDialogProps {
  title: string;
  subtitle: string;
  games: GameFact[];
  lesson: LessonSource | null;
  onClose: () => void;
}

/** The games behind an opening row; each one opens in Game Review. */
export default function GamesDialog({ title, subtitle, games, lesson, onClose }: GamesDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const [shown, setShown] = useState(PAGE);

  // A modal <dialog> brings its own focus trap, Escape key and backdrop
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.showModal();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = overflow; el.close(); };
  }, []);

  return (
    <dialog
      ref={ref}
      aria-label={`${title}, ${subtitle}`}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      className="m-auto p-0 rounded-2xl backdrop:bg-black/70"
      style={{
        width: 'min(560px, calc(100vw - 24px))',
        maxWidth: 'none',
        maxHeight: 'min(720px, calc(100dvh - 48px))',
        backgroundColor: 'var(--bg-primary)',
        border: '1px solid rgba(212,168,67,0.3)',
        color: 'var(--text-primary)',
        overflow: 'hidden',
      }}
    >
      <div className="flex flex-col" style={{ maxHeight: 'min(718px, calc(100dvh - 50px))' }}>
        <div className="flex items-start gap-2 pl-4 pr-2 py-2 shrink-0" style={{ borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
          <div className="flex-1 min-w-0 py-1">
            <h3 className="font-bold text-base leading-tight" style={{ color: 'var(--text-accent)' }}>{title}</h3>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>{subtitle}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="btn-icon shrink-0" style={{ width: 40, height: 40 }}>
            <X size={18} />
          </button>
        </div>

        {lesson && (
          <div className="px-2 py-1 shrink-0" style={{ borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
            <LessonLink lesson={lesson} />
          </div>
        )}

        <ul className="overflow-y-auto flex-1 min-h-0">
          {games.slice(0, shown).map((f) => {
            const { icon: Icon, color, label } = RESULT[f.outcome];
            const opponent = f.color === 'white' ? f.game.black : f.game.white;
            const oppRating = f.color === 'white' ? f.game.blackRating : f.game.whiteRating;
            return (
              <li key={f.game.id} style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                <Link
                  to={`/analyzer?game=${encodeURIComponent(f.game.id)}`}
                  className="game-row flex items-center gap-3 px-4 py-2"
                  style={{ minHeight: 48 }}
                >
                  <span
                    role="img"
                    aria-label={label}
                    className="inline-flex items-center justify-center rounded shrink-0"
                    style={{ width: 18, height: 18, backgroundColor: color, color: '#fff' }}
                  >
                    <Icon size={13} strokeWidth={3.5} />
                  </span>
                  <span className="flex flex-col min-w-0 flex-1">
                    <span className="flex gap-1.5 items-baseline text-sm min-w-0">
                      <span className="truncate font-semibold">{opponent}</span>
                      {oppRating > 0 && <span className="text-xs tabular-nums shrink-0" style={{ color: 'var(--text-secondary)' }}>({oppRating})</span>}
                    </span>
                    <span className="flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                      {f.timeClass && <TimeClassIcon tc={f.timeClass} size={12} />}
                      {formatTimeControl(f.game.timeControl)}
                      {f.game.moveCount ? ` · ${f.game.moveCount} moves` : ''}
                    </span>
                  </span>
                  <span className="text-xs shrink-0" style={{ color: 'var(--text-secondary)' }}>
                    {new Date(f.start).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                  </span>
                </Link>
              </li>
            );
          })}
          {shown < games.length && (
            <li>
              <button
                type="button"
                onClick={() => setShown(shown + PAGE)}
                className="game-row w-full text-xs font-semibold cursor-pointer"
                style={{ minHeight: 44, color: 'var(--gold)' }}
              >
                Show more ({(games.length - shown).toLocaleString()} left)
              </button>
            </li>
          )}
        </ul>
      </div>
    </dialog>
  );
}
