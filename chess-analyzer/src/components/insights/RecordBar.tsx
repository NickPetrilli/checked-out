import { totalOf, type WinDrawLoss } from '../../utils/insights';

const SEGMENTS = [
  { key: 'wins',   name: 'wins',   color: 'var(--brand-green)' },
  { key: 'draws',  name: 'draws',  color: '#8b8580' },
  { key: 'losses', name: 'losses', color: 'var(--move-blunder)' },
] as const;

/** Win / draw / loss bar, always in that order. */
export default function RecordBar({ record, height = 8 }: { record: WinDrawLoss; height?: number }) {
  const total = totalOf(record);
  if (total === 0) {
    return <div className="rounded-full" style={{ height, backgroundColor: 'rgba(255,255,255,0.05)' }} />;
  }
  return (
    <div
      className="flex rounded-full overflow-hidden"
      style={{ height, gap: 2 }}
      role="img"
      aria-label={SEGMENTS.map((s) => `${record[s.key]} ${s.name}`).join(', ')}
    >
      {SEGMENTS.map((s) => record[s.key] > 0 && (
        <div key={s.key} style={{ flex: `${record[s.key]} 0 0`, minWidth: 2, backgroundColor: s.color }} />
      ))}
    </div>
  );
}
