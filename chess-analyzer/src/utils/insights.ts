// Calculations behind the Insights page. Everything here is pure: games in,
// numbers out. `buildFacts` does the per-game parsing once per loaded set, so
// changing a filter only re-counts small, already-parsed records.

import type { ParsedGame, TimeClass } from '../types/chess';
import { timeClassOf } from './timeControl';

/** Rows with fewer games than this are dimmed: too few to read anything into. */
export const MIN_SAMPLE = 10;
/** Same idea for one point on the accuracy chart. */
export const MIN_ACCURACY_SAMPLE = 5;

const DAY_MS = 86_400_000;

export const TIME_CLASSES: TimeClass[] = ['bullet', 'blitz', 'rapid', 'daily'];

// ── Per-game facts ───────────────────────────────────────────────────────────

export type PlayerColor = 'white' | 'black';
export type Outcome = 'win' | 'draw' | 'loss';

export type Ending =
  | 'checkmate' | 'resignation' | 'time' | 'abandoned'
  | 'repetition' | 'agreement' | 'stalemate' | 'insufficient' | 'timeVsInsufficient' | 'fiftyMove'
  | 'other';

export const ENDING_LABEL: Record<Ending, string> = {
  checkmate: 'Checkmate',
  resignation: 'Resignation',
  time: 'Time',
  abandoned: 'Abandoned',
  repetition: 'Repetition',
  agreement: 'Agreement',
  stalemate: 'Stalemate',
  insufficient: 'Insufficient material',
  timeVsInsufficient: 'Time vs insufficient material',
  fiftyMove: '50-move rule',
  other: 'Other',
};

export interface GameFact {
  game: ParsedGame;
  color: PlayerColor;
  outcome: Outcome;
  timeClass: TimeClass | null;
  /** Epoch ms. */
  start: number;
  end: number;
  /** Local time zone, from the start of the game. 0 = Sunday. */
  weekday: number;
  hour: number;
  /** The user's rating after the game. */
  rating: number;
  computer: boolean;
  /** Standard chess, i.e. not Chess960 or another variant. */
  standard: boolean;
  ending: Ending;
  /** Null when the opening is unknown or doesn't apply (variants). */
  family: string | null;
  /** Null when Chess.com names only the family. */
  variation: string | null;
}

export interface FactSet {
  /** Oldest first. */
  facts: GameFact[];
  /** Games Chess.com closed without a result. They are in no figure. */
  noResult: number;
}

function pgnTag(head: string, tag: string): string | undefined {
  const at = head.indexOf(`[${tag} "`);
  if (at < 0) return undefined;
  const from = at + tag.length + 3;
  return head.slice(from, head.indexOf('"', from));
}

/** "2026.12.21" + "18:15:13" (UTC) → epoch ms, or null if either is malformed. */
function utcMs(date: string | undefined, time: string | undefined): number | null {
  const d = date?.match(/^(\d{4})\.(\d{2})\.(\d{2})$/);
  const t = time?.match(/^(\d{2}):(\d{2}):(\d{2})/);
  if (!d || !t) return null;
  return Date.UTC(+d[1], +d[2] - 1, +d[3], +t[1], +t[2], +t[3]);
}

export function endingOf(termination: string | undefined, drawn: boolean): Ending {
  const t = (termination ?? '').toLowerCase();
  if (drawn) {
    if (t.includes('repetition')) return 'repetition';
    if (t.includes('agreement')) return 'agreement';
    if (t.includes('stalemate')) return 'stalemate';
    if (t.includes('timeout')) return 'timeVsInsufficient';
    if (t.includes('insufficient')) return 'insufficient';
    if (t.includes('50')) return 'fiftyMove';
    return 'other';
  }
  if (t.includes('checkmate')) return 'checkmate';
  if (t.includes('resignation')) return 'resignation';
  if (t.includes('on time')) return 'time';
  if (t.includes('abandoned')) return 'abandoned';
  return 'other';
}

// ── Opening names ────────────────────────────────────────────────────────────
// Chess.com's names come from URL slugs, so punctuation and accents are gone.

const NAME_FIXES: [RegExp, string][] = [
  [/\b(Queen|King|Bishop|Bird|Owen|Petrov|Alekhine|From)s\b/g, "$1's"],
  [/\bCaro Kann\b/g, 'Caro-Kann'],
  [/\b(Nimzo|Bogo) Indian\b/g, '$1-Indian'],
  [/\bAnglo Indian\b/g, 'Anglo-Indian'],
  [/\bSemi Slav\b/g, 'Semi-Slav'],
  [/\bNimzowitsch Larsen\b/g, 'Nimzowitsch-Larsen'],
  [/\bGrunfeld\b/g, 'Grünfeld'],
  [/\bNeo Grünfeld\b/g, 'Neo-Grünfeld'],
  [/\bReti\b/g, 'Réti'],
  [/\bSamisch\b/g, 'Sämisch'],
  [/\bLowenthal\b/g, 'Löwenthal'],
  [/\bRuy Lopez Opening\b/g, 'Ruy López'],
  [/\bRuy Lopez\b/g, 'Ruy López'],
  [/\bVan t Kruijs\b/g, "Van 't Kruijs"],
  [/\bwith (\d) (?=\S)/g, 'with $1.'],
];

function tidyName(name: string): string {
  return NAME_FIXES.reduce((s, [re, to]) => s.replace(re, to), name);
}

/** "Sicilian Defense: Najdorf Variation" → family "Sicilian Defense", variation "Najdorf Variation". */
export function splitOpening(openingName: string | undefined): { family: string; variation: string | null } | null {
  const name = openingName?.replace(/:/g, '').replace(/\s+/g, ' ').trim();
  if (!name || name === 'Undefined') return null;

  let family: string;
  let variation: string;

  const sicilian = name.match(/^(.*?)\s*Sicilian Defense\s*(.*)$/);   // "Alapin Sicilian Defense …"
  const qg       = name.match(/^(Queens Gambit (?:Declined|Accepted))\s*(.*)$/);
  const giuoco   = name.match(/^Giuoco Piano Game\s*(.*)$/);
  const general  = name.match(/^(.*?(?:Opening|Defense|Game|Gambit|Attack|System))\b\s*(.*)$/);

  if (sicilian) {
    family = 'Sicilian Defense';
    variation = [sicilian[1], sicilian[2]].filter(Boolean).join(' ');
  } else if (qg) {
    [, family, variation] = qg;
  } else if (giuoco) {
    family = 'Italian Game';
    variation = `Giuoco Piano ${giuoco[1]}`.trim();
  } else if (general) {
    [, family, variation] = general;
  } else {
    family = name;
    variation = '';
  }
  return { family: tidyName(family), variation: variation ? tidyName(variation) : null };
}

/** Parses each game once. Games the user isn't in are skipped. */
export function buildFacts(games: ParsedGame[], username: string): FactSet {
  const user = username.toLowerCase();
  const facts: GameFact[] = [];
  const openings = new Map<string | undefined, ReturnType<typeof splitOpening>>();
  let noResult = 0;

  for (const game of games) {
    const isWhite = game.white.toLowerCase() === user;
    if (!isWhite && game.black.toLowerCase() !== user) continue;

    // The tags sit before the first blank line; no need to search the moves
    const headEnd = game.pgn.indexOf('\n\n');
    const head = headEnd > 0 ? game.pgn.slice(0, headEnd) : game.pgn;
    if (pgnTag(head, 'Result') === '*') { noResult++; continue; }

    const [y, m, d] = game.date.split('-').map(Number);
    const fallback = y && m && d ? new Date(y, m - 1, d, 12).getTime() : 0;
    const start = utcMs(pgnTag(head, 'UTCDate'), pgnTag(head, 'UTCTime')) ?? fallback;
    const end   = utcMs(pgnTag(head, 'EndDate'), pgnTag(head, 'EndTime')) ?? start;
    const local = new Date(start);

    const outcome: Outcome =
      game.result === 'draw' ? 'draw' : (game.result === 'white') === isWhite ? 'win' : 'loss';
    const standard = !game.rules || game.rules === 'chess';

    if (!openings.has(game.openingName)) openings.set(game.openingName, splitOpening(game.openingName));
    const opening = standard ? openings.get(game.openingName) : null;

    facts.push({
      game,
      color: isWhite ? 'white' : 'black',
      outcome,
      timeClass: timeClassOf(game),
      start,
      end,
      weekday: local.getDay(),
      hour: local.getHours(),
      rating: isWhite ? game.whiteRating : game.blackRating,
      computer: game.gameType === 'computer',
      standard,
      // Chess960 PGNs can fail to parse on load, which leaves `termination` empty
      ending: endingOf(game.termination ?? pgnTag(head, 'Termination'), outcome === 'draw'),
      family: opening?.family ?? null,
      variation: opening?.variation ?? null,
    });
  }

  facts.sort((a, b) => a.end - b.end);
  return { facts, noResult };
}

// ── Filters ──────────────────────────────────────────────────────────────────

export interface InsightFilters {
  timeClass: TimeClass | 'all';
  color: PlayerColor | 'all';
  /** Only games that ended in the last N days; null = everything loaded. */
  days: number | null;
  includeComputer: boolean;
}

export function filterFacts(facts: GameFact[], f: InsightFilters, now: number): GameFact[] {
  const since = f.days === null ? -Infinity : now - f.days * DAY_MS;
  return facts.filter((x) =>
    (f.includeComputer || !x.computer) &&
    (f.timeClass === 'all' || x.timeClass === f.timeClass) &&
    (f.color === 'all' || x.color === f.color) &&
    x.end >= since,
  );
}

// ── Records ──────────────────────────────────────────────────────────────────

export interface WinDrawLoss { wins: number; draws: number; losses: number }

const emptyRecord = (): WinDrawLoss => ({ wins: 0, draws: 0, losses: 0 });

function addTo(r: WinDrawLoss, outcome: Outcome) {
  if (outcome === 'win') r.wins++;
  else if (outcome === 'draw') r.draws++;
  else r.losses++;
}

export const totalOf = (r: WinDrawLoss) => r.wins + r.draws + r.losses;

/** Points won as a percentage: a win is 1, a draw ½. */
export function scoreOf(r: WinDrawLoss): number | null {
  const n = totalOf(r);
  return n === 0 ? null : ((r.wins + r.draws / 2) / n) * 100;
}

export interface RecordRow extends WinDrawLoss { key: string; label: string }

export function overallRecord(facts: GameFact[]): WinDrawLoss {
  const r = emptyRecord();
  for (const f of facts) addTo(r, f.outcome);
  return r;
}

// ── Openings ─────────────────────────────────────────────────────────────────

export interface VariationRow extends WinDrawLoss { variation: string | null }
export interface OpeningRow extends WinDrawLoss { family: string; variations: VariationRow[] }
export interface OpeningStats {
  rows: OpeningRow[];
  /** Games of this color with no usable opening name (variants included). */
  unnamed: number;
}

const byGames = (a: WinDrawLoss, b: WinDrawLoss) => totalOf(b) - totalOf(a);

export function openingStats(facts: GameFact[], color: PlayerColor): OpeningStats {
  const families = new Map<string, { rec: WinDrawLoss; vars: Map<string | null, WinDrawLoss> }>();
  let unnamed = 0;
  for (const f of facts) {
    if (f.color !== color) continue;
    if (!f.family) { unnamed++; continue; }
    let fam = families.get(f.family);
    if (!fam) families.set(f.family, (fam = { rec: emptyRecord(), vars: new Map() }));
    let v = fam.vars.get(f.variation);
    if (!v) fam.vars.set(f.variation, (v = emptyRecord()));
    addTo(fam.rec, f.outcome);
    addTo(v, f.outcome);
  }
  const rows = [...families].map(([family, { rec, vars }]) => ({
    family,
    ...rec,
    variations: [...vars].map(([variation, r]) => ({ variation, ...r })).sort(byGames),
  }));
  rows.sort((a, b) => byGames(a, b) || a.family.localeCompare(b.family));
  return { rows, unnamed };
}

/** Games behind one opening row, newest first. `variation` undefined = the whole family. */
export function gamesInOpening(
  facts: GameFact[], color: PlayerColor, family: string, variation: string | null | undefined,
): GameFact[] {
  return facts
    .filter((f) => f.color === color && f.family === family && (variation === undefined || f.variation === variation))
    .reverse();
}

// ── Day of week and time of day ──────────────────────────────────────────────

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const HOURS_PER_SLOT = 3;

function hourLabel(h: number): string {
  const x = h % 24;
  return `${x % 12 === 0 ? 12 : x % 12} ${x < 12 ? 'AM' : 'PM'}`;
}

export interface WhenStats {
  weekdays: RecordRow[];
  times: RecordRow[];
  /** Live games counted. Daily games run for days, so they have no weekday or hour. */
  games: number;
  daily: number;
}

export function whenStats(facts: GameFact[]): WhenStats {
  // Monday first, so the weekend sits together
  const weekdays = [1, 2, 3, 4, 5, 6, 0].map((d) => ({ key: String(d), label: WEEKDAYS[d], ...emptyRecord() }));
  const times = Array.from({ length: 24 / HOURS_PER_SLOT }, (_, i) => ({
    key: String(i),
    label: `${hourLabel(i * HOURS_PER_SLOT)} – ${hourLabel((i + 1) * HOURS_PER_SLOT)}`,
    ...emptyRecord(),
  }));
  let games = 0, daily = 0;
  for (const f of facts) {
    if (f.timeClass === 'daily') { daily++; continue; }
    games++;
    addTo(weekdays[(f.weekday + 6) % 7], f.outcome);
    addTo(times[Math.floor(f.hour / HOURS_PER_SLOT)], f.outcome);
  }
  return { weekdays, times, games, daily };
}

// ── Time controls and rating ─────────────────────────────────────────────────

export interface RatingPoint {
  /** Local midnight of the day. */
  t: number;
  /** Rating after the day's last game. */
  rating: number;
  games: number;
}

export interface TimeClassStats extends WinDrawLoss {
  timeClass: TimeClass;
  points: RatingPoint[];
  /** Rating after the first and last game in range; null with no rating games. */
  first: number | null;
  last: number | null;
  high: number | null;
  low: number | null;
}

function localDay(ms: number): number {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** `facts` must be oldest first. Variants and computer games have other ratings, so they're left out of the rating line. */
export function timeClassStats(facts: GameFact[]): TimeClassStats[] {
  const map = new Map<TimeClass, TimeClassStats>();
  for (const f of facts) {
    if (!f.timeClass) continue;
    let s = map.get(f.timeClass);
    if (!s) {
      map.set(f.timeClass, (s = {
        timeClass: f.timeClass, ...emptyRecord(),
        points: [], first: null, last: null, high: null, low: null,
      }));
    }
    addTo(s, f.outcome);
    if (!f.standard || f.computer || !(f.rating > 0)) continue;
    s.first ??= f.rating;
    s.last = f.rating;
    s.high = Math.max(s.high ?? f.rating, f.rating);
    s.low  = Math.min(s.low ?? f.rating, f.rating);
    const t = localDay(f.end);
    const prev = s.points[s.points.length - 1];
    if (prev?.t === t) { prev.rating = f.rating; prev.games++; }
    else s.points.push({ t, rating: f.rating, games: 1 });
  }
  return TIME_CLASSES.flatMap((tc) => map.get(tc) ?? []);
}

// ── Accuracy ─────────────────────────────────────────────────────────────────

export type BucketSize = 'day' | 'week' | 'month';
export interface AccuracyPoint { t: number; accuracy: number; games: number }

export interface AccuracyStats {
  average: number | null;
  /** Games with an accuracy figure, by where it came from. */
  fromChessCom: number;
  fromApp: number;
  /** Games matching the filters, with or without accuracy. */
  total: number;
  bucket: BucketSize;
  points: AccuracyPoint[];
}

function bucketStart(ms: number, size: BucketSize): number {
  const d = new Date(ms);
  if (size === 'month') return new Date(d.getFullYear(), d.getMonth(), 1).getTime();
  const back = size === 'week' ? (d.getDay() + 6) % 7 : 0; // weeks start on Monday
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - back).getTime();
}

/** Chess.com's accuracy where a game has it, otherwise the app's own (`appAccuracy`, by game id). */
export function accuracyStats(facts: GameFact[], appAccuracy: ReadonlyMap<string, number>): AccuracyStats {
  const samples: { t: number; acc: number }[] = [];
  let fromChessCom = 0, fromApp = 0, sum = 0;
  for (const f of facts) {
    const own = f.game.chesscomAccuracy?.[f.color];
    const acc = own ?? appAccuracy.get(f.game.id);
    if (acc === undefined) continue;
    if (own !== undefined) fromChessCom++;
    else fromApp++;
    sum += acc;
    samples.push({ t: f.end, acc });
  }

  let bucket: BucketSize = 'day';
  if (samples.length > 0) {
    const spanDays = (samples[samples.length - 1].t - samples[0].t) / DAY_MS;
    const activeDays = new Set(samples.map((s) => localDay(s.t))).size;
    const busy = samples.length / activeDays >= MIN_ACCURACY_SAMPLE;
    if (spanDays > 190) bucket = 'month';
    else if (spanDays > 62 || (spanDays > 14 && !busy)) bucket = 'week';
  }

  const groups = new Map<number, { sum: number; n: number }>();
  for (const s of samples) {
    const t = bucketStart(s.t, bucket);
    const g = groups.get(t);
    if (g) { g.sum += s.acc; g.n++; }
    else groups.set(t, { sum: s.acc, n: 1 });
  }

  return {
    average: samples.length > 0 ? sum / samples.length : null,
    fromChessCom,
    fromApp,
    total: facts.length,
    bucket,
    points: [...groups].map(([t, g]) => ({ t, accuracy: g.sum / g.n, games: g.n })).sort((a, b) => a.t - b.t),
  };
}

// ── How games end ────────────────────────────────────────────────────────────

export interface EndingRow { ending: Ending; games: number }
export type EndingStats = Record<Outcome, { total: number; rows: EndingRow[] }>;

export function endingStats(facts: GameFact[]): EndingStats {
  const counts: Record<Outcome, Map<Ending, number>> = { win: new Map(), draw: new Map(), loss: new Map() };
  for (const f of facts) counts[f.outcome].set(f.ending, (counts[f.outcome].get(f.ending) ?? 0) + 1);

  const finish = (o: Outcome) => {
    const rows = [...counts[o]].map(([ending, games]) => ({ ending, games })).sort((a, b) => b.games - a.games);
    return { total: rows.reduce((n, r) => n + r.games, 0), rows };
  };
  return { win: finish('win'), draw: finish('draw'), loss: finish('loss') };
}
