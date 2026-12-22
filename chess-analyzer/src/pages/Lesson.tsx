import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Chess } from 'chess.js';
import { ArrowLeft, Check, ChevronRight, RotateCcw, Trophy } from 'lucide-react';
import ChessBoard from '../components/ChessBoard';
import SoundToggle from '../components/SoundToggle';
import ChallengePlayer from '../components/lessons/ChallengePlayer';
import { CoachSays, LessonFrame } from '../components/lessons/LessonFrame';
import { useChessGamesContext } from '../context/ChessGamesContext';
import { useLessonGames } from '../hooks/useLessonGames';
import { LESSONS, lessonById, type LessonSource } from '../lessons';
import { expandLesson } from '../lessons/expand';
import { lessonStats, recordChallenge, resetLesson, useLessonProgress, type ChallengeResult } from '../services/lessonProgress';
import { loadSavedTheme } from '../utils/boardThemes';
import { loadSavedPieceSet } from '../utils/pieceSets';
import type { ParsedGame } from '../types/chess';

const RECENT_GAMES = 3;

/** Board that plays through a line once, for the start and end of a lesson. */
function DemoBoard({ moves, side, stepMs }: { moves: string; side: LessonSource['side']; stepMs: number }) {
  const [theme]    = useState(loadSavedTheme);
  const [pieceSet] = useState(loadSavedPieceSet);
  const positions = useMemo(() => {
    const chess = new Chess();
    const out: { fen: string; last: [string, string] | null }[] = [{ fen: chess.fen(), last: null }];
    for (const san of moves.split(' ')) {
      const m = chess.move(san);
      out.push({ fen: chess.fen(), last: [m.from, m.to] });
    }
    return out;
  }, [moves]);
  const [at, setAt] = useState(stepMs > 0 ? 0 : positions.length - 1);

  useEffect(() => {
    if (at >= positions.length - 1) return;
    const t = setTimeout(() => setAt(at + 1), stepMs);
    return () => clearTimeout(t);
  }, [at, positions, stepMs]);

  return (
    <ChessBoard
      fen={positions[at].fen} lastMoveSquares={positions[at].last} boardOrientation={side}
      pieces={pieceSet.pieces} darkSquareStyle={{ backgroundColor: theme.dark }} lightSquareStyle={{ backgroundColor: theme.light }}
    />
  );
}

/** Numbered steps: done, current and to do. Tapping one jumps to it. */
function Steps({ results, total, current, onJump }: {
  results: Record<number, ChallengeResult>; total: number; current: number | null; onJump: (i: number) => void;
}) {
  return (
    <ol aria-label="Challenges" className="grid gap-1 list-none m-0 p-0" style={{ gridTemplateColumns: `repeat(${Math.ceil(total / 2)}, minmax(0, 1fr))` }}>
      {Array.from({ length: total }, (_, i) => {
        const result = results[i];
        const color  = result === 'solved' ? 'var(--brand-green)' : result === 'helped' ? 'var(--gold)' : 'var(--text-secondary)';
        const state  = result === 'solved' ? 'solved first try' : result === 'helped' ? 'done with help' : 'not done';
        return (
          <li key={i}>
            <button
              type="button" onClick={() => onJump(i)}
              aria-label={`Challenge ${i + 1}, ${state}`} aria-current={current === i ? 'step' : undefined}
              className="w-full rounded-md font-semibold tabular-nums cursor-pointer flex items-center justify-center hover:brightness-125"
              style={{
                height: 36, fontSize: 12.5, color,
                backgroundColor: result ? `color-mix(in srgb, ${color} 16%, var(--bg-tertiary))` : 'var(--bg-tertiary)',
                outline: current === i ? '2px solid var(--text-accent)' : 'none', outlineOffset: -2,
              }}
            >
              {result === 'solved' ? <Check size={15} strokeWidth={3} aria-hidden="true" /> : i + 1}
            </button>
          </li>
        );
      })}
    </ol>
  );
}

/** The user's own games in this opening. */
function YourGames({ games }: { games: ParsedGame[] }) {
  return (
    <section className="glass-card p-3 flex flex-col" style={{ borderRadius: 12 }}>
      <h2 className="px-1 pb-1 text-sm font-bold" style={{ color: 'var(--text-accent)' }}>
        Your games with this opening ({games.length.toLocaleString()})
      </h2>
      {games.slice(0, RECENT_GAMES).map((g) => (
        <Link
          key={g.id} to={`/analyzer?game=${encodeURIComponent(g.id)}`}
          className="game-row flex items-center gap-2 rounded-lg px-1 text-sm" style={{ minHeight: 40 }}
        >
          <span className="flex-1 min-w-0 truncate" style={{ color: 'var(--text-primary)' }}>{g.white} vs {g.black}</span>
          <span className="shrink-0 text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>{g.date}</span>
          <ChevronRight size={15} aria-hidden="true" className="shrink-0" style={{ color: 'var(--text-secondary)' }} />
        </Link>
      ))}
    </section>
  );
}

// ── Lesson ───────────────────────────────────────────────────────────────────

type View = 'intro' | 'finished' | number;

function LessonView({ lesson }: { lesson: LessonSource }) {
  const { games }  = useChessGamesContext();
  const yourGames  = useLessonGames(games).get(lesson.id) ?? [];
  const progress   = useLessonProgress();
  const results    = progress[lesson.id] ?? {};
  const { done, firstTry, total, complete } = lessonStats(lesson, progress);
  const challenges = useMemo(() => expandLesson(lesson), [lesson]);

  const [view,  setView]  = useState<View>('intro');
  const [round, setRound] = useState(0); // remounts the player when the same challenge is replayed

  const go = (next: View) => { setView(next); setRound((r) => r + 1); };

  const firstUndone = challenges.findIndex((_, i) => !results[i]);
  const start = () => go(firstUndone < 0 ? 0 : firstUndone);

  const next = (from: number) => {
    if (from + 1 < total) { go(from + 1); return; }
    // At the end: back to anything skipped along the way, or finish
    go(firstUndone < 0 ? 'finished' : firstUndone);
  };

  const nextLesson = LESSONS[(LESSONS.indexOf(lesson) + 1) % LESSONS.length];
  const index      = typeof view === 'number' ? view : null;

  const header = (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2 min-w-0">
        <Link to="/lessons" aria-label="All lessons" className="btn-icon shrink-0" style={{ width: 40, height: 40 }}>
          <ArrowLeft size={18} aria-hidden="true" />
        </Link>
        <div className="flex-1 min-w-0">
          <h1 className="font-bold leading-tight" style={{ fontSize: 17, color: 'var(--text-accent)' }}>{lesson.name}</h1>
          <p style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
            {index !== null
              ? `Challenge ${index + 1} of ${total}`
              : `You play ${lesson.side === 'white' ? 'White' : 'Black'} · ${lesson.level} · ${total} challenges`}
          </p>
        </div>
        <SoundToggle />
      </div>
      <div
        role="progressbar" aria-label="Lesson progress" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}
        className="h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-surface)' }}
      >
        <div className="h-full transition-all duration-300" style={{ width: `${(done / total) * 100}%`, backgroundColor: 'var(--brand-green)' }} />
      </div>
    </div>
  );

  const steps: ReactNode = <Steps results={results} total={total} current={index} onJump={go} />;
  const buttonStyle = { minHeight: 46 };

  if (index !== null) {
    return (
      <ChallengePlayer
        key={`${index}:${round}`}
        challenge={challenges[index]}
        side={lesson.side}
        isLast={index + 1 === total}
        onResult={(r) => recordChallenge(lesson.id, index, r)}
        onNext={() => next(index)}
        header={header}
        footer={steps}
      />
    );
  }

  const footer = <>{steps}{yourGames.length > 0 && <YourGames games={yourGames} />}</>;

  if (view === 'finished') {
    return (
      <LessonFrame
        header={header}
        board={<DemoBoard key="end" moves={lesson.recap} side={lesson.side} stepMs={0} />}
        coach={
          <>
            <CoachSays accent="var(--gold)" title={<><Trophy size={17} aria-hidden="true" /> Lesson complete!</>}>
              <p>You got {firstTry} of {total} challenges right on the first try. Remember these ideas:</p>
              <Ideas ideas={lesson.ideas} />
            </CoachSays>
            <Link to={`/lessons/${nextLesson.id}`} className="btn-primary w-full" style={buttonStyle}>
              Next: {nextLesson.name} <ChevronRight size={17} className="ml-0.5 shrink-0" aria-hidden="true" />
            </Link>
            <div className="grid grid-cols-2 gap-2">
              <button className="btn-secondary" style={buttonStyle} onClick={() => { resetLesson(lesson.id); go(0); }}>
                <RotateCcw size={15} className="mr-1.5" aria-hidden="true" /> Start over
              </button>
              <Link to="/lessons" className="btn-secondary" style={buttonStyle}>All lessons</Link>
            </div>
          </>
        }
        footer={footer}
      />
    );
  }

  return (
    <LessonFrame
      header={header}
      board={<DemoBoard key="intro" moves={lesson.moves} side={lesson.side} stepMs={650} />}
      coach={
        <>
          <CoachSays title={lesson.tagline}>
            <p>{lesson.about}</p>
            <Ideas ideas={lesson.ideas} />
          </CoachSays>
          <button className="btn-primary w-full" style={buttonStyle} onClick={start}>
            {complete ? 'Practice again' : done > 0 ? `Continue with challenge ${firstUndone + 1}` : 'Start lesson'}
            <ChevronRight size={17} className="ml-0.5" aria-hidden="true" />
          </button>
        </>
      }
      footer={footer}
    />
  );
}

function Ideas({ ideas }: { ideas: string[] }) {
  return (
    <ul className="flex flex-col gap-1 m-0 p-0 list-none" style={{ fontSize: 14 }}>
      {ideas.map((idea) => (
        <li key={idea} className="flex gap-2">
          <Check size={15} strokeWidth={3} aria-hidden="true" className="shrink-0 mt-[3px]" style={{ color: 'var(--brand-green)' }} />
          <span>{idea}</span>
        </li>
      ))}
    </ul>
  );
}

export default function Lesson() {
  const { id } = useParams();
  const lesson = lessonById(id);

  return (
    <main
      className="wood-grain flex flex-col flex-1 px-0 sm:px-6 pt-3 sm:pt-6 pb-[calc(20px+env(safe-area-inset-bottom))] min-h-[calc(100dvh-var(--nav-h))]"
      style={{ backgroundColor: 'var(--bg-primary)' }}
    >
      {lesson ? <LessonView key={lesson.id} lesson={lesson} /> : (
        <div className="m-auto flex flex-col items-center gap-4 px-4 text-center">
          <h1 className="font-bold text-lg" style={{ color: 'var(--text-accent)' }}>There's no lesson at this address</h1>
          <Link to="/lessons" className="btn-primary" style={{ minHeight: 44 }}>See all lessons</Link>
        </div>
      )}
    </main>
  );
}
