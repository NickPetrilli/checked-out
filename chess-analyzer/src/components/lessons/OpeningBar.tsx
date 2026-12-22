import { Link } from 'react-router-dom';
import { BookOpen, GraduationCap } from 'lucide-react';
import { lessonForOpening } from '../../lessons';

/** A game's opening name, with a link to its lesson if there is one. */
export default function OpeningBar({ name, className = '', newTab = false, onOpen }: {
  name: string;
  className?: string;
  /** Open the lesson in a new tab, where leaving the page would lose a game being played. */
  newTab?: boolean;
  /** Runs just before the lesson opens in this tab. */
  onOpen?: () => void;
}) {
  const lesson = lessonForOpening(name);
  return (
    <div
      className={`shrink-0 flex items-center gap-2 pl-3 pr-1.5 min-h-10 phone:min-h-12 ${className}`}
      style={{ borderBottom: '1px solid rgba(255,255,255,0.06)' }}
    >
      <BookOpen size={14} aria-hidden="true" className="shrink-0" style={{ color: 'var(--move-book)' }} />
      <span className="flex-1 min-w-0 line-clamp-2" style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.3 }}>
        <span className="sr-only">Opening: </span>{name}
      </span>
      {lesson && (
        <Link
          to={`/lessons/${lesson.id}`}
          target={newTab ? '_blank' : undefined}
          onClick={(e) => { if (!newTab && !e.ctrlKey && !e.metaKey && !e.shiftKey) onOpen?.(); }}
          aria-label={`Open the ${lesson.name} lesson${newTab ? ' in a new tab' : ''}`}
          title={`Lesson: ${lesson.name}`}
          className="shrink-0 flex items-center gap-1.5 rounded-md px-2.5 min-h-7 phone:min-h-10 text-xs font-semibold hover:brightness-125"
          style={{ color: 'var(--brand-green)', backgroundColor: 'rgba(82,176,68,0.14)', boxShadow: '0 0 0 1px rgba(82,176,68,0.25)' }}
        >
          <GraduationCap size={15} aria-hidden="true" /> Learn
        </Link>
      )}
    </div>
  );
}
