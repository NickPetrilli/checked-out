import { useMemo, useState } from 'react';
import { ArrowLeft, Check, RotateCcw, Undo2, X as XIcon } from 'lucide-react';
import type { MateExplorerState, Step } from '../../hooks/useMateExplorer';
import type { Reply } from '../../services/mateDefence';
import { otherSide } from '../../services/mates';
import { pvToSan } from '../../services/moveClassifier';
import { formatEvalLabel } from '../../utils/evalBar';
import { numberedMoves, type SideNames } from '../../utils/mateText';
import { MateBadge } from './MateChances';

const MONO = '"Roboto Mono", monospace';
/** Replies listed before "Show all". */
const SHOWN = 6;

const smallButton = { fontSize: 12, padding: '5px 10px' };
const label = (s: Step) => `${s.moveNumber}${s.color === 'w' ? '.' : '...'} ${s.san}`;

interface Status {
  tone: 'good' | 'bad' | 'plain';
  title: string;
  detail: string;
}

function describe(ex: MateExplorerState, names: SideNames): Status {
  const defender = otherSide(ex.attacker);
  const Atk = names.subject(ex.attacker);
  const Def = names.subject(defender);
  const def = names.object(defender);
  const { study, attack, reply } = ex;

  if (ex.mated) return { tone: 'good', title: 'Checkmate!', detail: `${ex.played?.san} finishes it.${reply ? ' You can still try the other defences below.' : ''}` };
  if (ex.drawn) return { tone: 'bad', title: 'The game is drawn', detail: `After ${ex.played?.san} there is no way left to win. Take it back and try again.` };
  if (ex.failed) return { tone: 'bad', title: 'The chess engine had a problem', detail: 'Go back to the review and open this mate again.' };

  // How the attacker's own try compares with the mate that was there
  const wanted = attack?.insteadOf?.mateIn ?? null;
  const tried  = attack && wanted !== null && study?.forced && study.mateIn !== null
    ? study.mateIn > wanted - 1
      ? `${attack.san} still mates, but in ${study.mateIn + 1} moves instead of ${wanted}. `
      : `${attack.san} mates just as fast. `
    : '';

  if (ex.defending) {
    if (ex.mateLeft === null && study?.forced !== false) {
      return { tone: 'plain', title: `Checking ${ex.played?.san}…`, detail: `Looking for the best defence.` };
    }
    if (ex.mateLeft === null) return { tone: 'bad', title: `${ex.played?.san} doesn't force mate`, detail: `There is a way out.` };
    return {
      tone: 'plain',
      title: `Mate in ${ex.mateLeft} after ${ex.played?.san}`,
      detail: tried + (ex.waiting ? 'Playing the best defence…' : `Pick a defence for ${def} below, or play one on the board.`),
    };
  }

  if (ex.noMate) {
    return {
      tone: 'bad',
      title: reply ? `${reply.san} stops the mate` : 'No forced mate here',
      detail: `${attack ? `After ${attack.san} there is no forced mate any more. ` : ''}Take it back and try another move.`,
    };
  }
  if (ex.mateLeft === null) return { tone: 'plain', title: 'Looking for the mate…', detail: 'This position is off the main line.' };

  const title = `Mate in ${ex.mateLeft}`;
  if (!reply) {
    const whose = names.isUser(ex.attacker) ? 'your' : `${Atk}'s`;
    return {
      tone: 'plain', title,
      detail: ex.mateLeft === 1 ? `Play ${whose} move on the board or click it below.`
        : `Play ${whose} moves on the board or click them below. ${
          names.isUser(defender) ? 'Your best defence is played for you.' : `${Def} answers with the best defence.`}`,
    };
  }
  const isBest = !study || study.best === reply.uci
    || (study.complete && study.replies.find((r) => r.uci === reply.uci)?.mateIn === study.mateIn);
  return {
    tone: 'plain', title,
    detail: tried + (isBest ? `${reply.san} was the best defence. Now play ${ex.line[ex.at]?.san ?? 'on'}.`
      : `${reply.san} is not the best defence. Now play ${ex.line[ex.at]?.san ?? 'on'}.`),
  };
}

function ReplyRow({ reply, fen, ex, active }: { reply: Reply; fen: string; ex: MateExplorerState; active: boolean }) {
  const rest = useMemo(() => pvToSan(fen, [reply.uci, ...reply.pv], 6).slice(1).join(' '), [fen, reply]);
  return (
    <li>
      <button
        onClick={() => ex.tryReply(reply)}
        aria-pressed={active}
        title={`Play ${reply.san}`}
        className="w-full flex items-center gap-2 text-left rounded transition-colors cursor-pointer hover:bg-white/[0.06] phone:min-h-10"
        style={{ padding: '4px 6px', backgroundColor: active ? 'rgba(82,176,68,0.16)' : undefined }}
      >
        <span style={{ fontFamily: MONO, fontSize: 13, fontWeight: 700, minWidth: 52, color: 'var(--text-accent)' }}>{reply.san}</span>
        {reply.mateIn !== null ? (
          <MateBadge mateIn={reply.mateIn} side={ex.attacker} />
        ) : (
          <span
            className="shrink-0 tabular-nums"
            style={{ fontSize: 12, fontWeight: 700, padding: '2px 6px', borderRadius: 4, color: '#fff', backgroundColor: 'var(--move-blunder)' }}
          >
            {`Escapes ${formatEvalLabel(reply.score)}`}
          </span>
        )}
        <span className="truncate min-w-0" style={{ fontFamily: MONO, fontSize: 12, color: 'var(--text-secondary)' }}>{rest}</span>
      </button>
    </li>
  );
}

/** Every reply to the attacker's last move, each one playable. */
function Defences({ ex, names }: { ex: MateExplorerState; names: SideNames }) {
  const [allFor, setAllFor] = useState<string | null>(null);
  const { study, attack } = ex;
  if (!study || !attack) return null;

  const { replies, complete } = study;
  const escapes = replies.filter((r) => r.mateIn === null);
  const def     = names.object(otherSide(ex.attacker));
  const showAll = allFor === attack.fen;
  // Show some of each kind: what gets away, and what still loses
  const mated   = replies.filter((r) => r.mateIn !== null);
  const kept    = Math.max(SHOWN / 2, SHOWN - mated.length);
  const shown   = showAll ? replies : [...escapes.slice(0, kept), ...mated].slice(0, SHOWN);

  let summary: string;
  if (!complete)                             summary = 'Checking every reply…';
  else if (replies.length === 1)             summary = escapes.length ? 'The only legal reply gets away.' : 'This is the only legal reply.';
  else if (escapes.length === 0)             summary = `${replies.length === 2 ? 'Both' : `All ${replies.length}`} replies lose to a forced mate.`;
  else if (escapes.length === replies.length) summary = 'None of the replies lets a forced mate through.';
  else if (escapes.length === 1)             summary = `It's only mate if ${def} ${names.isUser(otherSide(ex.attacker)) ? "don't" : "doesn't"} find ${escapes[0].san}.`;
  else                                       summary = `It's only mate if ${def} ${names.isUser(otherSide(ex.attacker)) ? 'miss' : 'misses'} all ${escapes.length} escapes: ${escapes.slice(0, 4).map((r) => r.san).join(', ')}${escapes.length > 4 ? '…' : '.'}`;

  return (
    <section style={{ padding: '10px 12px', borderTop: '1px solid rgba(255,255,255,0.06)' }}>
      <h3 style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>Replies to {label(attack)}</h3>
      <p style={{ fontSize: 12, lineHeight: 1.45, margin: '2px 0 6px', color: 'var(--text-secondary)' }}>{summary}</p>
      <ul className="list-none m-0 p-0 flex flex-col">
        {shown.map((r) => <ReplyRow key={r.uci} reply={r} fen={attack.fen} ex={ex} active={ex.reply?.uci === r.uci} />)}
      </ul>
      {replies.length > SHOWN && (
        <button
          className="cursor-pointer phone:min-h-10"
          style={{ fontSize: 12, padding: '4px 6px', color: 'var(--brand-green)', fontWeight: 600 }}
          onClick={() => setAllFor(showAll ? null : attack.fen)}
        >
          {showAll ? 'Show fewer' : `Show all ${replies.length}`}
        </button>
      )}
    </section>
  );
}

interface Props {
  ex: MateExplorerState;
  names: SideNames;
  onClose: () => void;
  /** Shows the move that allowed the mate, in the game itself. */
  onShowAllowed: () => void;
}

/** Side panel for playing through a forced mate. The board belongs to the page. */
export default function MateExplorerPanel({ ex, names, onClose, onShowAllowed }: Props) {
  const { chance, line, at } = ex;
  if (!chance) return null;
  const status = describe(ex, names);
  const color  = { good: 'var(--move-best)', bad: 'var(--move-blunder)', plain: 'var(--text-accent)' }[status.tone];
  const edge   = status.tone === 'plain' ? 'var(--gold)' : color;
  const { allowedBy } = chance;
  const defender = otherSide(chance.side);

  return (
    <div className="flex flex-col flex-1 min-h-0 overflow-y-auto phone:order-1 phone:flex-none phone:overflow-visible">
      <div className="flex items-center gap-2" style={{ padding: '8px 12px 0' }}>
        <button
          onClick={onClose}
          className="flex items-center gap-1 rounded cursor-pointer hover:bg-white/[0.06] phone:min-h-10"
          style={{ fontSize: 12, fontWeight: 600, padding: '4px 6px', marginLeft: -6, color: 'var(--text-secondary)' }}
        >
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" /> All mates
        </button>
        <span className="ml-auto" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
          {names.possessive(chance.side)} mate in {chance.mateIn}, move {chance.moveNumber}
        </span>
      </div>

      <div
        role="status"
        aria-live="polite"
        style={{
          margin: '8px 12px', padding: '10px 12px', borderRadius: 8, backgroundColor: 'var(--bg-tertiary)',
          border: `1px solid color-mix(in srgb, ${edge} 40%, transparent)`,
        }}
      >
        <div className="flex items-center gap-2" style={{ color, fontWeight: 700, fontSize: 15 }}>
          {status.tone === 'good' && <Check className="w-4 h-4 shrink-0" strokeWidth={3} aria-hidden="true" />}
          {status.tone === 'bad' && <XIcon className="w-4 h-4 shrink-0" strokeWidth={3} aria-hidden="true" />}
          {status.title}
        </div>
        <p style={{ fontSize: 13, lineHeight: 1.45, color: 'var(--text-secondary)', marginTop: 3 }}>{status.detail}</p>
        <div className="flex gap-1.5 mt-2.5">
          <button className="btn-secondary flex items-center gap-1" style={smallButton} onClick={ex.takeBack} disabled={at === 0}>
            <Undo2 className="w-3.5 h-3.5" aria-hidden="true" /> Take back
          </button>
          <button className="btn-secondary flex items-center gap-1" style={smallButton} onClick={() => ex.open(chance)} disabled={at === 0}>
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" /> Start over
          </button>
        </div>
      </div>

      {/* The line. The attacker's next move plays like a move on the board; the rest are jumps. */}
      <ol aria-label="Mating line" className="list-none m-0 flex flex-wrap items-center gap-x-1 gap-y-1" style={{ padding: '2px 12px 10px' }}>
        {line.map((s, i) => {
          const current = i === at - 1;
          return (
            <li key={i}>
              <button
                onClick={() => (i === at && !ex.defending ? ex.play(s.uci) : ex.goTo(i + 1))}
                aria-current={current ? 'step' : undefined}
                className="rounded cursor-pointer transition-colors hover:bg-white/[0.08] phone:min-h-10"
                style={{
                  fontFamily: MONO, fontSize: 13, padding: '3px 6px',
                  fontWeight: s.color === chance.side ? 700 : 400,
                  color: current ? '#fff' : i < at ? 'var(--text-primary)' : 'var(--text-secondary)',
                  backgroundColor: current ? 'var(--brand-green-dark)' : 'transparent',
                  outline: i === at && !ex.defending ? '1px solid var(--brand-green)' : undefined,
                }}
              >
                {s.color === 'w' || i === 0 ? label(s) : s.san}
              </button>
            </li>
          );
        })}
      </ol>

      <Defences ex={ex} names={names} />

      <section style={{ padding: '10px 12px 14px', borderTop: '1px solid rgba(255,255,255,0.06)', fontSize: 13, lineHeight: 1.5, color: 'var(--text-secondary)' }}>
        <h3 style={{ fontWeight: 700, color: 'var(--text-primary)' }}>In the game</h3>
        <p>
          {chance.playedSan
            ? `${names.subject(chance.side)} played ${numberedMoves(chance.fen, [chance.playedSan])}${
              chance.result === 'missed' ? ', and no forced mate was found after that.'
                : chance.result === 'slower' ? `, leaving mate in ${chance.slowerMateIn}.`
                : chance.result === 'played' ? ' and went on to give checkmate.'
                : ', but the game ended before checkmate.'}`
            : 'The game ended here.'}
        </p>
        {allowedBy && (
          <>
            <p className="mt-1.5">
              {names.possessive(defender)} {allowedBy.san} allowed this mate.
              {allowedBy.better && ` ${allowedBy.better.san} was the stronger defence (${formatEvalLabel(allowedBy.better.score)}).`}
            </p>
            <button className="btn-secondary mt-2" style={smallButton} onClick={onShowAllowed}>
              Show {allowedBy.san} in the game
            </button>
          </>
        )}
      </section>
    </div>
  );
}
