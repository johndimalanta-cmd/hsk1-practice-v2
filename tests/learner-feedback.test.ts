import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { WORDS, type Word } from '../src/logic';

const root = path.resolve(__dirname, '..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

const NOTE = "Tone note: Standard HSK lists 4th tone (wèi); in everyday speech when answering the phone, you'll also often hear 2nd tone (wéi).";
const QUOTE = '“This is very well designed!”';
const BY = '— Early HSK 1 learner (30 cards completed in one sitting)';

describe('喂 spoken-tone note', () => {
  it('public/data/hsk-1.json has the note on 喂 only', () => {
    const words = JSON.parse(read('public/data/hsk-1.json')) as Word[];
    const wei = words.find((w) => w.hanzi === '喂')!;
    expect(wei.pinyin).toBe('wèi');
    expect(wei.note).toBe(NOTE);
    expect(words.filter((w) => w.note).length).toBe(1);
  });
  it('bundled HSK 1 words (what the app actually shows for HSK 1) carry the same note', () => {
    expect(WORDS.find((w) => w.hanzi === '喂')!.note).toBe(NOTE);
    expect(WORDS.filter((w) => w.note).length).toBe(1);
  });
  it('renders the note on flashcard back, Smart Review back, lesson word rows and Writing Practice', () => {
    const main = read('src/main.ts');
    const slice = (a: string, b: string) => main.slice(main.indexOf(a), main.indexOf(b, main.indexOf(a)));
    expect(slice('function renderFlash()', '// ---------- Smart Review')).toContain('${wordNoteHtml(w)}');
    expect(slice('function renderSrs()', 'function wordRow')).toContain('${wordNoteHtml(w)}');
    expect(slice('function wordRow(', 'function lessonsBodyHtml')).toContain('${wordNoteHtml(w)}');
    expect(slice('function renderWrite()', 'function setWriteStatus')).toContain('${wordNoteHtml(w)}');
    expect(main).toContain("if (!w.note) return '';");
    expect(read('src/style.css')).toMatch(/\.word-note \{[^}]*overflow-wrap: break-word;/);
  });
});

describe('Anonymous early-learner quote on the Home Screen guide', () => {
  it('public/install.html shows the quote; only GoatCounter scripts', () => {
    const html = read('public/install.html');
    expect(html).toContain(QUOTE);
    expect(html).toContain(BY);
    expect(html.match(/<script/g)).toHaveLength(2);
    expect(html).toContain('gc.zgo.at/count.js');
    // quote sits right after the intro, before the infographic
    const intro = html.indexOf('Follow this visually guided guide to install it like a native app.');
    const quote = html.indexOf('id="learner-quote"');
    const img = html.indexOf('data:image/jpeg;base64,');
    expect(intro).toBeGreaterThan(-1);
    expect(quote).toBeGreaterThan(intro);
    expect(img).toBeGreaterThan(quote);
  });
  it('in-app #/install renders the same quote below the intro', () => {
    const main = read('src/main.ts');
    const fn = main.slice(main.indexOf('function learnerQuoteCard'), main.indexOf('function youtubeQrCard'));
    expect(fn).toContain(QUOTE);
    expect(fn).toContain(BY);
    expect(fn).toContain('${learnerQuoteCard()}');
    expect(fn.indexOf('class="install-intro"')).toBeLessThan(fn.indexOf('${learnerQuoteCard()}'));
    expect(fn.indexOf('${learnerQuoteCard()}')).toBeLessThan(fn.indexOf('install-figure'));
  });
});
