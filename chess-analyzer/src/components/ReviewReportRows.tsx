import ClassificationIcon from './ClassificationIcon';
import { estimateGameRating } from '../services/gameRating';
import { STAGES, type Stage } from '../services/gameStages';
import type { MoveClass, SideSummary } from '../services/moveClassifier';
import { CLASS_META } from '../utils/classificationMeta';

const STAGE_LABEL: Record<Stage, string> = {
  opening:    'Opening',
  middlegame: 'Middlegame',
  endgame:    'Endgame',
};

function gameRating(side: SideSummary, rating: number, opponentRating: number): number | null {
  return estimateGameRating({
    accuracy:  side.accuracy,
    moves:     Object.values(side.counts).reduce((a, b) => a + b, 0),
    bookMoves: side.counts.book,
    rating,
    opponentRating,
  });
}

/** Label column plus one column per player, lined up with the accuracy row above. */
function Row({ label, note, white, black }: {
  label: string;
  note?: string;
  white: React.ReactNode;
  black: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between" style={{ minHeight: 36 }}>
      <dt style={{ width: 70, fontSize: 12, lineHeight: 1.25, color: 'var(--text-secondary)' }}>
        {label}
        {note && <span style={{ display: 'block', fontSize: 11, opacity: 0.75 }}>{note}</span>}
      </dt>
      <dd className="flex justify-center m-0" style={{ width: 96 }}>{white}</dd>
      <dd className="flex justify-center m-0" style={{ width: 96 }}>{black}</dd>
    </div>
  );
}

function RatingValue({ side, value }: { side: string; value: number }) {
  return (
    <span
      className="tabular-nums"
      style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)' }}
      title={`${side} played at about ${value} level in this game (estimate)`}
    >
      {value}
    </span>
  );
}

function StageGrade({ side, stage, grade }: { side: string; stage: Stage; grade: MoveClass | null }) {
  if (!grade) {
    return (
      <span
        style={{ fontSize: 14, color: 'var(--text-secondary)', opacity: 0.6 }}
        title={`${side} played too few ${STAGE_LABEL[stage].toLowerCase()} moves to grade`}
      >
        <span aria-hidden="true">–</span>
        <span className="sr-only">Not graded</span>
      </span>
    );
  }
  const label = `${side}, ${STAGE_LABEL[stage].toLowerCase()}: ${CLASS_META[grade].label}`;
  return (
    <span className="flex" role="img" aria-label={label} title={label}>
      <ClassificationIcon c={grade} size={22} title={false} />
    </span>
  );
}

/** Estimated game rating and a grade per stage, for both players. */
export default function ReviewReportRows({ summary, whiteRating, blackRating }: {
  summary:     { w: SideSummary; b: SideSummary };
  /** Real ratings; 0 for unrated (Playground) games. */
  whiteRating: number;
  blackRating: number;
}) {
  const white = gameRating(summary.w, whiteRating, blackRating);
  const black = gameRating(summary.b, blackRating, whiteRating);

  return (
    <dl
      className="m-0"
      style={{ marginTop: 6, paddingTop: 4, borderTop: '1px solid rgba(255,255,255,0.06)' }}
    >
      {white !== null && black !== null && (
        <Row
          label="Game rating"
          note="estimate"
          white={<RatingValue side="White" value={white} />}
          black={<RatingValue side="Black" value={black} />}
        />
      )}
      {STAGES.map((stage) => (
        <Row
          key={stage}
          label={STAGE_LABEL[stage]}
          white={<StageGrade side="White" stage={stage} grade={summary.w.stages[stage]} />}
          black={<StageGrade side="Black" stage={stage} grade={summary.b.stages[stage]} />}
        />
      ))}
    </dl>
  );
}
