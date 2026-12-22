import { useCallback, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useChessGamesContext } from '../context/ChessGamesContext';
import useAppAccuracy from '../hooks/useAppAccuracy';
import TimeClassIcon from '../components/TimeClassIcon';
import GamesDialog from '../components/insights/GamesDialog';
import LineChart, { type LinePoint } from '../components/insights/LineChart';
import OpeningsCard from '../components/insights/OpeningsCard';
import RecordBar from '../components/insights/RecordBar';
import RecordRow from '../components/insights/RecordRow';
import { lessonForOpening } from '../lessons';
import { TIME_CLASS_LABEL } from '../utils/timeControl';
import {
  accuracyStats, buildFacts, endingStats, filterFacts, gamesInOpening, openingStats, overallRecord,
  scoreOf, timeClassStats, totalOf, whenStats,
  ENDING_LABEL, MIN_ACCURACY_SAMPLE, MIN_SAMPLE, TIME_CLASSES,
  type AccuracyStats, type BucketSize, type EndingStats, type InsightFilters, type Outcome,
  type PlayerColor, type TimeClassStats,
} from '../utils/insights';

const DAY_MS = 86_400_000;
const PERIODS = [7, 30, 90, 180];

const plural = (n: number, word: string) => `${n.toLocaleString()} ${word}${n !== 1 ? 's' : ''}`;

function formatDate(t: number): string {
  return new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

// ── Building blocks ──────────────────────────────────────────────────────────

function Section({ title, note, children }: { title: string; note?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="glass-card p-4 sm:p-5 flex flex-col gap-3 min-w-0">
      <div className="flex flex-col gap-0.5">
        <h3 className="font-bold text-base" style={{ color: 'var(--text-accent)', letterSpacing: '-0.02em' }}>{title}</h3>
        {note && <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>{note}</p>}
      </div>
      {children}
    </section>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="text-sm py-3" style={{ color: 'var(--text-secondary)' }}>{children}</p>;
}

function Segmented<T extends string>({ label, options, value, onChange }: {
  label: string;
  options: { value: T; label: string; icon?: React.ReactNode }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="flex rounded-lg p-0.5 gap-0.5"
      style={{ border: '1px solid rgba(255,255,255,0.08)', backgroundColor: 'rgba(255,255,255,0.03)' }}
    >
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={active}
            aria-label={o.label}
            title={o.icon ? o.label : undefined}
            onClick={() => onChange(o.value)}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-md px-2.5 text-xs font-semibold cursor-pointer transition-colors duration-150"
            style={{
              minHeight: 40,
              minWidth: 40,
              backgroundColor: active ? 'rgba(82,176,68,0.2)' : 'transparent',
              boxShadow: active ? '0 0 0 1px rgba(82,176,68,0.4)' : 'none',
              color: active ? 'var(--text-accent)' : 'var(--text-secondary)',
            }}
          >
            {o.icon}
            <span className={o.icon ? 'hidden sm:inline' : undefined}>{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}

function Legend() {
  return (
    <div className="flex gap-4 text-xs" style={{ color: 'var(--text-secondary)' }}>
      {[['Won', 'var(--brand-green)'], ['Drawn', '#8b8580'], ['Lost', 'var(--move-blunder)']].map(([name, color]) => (
        <span key={name} className="flex items-center gap-1.5">
          <span aria-hidden="true" className="rounded-[2px]" style={{ width: 10, height: 10, backgroundColor: color }} />
          {name}
        </span>
      ))}
    </div>
  );
}

// ── Rating over time ─────────────────────────────────────────────────────────

function RatingPanel({ stats, domain }: { stats: TimeClassStats; domain: [number, number] }) {
  const points = useMemo<LinePoint[]>(
    () => stats.points.map((p) => ({ t: p.t, y: p.rating, title: formatDate(p.t), detail: plural(p.games, 'game') })),
    [stats.points],
  );
  if (stats.last === null || stats.first === null) return null;
  const change = stats.last - stats.first;
  const name = TIME_CLASS_LABEL[stats.timeClass];
  return (
    <div className="flex flex-col gap-2 min-w-0">
      <div className="flex items-baseline gap-2 flex-wrap">
        <span className="flex items-center gap-1.5 text-sm font-semibold">
          <TimeClassIcon tc={stats.timeClass} size={14} title={false} />
          {name}
        </span>
        <span className="text-lg font-bold" style={{ color: 'var(--text-accent)' }}>{stats.last}</span>
        <span className="text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>
          {change > 0 ? `▲ ${change}` : change < 0 ? `▼ ${-change}` : 'no change'} · low {stats.low} · high {stats.high}
        </span>
      </div>
      {points.length > 1 ? (
        <LineChart
          points={points}
          domain={domain}
          height={140}
          color="var(--gold)"
          format={String}
          label={`${name} rating over time, from ${stats.first} to ${stats.last}`}
        />
      ) : (
        <Empty>All on one day, so there is no line to draw yet.</Empty>
      )}
    </div>
  );
}

// ── Accuracy ─────────────────────────────────────────────────────────────────

const BUCKET_NOTE: Record<BucketSize, string> = { day: 'Daily average', week: 'Weekly average', month: 'Monthly average' };

function bucketTitle(t: number, size: BucketSize): string {
  if (size === 'month') return new Date(t).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  return size === 'week' ? `Week of ${formatDate(t)}` : formatDate(t);
}

function AccuracySection({ stats }: { stats: AccuracyStats }) {
  const { points: raw, bucket, average, fromApp, fromChessCom, total } = stats;
  const points = useMemo<LinePoint[]>(
    () => raw.map((p) => ({
      t: p.t,
      y: p.accuracy,
      weak: p.games < MIN_ACCURACY_SAMPLE,
      title: bucketTitle(p.t, bucket),
      detail: plural(p.games, 'game'),
    })),
    [raw, bucket],
  );
  const domain = useMemo<[number, number]>(() => [raw[0]?.t ?? 0, raw[raw.length - 1]?.t ?? 0], [raw]);
  const covered = fromApp + fromChessCom;

  if (average === null) {
    return (
      <Section title="Accuracy">
        <Empty>
          None of these {plural(total, 'game')} has an accuracy yet. Review a game here or on Chess.com and it will count.
        </Empty>
      </Section>
    );
  }
  return (
    <Section title="Accuracy">
      <div className="flex items-end gap-3 flex-wrap">
        <span
          className="font-bold leading-none"
          style={{ fontSize: 40, color: 'var(--text-accent)', letterSpacing: '-0.03em', opacity: covered < MIN_ACCURACY_SAMPLE ? 0.5 : 1 }}
        >
          {average.toFixed(1)}%
        </span>
        <span className="text-xs" style={{ color: 'var(--text-secondary)', lineHeight: 1.5 }}>
          average over {covered.toLocaleString()} of {plural(total, 'game')}
          <br />
          {[
            fromChessCom > 0 && `${fromChessCom.toLocaleString()} from Chess.com`,
            fromApp > 0 && `${fromApp.toLocaleString()} from reviews in this app`,
          ].filter(Boolean).join(', ')}
        </span>
      </div>
      {points.length > 1 && (
        <>
          <LineChart
            points={points}
            domain={domain}
            height={180}
            color="var(--gold)"
            dots={points.length <= 40}
            format={(y) => `${y.toFixed(1)}%`}
            label={`${BUCKET_NOTE[bucket]} accuracy over time`}
          />
          <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            {BUCKET_NOTE[bucket]}
            {points.some((p) => p.weak) && `; hollow dots have fewer than ${MIN_ACCURACY_SAMPLE} games`}.
            {fromApp > 0 && fromChessCom > 0 && ' This app and Chess.com use slightly different formulas.'}
          </p>
        </>
      )}
    </Section>
  );
}

// ── How games end ────────────────────────────────────────────────────────────

const OUTCOMES: { key: Outcome; title: string; color: string }[] = [
  { key: 'win',  title: 'Wins',   color: 'var(--brand-green)' },
  { key: 'loss', title: 'Losses', color: 'var(--move-blunder)' },
  { key: 'draw', title: 'Draws',  color: '#8b8580' },
];

function EndingsSection({ stats }: { stats: EndingStats }) {
  return (
    <Section title="How games end" note="Share of your wins, losses and draws">
      <div className="grid gap-x-8 gap-y-5 md:grid-cols-3">
        {OUTCOMES.map(({ key, title, color }) => {
          const { total, rows } = stats[key];
          return (
            <div key={key} className="flex flex-col gap-2.5 min-w-0">
              <h4 className="text-sm font-bold" style={{ color: 'var(--text-accent)' }}>
                {title}{' '}
                <span className="font-normal text-xs" style={{ color: 'var(--text-secondary)' }}>{plural(total, 'game')}</span>
              </h4>
              {total === 0 && <Empty>None.</Empty>}
              {rows.map((r) => (
                <div key={r.ending} className="flex flex-col gap-1" style={{ opacity: total < MIN_SAMPLE ? 0.5 : 1 }}>
                  <div className="flex justify-between gap-2 text-xs">
                    <span>{ENDING_LABEL[r.ending]}</span>
                    <span className="tabular-nums shrink-0" style={{ color: 'var(--text-secondary)' }}>
                      {r.games.toLocaleString()} ·{' '}
                      <span className="font-bold" style={{ color: 'var(--text-accent)' }}>
                        {r.games / total < 0.01 ? '<1' : Math.round((r.games / total) * 100)}%
                      </span>
                    </span>
                  </div>
                  <div className="rounded-full" style={{ height: 8, backgroundColor: 'rgba(255,255,255,0.05)' }}>
                    <div
                      style={{ width: `${(r.games / total) * 100}%`, minWidth: 3, height: '100%', backgroundColor: color, borderRadius: '0 4px 4px 0' }}
                    />
                  </div>
                </div>
              ))}
              {total > 0 && total < MIN_SAMPLE && (
                <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>few games</span>
              )}
            </div>
          );
        })}
      </div>
    </Section>
  );
}

// ── Filters, kept in the URL so Back from Game Review restores them ──────────

function readFilters(params: URLSearchParams): InsightFilters {
  const time  = TIME_CLASSES.find((t) => t === params.get('time'));
  const color = params.get('color');
  const days  = Number(params.get('days'));
  return {
    timeClass: time ?? 'all',
    color: color === 'white' || color === 'black' ? color : 'all',
    days: PERIODS.includes(days) ? days : null,
    includeComputer: params.get('computer') === '1',
  };
}

/** Read at tap time, not from the last render, so two quick taps don't undo each other. */
const currentParams = () => new URLSearchParams(window.location.search);

// ── Page ─────────────────────────────────────────────────────────────────────

export default function Insights() {
  const { games, loading, error, warning, username } = useChessGamesContext();
  const [params, setParams] = useSearchParams();
  const [now] = useState(() => Date.now());

  const query = params.toString();
  const { timeClass, color, days, includeComputer } = readFilters(params);

  const { facts, noResult } = useMemo(() => buildFacts(games, username), [games, username]);
  const shown = useMemo(
    () => filterFacts(facts, { timeClass, color, days, includeComputer }, now),
    [facts, timeClass, color, days, includeComputer, now],
  );

  // What the loaded games offer to filter by
  const available = useMemo(() => {
    const classes = new Set(facts.map((f) => f.timeClass));
    const age = facts.length > 0 ? (now - facts[0].end) / DAY_MS : 0;
    return {
      classes: TIME_CLASSES.filter((t) => classes.has(t)),
      periods: PERIODS.filter((d) => d < age || d === days),
      computer: facts.filter((f) => f.computer).length,
    };
  }, [facts, now, days]);

  const stats = useMemo(() => ({
    record:  overallRecord(shown),
    white:   openingStats(shown, 'white'),
    black:   openingStats(shown, 'black'),
    when:    whenStats(shown),
    classes: timeClassStats(shown),
    endings: endingStats(shown),
  }), [shown]);

  const appAccuracy = useAppAccuracy(games, username);
  const accuracy = useMemo(() => accuracyStats(shown, appAccuracy), [shown, appAccuracy]);

  const ratingDomain = useMemo<[number, number]>(() => {
    const ts = stats.classes.flatMap((c) => c.points.map((p) => p.t));
    return ts.length > 0 ? [ts.reduce((a, b) => Math.min(a, b)), ts.reduce((a, b) => Math.max(a, b))] : [0, 0];
  }, [stats.classes]);

  const timeZone = useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone.replace(/_/g, ' '), []);

  const setFilter = useCallback((key: string, value: string | null) => {
    const next = currentParams();
    if (value === null) next.delete(key);
    else next.set(key, value);
    setParams(next, { replace: true });
  }, [setParams]);

  // The games list has its own history entry, so Back closes it
  const openGames = useCallback((side: PlayerColor, family: string, variation?: string | null) => {
    const next = currentParams();
    next.set('side', side);
    next.set('opening', family);
    if (variation !== undefined) next.set('variation', variation ?? '');
    setParams(next);
  }, [setParams]);

  const closeGames = useCallback(() => {
    const next = currentParams();
    for (const k of ['side', 'opening', 'variation']) next.delete(k);
    setParams(next, { replace: true });
  }, [setParams]);

  const listed = useMemo(() => {
    const p = new URLSearchParams(query);
    const family = p.get('opening');
    if (!family) return null;
    const side: PlayerColor = p.get('side') === 'black' ? 'black' : 'white';
    const v = p.get('variation');
    const variation = v === null ? undefined : v || null;
    const list = gamesInOpening(shown, side, family, variation);
    if (list.length === 0) return null;
    return {
      list,
      title: variation ? `${family}: ${variation}` : family,
      subtitle: `${plural(list.length, 'game')} as ${side === 'white' ? 'White' : 'Black'}${variation === null ? ', no named variation' : ''}`,
    };
  }, [query, shown]);

  const total   = totalOf(stats.record);
  const score   = scoreOf(stats.record);
  const ratings = stats.classes.filter((c) => c.points.length > 0);
  const ready   = !loading && !error;

  return (
    <main
      className="wood-grain flex flex-col items-center gap-5 px-3 sm:px-6 py-8 min-h-[calc(100dvh-var(--nav-h))]"
      style={{ backgroundColor: 'var(--bg-primary)' }}
    >
      <div className="text-center flex flex-col gap-2">
        <h2 className="font-extrabold tracking-tight" style={{ fontSize: 28, color: 'var(--text-accent)', letterSpacing: '-0.03em' }}>
          Insights
        </h2>
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
          Where your points come from, across the games you’ve loaded.
        </p>
      </div>

      {loading && <p className="text-sm" role="status" style={{ color: 'var(--text-secondary)' }}>Loading games…</p>}
      {error && <p className="text-sm" role="alert" style={{ color: 'var(--move-miss)' }}>{error}</p>}

      {ready && facts.length === 0 && (
        <div className="flex flex-col items-center gap-5 mt-10 text-center" role="status">
          <div className="flex flex-col gap-1.5">
            <p className="font-bold text-lg" style={{ color: 'var(--text-accent)', letterSpacing: '-0.02em' }}>No games loaded</p>
            <p className="text-sm max-w-xs" style={{ color: 'var(--text-secondary)' }}>
              Load a player’s games first. A few months gives the most reliable numbers.
            </p>
          </div>
          <Link to="/" className="btn-primary text-sm" style={{ minHeight: 40 }}>Go to Home</Link>
        </div>
      )}

      {ready && facts.length > 0 && (
        <div className="w-full flex flex-col gap-4" style={{ maxWidth: 1080 }}>
          {/* Filters */}
          <div className="flex flex-wrap gap-2 items-center">
            <select
              aria-label="Period"
              value={days ?? 'all'}
              onChange={(e) => setFilter('days', e.target.value === 'all' ? null : e.target.value)}
              className="input-premium text-xs font-semibold px-3 cursor-pointer flex-1 sm:flex-none"
              style={{ minHeight: 46 }}
            >
              <option value="all">All loaded games</option>
              {available.periods.map((d) => <option key={d} value={d}>Last {d} days</option>)}
            </select>
            <Segmented
              label="Color"
              value={color}
              onChange={(v) => setFilter('color', v === 'all' ? null : v)}
              options={[{ value: 'all', label: 'Both' }, { value: 'white', label: 'White' }, { value: 'black', label: 'Black' }]}
            />
            {(available.classes.length > 1 || timeClass !== 'all') && (
              <div className="w-full sm:w-auto">
                <Segmented
                  label="Time control"
                  value={timeClass}
                  onChange={(v) => setFilter('time', v === 'all' ? null : v)}
                  options={[
                    { value: 'all' as const, label: 'All' },
                    ...available.classes.map((t) => ({
                      value: t, label: TIME_CLASS_LABEL[t], icon: <TimeClassIcon tc={t} size={15} title={false} />,
                    })),
                  ]}
                />
              </div>
            )}
            {available.computer > 0 && (
              <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer px-1" style={{ minHeight: 40, color: 'var(--text-secondary)' }}>
                <input
                  type="checkbox"
                  checked={includeComputer}
                  onChange={(e) => setFilter('computer', e.target.checked ? '1' : null)}
                  style={{ width: 18, height: 18, accentColor: 'var(--brand-green)' }}
                />
                Include {plural(available.computer, 'game')} against computers
              </label>
            )}
          </div>

          {warning && <p className="text-xs" style={{ color: 'var(--move-inaccuracy)' }}>{warning}</p>}

          {total === 0 ? (
            <div className="glass-card p-8 flex flex-col items-center gap-4 text-center" role="status">
              <p className="text-sm" style={{ color: 'var(--text-primary)' }}>No games match these filters.</p>
              <button type="button" className="btn-secondary" style={{ minHeight: 40 }} onClick={() => setParams({}, { replace: true })}>
                Clear filters
              </button>
            </div>
          ) : (
            <>
              {/* Overall */}
              <section className="glass-card p-4 sm:p-5 flex flex-col gap-3">
                <div className="flex items-end gap-x-3 gap-y-1 flex-wrap">
                  <span className="font-bold leading-none" style={{ fontSize: 48, color: 'var(--text-accent)', letterSpacing: '-0.04em' }}>
                    {score?.toFixed(1)}%
                  </span>
                  <span className="text-xs" style={{ color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                    score over {plural(total, 'game')}
                    <br />
                    {formatDate(shown[0].end)} – {formatDate(shown[shown.length - 1].end)}
                  </span>
                </div>
                <RecordBar record={stats.record} height={12} />
                <div className="flex justify-between gap-2 text-xs tabular-nums">
                  {([['won', stats.record.wins], ['drawn', stats.record.draws], ['lost', stats.record.losses]] as const).map(([word, n]) => (
                    <span key={word}>
                      <span className="font-bold" style={{ color: 'var(--text-accent)' }}>{n.toLocaleString()}</span>{' '}
                      <span style={{ color: 'var(--text-secondary)' }}>{word} ({((n / total) * 100).toFixed(0)}%)</span>
                    </span>
                  ))}
                </div>
                <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                  Score counts a win as 1 and a draw as ½. Rows with fewer than {MIN_SAMPLE} games are dimmed.
                  {noResult > 0 && ` ${plural(noResult, 'loaded game')} ended without a result and ${noResult === 1 ? 'is' : 'are'} not counted.`}
                </p>
              </section>

              <Section title="Openings" note="Most played first. Tap an opening for its variations and games.">
                <Legend />
                <div className={`grid gap-x-8 gap-y-6 ${color === 'all' ? 'md:grid-cols-2' : ''}`}>
                  {color !== 'black' && <OpeningsCard color="white" stats={stats.white} onOpenGames={(f, v) => openGames('white', f, v)} />}
                  {color !== 'white' && <OpeningsCard color="black" stats={stats.black} onOpenGames={(f, v) => openGames('black', f, v)} />}
                </div>
              </Section>

              <Section title="Time controls and rating">
                <div className="grid gap-x-8 sm:grid-cols-2">
                  {stats.classes.map((c) => (
                    <RecordRow
                      key={c.timeClass}
                      record={c}
                      label={
                        <span className="inline-flex items-center gap-1.5 align-bottom">
                          <TimeClassIcon tc={c.timeClass} size={14} title={false} />
                          {TIME_CLASS_LABEL[c.timeClass]}
                        </span>
                      }
                    />
                  ))}
                </div>
                {ratings.length > 0 && (
                  <>
                    <h4 className="text-sm font-bold pt-2" style={{ color: 'var(--text-accent)' }}>
                      Rating after each day’s last game
                    </h4>
                    <div className={`grid gap-x-8 gap-y-6 ${ratings.length > 1 ? 'md:grid-cols-2' : ''}`}>
                      {ratings.map((c) => <RatingPanel key={c.timeClass} stats={c} domain={ratingDomain} />)}
                    </div>
                  </>
                )}
              </Section>

              <AccuracySection stats={accuracy} />

              <Section
                title="When you play"
                note={
                  <>
                    By when each game started, in your time zone ({timeZone}).
                    {stats.when.daily > 0 && stats.when.games > 0 && ` ${plural(stats.when.daily, 'daily game')} left out, since they run for days.`}
                  </>
                }
              >
                {stats.when.games === 0 ? (
                  <Empty>Daily games run for days, so they have no weekday or hour to count.</Empty>
                ) : (
                  <div className="grid gap-x-8 gap-y-5 md:grid-cols-2">
                    <div className="min-w-0">
                      <h4 className="text-sm font-bold pb-1" style={{ color: 'var(--text-accent)' }}>Day of week</h4>
                      {stats.when.weekdays.map((r) => <RecordRow key={r.key} label={r.label} record={r} />)}
                    </div>
                    <div className="min-w-0">
                      <h4 className="text-sm font-bold pb-1" style={{ color: 'var(--text-accent)' }}>Time of day</h4>
                      {stats.when.times.map((r) => <RecordRow key={r.key} label={r.label} record={r} />)}
                    </div>
                  </div>
                )}
              </Section>

              <EndingsSection stats={stats.endings} />
            </>
          )}
        </div>
      )}

      {listed && (
        <GamesDialog key={`${listed.title} ${listed.subtitle}`} title={listed.title} subtitle={listed.subtitle} games={listed.list} lesson={lessonForOpening(listed.title)} onClose={closeGames} />
      )}
    </main>
  );
}
