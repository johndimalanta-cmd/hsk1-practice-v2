import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  extractCjkChars, isHanChar, wordChars, buildWritingDeck, parseWriteParams, writeHref,
  strokeLookup, strokeDataUrl, wrapIndex, sanitizeWritePrefs, animationSpeed, STROKE_VARIANTS,
} from '../src/phase3';

const root = path.resolve(__dirname, '..');
const load = (l: number) => JSON.parse(fs.readFileSync(path.join(root, 'public/data/hsk-' + l + '.json'), 'utf8')) as { id: number; hanzi: string; traditional: string; lesson: number }[];

describe('Phase 3: CJK character extraction', () => {
  it('extracts Simplified and Traditional characters in order', () => {
    expect(extractCjkChars('你好')).toEqual(['你', '好']);
    expect(extractCjkChars('老師')).toEqual(['老', '師']);
    expect(extractCjkChars('愛')).toEqual(['愛']);
  });
  it('ignores punctuation, spaces, numbers, Latin letters and symbols', () => {
    expect(extractCjkChars('你 好！')).toEqual(['你', '好']);
    expect(extractCjkChars('（爸爸）, 123')).toEqual(['爸', '爸']);
    expect(extractCjkChars('A号/B…？')).toEqual(['号']);
    expect(extractCjkChars('123 abc')).toEqual([]);
    expect(extractCjkChars('')).toEqual([]);
    expect(extractCjkChars(null)).toEqual([]);
    expect(isHanChar('中')).toBe(true);
    expect(isHanChar('a')).toBe(false);
  });
  it('respects the active script and falls back to Simplified', () => {
    const w = { hanzi: '老师', traditional: '老師' };
    expect(wordChars(w, 'simp')).toEqual(['老', '师']);
    expect(wordChars(w, 'trad')).toEqual(['老', '師']);
    expect(wordChars({ hanzi: '你好', traditional: '' }, 'trad')).toEqual(['你', '好']);
  });
  it('every HSK 1-6 word yields at least one character in both scripts', () => {
    let n = 0;
    for (let l = 1; l <= 6; l++) for (const w of load(l)) {
      n++;
      expect(wordChars(w, 'simp').length).toBeGreaterThan(0);
      expect(wordChars(w, 'trad').length).toBeGreaterThan(0);
    }
    expect(n).toBe(5157);
  });
});

describe('Phase 3: stroke data lookup', () => {
  it('maps old variant Traditional forms to standard forms', () => {
    expect(strokeLookup('葯')).toEqual({ dataChar: '藥', substituted: true });
    expect(strokeLookup('你')).toEqual({ dataChar: '你', substituted: false });
    expect(strokeDataUrl('好')).toBe('./strokes/' + encodeURIComponent('好') + '.json');
  });
  it('self-hosted stroke data exists for every HSK 1-6 character (Simplified + Traditional)', () => {
    const missing: string[] = [];
    for (let l = 1; l <= 6; l++) for (const w of load(l)) for (const c of [...wordChars(w, 'simp'), ...wordChars(w, 'trad')]) {
      const f = path.join(root, 'public/strokes', strokeLookup(c).dataChar + '.json');
      if (!fs.existsSync(f)) missing.push(c);
    }
    expect(missing).toEqual([]);
    expect(Object.keys(STROKE_VARIANTS)).toHaveLength(16);
    expect(fs.existsSync(path.join(root, 'public/strokes/ARPHICPL.TXT'))).toBe(true);
  });
});

describe('Phase 3: writing deck selection', () => {
  const hsk1 = load(1);
  it('by level: all words of the level in order', () => {
    const deck = buildWritingDeck(hsk1);
    expect(deck).toHaveLength(300);
    expect(deck[0].id).toBe(hsk1[0].id);
  });
  it('by lesson: only that lesson', () => {
    const deck = buildWritingDeck(hsk1, { lesson: 1 });
    expect(deck.length).toBeGreaterThan(0);
    expect(deck.every((w) => w.lesson === 1)).toBe(true);
  });
  it('by word ID: rotates the deck so the exact word is first', () => {
    const target = hsk1.find((w) => w.hanzi === '你好')!;
    const deck = buildWritingDeck(hsk1, { wordId: target.id });
    expect(deck[0].id).toBe(target.id);
    expect(deck).toHaveLength(300);
    expect(new Set(deck.map((w) => w.id)).size).toBe(300);
  });
  it('word outside requested lesson falls back to the whole level', () => {
    const target = hsk1.find((w) => w.lesson === 5)!;
    const deck = buildWritingDeck(hsk1, { wordId: target.id, lesson: 1 });
    expect(deck[0].id).toBe(target.id);
  });
  it('works for HSK 2-6 IDs', () => {
    const h5 = load(5);
    const deck = buildWritingDeck(h5, { wordId: h5[10].id });
    expect(deck[0].id).toBe(h5[10].id);
    expect(deck).toHaveLength(h5.length);
  });
  it('wrapIndex wraps both directions', () => {
    expect(wrapIndex(-1, 5)).toBe(4);
    expect(wrapIndex(5, 5)).toBe(0);
    expect(wrapIndex(2, 5)).toBe(2);
  });
});

describe('Phase 3: #/write route parsing and links', () => {
  it('parses word, lesson and char params', () => {
    expect(parseWriteParams('#/write?word=12&lesson=3&char=1')).toEqual({ wordId: 12, lesson: 3, charIndex: 1 });
    expect(parseWriteParams('#/write')).toEqual({ wordId: null, lesson: null, charIndex: null });
    expect(parseWriteParams('#/write?word=abc&lesson=99', 20)).toEqual({ wordId: null, lesson: null, charIndex: null });
  });
  it('builds links to the exact word', () => {
    expect(writeHref(7)).toBe('#/write?word=7');
    expect(writeHref(null, 4)).toBe('#/write?lesson=4');
    expect(writeHref()).toBe('#/write');
  });
  it('sanitizes writing preferences', () => {
    expect(sanitizeWritePrefs(null)).toEqual({ mode: 'watch', speed: 'normal', outline: true });
    expect(sanitizeWritePrefs({ mode: 'trace', speed: 'slow', outline: false })).toEqual({ mode: 'trace', speed: 'slow', outline: false });
    expect(animationSpeed('slow')).toBeLessThan(animationSpeed('normal'));
  });
});

describe('Phase 3: responsive CSS, lazy hanzi-writer, service worker', () => {
  const css = fs.readFileSync(path.join(root, 'src/style.css'), 'utf8');
  const main = fs.readFileSync(path.join(root, 'src/main.ts'), 'utf8');
  it('keeps the iPhone column at 480px by default', () => {
    expect(css).toMatch(/#app \{ max-width: 480px; margin: 0 auto; \}/);
  });
  it('adds tablet (>=768px) and desktop (>=1024px) media queries', () => {
    expect(css).toContain('@media (min-width: 768px)');
    expect(css).toContain('@media (min-width: 1024px)');
    const tablet = css.slice(css.indexOf('@media (min-width: 768px)'));
    expect(tablet).toMatch(/#app \{ max-width: 920px; \}/);
    expect(tablet).toMatch(/#app \{ max-width: 1080px; \}/);
    expect(tablet).toContain('.write-layout { display: grid; grid-template-columns:');
  });
  it('lazy-loads hanzi-writer instead of bundling it in the entry', () => {
    expect(main).toContain("import('hanzi-writer')");
    expect(main).not.toMatch(/^import .*hanzi-writer/m);
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    expect(pkg.dependencies['hanzi-writer']).toBeTruthy();
  });
  it('bumps the service worker cache to phase3', () => {
    const sw = fs.readFileSync(path.join(root, 'public/sw.js'), 'utf8');
    expect(sw).toContain("const CACHE = 'hsk1-practice-v2-phase3';");
  });
  it('adds Write entry points on Home, Practice, lesson rows, lesson actions and card backs', () => {
    expect(main.match(/practiceCard\('#\/write'/g)?.length).toBe(2);
    expect(main).toContain('class="round-btn small write-link"');
    expect(main).toContain('Writing Practice</a>');
    expect(main.match(/\$\{writeCardLink\(w\)\}/g)?.length).toBe(2);
    expect(main).toContain("case 'write':");
  });
});
