import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  emptyState, sanitizeState, recordWord, isValidWordId, type Word, type ProgressState,
} from '../src/logic';
import { makeBackup, parseBackup } from '../src/phase1';
import {
  LEVELS, ALL_HSK_TOTAL_WORDS, levelOfWordId, levelProgress,
  previewIntervals, nextSrsCard, reviewSrsWord, dueWordIds, dueCount, buildSrsDeck, addDays,
  findExampleForWord, type LessonGuide, type HskLevel,
} from '../src/phase2';

const root = resolve(__dirname, '..');
const dataDir = resolve(root, 'public/data');

describe('Phase 2: HSK 1–6 datasets', () => {
  const manifest = JSON.parse(readFileSync(resolve(dataDir, 'manifest.json'), 'utf8'));

  it('manifest matches LEVELS metadata and sums to 5,371 words', () => {
    expect(manifest.totalWords).toBe(5371);
    expect(ALL_HSK_TOTAL_WORDS).toBe(5371);
    expect(manifest.levels).toHaveLength(6);
    const expectedCounts = [514, 750, 953, 972, 1059, 1123];
    manifest.levels.forEach((lvl: { level: number; wordCount: number }, i: number) => {
      expect(lvl.level).toBe(i + 1);
      expect(lvl.wordCount).toBe(expectedCounts[i]);
      expect(LEVELS[i].wordCount).toBe(expectedCounts[i]);
    });
  });

  for (const meta of LEVELS) {
    it(`HSK ${meta.level} JSON has valid schema, exact count (${meta.wordCount}), unique IDs, and no duplicates`, () => {
      const words = JSON.parse(readFileSync(resolve(dataDir, `hsk-${meta.level}.json`), 'utf8')) as Word[];
      expect(words).toHaveLength(meta.wordCount);
      const ids = new Set<number>();
      const keys = new Set<string>();
      for (const w of words) {
        expect(isValidWordId(w.id)).toBe(true);
        expect(levelOfWordId(w.id)).toBe(meta.level);
        expect(w.id).toBeGreaterThanOrEqual(meta.idStart);
        expect(w.id).toBeLessThanOrEqual(meta.idEnd);
        expect(w.hanzi.trim().length).toBeGreaterThan(0);
        expect(w.traditional.trim().length).toBeGreaterThan(0);
        expect(w.pinyin.trim().length).toBeGreaterThan(0);
        expect(w.english.trim().length).toBeGreaterThan(0);
        expect(w.lesson).toBeGreaterThanOrEqual(1);
        expect(w.lesson).toBeLessThanOrEqual(meta.lessonCount);
        ids.add(w.id);
        keys.add(`${w.hanzi}|${w.pinyin}`);
      }
      expect(ids.size).toBe(meta.wordCount);
      expect(keys.size).toBe(meta.wordCount);
    });
  }

  it('tracks per-level mastery accurately across HSK 1–6', () => {
    const s = emptyState();
    recordWord(s, 1, true, '2026-12-23');     // HSK 1
    recordWord(s, 20001, true, '2026-12-23'); // HSK 2
    recordWord(s, 20002, true, '2026-12-23'); // HSK 2
    recordWord(s, 60001, true, '2026-12-23'); // HSK 6
    expect(levelProgress(s, 1)).toEqual({ mastered: 1, total: 514, pct: 0 });
    expect(levelProgress(s, 2)).toEqual({ mastered: 2, total: 750, pct: 0 });
    expect(levelProgress(s, 6)).toEqual({ mastered: 1, total: 1123, pct: 0 });
    expect(levelProgress(s, 3).mastered).toBe(0);
  });
});

describe('Option A: completed GF0025-2021 Level 1', () => {
  const hsk1 = JSON.parse(readFileSync(resolve(dataDir, 'hsk-1.json'), 'utf8')) as Word[];
  it('has 514 complete entries, unique hanzi, new IDs 301-543, extras kept', () => {
    expect(hsk1).toHaveLength(514);
    expect(new Set(hsk1.map((w) => w.hanzi)).size).toBe(514);
    for (const w of hsk1) {
      for (const f of ['hanzi','traditional','pinyin','english','pos','lessonZh','lessonEn'] as const) {
        expect(String(w[f] ?? '').trim().length, `${w.hanzi}.${f}`).toBeGreaterThan(0);
      }
      expect(w.traditional.length).toBe(w.hanzi.length);
    }
    const added = hsk1.filter((w) => w.id >= 301);
    expect(added).toHaveLength(243);
    expect(Math.min(...added.map((w) => w.id))).toBe(301);
    expect(Math.max(...added.map((w) => w.id))).toBe(543);
    expect(added.every((w) => w.lesson >= 21 && w.lesson <= 36)).toBe(true);
    for (const h of ['不要','没事','哪个','那个','你好','玩','一下','这个']) {
      expect(hsk1.some((w) => w.hanzi === h), h).toBe(true);
    }
    // spot-check readings that must not be surname/variant forms
    const py = (h: string) => hsk1.find((w) => w.hanzi === h)!.pinyin;
    expect(py('地')).toBe('de'); expect(py('差')).toBe('chà'); expect(py('干')).toBe('gàn');
    expect(py('教')).toBe('jiāo'); expect(py('行')).toBe('xíng'); expect(py('重')).toBe('zhòng');
    expect(py('洗手间')).toBe('xǐshǒujiān');
  });
  it('old saved progress and v1/v2 backups with pre-A IDs still parse', () => {
    const s = emptyState(); recordWord(s, 1, true, '2026-12-31'); recordWord(s, 20001, true, '2026-12-31');
    const parsed = parseBackup(JSON.stringify(makeBackup(s, new Date('2026-12-31T12:00:00Z'))), sanitizeState);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.state.mastered).toEqual([1, 20001]);
    expect(levelProgress(s, 1)).toEqual({ mastered: 1, total: 514, pct: 0 });
    expect(levelOfWordId(543)).toBe(1); expect(levelOfWordId(544)).toBeNull();
  });
});

describe('Phase 2: Spaced Repetition (SRS)', () => {
  it('progresses intervals cleanly across 1 -> 3 -> 7 -> 14 -> 30 days', () => {
    const today = '2026-12-23';
    expect(previewIntervals(undefined)).toEqual({ again: 1, good: 3, easy: 7 });

    const c1 = nextSrsCard(undefined, 'again', today);
    expect(c1).toEqual({ intervalDays: 1, dueAt: '2026-12-24', reps: 0, lapses: 1 });

    const c2 = nextSrsCard(c1, 'good', '2026-12-24');
    expect(c2).toEqual({ intervalDays: 3, dueAt: '2026-12-27', reps: 1, lapses: 1 });

    const c3 = nextSrsCard(c2, 'good', '2026-12-27');
    expect(c3).toEqual({ intervalDays: 7, dueAt: '2027-01-03', reps: 2, lapses: 1 });

    const c4 = nextSrsCard(c3, 'good', '2027-01-03');
    expect(c4).toEqual({ intervalDays: 14, dueAt: '2027-01-17', reps: 3, lapses: 1 });

    const c5 = nextSrsCard(c4, 'good', '2027-01-17');
    expect(c5).toEqual({ intervalDays: 30, dueAt: '2027-02-16', reps: 4, lapses: 1 });

    // Easy jumps two steps
    const easyJump = nextSrsCard(c1, 'easy', '2026-12-24');
    expect(easyJump.intervalDays).toBe(7);
    expect(easyJump.dueAt).toBe(addDays('2026-12-24', 7));

    // Again resets back to 1d and increments lapses
    const lapsed = nextSrsCard(c5, 'again', '2027-02-16');
    expect(lapsed).toEqual({ intervalDays: 1, dueAt: '2027-02-17', reps: 0, lapses: 2 });
  });

  it('updates due counts and builds Smart Review decks prioritizing due words', () => {
    const s = emptyState();
    reviewSrsWord(s, 1, 'good', '2026-12-20'); // due 2026-12-23
    reviewSrsWord(s, 2, 'easy', '2026-12-20'); // due 2026-12-27 (not due yet)
    reviewSrsWord(s, 3, 'again', '2026-12-23'); // in mistakes -> due immediately

    expect(dueWordIds(s, '2026-12-23', 1)).toEqual([3, 1]);
    expect(dueCount(s, '2026-12-23', 1)).toBe(2);

    // Reviewing word 1 as Good moves it 7 days out, reducing dueCount by 1
    reviewSrsWord(s, 1, 'good', '2026-12-23');
    expect(dueWordIds(s, '2026-12-23', 1)).toEqual([3]);
    expect(dueCount(s, '2026-12-23', 1)).toBe(1);

    const hsk1 = JSON.parse(readFileSync(resolve(dataDir, 'hsk-1.json'), 'utf8')) as Word[];
    const deck = buildSrsDeck(s, hsk1, '2026-12-23', 15);
    expect(deck.dueCount).toBe(1);
    expect(deck.words[0].id).toBe(3);
    expect(deck.newCount).toBe(10);
    expect(deck.words.length).toBe(11);
  });

  it('preserves SRS data and HSK 2–6 IDs cleanly through Backup Export/Import', () => {
    const s: ProgressState = emptyState();
    reviewSrsWord(s, 1, 'good', '2026-12-23');
    reviewSrsWord(s, 20005, 'easy', '2026-12-23');
    reviewSrsWord(s, 40010, 'again', '2026-12-23');

    const backup = makeBackup(s, new Date('2026-12-23T21:30:00Z'));
    const parsed = parseBackup(JSON.stringify(backup), sanitizeState);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.state.mastered).toEqual([1, 20005]);
      expect(parsed.state.mistakes).toEqual([40010]);
      expect(parsed.state.srs?.[1]).toEqual({ intervalDays: 3, dueAt: '2026-12-26', reps: 1, lapses: 0 });
      expect(parsed.state.srs?.[20005]).toEqual({ intervalDays: 7, dueAt: '2026-12-30', reps: 1, lapses: 0 });
      expect(parsed.state.srs?.[40010]).toEqual({ intervalDays: 1, dueAt: '2026-12-24', reps: 0, lapses: 1 });
    }
  });
});

describe('Phase 2: HSK 1 & HSK 2 Grammar Notes & Example Sentences', () => {
  const g1 = JSON.parse(readFileSync(resolve(dataDir, 'hsk-1-guides.json'), 'utf8')) as LessonGuide[];
  const g2 = JSON.parse(readFileSync(resolve(dataDir, 'hsk-2-guides.json'), 'utf8')) as LessonGuide[];

  it('covers all 36 HSK 1 lessons (108 examples) and all 38 HSK 2 lessons (76 examples)', () => {
    expect(g1).toHaveLength(36);
    expect(g2).toHaveLength(38);
    expect(g1.reduce((n, g) => n + g.examples.length, 0)).toBe(108);
    expect(g2.reduce((n, g) => n + g.examples.length, 0)).toBe(76);

    for (const [lvl, guides] of [[1, g1], [2, g2]] as [HskLevel, LessonGuide[]][]) {
      guides.forEach((g, idx) => {
        expect(g.lesson).toBe(idx + 1);
        expect(g.grammarTitle.trim().length).toBeGreaterThan(4);
        expect(g.grammarNote.trim().length).toBeGreaterThan(20);
        expect(g.pattern.trim().length).toBeGreaterThan(2);
        expect(g.examples.length).toBeGreaterThanOrEqual(lvl === 1 ? 3 : 2);
        for (const ex of g.examples) {
          expect(ex.hanzi.trim().length).toBeGreaterThan(2);
          expect(ex.traditional.trim().length).toBeGreaterThan(2);
          expect(ex.pinyin.trim().length).toBeGreaterThan(2);
          expect(ex.english.trim().length).toBeGreaterThan(4);
          expect(Array.isArray(ex.words)).toBe(true);
        }
      });
    }
  });

  it('matches example sentences to HSK 1 and HSK 2 flashcards', () => {
    const hsk1 = JSON.parse(readFileSync(resolve(dataDir, 'hsk-1.json'), 'utf8')) as Word[];
    const hsk2 = JSON.parse(readFileSync(resolve(dataDir, 'hsk-2.json'), 'utf8')) as Word[];
    const xiexie = hsk1.find((w) => w.hanzi === '谢谢')!;
    const ex1 = findExampleForWord(xiexie, g1);
    expect(ex1).not.toBeNull();
    expect(ex1!.hanzi).toContain('谢谢');

    const ruguo = hsk2.find((w) => w.hanzi === '如果')!;
    const ex2 = findExampleForWord(ruguo, g2);
    expect(ex2).not.toBeNull();
    expect(ex2!.hanzi).toContain('如果');
  });

  it('bumps service worker cache name to hsk1-practice-v2-phase2', () => {
    const sw = readFileSync(resolve(root, 'public/sw.js'), 'utf8');
    expect(sw).toMatch(/const CACHE = 'hsk1-practice-v2-phase[2345]';/);
  });
});
