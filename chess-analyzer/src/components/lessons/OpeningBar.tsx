import { Link } from 'react-router-dom';
import { BookOpen, GraduationCap } from 'lucide-react';
import { lessonForOpening } from '../../lessons';

/** A game's opening name, with a link to its lesson if there is one. */
export default function OpeningBar({ name, className = '' }: { name: string; className?: string }) {
  const lesson = lessonForOpening(name);
  return (
    <div
      className={`shrink-0 flex items-center gap-2 pl-3 pr-1.5 min-h-10 ${className}`}
      style={{ borderBottom: '1px solid rgba(255,255,255,0.06)' }}
    >
      <BookOpen size={14} aria-hidden="true" className="shrink-0" style={{ color: 'var(--move-book)' }} />
      <span className="flex-1 min-w-0 line-clamp-2" style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.3 }}>
        <span className="sr-only">Opening: </span>{name}
      </span>
      {lesson && (
        <Link
          to={`/lessons/${lesson.id}`}
          aria-label={`Open the ${lesson.name} lesson`}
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
