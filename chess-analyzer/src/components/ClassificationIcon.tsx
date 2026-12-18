import { Star, ThumbsUp, Check, BookOpen, X, ArrowRight } from 'lucide-react';
import type { MoveClass } from '../services/moveClassifier';
import { CLASS_META } from '../utils/classificationMeta';

interface Props {
  c: MoveClass;
  /** Diameter in px. */
  size?: number;
  /** Adds a drop shadow + white ring (used on the board). */
  raised?: boolean;
  title?: boolean;
  /** Fill the parent (which must set `container-type: inline-size`) instead of a fixed size. */
  fluid?: boolean;
}

export default function ClassificationIcon({ c, size = 16, raised = false, title = true, fluid = false }: Props) {
  const { label, color, glyph } = CLASS_META[c];
  const iconSize: number | string = fluid ? '62%' : Math.round(size * 0.62);
  const glyphScale = glyph.length > 1 ? 0.5 : 0.62;
  const glyphFont  = fluid ? `${glyphScale * 100}cqw` : size * glyphScale;
  const dim: number | string = fluid ? '100%' : size;
  const stroke   = 3;

  let inner: React.ReactNode;
  switch (c) {
    case 'best':      inner = <Star size={iconSize} fill="#fff" strokeWidth={0} />; break;
    case 'excellent': inner = <ThumbsUp size={iconSize} fill="#fff" strokeWidth={0} />; break;
    case 'good':      inner = <Check size={iconSize} strokeWidth={stroke + 0.5} />; break;
    case 'book':      inner = <BookOpen size={iconSize} strokeWidth={stroke - 0.5} />; break;
    case 'miss':      inner = <X size={iconSize} strokeWidth={stroke + 0.5} />; break;
    case 'forced':    inner = <ArrowRight size={iconSize} strokeWidth={stroke} />; break;
    default:
      inner = (
        <span
          style={{
            fontSize: glyphFont,
            fontWeight: 900,
            letterSpacing: glyph.length > 1 ? '-0.06em' : 0,
            lineHeight: 1,
            fontFamily: 'system-ui, sans-serif',
          }}
        >
          {glyph}
        </span>
      );
  }

  return (
    <span
      role={title ? 'img' : undefined}
      aria-label={title ? label : undefined}
      aria-hidden={title ? undefined : true}
      title={title ? label : undefined}
      style={{
        width: dim,
        height: dim,
        minWidth: dim,
        borderRadius: '50%',
        backgroundColor: color,
        color: '#fff',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
        boxShadow: raised ? '0 1px 4px rgba(0,0,0,0.55), 0 0 0 1.5px rgba(255,255,255,0.9)' : undefined,
      }}
    >
      {inner}
    </span>
  );
}
