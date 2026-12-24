// Phase 3 helpers (pure, no DOM): CJK character extraction, writing-deck selection,
// stroke-data lookup (with variant fallbacks), and #/write route parsing.

export type ScriptKind = 'simp' | 'trad';

export interface WriteWord {
  id: number;
  hanzi: string;
  traditional: string;
  lesson: number;
}

const HAN_RE = /\p{Script=Han}/u;

/** True for a single CJK ideograph (Unified + Extensions + Compatibility). */
export function isHanChar(ch: string): boolean {
  return ch.length > 0 && HAN_RE.test(ch);
}

/** Real CJK characters of a word, in order, ignoring punctuation, spaces, numbers, Latin letters and symbols. */
export function extractCjkChars(text: string | null | undefined): string[] {
  if (!text) return [];
  return Array.from(text).filter((ch) => HAN_RE.test(ch));
}

/** Characters to practice for a word in the active script (falls back to Simplified if Traditional is empty). */
export function wordChars(w: Pick<WriteWord, 'hanzi' | 'traditional'>, script: ScriptKind): string[] {
  const primary = script === 'trad' ? w.traditional : w.hanzi;
  const chars = extractCjkChars(primary);
  return chars.length ? chars : extractCjkChars(w.hanzi);
}

/**
 * Old/variant Traditional forms stored in the HSK 3.0 data that have no stroke data of their own.
 * Each maps to its standard form, which does have stroke data.
 */
export const STROKE_VARIANTS: Readonly<Record<string, string>> = {
  '葯': '藥', '㽞': '留', '䛐': '詞', '旹': '時', '㴱': '深', '証': '證', '㕁': '卻', '辢': '辣',
  '䠶': '射', '冐': '冒', '㬉': '暖', '皷': '鼓', '脃': '脆', '囙': '因', '埜': '野', '肎': '肯',
};

export interface StrokeLookup {
  /** Character whose stroke data file to load. */
  dataChar: string;
  /** True when a standard form is substituted for a variant. */
  substituted: boolean;
}

export function strokeLookup(ch: string): StrokeLookup {
  const std = STROKE_VARIANTS[ch];
  return std ? { dataChar: std, substituted: true } : { dataChar: ch, substituted: false };
}

/** Relative URL of the self-hosted (offline-friendly) stroke data for a character. */
export function strokeDataUrl(ch: string): string {
  return './strokes/' + encodeURIComponent(strokeLookup(ch).dataChar) + '.json';
}

export interface WriteRouteParams {
  wordId: number | null;
  lesson: number | null;
  charIndex: number | null;
}

/** Parses the query part of #/write?word=ID&lesson=N&char=I (invalid values become null). */
export function parseWriteParams(hash: string, lessonCount = 999): WriteRouteParams {
  const q = hash.split('?')[1] || '';
  const p = new URLSearchParams(q);
  const int = (k: string) => {
    const raw = p.get(k);
    if (raw === null || !/^\d+$/.test(raw)) return null;
    return Number(raw);
  };
  const wordId = int('word');
  const lesson = int('lesson');
  const charIndex = int('char');
  return {
    wordId: wordId !== null && wordId > 0 ? wordId : null,
    lesson: lesson !== null && lesson >= 1 && lesson <= lessonCount ? lesson : null,
    charIndex: charIndex !== null ? charIndex : null,
  };
}

/** Link to the writing screen for one exact word (optionally a lesson scope). */
export function writeHref(wordId?: number | null, lesson?: number | null): string {
  const p = new URLSearchParams();
  if (wordId) p.set('word', String(wordId));
  if (lesson) p.set('lesson', String(lesson));
  const q = p.toString();
  return '#/write' + (q ? '?' + q : '');
}

/**
 * Builds the writing deck for a level's words:
 * - lesson given: only that lesson's words (in lesson order)
 * - wordId given: the deck is rotated so that exact word comes first (next/prev then walk the rest)
 * Words without any CJK character are dropped.
 */
export function buildWritingDeck<T extends WriteWord>(
  words: readonly T[],
  opts: { wordId?: number | null; lesson?: number | null } = {},
): T[] {
  let deck = words.filter((w) => extractCjkChars(w.hanzi).length > 0 || extractCjkChars(w.traditional).length > 0);
  if (opts.lesson) {
    const inLesson = deck.filter((w) => w.lesson === opts.lesson);
    if (inLesson.length) deck = inLesson;
  }
  if (opts.wordId) {
    let i = deck.findIndex((w) => w.id === opts.wordId);
    if (i < 0) {
      // Word exists in the level but outside the requested lesson: use the whole level.
      deck = words.filter((w) => extractCjkChars(w.hanzi).length > 0 || extractCjkChars(w.traditional).length > 0);
      i = deck.findIndex((w) => w.id === opts.wordId);
    }
    if (i > 0) deck = [...deck.slice(i), ...deck.slice(0, i)];
  }
  return deck;
}

/** Wraps an index into [0, len). */
export function wrapIndex(i: number, len: number): number {
  if (len <= 0) return 0;
  return ((i % len) + len) % len;
}

export type WriteMode = 'watch' | 'trace';
export type AnimSpeed = 'normal' | 'slow';

export interface WritePrefs {
  mode: WriteMode;
  speed: AnimSpeed;
  outline: boolean;
}

export const WRITE_PREFS_KEY = 'hsk1.write.v1';

export function sanitizeWritePrefs(raw: unknown): WritePrefs {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    mode: o.mode === 'trace' ? 'trace' : 'watch',
    speed: o.speed === 'slow' ? 'slow' : 'normal',
    outline: o.outline !== false,
  };
}

export function loadWritePrefs(storage: { getItem(k: string): string | null } | null): WritePrefs {
  try { return sanitizeWritePrefs(JSON.parse(storage?.getItem(WRITE_PREFS_KEY) || '{}')); } catch { return sanitizeWritePrefs({}); }
}

export function saveWritePrefs(storage: { setItem(k: string, v: string): void } | null, prefs: WritePrefs): void {
  try { storage?.setItem(WRITE_PREFS_KEY, JSON.stringify(prefs)); } catch { /* ignore */ }
}

/** hanzi-writer strokeAnimationSpeed multiplier for Normal / Slow. */
export function animationSpeed(speed: AnimSpeed): number {
  return speed === 'slow' ? 0.45 : 1;
}
