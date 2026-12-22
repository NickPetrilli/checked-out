import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Chess } from 'chess.js';
import { CircleCheck, GraduationCap, Search } from 'lucide-react';
import MiniBoard from '../components/MiniBoard';
import { useChessGamesContext } from '../context/ChessGamesContext';
import { useLessonGames } from '../hooks/useLessonGames';
import { LESSON_GROUPS, LESSONS, challengeCount, plainText, type LessonSide, type LessonSource } from '../lessons';
import { lessonStats, useLessonProgress, type LessonProgress } from '../services/lessonProgress';
import { loadSavedTheme } from '../utils/boardThemes';
import { loadSavedPieceSet } from '../utils/pieceSets';

const TOP_PLAYED = 6;

/** The position each opening is known by. */
const THUMBNAILS = new Map<string, { fen: string; lastMove: [string, string] }>();
function thumbnail(lesson: LessonSource) {
  let t = THUMBNAILS.get(lesson.id);
  if (!t) {
    const chess = new Chess();
    let last: [string, string] = ['a1', 'a1'];
    for (const san of lesson.moves.split(' ')) {
      const m = chess.move(san);
      last = [m.from, m.to];
    }
    t = { fen: chess.fen(), lastMove: last };
    THUMBNAILS.set(lesson.id, t);
  }
  return t;
}

/** Everything written in a lesson, so searching "Berlin" finds the Ruy López. */
const SEARCH_TEXT = new Map(LESSONS.map((l) => [l.id, plainText(
  [l.name, l.tagline, l.about, ...l.ideas, ...l.challenges.flatMap(([, , prompt, why]) => [prompt, why])].join(' '),
)]));

// ── Card ─────────────────────────────────────────────────────────────────────

function LessonCard({ lesson, progress, played }: { lesson: LessonSource; progress: LessonProgress; played: number }) {
  const [theme]    = useState(loadSavedTheme);
  const [pieceSet] = useState(loadSavedPieceSet);
  const { done, total, complete } = lessonStats(lesson, progress);
  const { fen, lastMove } = thumbnail(lesson);

  return (
    <Link
      to={`/lessons/${lesson.id}`}
      className="glass-card game-row flex items-center gap-3.5 p-3 min-w-0"
      style={{ borderRadius: 12 }}
    >
      <span className="shrink-0 block" style={{ width: 88 }}>
        <MiniBoard
          fen={fen} lastMove={lastMove} orientation={lesson.side}
          light={theme.light} dark={theme.dark} pieces={pieceSet.pieces}
        />
      </span>
      <span className="flex-1 min-w-0 flex flex-col gap-1">
        <span className="flex items-start gap-1.5 font-bold leading-tight" style={{ fontSize: 15, color: 'var(--text-accent)' }}>
          <span className="min-w-0">{lesson.name}</span>
          {complete && <CircleCheck size={17} role="img" aria-label="Completed" className="shrink-0 mt-px" style={{ color: 'var(--brand-green)' }} />}
        </span>
        <span className="line-clamp-2" style={{ fontSize: 13, lineHeight: 1.35, color: 'var(--text-secondary)' }}>{lesson.tagline}</span>
        <span className="flex flex-wrap items-center gap-x-1.5" style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
          <span
            aria-hidden="true" className="rounded-[2px]"
            style={{ width: 9, height: 9, backgroundColor: lesson.side === 'white' ? '#f4f1ec' : '#1c1a18', border: '1px solid rgba(255,255,255,0.35)' }}
          />
          <span>{lesson.side === 'white' ? 'White' : 'Black'} · {lesson.level} · {done > 0 && !complete ? `${done} of ${total}` : `${total} challenges`}</span>
          {played > 0 && <span style={{ color: 'var(--gold)' }}>{played.toLocaleString()} of your games</span>}
        </span>
        {done > 0 && !complete && (
          <span aria-hidden="true" className="block h-1 rounded-full overflow-hidden mt-0.5" style={{ backgroundColor: 'var(--bg-surface)' }}>
            <span className="block h-full" style={{ width: `${(done / total) * 100}%`, backgroundColor: 'var(--brand-green)' }} />
          </span>
        )}
      </span>
    </Link>
  );
}

function CardSection({ title, note, lessons, progress, playedCount }: {
  title: string; note: string; lessons: LessonSource[]; progress: LessonProgress; playedCount: (id: string) => number;
}) {
  return (
    <section className="flex flex-col gap-3 min-w-0">
      <div>
        <h2 className="font-bold text-lg" style={{ color: 'var(--text-accent)', letterSpacing: '-0.02em' }}>{title}</h2>
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>{note}</p>
      </div>
      <div className="grid gap-3 grid-cols-[minmax(0,1fr)] md:grid-cols-2 xl:grid-cols-3">
        {lessons.map((l) => <LessonCard key={l.id} lesson={l} progress={progress} played={playedCount(l.id)} />)}
      </div>
    </section>
  );
}

// ── Page ─────────────────────────────────────────────────────────────────────

const SIDES: { value: LessonSide | 'all'; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'white', label: 'White' },
  { value: 'black', label: 'Black' },
];

export default function Lessons() {
  const { games } = useChessGamesContext();
  const progress  = useLessonProgress();
  const played    = useLessonGames(games);
  const [query, setQuery] = useState('');
  const [side,  setSide]  = useState<LessonSide | 'all'>('all');

  const search      = plainText(query);
  const playedCount = (id: string) => played.get(id)?.length ?? 0;
  const matches     = (l: LessonSource) => (side === 'all' || l.side === side) && (!search || SEARCH_TEXT.get(l.id)!.includes(search));

  // Searching gives one list, with openings of that name before those that only mention it
  const nameMatches = (l: LessonSource) => plainText(l.name).includes(search);
  const found       = LESSONS.filter(matches);
  const groups      = search
    ? [{
        title: 'Search results', note: `${found.length} ${found.length === 1 ? 'lesson' : 'lessons'}`,
        lessons: [...found.filter(nameMatches), ...found.filter((l) => !nameMatches(l))],
      }].filter((g) => g.lessons.length > 0)
    : LESSON_GROUPS.map((g) => ({ ...g, lessons: g.lessons.filter(matches) })).filter((g) => g.lessons.length > 0);

  // Openings the user meets most; the general lesson has its own spot
  const mostPlayed = useMemo(
    () => LESSONS
      .filter((l) => l.id !== 'opening-basics' && played.has(l.id))
      .sort((a, b) => played.get(b.id)!.length - played.get(a.id)!.length)
      .slice(0, TOP_PLAYED),
    [played],
  );

  const completed  = LESSONS.filter((l) => lessonStats(l, progress).complete).length;
  const challenges = LESSONS.reduce((n, l) => n + challengeCount(l), 0);

  return (
    <main
      className="wood-grain flex flex-col items-center px-4 sm:px-6 pt-5 sm:pt-8 pb-[calc(32px+env(safe-area-inset-bottom))] min-h-[calc(100dvh-var(--nav-h))]"
      style={{ backgroundColor: 'var(--bg-primary)' }}
    >
      <div className="w-full max-w-6xl flex flex-col gap-7">
        <header className="flex flex-col gap-4">
          <div className="flex items-center gap-4">
            <span
              aria-hidden="true"
              className="shrink-0 flex items-center justify-center rounded-2xl"
              style={{ width: 56, height: 56, background: 'linear-gradient(135deg, var(--brand-green), var(--brand-green-dark))', color: '#fff' }}
            >
              <GraduationCap size={32} />
            </span>
            <div className="min-w-0">
              <h1 className="font-extrabold text-2xl leading-tight" style={{ color: 'var(--text-accent)', letterSpacing: '-0.03em' }}>Opening Lessons</h1>
              <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                {completed > 0
                  ? `${completed} of ${LESSONS.length} openings completed`
                  : `${LESSONS.length} openings, ${challenges} challenges. Do as many as you like each day.`}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <label className="relative flex-1 min-w-[200px] sm:max-w-sm">
              <span className="sr-only">Search lessons</span>
              <Search size={16} aria-hidden="true" className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--text-secondary)' }} />
              <input
                type="search" value={query} onChange={(e) => setQuery(e.target.value)}
                placeholder="Search openings, e.g. Berlin"
                className="input-premium w-full pl-9 pr-3 text-base sm:text-sm" style={{ height: 44 }}
              />
            </label>
            <div role="group" aria-label="Color you play" className="flex rounded-lg overflow-hidden" style={{ border: '1px solid var(--glass-border-subtle)' }}>
              {SIDES.map((s) => (
                <button
                  key={s.value} type="button" aria-pressed={side === s.value} onClick={() => setSide(s.value)}
                  className="px-4 text-sm font-semibold cursor-pointer"
                  style={{
                    height: 42,
                    backgroundColor: side === s.value ? 'rgba(82,176,68,0.18)' : 'rgba(255,255,255,0.04)',
                    color: side === s.value ? 'var(--text-accent)' : 'var(--text-secondary)',
                  }}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>
        </header>

        {!search && side === 'all' && mostPlayed.length > 0 && (
          <CardSection
            title="From your games" note="The openings that come up most in the games you've loaded."
            lessons={mostPlayed} progress={progress} playedCount={playedCount}
          />
        )}
        {groups.map((g) => (
          <CardSection key={g.title} title={g.title} note={g.note} lessons={g.lessons} progress={progress} playedCount={playedCount} />
        ))}
        {groups.length === 0 && (
          <div className="flex flex-col items-center gap-3 py-12 text-center">
            <p style={{ color: 'var(--text-secondary)' }}>No lessons match your search.</p>
            <button className="btn-secondary" style={{ minHeight: 44 }} onClick={() => { setQuery(''); setSide('all'); }}>Show all lessons</button>
          </div>
        )}
      </div>
    </main>
  );
}
