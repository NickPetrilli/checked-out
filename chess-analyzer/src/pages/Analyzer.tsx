import { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { GraduationCap, List, Palette, RotateCcw, Check, X as XIcon } from 'lucide-react';
import { Chess } from 'chess.js';
import type { Move, Square } from 'chess.js';

import ChessBoard from '../components/ChessBoard';
import GameList from '../components/GameList';
import ClassificationIcon from '../components/ClassificationIcon';
import PlayerBar from '../components/PlayerBar';
import ReviewReportRows from '../components/ReviewReportRows';
import SoundToggle from '../components/SoundToggle';
import { materialFromFen } from '../utils/material';
import { playMoveSound, playSound } from '../services/sounds';
import { scrollWithin } from '../utils/scrollWithin';
import useIsPhone from '../hooks/useIsPhone';
import { detectOpening } from '../utils/openings';
import { CLASS_META, CLASS_PHRASE } from '../utils/classificationMeta';
import { GameEndCard, KingBadge, ResultBar } from '../components/GameOutcome';
import { gameOutcome, kingSquare, type GameOutcome } from '../utils/gameOutcome';
import OpeningBar from '../components/lessons/OpeningBar';
import MateChances, { MateNote, type MateSearchState } from '../components/mates/MateChances';
import MateExplorerPanel from '../components/mates/MateExplorerPanel';
import PromotionPicker from '../components/PromotionPicker';
import useMateExplorer from '../hooks/useMateExplorer';
import { MATE_SCAN_VERSION, type MateChance } from '../services/mates';
import { sideNames } from '../utils/mateText';
import LoadingGames from '../components/LoadingGames';
import { useChessGamesContext } from '../context/ChessGamesContext';
import { ensureEngineReady, mainEngine } from '../services/stockfish';
import { explainMove } from '../services/aiExplainer';
import {
  classifyGame, summarizeGame, parsePlies, pvToSan, winPct, uciToSan, moveToUci, CLASS_ORDER,
  type Ply, type PositionEval, type MoveAnalysis, type MoveClass, type SideSummary,
} from '../services/moveClassifier';
import { findMates, reviewPositions, saveAnalysis, ratingOpts, REVIEW_DEPTH } from '../services/gameAnalysis';
import { getCachedAnalysis } from '../services/analysisCache';
import { formatEvalLabel, EvalBar } from '../utils/evalBar';
import { BOARD_THEMES, loadSavedTheme } from '../utils/boardThemes';
import type { BoardTheme } from '../utils/boardThemes';
import { PIECE_SETS, loadSavedPieceSet, getKingThumbnail } from '../utils/pieceSets';
import type { ParsedGame } from '../types/chess';

// ── Constants ─────────────────────────────────────────────────────────────────

const EXPLANATION_ERROR    = '__error__';

// ── Helpers ───────────────────────────────────────────────────────────────────

function formatScore(score: number): string {
  if (score >= 9_900)  return `M${10_000 - score}`;
  if (score <= -9_900) return `-M${10_000 + score}`;
  const s = (score / 100).toFixed(2);
  return score > 0 ? `+${s}` : s;
}

/** Moves the AI coach can explain (everything except book and forced moves). */
function isCoachable(a: MoveAnalysis | null | undefined): a is MoveAnalysis {
  return !!a && a.classification !== 'book' && a.classification !== 'forced';
}

// ── Move table ────────────────────────────────────────────────────────────────

interface MoveTableProps {
  plies:             Ply[];
  analysis:          (MoveAnalysis | null)[];
  currentPly:        number;
  onJump:            (idx: number) => void;
  explanations:      Record<number, string>;
  loadingExplainPly: number | null;
  onExplain:         (plyIdx: number) => void;
  /** Closes the list with the result, like a printed score sheet. */
  outcome:           GameOutcome | null;
}

function MoveTable({
  plies, analysis, currentPly, onJump,
  explanations, loadingExplainPly, onExplain, outcome,
}: MoveTableProps) {
  const activeRef   = useRef<HTMLButtonElement>(null);
  const listRef     = useRef<HTMLOListElement>(null);
  const resultRef   = useRef<HTMLLIElement>(null);
  const isExplaining = loadingExplainPly !== null;

  useEffect(() => {
    scrollWithin(listRef.current, currentPly === plies.length ? resultRef.current ?? activeRef.current : activeRef.current);
  }, [currentPly, plies.length]);

  const pairs: [Ply, number, Ply | undefined, number][] = [];
  for (let i = 0; i < plies.length; i += 2) {
    pairs.push([plies[i], i, plies[i + 1], i + 1]);
  }

  // Shared inline style for a move button — layout + typography only.
  // Active/hover backgrounds and the green left-border are handled by the
  // .move-btn CSS class in index.css to avoid inline-style specificity clashes.
  function moveBtnStyle(active: boolean): React.CSSProperties {
    return {
      flex: 1,
      display: 'flex',
      alignItems: 'center',
      gap: 4,
      padding: '4px 8px',
      fontFamily: '"Roboto Mono", monospace',
      fontSize: 14,
      lineHeight: 1.4,
      color: active ? 'var(--text-accent)' : 'var(--text-primary)',
      textAlign: 'left',
      cursor: 'pointer',
      minWidth: 0,
      outline: 'none',
    };
  }

  return (
    <div className="flex flex-col flex-1 min-h-0">

      {/* Move rows */}
      <ol ref={listRef} aria-label="Move list" className="move-list overflow-y-auto flex-1 min-h-0 list-none m-0 p-0 phone:flex-none phone:max-h-[45dvh]">
        {pairs.map(([white, wi, black, bi]) => {
          const wA = analysis[wi];
          const bA = black ? analysis[bi] : null;
          const wActive = currentPly === wi + 1;
          const bActive = currentPly === bi + 1;

          return (
            <li
              key={wi}
              className="flex items-stretch"
              style={{ borderBottom: '1px solid rgba(255,255,255,0.03)' }}
            >
              {/* Move number */}
              <span
                aria-hidden="true"
                className="flex items-center shrink-0 select-none tabular-nums"
                style={{
                  width: 32,
                  paddingLeft: 8,
                  fontSize: 12,
                  color: 'var(--text-secondary)',
                }}
              >
                {white.moveNumber}.
              </span>

              {/* ── White half ── */}
              <div className="flex items-center flex-1 min-w-0">
                <button
                  ref={wActive ? activeRef : undefined}
                  onClick={() => onJump(wi + 1)}
                  aria-label={`Move ${white.moveNumber} white: ${white.san}${wA ? `, ${CLASS_META[wA.classification].label}` : ''}`}
                  aria-current={wActive ? 'true' : undefined}
                  className="move-btn phone:min-h-10"
                  style={moveBtnStyle(wActive)}
                >
                  {wA && <ClassificationIcon c={wA.classification} size={15} />}
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {white.san}
                  </span>
                </button>

                {/* Ask Coach */}
                {isCoachable(wA) && (
                  loadingExplainPly === wi ? (
                    <span
                      className="w-3 h-3 border border-amber-400 border-t-transparent rounded-full animate-spin shrink-0 mr-1"
                      aria-label="Coach thinking…"
                    />
                  ) : (
                    <button
                      onClick={() => onExplain(wi)}
                      disabled={isExplaining}
                      aria-label={`Ask AI coach to explain ${white.san}`}
                      title="Ask AI coach"
                      className="shrink-0 p-1 phone:w-10 phone:h-10 phone:flex phone:items-center phone:justify-center rounded transition-colors disabled:opacity-30"
                      style={{
                        color: explanations[wi] !== undefined
                          ? 'var(--move-inaccuracy)'
                          : 'var(--text-secondary)',
                        opacity: isExplaining && loadingExplainPly !== wi ? 0.4 : 1,
                      }}
                    >
                      <GraduationCap className="w-3 h-3" />
                    </button>
                  )
                )}
              </div>

              {/* ── Black half ── */}
              <div className="flex items-center flex-1 min-w-0">
                {black ? (
                  <>
                    <button
                      ref={bActive ? activeRef : undefined}
                      onClick={() => onJump(bi + 1)}
                      aria-label={`Move ${black.moveNumber} black: ${black.san}${bA ? `, ${CLASS_META[bA.classification].label}` : ''}`}
                      aria-current={bActive ? 'true' : undefined}
                      className="move-btn phone:min-h-10"
                      style={moveBtnStyle(bActive)}
                    >
                      {bA && <ClassificationIcon c={bA.classification} size={15} />}
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {black.san}
                      </span>
                    </button>

                    {/* Ask Coach */}
                    {isCoachable(bA) && (
                      loadingExplainPly === bi ? (
                        <span
                          className="w-3 h-3 border border-amber-400 border-t-transparent rounded-full animate-spin shrink-0 mr-1"
                          aria-label="Coach thinking…"
                        />
                      ) : (
                        <button
                          onClick={() => onExplain(bi)}
                          disabled={isExplaining}
                          aria-label={`Ask AI coach to explain ${black.san}`}
                          title="Ask AI coach"
                          className="shrink-0 p-1 phone:w-10 phone:h-10 phone:flex phone:items-center phone:justify-center rounded transition-colors disabled:opacity-30"
                          style={{
                            color: explanations[bi] !== undefined
                              ? 'var(--move-inaccuracy)'
                              : 'var(--text-secondary)',
                            opacity: isExplaining && loadingExplainPly !== bi ? 0.4 : 1,
                          }}
                        >
                          <GraduationCap className="w-3 h-3" />
                        </button>
                      )
                    )}
                  </>
                ) : null}
              </div>
            </li>
          );
        })}
        {outcome && (
          <li ref={resultRef} className="text-center px-3 py-2" style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
            {outcome.score && <strong className="tabular-nums mr-1.5" style={{ color: 'var(--text-accent)' }}>{outcome.score}</strong>}
            {outcome.headline}
          </li>
        )}
      </ol>
    </div>
  );
}

// ── Review summary (chess.com "Game Review" card) ────────────────────────────

function AccuracyBox({ accuracy, side }: { accuracy: number | null; side: 'w' | 'b' }) {
  return (
    <div
      style={{
        minWidth: 64,
        padding: '6px 10px',
        borderRadius: 6,
        textAlign: 'center',
        fontSize: 18,
        fontWeight: 800,
        fontVariantNumeric: 'tabular-nums',
        backgroundColor: side === 'w' ? '#f4f1ec' : '#1c1a18',
        color: side === 'w' ? '#1c1a18' : '#f4f1ec',
        border: side === 'b' ? '1px solid rgba(255,255,255,0.12)' : '1px solid transparent',
        boxShadow: '0 2px 6px rgba(0,0,0,0.35)',
      }}
      title={accuracy !== null ? `Accuracy ${accuracy.toFixed(1)}%` : undefined}
    >
      {accuracy !== null ? accuracy.toFixed(1) : '—'}
    </div>
  );
}

function SummaryAvatar({ name, isUser }: { name: string; isUser: boolean }) {
  return (
    <div className="flex flex-col items-center gap-1 min-w-0" style={{ width: 96 }}>
      <div
        aria-hidden="true"
        style={{
          width: 36, height: 36, borderRadius: 6,
          backgroundColor: 'var(--bg-surface)',
          border: isUser ? '2px solid var(--brand-green)' : '1px solid rgba(255,255,255,0.08)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontSize: 15, fontWeight: 700, color: 'var(--text-primary)',
        }}
      >
        {name.charAt(0).toUpperCase()}
      </div>
      <span
        className="truncate w-full text-center"
        style={{ fontSize: 12, fontWeight: 600, color: isUser ? 'var(--text-accent)' : 'var(--text-secondary)' }}
      >
        {name}
      </span>
    </div>
  );
}

interface ReviewSummaryProps {
  summary:  { w: SideSummary; b: SideSummary };
  white:    { name: string; rating: number };
  black:    { name: string; rating: number };
  username: string;
  /** Jumps to the next move of this class (cycling), for either side. */
  onFind:   (c: MoveClass) => void;
}

function ReviewSummary({ summary, white, black, username, onFind }: ReviewSummaryProps) {
  const isUser = (n: string) => username.toLowerCase() === n.toLowerCase();

  return (
    <section
      aria-label="Game review summary"
      className="shrink-0"
      style={{ padding: '12px 14px 10px', borderBottom: '1px solid rgba(255,255,255,0.06)' }}
    >
      {/* Players */}
      <div className="flex items-start justify-between" style={{ paddingLeft: 70 }}>
        <SummaryAvatar name={white.name} isUser={isUser(white.name)} />
        <SummaryAvatar name={black.name} isUser={isUser(black.name)} />
      </div>

      {/* Accuracy */}
      <div className="flex items-center justify-between mt-2">
        <span style={{ width: 70, fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>Accuracy</span>
        <div className="flex justify-center" style={{ width: 96 }}>
          <AccuracyBox accuracy={summary.w.accuracy} side="w" />
        </div>
        <div className="flex justify-center" style={{ width: 96 }}>
          <AccuracyBox accuracy={summary.b.accuracy} side="b" />
        </div>
      </div>

      <div style={{ height: 1, backgroundColor: 'rgba(255,255,255,0.06)', margin: '10px 0 4px' }} />

      {/* Classification counts */}
      <ul className="list-none m-0 p-0">
        {CLASS_ORDER.map((c) => {
          const meta = CLASS_META[c];
          const wc = summary.w.counts[c];
          const bc = summary.b.counts[c];
          const any = wc + bc > 0;
          return (
            <li key={c}>
              <button
                onClick={() => any && onFind(c)}
                disabled={!any}
                className="w-full flex items-center justify-between rounded transition-colors enabled:hover:bg-white/[0.04] enabled:cursor-pointer"
                style={{ padding: '3px 0' }}
                title={any ? `Jump to ${meta.label.toLowerCase()} moves` : undefined}
              >
                <span style={{ width: 70, textAlign: 'left', fontSize: 12, color: 'var(--text-secondary)' }}>
                  {meta.label}
                </span>
                <span
                  className="tabular-nums"
                  style={{ width: 36, textAlign: 'right', fontSize: 13, fontWeight: 700, color: wc ? meta.color : 'var(--text-secondary)', opacity: wc ? 1 : 0.4 }}
                >
                  {wc}
                </span>
                <span style={{ opacity: any ? 1 : 0.35 }}>
                  <ClassificationIcon c={c} size={18} title={false} />
                </span>
                <span
                  className="tabular-nums"
                  style={{ width: 36, textAlign: 'left', fontSize: 13, fontWeight: 700, color: bc ? meta.color : 'var(--text-secondary)', opacity: bc ? 1 : 0.4 }}
                >
                  {bc}
                </span>
                <span style={{ width: 36 }} />
              </button>
            </li>
          );
        })}
      </ul>

      <ReviewReportRows summary={summary} whiteRating={white.rating} blackRating={black.rating} />
    </section>
  );
}

// ── Eval graph ───────────────────────────────────────────────────────────────

const GVW  = 1000;  // SVG viewBox width  (unitless, scales to container)
const GVH  = 80;    // SVG viewBox height (plot area)
const ZERO_Y = GVH / 2;
const PAD_T  = 3;   // top padding so the +10 line isn't flush with the edge

function gScoreToY(score: number): number {
  const s = Math.max(-1000, Math.min(1000, score));
  return ZERO_Y - (s / 1000) * (ZERO_Y - PAD_T);
}

interface EvalGraphProps {
  evals:      (PositionEval | null)[];
  analysis:   (MoveAnalysis | null)[];
  plies:      Ply[];
  currentPly: number;
  onJump:     (ply: number) => void;
}

const GRAPH_MARKED: MoveClass[] = ['brilliant', 'great', 'tricky', 'miss', 'mistake', 'blunder'];

function EvalGraph({ evals, analysis, plies, currentPly, onJump }: EvalGraphProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [hoverPly, setHoverPly] = useState<number | null>(null);

  const n            = evals.length;
  const lastAnalyzed = evals.reduce<number>((acc, e, i) => (e !== null ? i : acc), -1);

  // Need at least 2 points to draw anything meaningful
  if (n < 2 || lastAnalyzed < 1) return null;

  const plyToX = (i: number): number => (i / (n - 1)) * GVW;

  // Build SVG paths through analyzed positions only.
  // Null evals (rare engine failures mid-game) produce a gap in the line.
  let lineD = '';
  let areaD = '';
  for (let i = 0; i <= lastAnalyzed; i++) {
    const e = evals[i];
    const x = plyToX(i);
    const y = e !== null ? gScoreToY(e.score) : ZERO_Y;
    if (i === 0) {
      lineD = `M ${x},${y}`;
      areaD = `M ${x},${ZERO_Y} L ${x},${y}`;
    } else {
      lineD += ` L ${x},${y}`;
      areaD += ` L ${x},${y}`;
    }
  }
  areaD += ` L ${plyToX(lastAnalyzed)},${ZERO_Y} Z`;

  // Brilliant / great / tricky / miss / mistake / blunder dots on the graph line
  const markers: { x: number; y: number; color: string; key: number }[] = [];
  for (let i = 0; i < plies.length && i < lastAnalyzed; i++) {
    const e = evals[i + 1];
    const a = analysis[i];
    if (!e || !a || !GRAPH_MARKED.includes(a.classification)) continue;
    markers.push({
      x: plyToX(i + 1),
      y: gScoreToY(e.score),
      color: CLASS_META[a.classification].color,
      key: i,
    });
  }

  // X-axis labels: every 10 plies = every 5 full moves
  const xLabels: { pct: number; text: string }[] = [];
  for (let ply = 10; ply < n; ply += 10) {
    xLabels.push({ pct: ply / (n - 1), text: String(Math.round(ply / 2)) });
  }

  function getPlyFromEvent(e: React.MouseEvent): number {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return 0;
    const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    return Math.round(pct * (n - 1));
  }

  // Clamp hover ply to analyzed range so tooltip only appears over known data
  const clampedHover = hoverPly !== null ? Math.min(hoverPly, lastAnalyzed) : null;
  const hoverEval    = clampedHover !== null ? evals[clampedHover] : null;
  const hoverSan     = clampedHover !== null && clampedHover > 0 ? plies[clampedHover - 1] : null;

  const curEval = evals[currentPly];
  const curY = curEval ? gScoreToY(curEval.score) : ZERO_Y;
  const curX = plyToX(currentPly);

  return (
    <div
      style={{
        position: 'relative',
        borderRadius: 6,
        backgroundColor: 'var(--bg-secondary)',
        overflow: 'hidden',
        marginTop: 8,
      }}
    >
      <svg
        ref={svgRef}
        viewBox={`0 0 ${GVW} ${GVH}`}
        preserveAspectRatio="none"
        style={{ display: 'block', width: '100%', height: 78, cursor: 'crosshair' }}
        onMouseMove={e => setHoverPly(getPlyFromEvent(e))}
        onMouseLeave={() => setHoverPly(null)}
        onClick={e => onJump(getPlyFromEvent(e))}
        aria-label="Evaluation graph"
        role="img"
      >
        <defs>
          <clipPath id="ecg-upper">
            <rect x={0} y={0} width={GVW} height={ZERO_Y} />
          </clipPath>
          <clipPath id="ecg-lower">
            <rect x={0} y={ZERO_Y} width={GVW} height={GVH - ZERO_Y} />
          </clipPath>
        </defs>

        {/* Two-tone area fill: white = white advantage, dark = black advantage */}
        <path d={areaD} fill="rgba(255,255,255,0.15)" clipPath="url(#ecg-upper)" />
        <path d={areaD} fill="rgba(0,0,0,0.4)"        clipPath="url(#ecg-lower)" />

        {/* Dashed zero line */}
        <line
          x1={0} y1={ZERO_Y} x2={GVW} y2={ZERO_Y}
          stroke="rgba(255,255,255,0.18)" strokeWidth={0.8} strokeDasharray="3,3"
        />

        {/* Eval line */}
        <path d={lineD} fill="none" stroke="#b0aca6" strokeWidth={1.5} />

        {/* Hover vertical indicator */}
        {clampedHover !== null && (
          <line
            x1={plyToX(clampedHover)} y1={0} x2={plyToX(clampedHover)} y2={GVH}
            stroke="rgba(255,255,255,0.25)" strokeWidth={1}
          />
        )}

        {/* Classification markers */}
        {markers.map(m => (
          <circle key={m.key} cx={m.x} cy={m.y} r={4.5} fill={m.color} stroke="rgba(0,0,0,0.5)" strokeWidth={0.8} />
        ))}

        {/* Current ply: vertical line + dot */}
        <line
          x1={curX} y1={0} x2={curX} y2={GVH}
          stroke="rgba(255,255,255,0.45)" strokeWidth={1}
        />
        <circle cx={curX} cy={curY} r={3} fill="white" />
      </svg>

      {/* X-axis labels rendered as HTML so they aren't distorted by preserveAspectRatio="none" */}
      <div
        style={{
          position: 'relative',
          height: 14,
          fontSize: 10,
          color: 'var(--text-secondary)',
          opacity: 0.6,
        }}
      >
        {xLabels.map(({ pct, text }) => (
          <span
            key={text}
            style={{
              position: 'absolute',
              left: `${pct * 100}%`,
              transform: 'translateX(-50%)',
              lineHeight: '14px',
            }}
          >
            {text}
          </span>
        ))}
      </div>

      {/* Hover tooltip */}
      {clampedHover !== null && hoverEval !== null && (
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            top: 4,
            left: `clamp(4px, calc(${(clampedHover / (n - 1)) * 100}% - 52px), calc(100% - 108px))`,
            pointerEvents: 'none',
            backgroundColor: 'var(--bg-tertiary)',
            border: '1px solid rgba(255,255,255,0.1)',
            borderRadius: 4,
            padding: '2px 7px',
            zIndex: 20,
            whiteSpace: 'nowrap',
          }}
        >
          <span
            style={{
              fontSize: 11,
              color: 'var(--text-primary)',
              fontFamily: '"Roboto Mono", monospace',
            }}
          >
            {hoverSan
              ? `${hoverSan.moveNumber}${hoverSan.color === 'b' ? '…' : '.'} ${hoverSan.san} `
              : 'Start '}
            <span style={{ color: 'var(--text-secondary)' }}>
              {formatEvalLabel(hoverEval.score)}
            </span>
          </span>
        </div>
      )}
    </div>
  );
}

// ── Coach bubble (chess.com-style move feedback) ─────────────────────────────

const CLASS_DETAIL: Partial<Record<MoveClass, string>> = {
  brilliant:  'A sound sacrifice — material given up for a winning idea.',
  great:      'The only good move in the position. Every alternative loses ground.',
  tricky:     'Not the engine\'s first choice, but your opponent has only one good reply.',
  miss:       'Your opponent slipped, and this move let them off the hook.',
  blunder:    'This move seriously damages your position.',
  mistake:    'A better option was available.',
  inaccuracy: 'A slightly better move was available.',
  book:       'A well-known opening move.',
  forced:     'The only legal move.',
};

const RETRYABLE: MoveClass[] = ['inaccuracy', 'mistake', 'miss', 'blunder'];

function CoachBubble({
  ply, analysis, evalAfter, onShowBest, showingBest, onRetry,
}: {
  ply:         Ply;
  analysis:    MoveAnalysis;
  evalAfter:   number | undefined;
  onShowBest:  () => void;
  showingBest: boolean;
  onRetry:     () => void;
}) {
  const c        = analysis.classification;
  const meta     = CLASS_META[c];
  const goodish  = c === 'brilliant' || c === 'great' || c === 'best' || c === 'book' || c === 'forced';
  const showBest = !goodish && !!analysis.bestSan;

  return (
    <div
      className="shrink-0"
      style={{
        margin: '8px 12px',
        padding: '10px 12px',
        borderRadius: 8,
        backgroundColor: 'var(--bg-tertiary)',
        border: `1px solid color-mix(in srgb, ${meta.color} 35%, transparent)`,
        boxShadow: `inset 3px 0 0 ${meta.color}`,
      }}
    >
      <div className="flex items-center gap-2">
        <ClassificationIcon c={c} size={22} />
        <p className="flex-1 min-w-0" style={{ fontSize: 14, fontWeight: 700, color: meta.color, lineHeight: 1.3 }}>
          <span style={{ fontFamily: '"Roboto Mono", monospace' }}>{ply.san}</span> {CLASS_PHRASE[c]}
        </p>
        {evalAfter !== undefined && (
          <span
            className="tabular-nums shrink-0"
            style={{
              fontFamily: '"Roboto Mono", monospace', fontSize: 12, fontWeight: 700,
              padding: '1px 6px', borderRadius: 4,
              backgroundColor: evalAfter >= 0 ? '#f4f1ec' : '#1c1a18',
              color: evalAfter >= 0 ? '#1c1a18' : '#f4f1ec',
            }}
          >
            {formatEvalLabel(evalAfter)}
          </span>
        )}
      </div>

      {CLASS_DETAIL[c] && (
        <p style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.5, marginTop: 6 }}>
          {CLASS_DETAIL[c]}
        </p>
      )}

      {showBest && (
        <div className="flex items-center justify-between gap-2 mt-2">
          <p style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
            The best move was{' '}
            <span style={{ fontFamily: '"Roboto Mono", monospace', fontWeight: 700, color: 'var(--move-best)' }}>
              {analysis.bestSan}
            </span>
          </p>
          <div className="flex gap-1.5 shrink-0">
            {RETRYABLE.includes(c) && (
              <button
                className="btn-secondary flex items-center gap-1"
                style={{ fontSize: 11, padding: '4px 10px' }}
                onClick={onRetry}
                title="Try to find a better move"
              >
                <RotateCcw className="w-3 h-3" /> Retry
              </button>
            )}
            <button
              className="btn-primary"
              style={{ fontSize: 11, padding: '4px 10px' }}
              onClick={onShowBest}
              aria-pressed={showingBest}
            >
              {showingBest ? 'Hide best' : 'Best'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Retry panel (chess.com "Retry": find a better move) ──────────────────────

type RetryState = 'waiting' | 'checking' | 'correct' | 'wrong' | 'solution';

function RetryPanel({
  ply, state, triedSan, bestSan, onShowSolution, onDone,
}: {
  ply:            Ply;
  state:          RetryState;
  triedSan:       string | null;
  bestSan:        string | null;
  onShowSolution: () => void;
  onDone:         () => void;
}) {
  const side = ply.color === 'w' ? 'White' : 'Black';
  const color =
    state === 'correct' ? 'var(--move-best)' : state === 'wrong' ? 'var(--move-blunder)' : 'var(--text-accent)';
  return (
    <div
      className="shrink-0"
      role="status"
      aria-live="polite"
      style={{
        margin: '8px 12px', padding: '10px 12px', borderRadius: 8,
        backgroundColor: 'var(--bg-tertiary)',
        border: `1px solid color-mix(in srgb, ${color} 40%, transparent)`,
        boxShadow: `inset 3px 0 0 ${color}`,
      }}
    >
      <div className="flex items-center gap-2" style={{ color, fontWeight: 700, fontSize: 14 }}>
        {(state === 'correct' || state === 'solution') && <Check className="w-4 h-4" strokeWidth={3} />}
        {state === 'wrong' && <XIcon className="w-4 h-4" strokeWidth={3} />}
        {state === 'checking' && (
          <span className="w-3.5 h-3.5 border-2 border-t-transparent rounded-full animate-spin" style={{ borderColor: 'var(--text-secondary)', borderTopColor: 'transparent' }} />
        )}
        <span>
          {state === 'waiting'  && `Find a better move for ${side}`}
          {state === 'checking' && `Checking ${triedSan ?? ''}…`}
          {state === 'correct'  && `${triedSan} is correct!`}
          {state === 'wrong'    && `${triedSan} isn't it. Try again`}
          {state === 'solution' && `The best move was ${bestSan}`}
        </span>
      </div>
      <p style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
        {state === 'correct'
          ? (triedSan === bestSan ? 'That is the engine’s top move.' : `Engine’s top choice was ${bestSan}, but yours is just as good.`)
          : state === 'solution'
            ? `Instead of ${ply.san}.`
            : `Move a piece to try something better than ${ply.san}.`}
      </p>
      <div className="flex gap-1.5 mt-2">
        {state !== 'correct' && state !== 'solution' && (
          <button className="btn-secondary" style={{ fontSize: 11, padding: '4px 10px' }} onClick={onShowSolution}>
            Show solution
          </button>
        )}
        <button className="btn-primary" style={{ fontSize: 11, padding: '4px 10px' }} onClick={onDone}>
          {state === 'correct' || state === 'solution' ? 'Continue' : 'Cancel'}
        </button>
      </div>
    </div>
  );
}

// ── Engine lines ─────────────────────────────────────────────────────────────

interface EngineLinesProps {
  fen:        string;
  plyEval:    PositionEval | null;
  isAnalyzed: boolean;
  /** Loaded from an earlier review instead of analyzed just now. */
  saved:      boolean;
  expanded:   boolean;
  onToggle:   () => void;
}

function EngineLines({ fen, plyEval, isAnalyzed, saved, expanded, onToggle }: EngineLinesProps) {
  const lines = useMemo(
    () => (plyEval?.lines ?? []).map((l) => ({ score: l.score, san: pvToSan(fen, l.pv, 7) })),
    [fen, plyEval],
  );

  return (
    <div className="shrink-0" style={{ borderTop: '1px solid rgba(255,255,255,0.06)' }}>
      <div className="flex items-center justify-between px-3 py-2">
        <span
          style={{
            fontSize: 11, fontWeight: 600, letterSpacing: '0.08em',
            textTransform: 'uppercase', color: 'var(--text-secondary)',
          }}
        >
          Engine
        </span>
        <button
          onClick={onToggle}
          aria-label={expanded ? 'Collapse engine lines' : 'Expand engine lines'}
          aria-expanded={expanded}
          className="text-xs transition-colors phone:w-11 phone:h-10 phone:-my-2 phone:-mr-3"
          style={{ color: 'var(--text-secondary)' }}
        >
          {expanded ? '▲' : '▼'}
        </button>
      </div>

      {expanded && (
        <div className="px-3 pb-3 flex flex-col gap-1.5">
          {!isAnalyzed || !plyEval ? (
            <p style={{ fontSize: 12, color: 'var(--text-secondary)', opacity: 0.5 }}>
              {isAnalyzed ? 'No engine data.' : 'Analyzing…'}
            </p>
          ) : lines.length === 0 ? (
            <p style={{ fontSize: 12, color: 'var(--text-secondary)', opacity: 0.6 }}>
              Game over · {formatEvalLabel(plyEval.score)}
            </p>
          ) : (
            <>
              {lines.map((line, k) => (
                <div key={k} className="flex items-baseline gap-2.5">
                  <span
                    className="shrink-0 tabular-nums text-center"
                    style={{
                      fontFamily: '"Roboto Mono", monospace', fontSize: 12, fontWeight: 700,
                      minWidth: 46, padding: '1px 4px', borderRadius: 3,
                      backgroundColor: line.score >= 0 ? '#f4f1ec' : '#1c1a18',
                      color: line.score >= 0 ? '#1c1a18' : '#f4f1ec',
                    }}
                  >
                    {formatEvalLabel(line.score)}
                  </span>
                  <div
                    style={{
                      fontFamily: '"Roboto Mono", monospace', fontSize: 12, lineHeight: 1.5,
                      wordBreak: 'break-word', minWidth: 0, flex: 1,
                    }}
                  >
                    <span style={{ fontWeight: 700, color: 'var(--text-accent)' }}>{line.san[0] ?? '—'}</span>
                    {line.san.length > 1 && (
                      <span style={{ color: 'var(--text-secondary)' }}> {line.san.slice(1).join(' ')}</span>
                    )}
                  </div>
                </div>
              ))}
              <p style={{ fontSize: 10, color: 'var(--text-secondary)', opacity: 0.4, marginTop: 4 }}>
                Depth: {plyEval.depth || REVIEW_DEPTH} · Stockfish 18{saved && ' · Saved analysis'}
              </p>
            </>
          )}
        </div>
      )}
    </div>
  );
}

// ── Empty state ───────────────────────────────────────────────────────────────

function EmptyState({ engineError }: { engineError: string | null }) {
  return (
    <div className="flex flex-col items-center justify-center flex-1 gap-6 p-8 text-center">
      <div
        className="flex items-center justify-center w-16 h-16 rounded-2xl text-4xl"
        style={{
          background: 'rgba(255,255,255,0.03)',
          border: '1px solid rgba(255,255,255,0.07)',
          boxShadow: '0 4px 24px rgba(0,0,0,0.4)',
        }}
        aria-hidden="true"
      >
        ♟
      </div>
      <div className="flex flex-col gap-2">
        <p className="font-bold text-lg" style={{ color: 'var(--text-accent)', letterSpacing: '-0.02em' }}>
          No games loaded
        </p>
        <p className="text-sm max-w-xs" style={{ color: 'var(--text-secondary)', lineHeight: 1.6 }}>
          Fetch your Chess.com games on the Home page first, then come back here to analyze them.
        </p>
      </div>
      <Link to="/" className="btn-primary text-sm">
        Go to Home
      </Link>
      {engineError && (
        <div
          role="alert"
          className="mt-2 w-full max-w-sm rounded-xl px-4 py-3 text-sm"
          style={{
            background: 'rgba(204,50,50,0.1)',
            border: '1px solid rgba(204,50,50,0.3)',
            color: '#f87171',
          }}
        >
          <p className="font-semibold mb-1">Chess engine failed to load</p>
          <p style={{ opacity: 0.8 }}>{engineError}</p>
          <p className="mt-1 text-xs" style={{ opacity: 0.6 }}>
            Analysis will be unavailable. Try refreshing the page.
          </p>
        </div>
      )}
    </div>
  );
}

// ── Main component ────────────────────────────────────────────────────────────

export default function Analyzer() {
  const { games, loading, selectedGame, selectGame, username, profile } = useChessGamesContext();
  const [searchParams, setSearchParams] = useSearchParams();

  const [plies,                setPlies]                = useState<Ply[]>([]);
  const [fens,                 setFens]                 = useState<string[]>([]);
  const [evals,                setEvals]                = useState<(PositionEval | null)[]>([]);
  const [currentPly,           setCurrentPly]           = useState(0);
  const [isAnalyzing,          setIsAnalyzing]          = useState(false);
  const [fromCache,            setFromCache]            = useState(false);
  const [analysisDone,         setAnalysisDone]         = useState(0);
  const [analysisTotal,        setAnalysisTotal]        = useState(0);
  const [engineError,          setEngineError]          = useState<string | null>(null);
  const [leftOpen,             setLeftOpen]             = useState(true);
  const [phoneListOpen,        setPhoneListOpen]        = useState(false);
  const [flipped,              setFlipped]              = useState(false);
  const [opening,              setOpening]              = useState<string | null>(null);
  const [clocks,               setClocks]               = useState<(number | null)[]>([]);
  const [initialClock,         setInitialClock]         = useState<number | null>(null);
  // Retry mode: replay the position before a mistake and look for a better move
  const [retry,                setRetry]                = useState<{
    ply: number; fen: string; state: RetryState; triedSan: string | null; lastMove: [string, string] | null;
  } | null>(null);
  const [retryLegal,           setRetryLegal]           = useState<Move[]>([]);
  const [boardTheme,           setBoardTheme]           = useState<BoardTheme>(loadSavedTheme);
  const [themePickerOpen,      setThemePickerOpen]      = useState(false);
  const [pieceSet,             setPieceSetState]        = useState(loadSavedPieceSet);
  const [piecePickerOpen,      setPiecePickerOpen]      = useState(false);
  const [explanations,         setExplanations]         = useState<Record<number, string>>({});
  const [loadingExplainPly,    setLoadingExplainPly]    = useState<number | null>(null);
  const [activeExplanationPly, setActiveExplanationPly] = useState<number | null>(null);
  const [showEngineLines,      setShowEngineLines]      = useState(true);
  const [showBestMoveFor,      setShowBestMoveFor]      = useState<number | null>(null);
  const [panelTab,             setPanelTab]             = useState<'report' | 'analysis' | 'mates'>('report');
  const [mateSearch,           setMateSearch]           = useState<MateSearchState>({ status: 'idle' });

  const cancelRef       = useRef(0);

  // Playing through a forced mate: takes over the board and the side panel
  const explorer      = useMateExplorer(flipped);
  const exploring     = explorer.chance !== null;
  const closeExplorer = explorer.close;

  // On phones the game list is its own screen, shown until a game is open
  const isPhone  = useIsPhone();
  const listOpen = isPhone ? phoneListOpen || fens.length === 0 : leftOpen;

  /** Phones: bring the board back into view after a jump from further down the page. */
  const showBoard = () => { if (isPhone) window.scrollTo({ top: 0, behavior: 'smooth' }); };

  // Classifications are computed once the whole game has been evaluated
  // (each move needs the evals before and after it, plus the 2nd-best line).
  const analysisComplete = !isAnalyzing && plies.length > 0;
  const analysis = useMemo(
    () => (analysisComplete && selectedGame ? classifyGame(plies, evals, ratingOpts(selectedGame)) : []),
    [analysisComplete, plies, evals, selectedGame],
  );
  const summary = useMemo(
    () => (analysis.length > 0 ? summarizeGame(plies, evals, analysis) : null),
    [plies, evals, analysis],
  );
  const themePickerRef  = useRef<HTMLDivElement>(null);
  const piecePickerRef  = useRef<HTMLDivElement>(null);

  // Pre-warm engine
  useEffect(() => {
    ensureEngineReady().catch((err: unknown) => {
      setEngineError(err instanceof Error ? err.message : 'Failed to load chess engine.');
    });
  }, []);

  // Close theme picker on outside click
  useEffect(() => {
    function onDown(e: MouseEvent) {
      if (themePickerRef.current && !themePickerRef.current.contains(e.target as Node)) {
        setThemePickerOpen(false);
      }
      if (piecePickerRef.current && !piecePickerRef.current.contains(e.target as Node)) {
        setPiecePickerOpen(false);
      }
    }
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);

  const selectPieceSet = useCallback((id: string) => {
    const found = PIECE_SETS.find(s => s.id === id);
    if (!found) return;
    localStorage.setItem('chess-piece-set', id);
    setPieceSetState(found);
  }, []);

  // ── Forced mates ────────────────────────────────────────────────────────────

  /** Runs after the review: a deeper search for mates, saved with the game's analysis. */
  const searchForMates = useCallback(
    async (game: ParsedGame, newPlies: Ply[], newFens: string[], reviewed: (PositionEval | null)[], depth: number, token: number) => {
      const isCancelled = () => cancelRef.current !== token;
      setMateSearch({ status: 'searching', done: 0, total: 0 });
      try {
        const found = await findMates(newPlies, newFens, reviewed, {
          isCancelled,
          onProgress: (done, total) => setMateSearch({ status: 'searching', done, total }),
        });
        if (!found || isCancelled()) return;
        setEvals(found.evals);
        setMateSearch({ status: 'done', chances: found.scan.chances });
        if (!game.id.startsWith('playground-')) void saveAnalysis(game, newPlies, found.evals, depth, found.scan);
      } catch (err) {
        console.error('Mate search failed:', err);
        if (!isCancelled()) setMateSearch({ status: 'failed' });
      }
    },
    [],
  );

  // ── Game selection ──────────────────────────────────────────────────────────

  const handleSelectGame = useCallback(
    async (game: ParsedGame, jumpToPly?: number) => {
      selectGame(game);

      const token = ++cancelRef.current;
      const parsed = parsePlies(game.pgn);
      const { plies: newPlies, fens: newFens } = parsed;

      setPlies(newPlies);
      setFens(newFens);
      setOpening(parsed.opening ?? game.openingName ?? detectOpening(newPlies.map((p) => p.san)));
      setClocks(parsed.clocks);
      setInitialClock(parsed.initialClock);
      setRetry(null);
      closeExplorer();
      setMateSearch({ status: 'idle' });
      setEvals(new Array(newFens.length).fill(null));
      setCurrentPly(jumpToPly ?? 0);
      setIsAnalyzing(true);
      setFromCache(false);
      setAnalysisDone(0);
      setAnalysisTotal(newFens.length);
      setExplanations({});
      setActiveExplanationPly(null);
      setLoadingExplainPly(null);
      setShowBestMoveFor(null);
      setPanelTab(jumpToPly !== undefined ? 'analysis' : 'report');
      // Like chess.com, review from the user's side of the board
      setFlipped(!!username && game.black.toLowerCase() === username.toLowerCase());

      // Reuse saved analysis (from an earlier review or the brilliant scanner)
      // so the classifications match what the Brilliants page shows.
      const cached = await getCachedAnalysis(game.id);
      if (cancelRef.current !== token) return;
      if (cached && cached.evals.length === newFens.length && cached.evals.every(Boolean)) {
        setEvals(cached.evals);
        setAnalysisDone(newFens.length);
        setFromCache(true);
        setIsAnalyzing(false);
        if (cached.mates?.version === MATE_SCAN_VERSION) setMateSearch({ status: 'done', chances: cached.mates.chances });
        else if (!engineError) void searchForMates(game, newPlies, newFens, cached.evals, cached.depth, token);
        return;
      }

      if (engineError) {
        setIsAnalyzing(false);
        return;
      }

      const result = await reviewPositions(newFens, {
        depth: REVIEW_DEPTH,
        isCancelled: () => cancelRef.current !== token,
        onProgress: (done, ev) => {
          setEvals([...ev]);
          setAnalysisDone(done);
        },
      });
      if (!result || cancelRef.current !== token) return;

      setIsAnalyzing(false);
      if (!result.every(Boolean)) {
        setMateSearch({ status: 'failed' });
        return;
      }
      if (!game.id.startsWith('playground-')) void saveAnalysis(game, newPlies, result, REVIEW_DEPTH);
      void searchForMates(game, newPlies, newFens, result, REVIEW_DEPTH, token);
    },
    [selectGame, engineError, username, closeExplorer, searchForMates],
  );

  // ── Deep link: /analyzer?game=<id>&ply=<index> (from the Brilliants page) ────

  useEffect(() => {
    const gameId = searchParams.get('game');
    if (!gameId || games.length === 0) return;
    const game = games.find((g) => g.id === gameId);
    const plyParam = parseInt(searchParams.get('ply') ?? '', 10);
    setSearchParams({}, { replace: true });
    if (!game) return;
    void handleSelectGame(game, Number.isFinite(plyParam) ? plyParam + 1 : undefined);
  }, [searchParams, games, handleSelectGame, setSearchParams]);

  /** Before leaving for a lesson: makes the browser's Back button return to this game and move. */
  const rememberGame = () => {
    if (!selectedGame) return;
    if (selectedGame.id.startsWith('playground-')) {
      sessionStorage.setItem('playground-review-pgn', selectedGame.pgn);
      return;
    }
    const link = new URLSearchParams({ game: selectedGame.id });
    if (panelTab === 'analysis') link.set('ply', String(currentPly - 1));
    window.history.replaceState(window.history.state, '', `/analyzer?${link}`);
  };

  // ── Playground game auto-load ────────────────────────────────────────────────

  const didLoadPlaygroundRef = useRef(false);
  useEffect(() => {
    if (didLoadPlaygroundRef.current) return;
    const pgn = sessionStorage.getItem('playground-review-pgn');
    if (!pgn) return;
    didLoadPlaygroundRef.current = true;
    sessionStorage.removeItem('playground-review-pgn');
    const date = new Date().toISOString().slice(0, 10);
    handleSelectGame({
      id: `playground-${Date.now()}`,
      white: pgn.match(/\[White "([^"]+)"\]/)?.[1] ?? 'White',
      black: pgn.match(/\[Black "([^"]+)"\]/)?.[1] ?? 'Black',
      whiteRating: 0,
      blackRating: 0,
      date,
      pgn,
      timeControl: '-',
      result: 'draw',
      gameType: 'computer',
    });
  }, [handleSelectGame]);

  // ── AI explanation ──────────────────────────────────────────────────────────

  const handleExplain = useCallback(
    async (plyIdx: number) => {
      // Serve from cache; skip error sentinel so user can retry after a failure
      if (explanations[plyIdx] !== undefined && explanations[plyIdx] !== EXPLANATION_ERROR) {
        setActiveExplanationPly(plyIdx);
        return;
      }

      setLoadingExplainPly(plyIdx);
      setActiveExplanationPly(plyIdx);

      const ply         = plies[plyIdx];
      const a           = analysis[plyIdx];
      const bestMoveSan = a?.bestSan ?? a?.bestUci ?? '';

      try {
        const text = await explainMove({
          fen:            ply.fenBefore,
          movePlayed:     ply.san,
          bestMove:       bestMoveSan,
          classification: a?.classification ?? 'inaccuracy',
          playerColor:    ply.color === 'w' ? 'white' : 'black',
          moveNumber:     ply.moveNumber,
        });
        setExplanations(prev => ({ ...prev, [plyIdx]: text }));
      } catch {
        setExplanations(prev => ({ ...prev, [plyIdx]: EXPLANATION_ERROR }));
      }

      setLoadingExplainPly(null);
    },
    [plies, analysis, explanations],
  );

  // ── Keyboard navigation ─────────────────────────────────────────────────────

  const goTo = useCallback(
    (idx: number) => {
      setCurrentPly(Math.max(0, Math.min(idx, fens.length - 1)));
      setPanelTab('analysis');
      setRetry(null);
      closeExplorer();
    },
    [fens.length, closeExplorer],
  );

  // The ◀ ▶ buttons and arrow keys step through the mating line while exploring one
  const { goTo: explorerGoTo } = explorer;
  const position = exploring ? explorer.at : currentPly;
  const lastPosition = exploring ? explorer.line.length : fens.length - 1;
  const step = exploring ? explorerGoTo : goTo;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === 'INPUT') return;
      if (e.key === 'ArrowLeft')  step(position - 1);
      if (e.key === 'ArrowRight') step(position + 1);
      if (e.key === 'Home')       step(0);
      if (e.key === 'End')        step(lastPosition);
      if (e.key === 'f' || e.key === 'F') setFlipped((f) => !f);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [position, step, lastPosition]);

  // Clear Coach Analysis panel whenever the user navigates to a different move
  useEffect(() => {
    setActiveExplanationPly(null);
  }, [currentPly]);

  // ── Move sounds while stepping through the game ─────────────────────────────

  const prevPlyRef = useRef(0);
  useEffect(() => {
    const prev = prevPlyRef.current;
    prevPlyRef.current = currentPly;
    const ply = plies[currentPly - 1];
    // Whoever sits at the top of the board is the opponent
    if (currentPly === prev + 1 && ply) playMoveSound(ply.san, (ply.color === 'b') !== flipped);
    else if (currentPly === prev - 1) playSound('move');
  }, [currentPly, plies, flipped]);

  // ── Retry ────────────────────────────────────────────────────────────────────

  const retryTokenRef = useRef(0);
  const [retrySelected, setRetrySelected] = useState<string | null>(null);

  const startRetry = useCallback((plyIdx: number) => {
    const ply = plies[plyIdx];
    if (!ply) return;
    retryTokenRef.current++;
    setShowBestMoveFor(null);
    setActiveExplanationPly(null);
    setRetrySelected(null);
    setRetryLegal([]);
    setRetry({
      ply: plyIdx, fen: ply.fenBefore, state: 'waiting', triedSan: null,
      lastMove: plyIdx > 0 ? [plies[plyIdx - 1].from, plies[plyIdx - 1].to] : null,
    });
  }, [plies]);

  const endRetry = useCallback(() => {
    retryTokenRef.current++;
    setRetry(null);
    setRetrySelected(null);
    setRetryLegal([]);
  }, []);

  const showRetrySolution = useCallback(() => {
    if (!retry) return;
    const ply = plies[retry.ply];
    const best = analysis[retry.ply]?.bestUci;
    if (!best) return;
    const c = new Chess(ply.fenBefore);
    try {
      const m = c.move({ from: best.slice(0, 2), to: best.slice(2, 4), promotion: best[4] ?? undefined });
      retryTokenRef.current++;
      playMoveSound(m.san);
      setRetry({ ...retry, fen: c.fen(), state: 'solution', triedSan: m.san, lastMove: [m.from, m.to] });
    } catch { /* ignore */ }
  }, [retry, plies, analysis]);

  const handleRetryMove = useCallback((from: string, to: string): boolean => {
    if (!retry || retry.state === 'checking' || retry.state === 'correct' || retry.state === 'solution') return false;
    const ply = plies[retry.ply];
    const a   = analysis[retry.ply];
    const c   = new Chess(ply.fenBefore);
    let m: Move;
    try {
      m = c.move({ from, to, promotion: 'q' });
    } catch {
      return false;
    }
    playMoveSound(m.san);
    setRetrySelected(null);
    setRetryLegal([]);

    const token = ++retryTokenRef.current;
    const uci   = moveToUci(m);
    const base  = { ...retry, fen: c.fen(), triedSan: m.san, lastMove: [m.from, m.to] as [string, string] };

    const markCorrect = () => {
      playSound('correct');
      setRetry({ ...base, state: 'correct' });
    };
    const markWrong = () => {
      playSound('incorrect');
      setRetry({ ...base, state: 'wrong' });
      // Put the position back so the user can try again
      setTimeout(() => {
        if (retryTokenRef.current !== token) return;
        setRetry((r) => r && { ...r, fen: ply.fenBefore, lastMove: retry.lastMove });
      }, 900);
    };

    if (a && uci === a.bestUci) {
      markCorrect();
      return true;
    }
    if (uci === ply.uci || !a) {
      markWrong();
      return true;
    }

    // Not the engine's first choice: accept it if it's about as good. The 2nd
    // engine line from the review is the fairest comparison (same search);
    // otherwise evaluate it now. 3% allows for shallow-search noise.
    const TOLERANCE = 3;
    const toMoverWin = (cp: number) => (ply.color === 'w' ? winPct(cp) : 100 - winPct(cp));
    const second = evals[retry.ply]?.lines[1];
    if (second && second.uci === uci) {
      if (a.winBefore - toMoverWin(second.score) <= TOLERANCE) markCorrect();
      else markWrong();
      return true;
    }
    setRetry({ ...base, state: 'checking' });
    void mainEngine.evaluate(c.fen(), 14).then((res) => {
      if (retryTokenRef.current !== token) return;
      if (a.winBefore - toMoverWin(res.score) <= TOLERANCE) markCorrect();
      else markWrong();
    }).catch(() => {
      if (retryTokenRef.current === token) markWrong();
    });
    return true;
  }, [retry, plies, analysis, evals]);

  const retryChess = useMemo(() => {
    if (!retry || retry.state !== 'waiting' && retry.state !== 'wrong') return null;
    try { return new Chess(retry.fen); } catch { return null; }
  }, [retry]);

  const handleRetryDragBegin = useCallback((square: string) => {
    if (!retryChess) return;
    // Touching a piece counts as picking it up. Ignore the opponent's, so
    // tapping one to capture it keeps your own piece selected.
    if (retryChess.get(square as Square)?.color !== retryChess.turn()) return;
    setRetrySelected(square);
    setRetryLegal(retryChess.moves({ square: square as Square, verbose: true }));
  }, [retryChess]);

  const handleRetrySquareClick = useCallback((square: string) => {
    if (!retryChess) return;
    if (retrySelected && retryLegal.some((m) => m.to === square)) {
      handleRetryMove(retrySelected, square);
      return;
    }
    const piece = retryChess.get(square as Square);
    if (piece && piece.color === retryChess.turn()) {
      setRetrySelected(square);
      setRetryLegal(retryChess.moves({ square: square as Square, verbose: true }));
    } else {
      setRetrySelected(null);
      setRetryLegal([]);
    }
  }, [retryChess, retrySelected, retryLegal, handleRetryMove]);

  // ── Derived ──────────────────────────────────────────────────────────────────

  const currentFen      = fens[currentPly] ?? 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const currentEval     = evals[currentPly];
  const currentAnalysis = currentPly > 0 ? analysis[currentPly - 1] ?? null : null;
  const view            = summary ? panelTab : 'analysis';
  const boardEval       = exploring ? explorer.score : currentEval?.score;

  // While retrying or exploring a mate, the board shows that position instead of the game
  const boardFen  = exploring ? explorer.fen : retry ? retry.fen : currentFen;
  const material  = useMemo(() => materialFromFen(boardFen), [boardFen]);
  const outcome   = useMemo(
    () => (selectedGame && plies.length > 0 ? gameOutcome(selectedGame, username, fens[fens.length - 1]) : null),
    [selectedGame, username, plies.length, fens],
  );
  const atEnd     = !retry && !exploring && plies.length > 0 && currentPly === plies.length;
  const kingBadges = useMemo(() => {
    if (!atEnd || !outcome || outcome.ending === 'aborted') return undefined;
    return (['w', 'b'] as const).flatMap((color) => {
      const square = kingSquare(currentFen, color);
      return square ? [{ square, badge: <KingBadge outcome={outcome} color={color} /> }] : [];
    });
  }, [atEnd, outcome, currentFen]);
  const hasClocks = clocks.some((c) => c !== null);
  const clockFor  = (color: 'w' | 'b'): number | null => {
    if (atEnd && outcome?.flagged === color) return 0;
    for (let i = currentPly - 1; i >= 0; i--) if (plies[i]?.color === color) return clocks[i] ?? null;
    return initialClock;
  };
  const sideToMove = boardFen.split(' ')[1] as 'w' | 'b';

  const names = useMemo(() => {
    // Playground games call the user "You"
    const me = (selectedGame?.id.startsWith('playground-') ? 'You' : username).toLowerCase();
    const [white, black] = [selectedGame?.white ?? 'White', selectedGame?.black ?? 'Black'];
    return sideNames(white, black, !me ? null : white.toLowerCase() === me ? 'w' : black.toLowerCase() === me ? 'b' : null);
  }, [selectedGame, username]);

  const chances = mateSearch.status === 'done' ? mateSearch.chances : [];

  const openMate = (chance: MateChance) => {
    setRetry(null);
    setActiveExplanationPly(null);
    setShowBestMoveFor(null);
    setCurrentPly(chance.ply);
    setPanelTab('mates');
    explorer.open(chance);
    showBoard();
  };

  // What the move on the board had to do with a forced mate
  const mateNotes = chances.flatMap((c): { text: string; chance: MateChance }[] => {
    if (currentPly === 0) return [];
    if (c.ply === currentPly - 1 && c.result === 'missed') return [{ chance: c, text: `${c.playedSan} missed mate in ${c.mateIn}` }];
    if (c.ply === currentPly - 1 && c.result === 'slower') return [{ chance: c, text: `There was a quicker mate in ${c.mateIn}` }];
    if (c.allowedBy?.ply === currentPly - 1) return [{ chance: c, text: `${c.allowedBy.san} allowed a forced mate` }];
    return [];
  });

  // Summary rows: jump to the next move of that class (cycles through the game)
  const findNext = useCallback((c: MoveClass) => {
    const n = analysis.length;
    for (let k = 1; k <= n; k++) {
      const idx = (currentPly - 1 + k + n) % n;
      if (analysis[idx]?.classification === c) {
        setCurrentPly(idx + 1);
        return;
      }
    }
  }, [analysis, currentPly]);

  // Yellow highlight on the from/to squares of the last played move
  const lastMoveSquares = useMemo((): [string, string] | null => {
    if (currentPly === 0) return null;
    const ply = plies[currentPly - 1];
    return ply ? [ply.from, ply.to] : null;
  }, [currentPly, plies]);

  // Classification badge on the destination square of the last played move
  const classificationBadge = useMemo(() => {
    if (currentPly === 0) return null;
    const ply = plies[currentPly - 1];
    if (!ply) return null;
    const a = analysis[currentPly - 1];
    if (!a) return null;
    return { square: ply.to, classification: a.classification };
  }, [currentPly, plies, analysis]);

  // Show best-move arrow when explanation is active OR "Best Move" button was pressed.
  // Graduation cap (activeExplanationPly) navigates to the ply and requires an exact match.
  // Best Move button (showBestMoveFor) stays on the current position: show the arrow for
  // evals[N-1] while the board is at ply N (position after the bad move).
  const bestMoveArrow = useMemo(() => {
    if (activeExplanationPly !== null) {
      if (currentPly !== activeExplanationPly) return null;
      const uci = evals[activeExplanationPly]?.lines[0]?.uci;
      if (!uci || uci.length < 4) return null;
      return { from: uci.slice(0, 2), to: uci.slice(2, 4) };
    }
    if (showBestMoveFor !== null && currentPly === showBestMoveFor + 1) {
      const uci = evals[showBestMoveFor]?.lines[0]?.uci;
      if (!uci || uci.length < 4) return null;
      return { from: uci.slice(0, 2), to: uci.slice(2, 4) };
    }
    return null;
  }, [activeExplanationPly, showBestMoveFor, currentPly, evals]);

  function renderPlayerBar(color: 'w' | 'b') {
    if (!selectedGame) return null;
    const name   = color === 'w' ? selectedGame.white : selectedGame.black;
    const rating = color === 'w' ? selectedGame.whiteRating : selectedGame.blackRating;
    const isUser = !!username && username.toLowerCase() === name.toLowerCase();
    return (
      <PlayerBar
        name={name}
        rating={rating}
        color={color}
        isUser={isUser}
        avatarUrl={isUser ? profile?.avatar : undefined}
        title={isUser ? profile?.title : undefined}
        captured={material.captured[color]}
        lead={material.lead[color]}
        clock={hasClocks ? clockFor(color) : undefined}
        result={outcome?.score ? {
          score: outcome.winner === null ? '½' : outcome.winner === color ? '1' : '0',
          outcome: outcome.winner === null ? 'draw' : outcome.winner === color ? 'win' : 'loss',
        } : undefined}
        active={hasClocks && sideToMove === color && currentPly < plies.length}
        extra={isUser ? (
          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold shrink-0" style={{ backgroundColor: 'var(--brand-green)', color: '#fff' }}>
            You
          </span>
        ) : undefined}
      />
    );
  }

  // A Playground game can be reviewed without any Chess.com games loaded
  if (games.length === 0 && plies.length === 0) {
    return loading ? <LoadingGames /> : <EmptyState engineError={engineError} />;
  }

  // Board area max-width: never wider than the center column, never taller than
  // the viewport minus the nav bar (52px), nameplates (~80px), controls (~48px),
  // and padding (~40px).
  const boardAreaMaxWidth = 'min(100%, calc(100vh - 220px))';

  return (
    <div
      className="wood-grain flex h-[calc(100dvh-var(--nav-h))] overflow-hidden phone:flex-col phone:h-auto phone:min-h-[calc(100dvh-var(--nav-h))] phone:overflow-visible phone:[overflow-anchor:none] phone:pb-[var(--bottom-bar-h)]"
      style={{ backgroundColor: 'var(--bg-primary)' }}
    >

      {/* Phones: this is one scrolling column. <main> and the review panel become
          display: contents there, so their children can be ordered together:
          board, coach bubble, tabs, eval graph, report / moves, then board options. */}

      {/* ── Left: game list (collapsible; a full screen on phones, where it stays
          mounted while closed to keep its filters and scroll position) ───── */}
      {listOpen || isPhone ? (
        <aside
          aria-label="Game list"
          className={[
            'wood-grain shrink-0 flex flex-col p-3 overflow-hidden w-72',
            'phone:fixed phone:inset-x-0 phone:bottom-0 phone:top-[var(--nav-h)] phone:z-40 phone:w-full',
            'phone:pb-[max(12px,env(safe-area-inset-bottom))]',
            listOpen ? '' : 'phone:invisible',
          ].join(' ')}
          style={{
            backgroundColor: 'var(--bg-secondary)',
            borderRight: '1px solid rgba(255,255,255,0.05)',
          }}
        >
          <div className="flex items-center justify-between mb-2 shrink-0">
            <h2
              className="text-xs font-semibold uppercase tracking-widest"
              style={{ color: 'var(--text-secondary)', letterSpacing: '0.08em' }}
            >
              Games
            </h2>
            <button
              onClick={() => (isPhone ? setPhoneListOpen(false) : setLeftOpen(false))}
              aria-label={isPhone ? 'Close game list' : 'Collapse game list'}
              title={isPhone ? 'Close game list' : 'Collapse game list'}
              className={[
                'p-1 rounded text-sm transition-all duration-150 cursor-pointer',
                'phone:flex phone:items-center phone:justify-center phone:w-10 phone:h-10',
                fens.length === 0 ? 'phone:hidden' : '',
              ].join(' ')}
              style={{ color: 'var(--text-secondary)' }}
              onMouseEnter={e => { e.currentTarget.style.color = 'var(--text-primary)'; e.currentTarget.style.backgroundColor = 'var(--bg-tertiary)'; }}
              onMouseLeave={e => { e.currentTarget.style.color = 'var(--text-secondary)'; e.currentTarget.style.backgroundColor = 'transparent'; }}
            >
              {isPhone ? <XIcon className="w-5 h-5" /> : '◀'}
            </button>
          </div>
          {engineError && (
            <div role="alert" className="mb-2 text-xs text-red-400 bg-red-900/30 border border-red-800/50 rounded p-2">
              Engine unavailable — analysis disabled.
            </div>
          )}
          <GameList
            games={games}
            selectedGame={selectedGame}
            onSelectGame={(game) => {
              void handleSelectGame(game);
              setPhoneListOpen(false);
              if (isPhone) window.scrollTo(0, 0);
            }}
          />
        </aside>
      ) : (
        <div
          className="wood-grain shrink-0 flex flex-col items-center pt-2"
          style={{
            width: 32,
            backgroundColor: 'var(--bg-secondary)',
            borderRight: '1px solid rgba(255,255,255,0.06)',
          }}
        >
          <button
            onClick={() => setLeftOpen(true)}
            aria-label="Expand game list"
            title="Expand game list"
            className="p-1 rounded text-xs transition-colors"
            style={{ color: 'var(--text-secondary)' }}
          >
            ▶
          </button>
        </div>
      )}

      {/* ── Center: board ───────────────────────────────────────────────── */}
      <main
        aria-label="Chess board and controls"
        className="wood-grain flex flex-col items-center justify-start gap-2 p-4 overflow-y-auto flex-1 min-w-0 phone:contents"
        style={{ backgroundColor: 'var(--bg-primary)' }}
      >
        {/* Everything in the center is constrained to a max-width so the board
            never overflows the available height */}
        <div className="flex flex-col w-full mx-auto phone:contents" style={{ maxWidth: boardAreaMaxWidth }}>

          {/* Sound + Theme + Piece pickers — top-right of the board area (bottom of the page on phones) */}
          <div className="flex justify-end mb-1 gap-1 phone:order-3 phone:justify-center phone:mt-2 phone:[&_button]:min-h-10">
            <SoundToggle />

            {/* Piece set picker */}
            <div className="relative" ref={piecePickerRef}>
              <button
                onClick={() => { setPiecePickerOpen(o => !o); setThemePickerOpen(false); }}
                aria-label="Change piece set"
                title="Piece set"
                className="flex items-center gap-1.5 px-2 py-1 rounded text-xs transition-colors"
                style={{ color: 'var(--text-secondary)' }}
              >
                <span aria-hidden="true" style={{ fontSize: 14, lineHeight: 1 }}>♟</span>
                <span>Pieces</span>
              </button>

              {piecePickerOpen && (
                <div
                  className="absolute right-0 top-full mt-1 phone:top-auto phone:bottom-full phone:mt-0 phone:mb-1 z-50 rounded-lg shadow-2xl p-3"
                  style={{
                    backgroundColor: 'var(--bg-tertiary)',
                    border: '1px solid rgba(255,255,255,0.08)',
                    minWidth: 180,
                  }}
                >
                  <p className="text-xs font-semibold mb-2.5 px-0.5" style={{ color: 'var(--text-secondary)' }}>
                    Piece style
                  </p>
                  <div className="flex gap-2 flex-wrap">
                    {PIECE_SETS.map(set => {
                      const isActive = pieceSet.id === set.id;
                      return (
                        <button
                          key={set.id}
                          onClick={() => { selectPieceSet(set.id); setPiecePickerOpen(false); }}
                          aria-label={`Use ${set.name} pieces`}
                          aria-pressed={isActive}
                          className="flex flex-col items-center gap-1 p-1.5 rounded-md transition-colors"
                          style={{
                            backgroundColor: isActive ? 'var(--bg-surface)' : 'transparent',
                            outline: isActive ? '2px solid var(--brand-green)' : 'none',
                            outlineOffset: -2,
                          }}
                        >
                          <div style={{ width: 32, height: 32 }}>
                            {getKingThumbnail(set)}
                          </div>
                          <span className="text-xs leading-tight" style={{ color: 'var(--text-secondary)' }}>
                            {set.name}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <div className="relative" ref={themePickerRef}>
              <button
                onClick={() => { setThemePickerOpen(o => !o); setPiecePickerOpen(false); }}
                aria-label="Change board theme"
                title="Board theme"
                className="flex items-center gap-1.5 px-2 py-1 rounded text-xs transition-colors"
                style={{ color: 'var(--text-secondary)' }}
              >
                <Palette className="w-3.5 h-3.5" />
                <span>Theme</span>
              </button>

              {themePickerOpen && (
                <div
                  className="absolute right-0 top-full mt-1 phone:top-auto phone:bottom-full phone:mt-0 phone:mb-1 z-50 rounded-lg shadow-2xl p-3 w-56"
                  style={{
                    backgroundColor: 'var(--bg-tertiary)',
                    border: '1px solid rgba(255,255,255,0.08)',
                  }}
                >
                  <p className="text-xs font-semibold mb-2.5 px-0.5" style={{ color: 'var(--text-secondary)' }}>
                    Board color
                  </p>
                  <div className="grid grid-cols-4 gap-2">
                    {BOARD_THEMES.map(theme => (
                      <button
                        key={theme.id}
                        onClick={() => {
                          setBoardTheme(theme);
                          localStorage.setItem('chessboard-theme', theme.id);
                          setThemePickerOpen(false);
                        }}
                        aria-label={theme.name}
                        title={theme.name}
                        className={[
                          'flex flex-col items-center gap-1 p-1.5 rounded-md transition-colors',
                          boardTheme.id === theme.id ? 'ring-2 ring-[var(--brand-green)]' : '',
                        ].join(' ')}
                        style={{
                          backgroundColor: boardTheme.id === theme.id
                            ? 'var(--bg-surface)'
                            : 'transparent',
                        }}
                      >
                        <div className="grid grid-cols-2 w-8 h-8 rounded-sm overflow-hidden"
                          style={{ border: '1px solid rgba(255,255,255,0.08)' }}>
                          <div style={{ backgroundColor: theme.light }} />
                          <div style={{ backgroundColor: theme.dark }} />
                          <div style={{ backgroundColor: theme.dark }} />
                          <div style={{ backgroundColor: theme.light }} />
                        </div>
                        <span className="text-xs leading-tight text-center" style={{ color: 'var(--text-secondary)' }}>
                          {theme.name}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Top player bar — opponent when white is at bottom, self when flipped */}
          {selectedGame && renderPlayerBar(flipped ? 'w' : 'b')}

          {/* Eval bar (vertical, 20px) + Board side by side */}
          <div className="flex items-stretch gap-1.5 phone:gap-1 phone:pr-1 phone:w-full phone:mx-auto phone:max-w-[calc(100svh-var(--nav-h)-var(--bottom-bar-h))]">
            <EvalBar score={boardEval} flipped={flipped} />
            <div className="flex-1 min-w-0 relative">
              <ChessBoard
                fen={boardFen}
                bestMoveArrow={exploring ? explorer.board.arrow : retry ? null : bestMoveArrow}
                darkSquareStyle={{ backgroundColor: boardTheme.dark }}
                lightSquareStyle={{ backgroundColor: boardTheme.light }}
                boardOrientation={flipped ? 'black' : 'white'}
                lastMoveSquares={exploring ? explorer.board.lastMove : retry ? retry.lastMove : lastMoveSquares}
                classificationBadge={
                  exploring ? null : retry
                    ? (retry.state === 'correct' || retry.state === 'solution') && retry.lastMove
                      ? { square: retry.lastMove[1], classification: 'best' }
                      : null
                    : classificationBadge
                }
                cornerBadges={kingBadges}
                pieces={pieceSet.pieces}
                {...(exploring ? {
                  onMove: explorer.board.tryMove,
                  onDragBegin: explorer.board.select,
                  onDragEnd: explorer.board.deselect,
                  onSquareClick: explorer.board.clickSquare,
                  selectedSquare: explorer.board.selected,
                  legalMoveSquares: explorer.board.legal,
                } : {
                  onMove: retryChess ? handleRetryMove : undefined,
                  onDragBegin: retryChess ? handleRetryDragBegin : undefined,
                  onDragEnd: retryChess ? () => { setRetrySelected(null); setRetryLegal([]); } : undefined,
                  onSquareClick: retryChess ? handleRetrySquareClick : undefined,
                  selectedSquare: retry ? retrySelected : null,
                  legalMoveSquares: retry ? retryLegal.map((m) => ({ square: m.to, isCapture: !!m.captured })) : undefined,
                })}
              />
              {explorer.board.promotion && (
                <PromotionPicker
                  color={explorer.board.promotion.color}
                  pieces={pieceSet.pieces ?? null}
                  onPick={explorer.board.promotion.pick}
                  onCancel={explorer.board.promotion.cancel}
                />
              )}
            </div>
          </div>

          {/* Bottom player bar — self when white is at bottom, opponent when flipped */}
          {selectedGame && renderPlayerBar(flipped ? 'b' : 'w')}

          {/* Navigation controls */}
          <div
            role="group"
            aria-label="Move navigation"
            className="flex items-center justify-center gap-1 mt-1 phone-bottom-bar"
          >
            {/* Phones: back to the game list */}
            <button
              onClick={() => setPhoneListOpen(true)}
              aria-label="Open game list"
              className="hidden phone:flex items-center justify-center"
              style={{ color: 'var(--text-secondary)' }}
            >
              <List className="w-5 h-5" />
            </button>

            {/* Eval score — left of nav buttons */}
            <span
              className="text-xs tabular-nums font-mono mr-2 phone:hidden"
              style={{ color: 'var(--text-secondary)', minWidth: 48, textAlign: 'right' }}
              aria-live="polite"
            >
              {boardEval !== undefined ? formatScore(boardEval) : ''}
            </span>

            {[
              { label: '⏮', ariaLabel: 'Go to start',     key: 'start', action: () => step(0),            disabled: position === 0 },
              { label: '◀', ariaLabel: 'Previous move',   key: 'prev',  action: () => step(position - 1), disabled: position === 0 },
              { label: '▶', ariaLabel: 'Next move',       key: 'next',  action: () => step(position + 1), disabled: position >= lastPosition },
              { label: '⏭', ariaLabel: 'Go to last move', key: 'end',   action: () => step(lastPosition), disabled: position >= lastPosition },
            ].map(({ label, ariaLabel, key, action, disabled }) => (
              <button
                key={key}
                onClick={action}
                aria-label={ariaLabel}
                disabled={plies.length === 0 || disabled}
                className="w-10 h-10 flex items-center justify-center text-base transition-colors disabled:opacity-30 focus:outline-none focus:ring-1 focus:ring-[var(--brand-green)] hover:bg-[var(--bg-tertiary)]"
                style={{ borderRadius: 4, color: 'var(--text-secondary)' }}
              >
                <span aria-hidden="true">{label}</span>
              </button>
            ))}

            {/* Move counter */}
            {plies.length > 0 && (
              <span
                className="text-xs ml-2 phone:ml-0 tabular-nums phone:order-last"
                style={{ color: 'var(--text-secondary)' }}
                aria-live="polite"
              >
                {position}/{exploring ? lastPosition : plies.length}
              </span>
            )}

            {/* Flip board */}
            <button
              onClick={() => setFlipped(f => !f)}
              aria-label={flipped ? 'Flip board to white' : 'Flip board to black'}
              title="Flip board"
              className="w-10 h-10 flex items-center justify-center text-base transition-colors hover:bg-[var(--bg-tertiary)] focus:outline-none focus:ring-1 focus:ring-[var(--brand-green)] ml-2"
              style={{ borderRadius: 4, color: flipped ? 'var(--brand-green)' : 'var(--text-secondary)' }}
            >
              ↕
            </button>
          </div>

          {/* Evaluation graph */}
          {plies.length > 0 && (
            <div className="phone:order-2 phone:px-3 phone:pb-2">
              <EvalGraph
                evals={evals}
                analysis={analysis}
                plies={plies}
                currentPly={currentPly}
                onJump={(ply) => { goTo(ply); showBoard(); }}
              />
            </div>
          )}

          {/* Analysis progress bar */}
          {isAnalyzing && (
            <div role="status" aria-live="polite" className="mt-2 phone:mt-0 phone:px-3 phone:py-2">
              <div className="flex justify-between text-xs mb-1" style={{ color: 'var(--text-secondary)' }}>
                <span>Reviewing game… {analysisDone}/{analysisTotal} positions</span>
                <span className="tabular-nums">Depth {REVIEW_DEPTH}</span>
              </div>
              <div
                className="h-1 rounded-full overflow-hidden"
                style={{ backgroundColor: 'var(--bg-surface)' }}
              >
                <div
                  className="h-full transition-all duration-200"
                  style={{
                    width: `${(analysisDone / analysisTotal) * 100}%`,
                    backgroundColor: 'var(--brand-green)',
                  }}
                />
              </div>
            </div>
          )}

          {!selectedGame && (
            <p className="text-sm mt-4 text-center" style={{ color: 'var(--text-secondary)', opacity: 0.5 }}>
              Select a game from the list to begin analysis.
            </p>
          )}
        </div>
      </main>

      {/* ── Right: tabs + content (fixed width) ────────────────────────── */}
      {plies.length > 0 && (
        <aside
          aria-label="Move analysis panel"
          className="wood-grain shrink-0 flex flex-col overflow-hidden w-[340px] phone:contents"
          style={{
            backgroundColor: 'var(--bg-secondary)',
            borderLeft: '1px solid rgba(255,255,255,0.05)',
          }}
        >
          <div className="flex flex-col flex-1 min-h-0 overflow-hidden phone:contents">

            {/* Panel header: Report / Analysis tabs (chess.com review flow) */}
            <div
              className="shrink-0 flex items-center justify-between px-2 h-[42px] phone:h-12 phone:order-1 phone:bg-bg-secondary"
              style={{ borderBottom: '1px solid rgba(255,255,255,0.06)' }}
            >
              <div role="tablist" aria-label="Game review view" className="flex items-center gap-1">
                <span className="flex items-center gap-1.5 pl-1 pr-2 whitespace-nowrap">
                  <ClassificationIcon c="best" size={18} title={false} />
                  <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-accent)' }}>Game Review</span>
                </span>
                {summary && (['report', 'analysis', 'mates'] as const).map((t) => (
                  <button
                    key={t}
                    role="tab"
                    aria-selected={view === t}
                    onClick={() => { closeExplorer(); setPanelTab(t); }}
                    className="px-2 py-1 phone:px-3 phone:min-h-10 rounded text-xs font-semibold transition-colors cursor-pointer"
                    style={{
                      backgroundColor: view === t ? 'rgba(82,176,68,0.16)' : 'transparent',
                      color: view === t ? 'var(--brand-green)' : 'var(--text-secondary)',
                      boxShadow: view === t ? '0 0 0 1px rgba(82,176,68,0.25)' : 'none',
                    }}
                  >
                    {t === 'report' ? 'Report' : t === 'analysis' ? 'Moves' : `Mates${chances.length > 0 ? ` ${chances.length}` : ''}`}
                  </button>
                ))}
              </div>
            </div>

            {outcome && !exploring && <ResultBar outcome={outcome} className="phone:order-1 phone:bg-bg-secondary" />}
            {opening && !exploring && <OpeningBar name={opening} onOpen={rememberGame} className="phone:order-1 phone:bg-bg-secondary" />}

            {exploring && (
              <MateExplorerPanel
                ex={explorer}
                names={names}
                onClose={closeExplorer}
                onShowAllowed={() => {
                  const allowedBy = explorer.chance?.allowedBy;
                  if (!allowedBy) return;
                  goTo(allowedBy.ply + 1);
                  setShowBestMoveFor(allowedBy.better ? allowedBy.ply : null);
                  showBoard();
                }}
              />
            )}

            {!exploring && view === 'mates' && (
              <div className="flex-1 min-h-0 overflow-y-auto phone:order-2 phone:flex-none phone:overflow-visible">
                <MateChances search={mateSearch} names={names} onOpen={openMate} />
              </div>
            )}

            {view === 'report' && summary && selectedGame && (
              <div className="flex flex-col flex-1 min-h-0 overflow-y-auto phone:order-2 phone:flex-none phone:overflow-visible phone:[&_li>button]:min-h-10">
                <ReviewSummary
                  summary={summary}
                  white={{ name: selectedGame.white, rating: selectedGame.whiteRating }}
                  black={{ name: selectedGame.black, rating: selectedGame.blackRating }}
                  username={username}
                  onFind={(c) => { findNext(c); setPanelTab('analysis'); showBoard(); }}
                />
                <div className="p-3">
                  <button
                    className="btn-primary w-full text-sm"
                    onClick={() => { setCurrentPly(currentPly === 0 ? 1 : currentPly); setPanelTab('analysis'); showBoard(); }}
                  >
                    Start Review
                  </button>
                </div>
              </div>
            )}

            <div style={{ display: view === 'analysis' ? 'contents' : 'none' }}>
            {/* Retry panel replaces the coach bubble while retrying */}
            {retry && plies[retry.ply] && (
              <RetryPanel
                ply={plies[retry.ply]}
                state={retry.state}
                triedSan={retry.triedSan}
                bestSan={analysis[retry.ply]?.bestSan ?? (analysis[retry.ply] ? uciToSan(plies[retry.ply].fenBefore, analysis[retry.ply]!.bestUci) : null)}
                onShowSolution={showRetrySolution}
                onDone={endRetry}
              />
            )}

            {/* How the game ended, at the last move */}
            {atEnd && outcome && <GameEndCard outcome={outcome} />}

            {/* Coach bubble for the current move */}
            {!retry && currentAnalysis && currentPly > 0 && (
              <CoachBubble
                onRetry={() => { startRetry(currentPly - 1); showBoard(); }}
                ply={plies[currentPly - 1]}
                analysis={currentAnalysis}
                evalAfter={currentEval?.score}
                showingBest={showBestMoveFor === currentPly - 1}
                onShowBest={() => {
                  setActiveExplanationPly(null);
                  setShowBestMoveFor(prev => (prev === currentPly - 1 ? null : currentPly - 1));
                }}
              />
            )}

            {!retry && mateNotes.map(({ text, chance }) => (
              <MateNote key={`${chance.ply}-${text}`} text={text} onOpen={() => openMate(chance)} />
            ))}

            <div className="flex flex-col flex-1 min-h-0 overflow-hidden phone:order-2 phone:flex-none">
              <MoveTable
                plies={plies}
                analysis={analysis}
                currentPly={currentPly}
                onJump={(ply) => { goTo(ply); showBoard(); }}
                explanations={explanations}
                loadingExplainPly={loadingExplainPly}
                onExplain={handleExplain}
                outcome={outcome}
              />

              <EngineLines
                fen={currentFen}
                plyEval={currentEval ?? null}
                isAnalyzed={analysisComplete}
                saved={fromCache}
                expanded={showEngineLines}
                onToggle={() => setShowEngineLines(o => !o)}
              />

              {/* Coach Analysis — shown when graduation cap triggers AI explanation */}
              {activeExplanationPly !== null && (() => {
                const isLoading = loadingExplainPly === activeExplanationPly
                  || explanations[activeExplanationPly] === undefined;
                const isError   = explanations[activeExplanationPly] === EXPLANATION_ERROR;
                const text      = !isLoading && !isError
                  ? explanations[activeExplanationPly]
                  : null;
                return (
                  <div className="shrink-0" style={{ borderTop: '1px solid rgba(255,255,255,0.06)' }}>
                    <div style={{ padding: '10px 16px 2px' }}>
                      <span style={{
                        fontSize: 10,
                        fontWeight: 600,
                        letterSpacing: '0.08em',
                        color: 'var(--text-secondary)',
                        textTransform: 'uppercase' as const,
                      }}>
                        Coach Analysis
                      </span>
                    </div>
                    <div style={{ padding: '6px 16px 12px' }}>
                      {isLoading ? (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span
                            className="w-3 h-3 border border-t-transparent rounded-full animate-spin shrink-0"
                            style={{ borderColor: 'var(--text-secondary)' }}
                          />
                          <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Analyzing…</span>
                        </div>
                      ) : isError ? (
                        <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                          Analysis unavailable. Try again.
                        </span>
                      ) : (
                        <p style={{ margin: 0, fontSize: 13, lineHeight: 1.6, color: 'var(--text-primary)' }}>
                          {text}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })()}

              <p className="text-xs mt-2 mb-2 px-3 shrink-0" style={{ color: 'var(--text-secondary)', opacity: 0.45 }}>
                AI explanations use the Gemini free tier (250 req/day).
              </p>
            </div>
            </div>

          </div>
        </aside>
      )}
    </div>
  );
}
