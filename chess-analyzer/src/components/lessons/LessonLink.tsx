import { Link } from 'react-router-dom';
import { GraduationCap } from 'lucide-react';
import type { LessonSource } from '../../lessons';

/** "Learn the …" link to an opening's lesson. */
export default function LessonLink({ lesson }: { lesson: LessonSource }) {
  return (
    <Link
      to={`/lessons/${lesson.id}`}
      className="game-row flex items-center gap-2 rounded-lg px-2 text-xs font-semibold"
      style={{ minHeight: 40, color: 'var(--brand-green)' }}
    >
      <GraduationCap size={16} aria-hidden="true" className="shrink-0" />
      <span className="min-w-0">Lesson: {lesson.name}</span>
    </Link>
  );
}
