import type { MoveClass } from '../services/moveClassifier';

export interface ClassMeta {
  label: string;
  color: string;
  /** Text glyph (for punctuation-style classes) — icon classes leave this empty. */
  glyph: string;
}

export const CLASS_META: Record<MoveClass, ClassMeta> = {
  brilliant:  { label: 'Brilliant',  color: 'var(--move-brilliant)',  glyph: '!!' },
  great:      { label: 'Great',      color: 'var(--move-great)',      glyph: '!' },
  best:       { label: 'Best',       color: 'var(--move-best)',       glyph: '' },
  excellent:  { label: 'Excellent',  color: 'var(--move-excellent)',  glyph: '' },
  good:       { label: 'Good',       color: 'var(--move-good)',       glyph: '' },
  book:       { label: 'Book',       color: 'var(--move-book)',       glyph: '' },
  tricky:     { label: 'Tricky',     color: 'var(--move-tricky)',     glyph: '!?' },
  inaccuracy: { label: 'Inaccuracy', color: 'var(--move-inaccuracy)', glyph: '?!' },
  mistake:    { label: 'Mistake',    color: 'var(--move-mistake)',    glyph: '?' },
  miss:       { label: 'Miss',       color: 'var(--move-miss)',       glyph: '' },
  blunder:    { label: 'Blunder',    color: 'var(--move-blunder)',    glyph: '??' },
  forced:     { label: 'Forced',     color: 'var(--move-forced)',     glyph: '' },
};

/** "is brilliant" / "is a mistake" / "is the best move" — used in the coach bubble. */
export const CLASS_PHRASE: Record<MoveClass, string> = {
  brilliant:  'is brilliant',
  great:      'is a great move',
  best:       'is the best move',
  excellent:  'is excellent',
  good:       'is good',
  book:       'is a book move',
  tricky:     'is tricky',
  inaccuracy: 'is an inaccuracy',
  mistake:    'is a mistake',
  miss:       'is a miss',
  blunder:    'is a blunder',
  forced:     'is forced',
};
