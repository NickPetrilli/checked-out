import { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { Chess } from 'chess.js';
import type { Move, Square, PieceSymbol } from 'chess.js';
import { useNavigate } from 'react-router-dom';
import { Lightbulb, Palette, Flag, Undo2, Eye, EyeOff } from 'lucide-react';
import { defaultPieces } from 'react-chessboard';
import ChessBoard from '../components/ChessBoard';
import PlayerBar from '../components/PlayerBar';
import SoundToggle from '../components/SoundToggle';
import { materialFromFen } from '../utils/material';
import { playMoveSound, playSound } from '../services/sounds';
import { EvalBar, formatEvalLabel } from '../utils/evalBar';
import { evaluateMultiPV, ensureEngineReady, destroyEngine, getBotMove } from '../services/stockfish';
import type { MultiPVResult } from '../services/stockfish';
import { PIECE_SETS, loadSavedPieceSet, getKingThumbnail } from '../utils/pieceSets';
import { BOARD_THEMES, loadSavedTheme } from '../utils/boardThemes';
import type { BoardTheme } from '../utils/boardThemes';
import { detectOpening } from '../utils/openings';
import { scrollWithin } from '../utils/scrollWithin';

const STARTING_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

const ELO_PRESETS = [
  { elo: 500,  label: 'Beginner',     skill: 1  },
  { elo: 800,  label: 'Casual',       skill: 4  },
  { elo: 1200, label: 'Intermediate', skill: 8  },
  { elo: 1500, label: 'Club Player',  skill: 12 },
  { elo: 2000, label: 'Advanced',     skill: 16 },
  { elo: 2800, label: 'Maximum',      skill: 20 },
] as const;

interface HistoryEntry {
  san:  string;
  from: string;
  to:   string;
  fen:  string; // position AFTER the move
}

interface GameResult {
  message: string;
  /** "by checkmate", "by stalemate", "by resignation"… */
  reason: string;
  winner: 'player' | 'bot' | 'draw';
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function pvToSan(fen: string, pvUCI: string[]): string[] {
  const c = new Chess();
  try { c.load(fen); } catch { return []; }
  const sans: string[] = [];
  for (const uci of pvUCI.slice(0, 8)) {
    try {
      const move = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: (uci[4] ?? 'q') as 'q' });
      if (!move) break;
      sans.push(move.san);
    } catch { break; }
  }
  return sans;
}

function eloToSkill(elo: number): number {
  const preset = [...ELO_PRESETS].reverse().find(p => elo >= p.elo);
  return preset?.skill ?? ELO_PRESETS[0].skill;
}

function eloLabel(elo: number): string {
  return ELO_PRESETS.find(p => p.elo === elo)?.label ?? String(elo);
}

/** Why a drawn position is drawn, in Chess.com's wording. */
function drawReason(chess: Chess): string {
  if (chess.isStalemate())            return 'by stalemate';
  if (chess.isInsufficientMaterial()) return 'by insufficient material';
  if (chess.isThreefoldRepetition())  return 'by repetition';
  if (chess.isDrawByFiftyMoves())     return 'by 50-move rule';
  return '';
}

function determineGameResult(chess: Chess, playerColor: 'w' | 'b'): GameResult {
  if (chess.isCheckmate()) {
    const loser = chess.turn();
    return loser === playerColor
      ? { message: 'Stockfish Won', reason: 'by checkmate', winner: 'bot' }
      : { message: 'You Won!', reason: 'by checkmate', winner: 'player' };
  }
  return { message: 'Draw', reason: drawReason(chess), winner: 'draw' };
}

/** Game-over status for free play, e.g. "White won by checkmate" / "Draw by repetition". */
function freePlayStatus(chess: Chess): string {
  if (chess.isCheckmate()) return `${chess.turn() === 'w' ? 'Black' : 'White'} won by checkmate`;
  return `Draw ${drawReason(chess)}`.trim();
}

const PROMOTION_PIECES: PieceSymbol[] = ['q', 'r', 'b', 'n'];
const ASSIST_KEY = 'playground-assist';

function exportAsPgn(history: HistoryEntry[], playerColor: 'w' | 'b', elo: number, result?: GameResult | null): string {
  const date = new Date().toISOString().split('T')[0].replace(/-/g, '.');
  const whiteName = playerColor === 'w' ? 'You' : `Stockfish (${elo})`;
  const blackName = playerColor === 'b' ? 'You' : `Stockfish (${elo})`;
  let pgnResult = '*';
  let termination = '';
  if (result) {
    if (result.winner === 'draw') { pgnResult = '1/2-1/2'; termination = `Game drawn ${result.reason}`.trim(); }
    else {
      const whiteWon = (result.winner === 'player') === (playerColor === 'w');
      pgnResult = whiteWon ? '1-0' : '0-1';
      termination = `${whiteWon ? whiteName : blackName} won ${result.reason}`;
    }
  }
  let pgn = `[Event "Playground"]\n[Date "${date}"]\n[White "${whiteName}"]\n[Black "${blackName}"]\n[Result "${pgnResult}"]\n`;
  if (termination) pgn += `[Termination "${termination}"]\n`;
  pgn += '\n';
  for (let i = 0; i < history.length; i += 2) {
    pgn += `${Math.floor(i / 2) + 1}. ${history[i].san}`;
    if (history[i + 1]) pgn += ` ${history[i + 1].san}`;
    pgn += ' ';
  }
  return pgn.trim();
}

function sanToEnglish(san: string): string {
  if (san.startsWith('O-O-O') || san.startsWith('0-0-0')) return 'Castle queenside';
  if (san.startsWith('O-O')   || san.startsWith('0-0'))   return 'Castle kingside';

  const isCheck = san.endsWith('+') || san.endsWith('#');
  const s = san.replace(/[+#]$/, '');

  const promMatch = s.match(/=([QRBN])$/);
  if (promMatch) {
    const names: Record<string, string> = { Q: 'Queen', R: 'Rook', B: 'Bishop', N: 'Knight' };
    return `Pawn promotes to ${names[promMatch[1]] ?? promMatch[1]}${isCheck ? ', check' : ''}`;
  }

  const pieceMap: Record<string, string> = { N: 'Knight', B: 'Bishop', R: 'Rook', Q: 'Queen', K: 'King' };
  const pieceName = (s[0] && pieceMap[s[0]]) ? pieceMap[s[0]] : 'Pawn';
  const isCapture  = s.includes('x');
  const target     = s.slice(-2);
  const desc = isCapture ? `${pieceName} takes ${target}` : `${pieceName} to ${target}`;
  return isCheck ? `${desc}, check` : desc;
}

// ── Component ─────────────────────────────────────────────────────────────────

export default function Playground() {
  const navigate = useNavigate();

  // ── Core state ─────────────────────────────────────────────────────────────
  const [history,        setHistory]        = useState<HistoryEntry[]>([]);
  const [cursor,         setCursor]         = useState(0);
  const [selectedSquare, setSelectedSquare] = useState<string | null>(null);
  const [legalMoves,     setLegalMoves]     = useState<Move[]>([]);
  const [flipped,        setFlipped]        = useState(false);
  const [multiPV,        setMultiPV]        = useState<MultiPVResult | null>(null);
  const [multiPVLoading, setMultiPVLoading] = useState(true);
  const [arrowUCI,       setArrowUCI]       = useState<string | null>(null);
  const [pieceSet,       setPieceSetState]  = useState(loadSavedPieceSet);
  const [boardTheme,     setBoardTheme]     = useState<BoardTheme>(loadSavedTheme);
  const [themePickerOpen,  setThemePickerOpen]  = useState(false);
  const [piecePickerOpen,  setPiecePickerOpen]  = useState(false);

  // ── Mode / bot state ───────────────────────────────────────────────────────
  const [playMode,        setPlayMode]       = useState<'bot' | 'freeplay'>('bot');
  const [playerColor,     setPlayerColor]    = useState<'w' | 'b'>('w');
  const [pendingBotElo,   setPendingBotElo]  = useState(1200);
  const [activeElo,       setActiveElo]      = useState(1200);
  const [botThinking,     setBotThinking]    = useState(false);
  const [gameResult,      setGameResult]     = useState<GameResult | null>(null);
  const [colorPickerDone, setColorPickerDone] = useState(false);
  const [pendingPromotion, setPendingPromotion] = useState<{ from: string; to: string } | null>(null);
  const [assist,          setAssistState]    = useState(() => localStorage.getItem(ASSIST_KEY) === 'on');

  // ── Refs ───────────────────────────────────────────────────────────────────
  const activeMoveRef   = useRef<HTMLButtonElement>(null);
  const moveListRef     = useRef<HTMLOListElement>(null);
  const themePickerRef  = useRef<HTMLDivElement>(null);
  const piecePickerRef  = useRef<HTMLDivElement>(null);
  const botMoveTokenRef = useRef(0);

  const boardAreaMaxWidth = 'min(100%, calc(100vh - 220px))';

  // ── Derived ────────────────────────────────────────────────────────────────

  const currentFen = cursor === 0 ? STARTING_FEN : history[cursor - 1].fen;

  const chess = useMemo(() => {
    const c = new Chess();
    c.load(currentFen);
    return c;
  }, [currentFen]);

  const turn   = chess.turn();
  const isOver = chess.isGameOver();

  const lastMoveSquares: [string, string] | null =
    cursor > 0 ? [history[cursor - 1].from, history[cursor - 1].to] : null;

  const legalMoveSquares = useMemo(
    () => legalMoves.map(m => ({ square: m.to, isCapture: !!m.captured })),
    [legalMoves],
  );

  const bestMoveArrow = arrowUCI
    ? { from: arrowUCI.slice(0, 2), to: arrowUCI.slice(2, 4) }
    : null;

  const displayLines = useMemo(() => {
    if (!multiPV) return null;
    return multiPV.lines.map(line => {
      const sans = pvToSan(currentFen, line.pv);
      return {
        rank:         line.rank,
        score:        line.score,
        depth:        line.depth,
        bestMoveUCI:  line.bestMove,
        bestMoveSan:  sans[0] ?? line.bestMove,
        continuation: sans.slice(1).join(' '),
        english:      sanToEnglish(sans[0] ?? line.bestMove),
      };
    });
  }, [multiPV, currentFen]);

  // In bot mode: can the player interact with the board right now?
  const playerCanMove =
    playMode === 'freeplay'
      ? !isOver
      : !isOver && !botThinking && !gameResult && turn === playerColor && cursor >= history.length;

  const showColorPicker  = playMode === 'bot' && !colorPickerDone && !botThinking;
  // Like Chess.com's challenge mode: no engine help mid-game unless Assist is on
  const gameInProgress = playMode === 'bot' && colorPickerDone && !gameResult && !isOver;
  const engineVisible  = !gameInProgress || assist;
  const material       = useMemo(() => materialFromFen(currentFen), [currentFen]);
  // Phones: once a bot game starts, its setup controls move below the board
  const setupOrder = playMode === 'bot' && colorPickerDone ? 'phone:order-2' : '';
  const showGameResult   = playMode === 'bot' && !!gameResult;

  // ── Effects ────────────────────────────────────────────────────────────────

  useEffect(() => {
    setArrowUCI(null);
    setSelectedSquare(null);
    setLegalMoves([]);
  }, [cursor]);

  useEffect(() => {
    scrollWithin(moveListRef.current, activeMoveRef.current);
  }, [cursor]);

  useEffect(() => {
    ensureEngineReady().catch(() => {});
    return () => { destroyEngine(); };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setMultiPVLoading(true);
    evaluateMultiPV(currentFen, 18, 5).then(result => {
      if (!cancelled) { setMultiPV(result); setMultiPVLoading(false); }
    }).catch(() => {
      if (!cancelled) setMultiPVLoading(false);
    });
    return () => { cancelled = true; };
  }, [currentFen]);

  useEffect(() => {
    function onDown(e: MouseEvent) {
      if (themePickerRef.current && !themePickerRef.current.contains(e.target as Node))
        setThemePickerOpen(false);
      if (piecePickerRef.current && !piecePickerRef.current.contains(e.target as Node))
        setPiecePickerOpen(false);
    }
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);

  // ── Piece set ──────────────────────────────────────────────────────────────

  const selectPieceSet = useCallback((id: string) => {
    const found = PIECE_SETS.find(s => s.id === id);
    if (!found) return;
    localStorage.setItem('chess-piece-set', id);
    setPieceSetState(found);
  }, []);

  // ── Bot logic ──────────────────────────────────────────────────────────────

  const scheduleBotMove = useCallback(async (fen: string, pColor: 'w' | 'b', elo: number) => {
    const token = ++botMoveTokenRef.current;
    setBotThinking(true);
    try {
      if (botMoveTokenRef.current !== token) return;

      const uci = await getBotMove(fen, elo, eloToSkill(elo));
      if (botMoveTokenRef.current !== token || !uci) return;

      const c = new Chess();
      c.load(fen);
      const result = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: (uci[4] ?? 'q') as 'q' });
      if (!result || botMoveTokenRef.current !== token) return;

      const entry: HistoryEntry = { san: result.san, from: result.from, to: result.to, fen: c.fen() };
      setHistory(prev => [...prev, entry]);
      setCursor(prev => prev + 1);
      playMoveSound(result.san, true);

      if (c.isGameOver()) {
        setGameResult(determineGameResult(c, pColor));
        if (!result.san.includes('#')) playSound('end');
      }
    } finally {
      if (botMoveTokenRef.current === token) setBotThinking(false);
    }
  }, []);

  // ── Core move logic ────────────────────────────────────────────────────────

  const makeMove = useCallback(
    (from: string, to: string, promotion: PieceSymbol = 'q'): string | null => {
      const c = new Chess();
      c.load(currentFen);
      try {
        const result = c.move({ from, to, promotion });
        if (!result) return null;
        playMoveSound(result.san);
        const entry: HistoryEntry = { san: result.san, from: result.from, to: result.to, fen: c.fen() };
        setHistory(prev => [...prev.slice(0, cursor), entry]);
        setCursor(cursor + 1);
        setArrowUCI(null);
        setSelectedSquare(null);
        setLegalMoves([]);
        return c.fen();
      } catch {
        return null;
      }
    },
    [currentFen, cursor],
  );

  const afterPlayerMove = useCallback((newFen: string, pColor: 'w' | 'b', elo: number) => {
    if (playMode !== 'bot') return;
    const c = new Chess();
    c.load(newFen);
    if (c.isGameOver()) {
      setGameResult(determineGameResult(c, pColor));
      if (!c.isCheckmate()) playSound('end');
      return;
    }
    if (c.turn() !== pColor) scheduleBotMove(newFen, pColor, elo);
  }, [playMode, scheduleBotMove]);

  /** True if from→to is a pawn reaching the last rank (needs a promotion choice). */
  const isPromotion = useCallback((from: string, to: string) => {
    const piece = chess.get(from as Square);
    if (!piece || piece.type !== 'p') return false;
    if (!(to[1] === '8' || to[1] === '1')) return false;
    return chess.moves({ square: from as Square, verbose: true }).some(m => m.to === to);
  }, [chess]);

  const tryMove = useCallback((from: string, to: string): boolean => {
    if (isPromotion(from, to)) {
      setPendingPromotion({ from, to });
      setSelectedSquare(null);
      setLegalMoves([]);
      return false; // board snaps back; the picker completes the move
    }
    const newFen = makeMove(from, to);
    if (newFen !== null) afterPlayerMove(newFen, playerColor, activeElo);
    return newFen !== null;
  }, [isPromotion, makeMove, afterPlayerMove, playerColor, activeElo]);

  const completePromotion = useCallback((piece: PieceSymbol) => {
    if (!pendingPromotion) return;
    const newFen = makeMove(pendingPromotion.from, pendingPromotion.to, piece);
    setPendingPromotion(null);
    if (newFen !== null) afterPlayerMove(newFen, playerColor, activeElo);
  }, [pendingPromotion, makeMove, afterPlayerMove, playerColor, activeElo]);

  // ── Drag handlers ──────────────────────────────────────────────────────────

  const handleDragBegin = useCallback((square: string) => {
    if (!playerCanMove) return;
    const piece = chess.get(square as Square);
    if (!piece) return;
    const allowedColor = playMode === 'bot' ? playerColor : turn;
    if (piece.color !== allowedColor) return;
    const moves = chess.moves({ square: square as Square, verbose: true }) as Move[];
    if (moves.length === 0) return;
    setArrowUCI(null);
    setSelectedSquare(square);
    setLegalMoves(moves);
  }, [chess, turn, playerCanMove, playMode, playerColor]);

  const handleDragEnd = useCallback(() => {
    setSelectedSquare(null);
    setLegalMoves([]);
  }, []);

  // ── Hint ───────────────────────────────────────────────────────────────────

  const handleHint = useCallback(() => {
    if (isOver || multiPVLoading || botThinking) return;
    const uci = multiPV?.lines[0]?.bestMove;
    if (!uci) return;
    setArrowUCI(a => a === uci ? null : uci);
  }, [isOver, multiPVLoading, multiPV, botThinking]);

  const handleRowArrow = useCallback((uci: string) => {
    setArrowUCI(a => a === uci ? null : uci);
  }, []);

  // ── Square click ───────────────────────────────────────────────────────────

  const handleSquareClick = useCallback(
    (square: string) => {
      if (selectedSquare) {
        const hit = legalMoves.find(m => m.to === square);
        if (hit) {
          tryMove(selectedSquare, square);
          return;
        }
      }

      if (!playerCanMove) {
        setSelectedSquare(null);
        setLegalMoves([]);
        return;
      }

      const piece = chess.get(square as Square);
      if (piece) {
        const allowedColor = playMode === 'bot' ? playerColor : turn;
        if (piece.color === allowedColor && piece.color === turn) {
          const moves = chess.moves({ square: square as Square, verbose: true }) as Move[];
          if (moves.length > 0) {
            setArrowUCI(null);
            setSelectedSquare(square);
            setLegalMoves(moves);
            return;
          }
        }
      }

      setSelectedSquare(null);
      setLegalMoves([]);
    },
    [selectedSquare, legalMoves, chess, turn, playerCanMove, tryMove, playMode, playerColor],
  );

  const handleDragMove = useCallback(
    (from: string, to: string): boolean => {
      if (!playerCanMove) return false;
      return tryMove(from, to);
    },
    [tryMove, playerCanMove],
  );

  // ── Color selection ────────────────────────────────────────────────────────

  const handleColorSelect = useCallback((color: 'w' | 'b') => {
    setPlayerColor(color);
    setColorPickerDone(true);
    playSound('start');
    window.scrollTo(0, 0);
    setFlipped(color === 'b'); // your pieces at the bottom, like Chess.com
    if (color === 'b') {
      scheduleBotMove(STARTING_FEN, 'b', activeElo);
    }
  }, [scheduleBotMove, activeElo]);

  // ── Navigation ─────────────────────────────────────────────────────────────

  const goTo = useCallback(
    (idx: number) => setCursor(Math.max(0, Math.min(idx, history.length))),
    [history.length],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === 'INPUT') return;
      if (botThinking) return;
      if (e.key === 'ArrowLeft')  goTo(cursor - 1);
      if (e.key === 'ArrowRight') goTo(cursor + 1);
      if (e.key === 'Home')       goTo(0);
      if (e.key === 'End')        goTo(history.length);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cursor, goTo, history.length, botThinking]);

  // ── Opening detection ──────────────────────────────────────────────────────

  const openingName = useMemo(
    () => detectOpening(history.map(e => e.san)),
    [history],
  );

  // ── Reset helpers ──────────────────────────────────────────────────────────

  function doReset(newMode?: 'bot' | 'freeplay', newElo?: number) {
    botMoveTokenRef.current++; // cancel any pending bot move
    setBotThinking(false);
    setHistory([]);
    setCursor(0);
    setSelectedSquare(null);
    setLegalMoves([]);
    setArrowUCI(null);
    setGameResult(null);
    setColorPickerDone(false);
    setPlayerColor('w');
    setFlipped(false);
    setPendingPromotion(null);
    if (newMode !== undefined) setPlayMode(newMode);
    if (newElo  !== undefined) setActiveElo(newElo);
    window.scrollTo(0, 0); // phones: the setup controls are back above the board
  }

  function handleReset() {
    if (history.length > 0 && !window.confirm('Reset the board? All moves will be cleared.')) return;
    doReset(undefined, pendingBotElo);
  }

  function handleResign() {
    if (!window.confirm('Resign this game?')) return;
    botMoveTokenRef.current++;
    setBotThinking(false);
    setGameResult({ message: 'Stockfish Won', reason: 'by resignation', winner: 'bot' });
    playSound('end');
  }

  /** Undo your last move (and the bot's reply), like Chess.com's takeback vs bots. */
  function handleTakeback() {
    if (botThinking || history.length === 0) return;
    // Remove plies until it's the player's turn again with at least one player move undone
    let n = history.length;
    const colorAt = (i: number): 'w' | 'b' => (i % 2 === 0 ? 'w' : 'b');
    if (colorAt(n - 1) !== playerColor) n--;      // drop the bot's reply
    if (n > 0 && colorAt(n - 1) === playerColor) n--; // drop the player's move
    setHistory(h => h.slice(0, n));
    setCursor(n);
    setGameResult(null);
    setPendingPromotion(null);
    playSound('move');
  }

  function setAssist(on: boolean) {
    localStorage.setItem(ASSIST_KEY, on ? 'on' : 'off');
    setAssistState(on);
    setArrowUCI(null);
  }

  function handlePlayAgain() {
    doReset(undefined, pendingBotElo);
  }

  function handleModeSwitch(mode: 'bot' | 'freeplay') {
    if (mode === playMode) return;
    doReset(mode, pendingBotElo);
  }

  // ── Review Game ────────────────────────────────────────────────────────────

  function handleReviewGame() {
    const pgn = exportAsPgn(history, playerColor, activeElo, gameResult);
    sessionStorage.setItem('playground-review-pgn', pgn);
    navigate('/analyzer');
  }

  // ── Move list pairs ────────────────────────────────────────────────────────

  const movePairs = useMemo(() => {
    const pairs: [HistoryEntry | null, HistoryEntry | null][] = [];
    for (let i = 0; i < history.length; i += 2) {
      pairs.push([history[i] ?? null, history[i + 1] ?? null]);
    }
    return pairs;
  }, [history]);

  // ── Shared styles ──────────────────────────────────────────────────────────

  const navBtnClass =
    'w-10 h-10 flex items-center justify-center text-base transition-colors ' +
    'disabled:opacity-30 focus:outline-none focus:ring-1 focus:ring-[var(--brand-green)] ' +
    'hover:bg-[var(--bg-tertiary)]';

  const hintIsActive = !!arrowUCI && arrowUCI === multiPV?.lines[0]?.bestMove;

  // Nameplate helpers (top = black when not flipped, white when flipped)
  const bottomColor: 'w' | 'b' = flipped ? 'b' : 'w';
  const topColor:    'w' | 'b' = flipped ? 'w' : 'b';

  function renderPlayerBar(color: 'w' | 'b') {
    const isBot = playMode === 'bot' && color !== playerColor;
    const isYou = playMode === 'bot' && color === playerColor;
    const thinking = isBot && botThinking;
    return (
      <PlayerBar
        name={isBot ? 'Stockfish' : isYou ? 'You' : color === 'w' ? 'White' : 'Black'}
        rating={isBot ? activeElo : undefined}
        title={isBot ? 'BOT' : undefined}
        color={color}
        isUser={isYou}
        captured={material.captured[color]}
        lead={material.lead[color]}
        extra={
          <>
            {isBot && (
              <span className="text-xs shrink-0" style={{ color: 'var(--text-secondary)' }}>· {eloLabel(activeElo)}</span>
            )}
            {thinking && (
              <span
                aria-label="Bot is thinking"
                className="shrink-0"
                style={{
                  marginLeft: 4, width: 12, height: 12, borderRadius: '50%',
                  border: '2px solid rgba(255,255,255,0.15)', borderTopColor: 'var(--text-secondary)',
                  display: 'inline-block', animation: 'spin 0.7s linear infinite',
                }}
              />
            )}
            {!isOver && !gameResult && turn === color && (playMode === 'freeplay' || colorPickerDone) && (
              <span
                aria-label="To move"
                className="shrink-0 rounded-full"
                style={{ width: 8, height: 8, marginLeft: 4, backgroundColor: 'var(--brand-green)', boxShadow: '0 0 6px var(--brand-green-glow)' }}
              />
            )}
          </>
        }
      />
    );
  }

  // ── Render ─────────────────────────────────────────────────────────────────

  return (
    <div
      className="wood-grain flex h-[calc(100dvh-var(--nav-h))] overflow-hidden phone:flex-col phone:h-auto phone:min-h-[calc(100dvh-var(--nav-h))] phone:overflow-visible phone:[overflow-anchor:none] phone:pb-[var(--bottom-bar-h)]"
      style={{ backgroundColor: 'var(--bg-primary)' }}
    >
      {/* Phones: one scrolling column. <main> becomes display: contents there so
          the board options can be ordered after the analysis panel. */}

      {/* ── Center: board area ───────────────────────────────────────────── */}
      <main
        aria-label="Playground chess board"
        className="wood-grain flex flex-col items-center justify-start gap-2 p-4 overflow-y-auto flex-1 min-w-0 phone:contents"
        style={{ backgroundColor: 'var(--bg-primary)' }}
      >
        <div className="flex flex-col w-full mx-auto phone:contents" style={{ maxWidth: boardAreaMaxWidth }}>

          {/* Mode toggle */}
          <div
            className={`flex justify-center mx-auto mb-3 phone:mt-2 phone:[&>button]:min-h-10 ${setupOrder}`}
            style={{
              padding: 3,
              borderRadius: 10,
              background: 'rgba(255,255,255,0.03)',
              border: '1px solid rgba(255,255,255,0.07)',
              display: 'inline-flex',
              alignSelf: 'center',
              width: 'fit-content',
            }}
          >
            {(['bot', 'freeplay'] as const).map(mode => (
              <button
                key={mode}
                onClick={() => handleModeSwitch(mode)}
                aria-pressed={playMode === mode}
                style={{
                  padding: '6px 20px',
                  borderRadius: 7,
                  border: 'none',
                  cursor: 'pointer',
                  fontSize: 13,
                  fontWeight: 600,
                  background: playMode === mode
                    ? 'linear-gradient(135deg, var(--brand-green) 0%, var(--brand-green-dark) 100%)'
                    : 'transparent',
                  color: playMode === mode ? '#fff' : 'var(--text-secondary)',
                  boxShadow: playMode === mode ? '0 1px 8px rgba(82,176,68,0.4)' : 'none',
                  transition: 'all 0.18s ease',
                  letterSpacing: '-0.01em',
                }}
                onMouseEnter={e => {
                  if (playMode !== mode) {
                    e.currentTarget.style.color = 'var(--text-primary)';
                    e.currentTarget.style.background = 'rgba(255,255,255,0.05)';
                  }
                }}
                onMouseLeave={e => {
                  if (playMode !== mode) {
                    e.currentTarget.style.color = 'var(--text-secondary)';
                    e.currentTarget.style.background = 'transparent';
                  }
                }}
              >
                {mode === 'bot' ? 'Play Bot' : 'Free Play'}
              </button>
            ))}
          </div>

          {/* Bot strength selector (bot mode only) */}
          {playMode === 'bot' && (
            <div className={`flex items-center justify-center gap-3 mb-3 phone:px-3 phone:[&>select]:min-h-10 ${setupOrder}`}>
              <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>
                Bot Strength
              </span>
              <select
                value={pendingBotElo}
                onChange={e => setPendingBotElo(Number(e.target.value))}
                aria-label="Bot strength"
                className="input-premium cursor-pointer"
                style={{ padding: '4px 10px', fontSize: 12 }}
              >
                {ELO_PRESETS.map(preset => (
                  <option key={preset.elo} value={preset.elo}>
                    {preset.elo} — {preset.label}
                  </option>
                ))}
              </select>
              {pendingBotElo !== activeElo && (
                <span style={{ fontSize: 11, color: 'var(--text-secondary)', fontStyle: 'italic', opacity: 0.7 }}>
                  applies next game
                </span>
              )}
            </div>
          )}

          {/* Color picker (bot mode, before game starts) */}
          {showColorPicker && (
            <div className="flex flex-col items-center gap-3 mb-3">
              <span
                style={{
                  fontSize: 11,
                  fontWeight: 600,
                  textTransform: 'uppercase',
                  letterSpacing: '0.1em',
                  color: 'var(--text-secondary)',
                }}
              >
                Play as
              </span>
              <div className="flex gap-3">
                {(['w', 'b'] as const).map(color => (
                  <button
                    key={color}
                    onClick={() => handleColorSelect(color)}
                    className="cursor-pointer"
                    style={{
                      padding: '10px 26px',
                      borderRadius: 10,
                      border: '1px solid rgba(255,255,255,0.1)',
                      background: 'rgba(255,255,255,0.04)',
                      color: 'var(--text-primary)',
                      fontSize: 14,
                      fontWeight: 600,
                      letterSpacing: '-0.01em',
                      transition: 'all 0.2s ease',
                    }}
                    onMouseEnter={e => {
                      e.currentTarget.style.background = 'rgba(82,176,68,0.1)';
                      e.currentTarget.style.borderColor = 'rgba(82,176,68,0.3)';
                      e.currentTarget.style.transform = 'translateY(-1px)';
                      e.currentTarget.style.boxShadow = '0 4px 16px rgba(82,176,68,0.15)';
                    }}
                    onMouseLeave={e => {
                      e.currentTarget.style.background = 'rgba(255,255,255,0.04)';
                      e.currentTarget.style.borderColor = 'rgba(255,255,255,0.1)';
                      e.currentTarget.style.transform = 'translateY(0)';
                      e.currentTarget.style.boxShadow = 'none';
                    }}
                  >
                    {color === 'w' ? '♔ White' : '♚ Black'}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Sound + Theme + Piece pickers — top-right above board */}
          <div className="flex justify-end mb-1 gap-1 phone:order-3 phone:justify-center phone:mt-2 phone:[&_button]:min-h-10">
            <SoundToggle />

            {/* Piece picker */}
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

            {/* Theme picker */}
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
                          backgroundColor: boardTheme.id === theme.id ? 'var(--bg-surface)' : 'transparent',
                        }}
                      >
                        <div
                          className="grid grid-cols-2 w-8 h-8 rounded-sm overflow-hidden"
                          style={{ border: '1px solid rgba(255,255,255,0.08)' }}
                        >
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

          {/* Top player bar */}
          {(playMode === 'freeplay' || colorPickerDone) && renderPlayerBar(topColor)}

          {/* Eval bar + board + game-result overlay */}
          <div className="flex items-stretch gap-1.5 relative phone:gap-1 phone:pr-1 phone:w-full phone:mx-auto phone:max-w-[calc(100svh-var(--nav-h)-var(--bottom-bar-h))]">
            {engineVisible
              ? <EvalBar score={multiPV?.lines[0]?.score} flipped={flipped} />
              : <div aria-hidden="true" style={{ width: 20, flexShrink: 0 }} />}
            <div className="flex-1 min-w-0 relative">
              <ChessBoard
                fen={currentFen}
                onMove={handleDragMove}
                boardOrientation={flipped ? 'black' : 'white'}
                lastMoveSquares={lastMoveSquares}
                selectedSquare={selectedSquare}
                legalMoveSquares={legalMoveSquares}
                onSquareClick={handleSquareClick}
                onDragBegin={handleDragBegin}
                onDragEnd={handleDragEnd}
                bestMoveArrow={bestMoveArrow}
                pieces={pieceSet.pieces}
                darkSquareStyle={{ backgroundColor: boardTheme.dark }}
                lightSquareStyle={{ backgroundColor: boardTheme.light }}
              />

              {/* Promotion picker (Chess.com shows the four pieces on the promotion file) */}
              {pendingPromotion && (
                <div
                  className="absolute inset-0 z-30 flex items-center justify-center"
                  style={{ backgroundColor: 'rgba(0,0,0,0.45)', borderRadius: 4 }}
                  onClick={() => setPendingPromotion(null)}
                >
                  <div
                    role="dialog"
                    aria-label="Choose promotion piece"
                    className="flex gap-1 p-2 rounded-xl"
                    style={{ background: 'rgba(18,10,4,0.95)', border: '1px solid rgba(212,168,67,0.25)', boxShadow: '0 12px 40px rgba(0,0,0,0.7)' }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    {PROMOTION_PIECES.map((pc) => {
                      const code = `${turn}${pc.toUpperCase()}` as keyof typeof defaultPieces;
                      const Piece = (pieceSet.pieces ?? defaultPieces)[code];
                      return (
                        <button
                          key={pc}
                          onClick={() => completePromotion(pc)}
                          aria-label={`Promote to ${{ q: 'queen', r: 'rook', b: 'bishop', n: 'knight' }[pc as 'q']}`}
                          className="rounded-lg transition-colors hover:bg-white/10"
                          style={{ width: 64, height: 64, padding: 4 }}
                        >
                          <Piece />
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Game result overlay */}
              {showGameResult && (
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: 'rgba(0,0,0,0.65)',
                    backdropFilter: 'blur(6px)',
                    WebkitBackdropFilter: 'blur(6px)',
                    borderRadius: 4,
                    zIndex: 20,
                  }}
                >
                  <div
                    className="px-9 py-7 phone:px-4 phone:py-5"
                    style={{
                      background: 'rgba(18, 10, 4, 0.92)',
                      borderRadius: 16,
                      textAlign: 'center',
                      border: '1px solid rgba(212,168,67,0.18)',
                      boxShadow: '0 20px 60px rgba(0,0,0,0.8), 0 0 0 1px rgba(255,255,255,0.04)',
                    }}
                  >
                    <div
                      style={{
                        fontSize: 22, fontWeight: 800, color: 'var(--text-accent)',
                        marginBottom: 6, letterSpacing: '-0.03em',
                      }}
                    >
                      {gameResult!.message}
                    </div>
                    <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 24, opacity: 0.85 }}>
                      {gameResult!.reason || (gameResult!.winner === 'draw' ? 'Game drawn' : '')}
                    </div>
                    <div style={{ display: 'flex', gap: 10, justifyContent: 'center' }}>
                      <button
                        onClick={handlePlayAgain}
                        className="btn-primary cursor-pointer"
                        style={{ padding: '9px 22px', borderRadius: 9, fontSize: 13, fontWeight: 700 }}
                      >
                        Play Again
                      </button>
                      <button
                        onClick={handleReviewGame}
                        className="btn-secondary cursor-pointer"
                        style={{ padding: '9px 22px', borderRadius: 9, fontSize: 13 }}
                      >
                        Review Game
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Bottom player bar */}
          {(playMode === 'freeplay' || colorPickerDone) && renderPlayerBar(bottomColor)}

          {/* Turn / game-over indicator (free play or pre-colorpicker in bot mode) */}
          {(playMode === 'freeplay' || !colorPickerDone) && (
            <div className="flex items-center gap-2 mt-2 justify-center" aria-live="polite">
              {isOver ? (
                <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  {freePlayStatus(chess)}
                </span>
              ) : (
                <>
                  <div
                    aria-hidden="true"
                    style={{
                      width: 10, height: 10, borderRadius: '50%',
                      backgroundColor: turn === 'w' ? '#ffffff' : '#1a1a1a',
                      border: '1px solid rgba(255,255,255,0.3)',
                      flexShrink: 0,
                    }}
                  />
                  <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    {turn === 'w' ? 'White to move' : 'Black to move'}
                  </span>
                </>
              )}
            </div>
          )}

          {/* Navigation controls */}
          <div role="group" aria-label="Move navigation" className="flex items-center justify-center gap-1 mt-1 phone-bottom-bar">
            {([
              { label: '⏮', aria: 'Go to start',     action: () => goTo(0),             disabled: cursor === 0 || botThinking },
              { label: '◀', aria: 'Previous move',   action: () => goTo(cursor - 1),     disabled: cursor === 0 || botThinking },
              { label: '▶', aria: 'Next move',       action: () => goTo(cursor + 1),     disabled: cursor >= history.length || botThinking },
              { label: '⏭', aria: 'Go to last move', action: () => goTo(history.length), disabled: cursor >= history.length || botThinking },
            ] as const).map(({ label, aria, action, disabled }) => (
              <button
                key={aria}
                onClick={action}
                aria-label={aria}
                disabled={disabled}
                className={navBtnClass}
                style={{ borderRadius: 4, color: 'var(--text-secondary)' }}
              >
                <span aria-hidden="true">{label}</span>
              </button>
            ))}

            <button
              onClick={() => setFlipped(f => !f)}
              aria-label={flipped ? 'Flip board to white' : 'Flip board to black'}
              title="Flip board"
              className={`${navBtnClass} ml-1`}
              style={{ borderRadius: 4, color: flipped ? 'var(--brand-green)' : 'var(--text-secondary)' }}
            >↕</button>

            <button
              onClick={handleReset}
              aria-label="Reset board"
              title="Reset board"
              className={navBtnClass}
              style={{ borderRadius: 4, color: 'var(--text-secondary)' }}
            >↺</button>
          </div>

          {/* Game actions (bot mode, during a game) */}
          {gameInProgress && (
            <div className="flex justify-center gap-2 mt-2">
              <button
                onClick={handleTakeback}
                disabled={botThinking || !history.some((_, i) => (i % 2 === 0 ? 'w' : 'b') === playerColor)}
                className="btn-secondary flex items-center gap-1.5 disabled:opacity-30"
                style={{ fontSize: 12, padding: '5px 12px' }}
                title="Take back your last move"
              >
                <Undo2 className="w-3.5 h-3.5" /> Takeback
              </button>
              <button
                onClick={handleResign}
                className="btn-secondary flex items-center gap-1.5"
                style={{ fontSize: 12, padding: '5px 12px' }}
                title="Resign"
              >
                <Flag className="w-3.5 h-3.5" /> Resign
              </button>
              <button
                onClick={() => setAssist(!assist)}
                aria-pressed={assist}
                className="btn-secondary flex items-center gap-1.5"
                style={{ fontSize: 12, padding: '5px 12px', color: assist ? 'var(--brand-green)' : undefined }}
                title="Show the engine evaluation and best moves during the game"
              >
                {assist ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />} Assist
              </button>
            </div>
          )}

          {/* Hint button */}
          <div className="flex justify-center mt-2 phone:mb-3">
            <button
              onClick={handleHint}
              disabled={multiPVLoading || isOver || botThinking}
              aria-label={hintIsActive ? 'Hide hint' : 'Show hint'}
              title="Hint"
              className="flex items-center gap-1.5 phone:min-h-10"
              style={{
                padding: '5px 14px', borderRadius: 4,
                border: '1px solid var(--bg-surface)',
                background: 'transparent',
                color: hintIsActive ? 'var(--brand-green)' : 'var(--text-secondary)',
                fontSize: 13, fontWeight: 500,
                cursor: multiPVLoading || isOver || botThinking ? 'default' : 'pointer',
                opacity: isOver ? 0.3 : 1,
                transition: 'color 0.15s, border-color 0.15s',
              }}
            >
              {multiPVLoading ? (
                <span
                  aria-hidden="true"
                  style={{
                    width: 13, height: 13, borderRadius: '50%',
                    border: '2px solid rgba(255,255,255,0.15)',
                    borderTopColor: 'var(--text-secondary)',
                    display: 'inline-block',
                    animation: 'spin 0.7s linear infinite',
                    flexShrink: 0,
                  }}
                />
              ) : (
                <Lightbulb size={13} aria-hidden="true" />
              )}
              Hint
            </button>
          </div>
        </div>
      </main>

      {/* ── Right: best moves + move history ────────────────────────────── */}
      <aside
        aria-label="Analysis panel"
        className="wood-grain shrink-0 flex flex-col overflow-hidden w-[340px] phone:w-full phone:order-1 phone:mb-3"
        style={{
          backgroundColor: 'var(--bg-secondary)',
          borderLeft: '1px solid rgba(255,255,255,0.05)',
        }}
      >
        {/* ── Best Moves ───────────────────────────────────────────────── */}
        <div className="shrink-0" style={{ borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 12px 6px' }}>
            <span style={{ fontSize: 10, fontWeight: 600, letterSpacing: '0.08em', color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
              Best Moves
            </span>
            <span style={{ fontSize: 10, color: 'var(--text-secondary)', opacity: 0.6 }}>
              {multiPV ? `Depth ${multiPV.depth} · Stockfish` : 'Stockfish'}
            </span>
          </div>

          {!engineVisible ? (
            <div style={{ padding: '14px 12px 16px', textAlign: 'center' }}>
              <p style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                Engine lines are hidden during the game.
              </p>
              <button
                onClick={() => setAssist(true)}
                className="btn-secondary mt-2 inline-flex items-center gap-1.5"
                style={{ fontSize: 11, padding: '4px 10px' }}
              >
                <Eye className="w-3.5 h-3.5" /> Turn on Assist
              </button>
            </div>
          ) : isOver ? (
            <div style={{ padding: '16px 12px', textAlign: 'center' }}>
              <span style={{ fontSize: 13, color: 'var(--text-primary)' }}>
                {freePlayStatus(chess)}
              </span>
            </div>
          ) : multiPVLoading && !multiPV ? (
            <div style={{ padding: '0 0 4px' }}>
              {Array.from({ length: 5 }).map((_, i) => (
                <div
                  key={i}
                  className="skeleton-pulse"
                  style={{ margin: '4px 12px', height: 28, animationDelay: `${i * 0.1}s` }}
                />
              ))}
            </div>
          ) : displayLines ? (
            <div
              key={multiPV?.depth}
              style={{ opacity: multiPVLoading ? 0.55 : 1, transition: 'opacity 0.15s' }}
              className="explanation-fade-in"
            >
              {displayLines.map(line => {
                const isRowActive = arrowUCI === line.bestMoveUCI;
                return (
                  <button
                    key={line.rank}
                    onClick={() => handleRowArrow(line.bestMoveUCI)}
                    aria-label={`Line ${line.rank}: ${line.bestMoveSan}`}
                    aria-pressed={isRowActive}
                    style={{
                      width: '100%', display: 'flex', alignItems: 'flex-start',
                      gap: 6, padding: '5px 12px',
                      background: isRowActive ? 'var(--bg-tertiary)' : 'transparent',
                      border: 'none',
                      borderLeft: `2px solid ${isRowActive ? 'var(--brand-green)' : 'transparent'}`,
                      cursor: 'pointer',
                      textAlign: 'left',
                      transition: 'background 0.1s',
                    }}
                    onMouseEnter={e => { if (!isRowActive) e.currentTarget.style.background = 'var(--bg-surface)'; }}
                    onMouseLeave={e => { if (!isRowActive) e.currentTarget.style.background = 'transparent'; }}
                  >
                    {/* Rank */}
                    <span style={{ fontSize: 11, color: 'var(--text-secondary)', width: 14, flexShrink: 0, paddingTop: 1 }}>
                      {line.rank}
                    </span>

                    {/* Score */}
                    <span style={{ fontFamily: '"Roboto Mono", monospace', fontSize: 12, fontWeight: 700, color: 'var(--text-primary)', width: 44, flexShrink: 0 }}>
                      {formatEvalLabel(line.score)}
                    </span>

                    {/* Move + continuation + English description */}
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <span style={{ fontFamily: '"Roboto Mono", monospace', fontSize: 13, fontWeight: 700, color: 'var(--text-accent)', marginRight: 6 }}>
                        {line.bestMoveSan}
                      </span>
                      <span style={{ fontSize: 11, color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'inline-block', verticalAlign: 'middle', maxWidth: '100%' }}>
                        {line.continuation}
                      </span>
                      <span style={{ display: 'block', fontSize: 11, fontStyle: 'italic', color: 'var(--text-secondary)', marginTop: 1 }}>
                        {line.english}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>

        {/* ── Opening name ─────────────────────────────────────────────── */}
        {openingName && (
          <div className="shrink-0 px-3 py-2" style={{ borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
            <span style={{ fontSize: 12, fontStyle: 'italic', color: 'var(--text-secondary)', lineHeight: 1.4 }}>
              {openingName}
            </span>
          </div>
        )}

        {/* ── Move history ─────────────────────────────────────────────── */}
        {history.length === 0 ? null : (
          <ol
            ref={moveListRef}
            aria-label="Move history"
            className="move-list overflow-y-auto flex-1 min-h-0 list-none m-0 p-0 phone:flex-none phone:max-h-[45dvh]"
          >
            {movePairs.map(([white, black], pairIdx) => {
              const wi      = pairIdx * 2;
              const bi      = pairIdx * 2 + 1;
              const wActive = cursor === wi + 1;
              const bActive = cursor === bi + 1;
              return (
                <li
                  key={pairIdx}
                  className="flex items-stretch"
                  style={{ borderBottom: '1px solid rgba(255,255,255,0.03)' }}
                >
                  <span
                    aria-hidden="true"
                    className="flex items-center shrink-0 select-none tabular-nums"
                    style={{ width: 32, paddingLeft: 8, fontSize: 12, color: 'var(--text-secondary)' }}
                  >
                    {pairIdx + 1}.
                  </span>

                  <div className="flex items-center flex-1 min-w-0">
                    {white && (
                      <button
                        ref={wActive ? activeMoveRef : undefined}
                        onClick={() => !botThinking && setCursor(wi + 1)}
                        aria-label={`Move ${pairIdx + 1} white: ${white.san}`}
                        aria-current={wActive ? 'true' : undefined}
                        className="move-btn phone:min-h-10"
                        style={{
                          flex: 1, display: 'flex', alignItems: 'center',
                          padding: '4px 8px',
                          fontFamily: '"Roboto Mono", monospace',
                          fontSize: 14, lineHeight: 1.4,
                          color: wActive ? 'var(--text-accent)' : 'var(--text-primary)',
                          textAlign: 'left', cursor: botThinking ? 'default' : 'pointer',
                          minWidth: 0, outline: 'none',
                        }}
                      >
                        {white.san}
                      </button>
                    )}
                  </div>

                  <div className="flex items-center flex-1 min-w-0">
                    {black && (
                      <button
                        ref={bActive ? activeMoveRef : undefined}
                        onClick={() => !botThinking && setCursor(bi + 1)}
                        aria-label={`Move ${pairIdx + 1} black: ${black.san}`}
                        aria-current={bActive ? 'true' : undefined}
                        className="move-btn phone:min-h-10"
                        style={{
                          flex: 1, display: 'flex', alignItems: 'center',
                          padding: '4px 8px',
                          fontFamily: '"Roboto Mono", monospace',
                          fontSize: 14, lineHeight: 1.4,
                          color: bActive ? 'var(--text-accent)' : 'var(--text-primary)',
                          textAlign: 'left', cursor: botThinking ? 'default' : 'pointer',
                          minWidth: 0, outline: 'none',
                        }}
                      >
                        {black.san}
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </aside>
    </div>
  );
}
