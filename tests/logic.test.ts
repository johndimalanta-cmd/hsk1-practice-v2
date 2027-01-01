import { describe, it, expect } from 'vitest';
import {
  WORDS, TOTAL_WORDS, STORAGE_KEY, makeQuestion, makeQuiz, makeMockTest, scoreTest, shortMeaning,
  emptyState, loadState, saveState, resetState, recordWord, recordScore, currentStreak, todayCount,
  accuracy, readiness, pickQuizWords, formatClock, type StorageLike,
} from '../src/logic';
import { VIDEOS, SERIES_PLAYLIST_ID } from '../src/videos';
import { RATES } from '../src/speech';

// Deterministic RNG (mulberry32)
function seeded(seed: number) {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

class MemStorage implements StorageLike {
  m = new Map<string, string>();
  getItem(k: string) { return this.m.has(k) ? this.m.get(k)! : null; }
  setItem(k: string, v: string) { this.m.set(k, v); }
  removeItem(k: string) { this.m.delete(k); }
}

describe('wordlist integrity', () => {
  it('has the 300 HSK 1 words (2025 exam syllabus)', () => {
    expect(WORDS.length).toBe(300);
    expect(TOTAL_WORDS).toBe(300);
  });
  it('every word has hanzi, pinyin, English and a lesson 1-20', () => {
    for (const w of WORDS) {
      expect(w.hanzi.trim()).not.toBe('');
      expect(/[\u4e00-\u9fff]/.test(w.hanzi)).toBe(true);
      expect(w.pinyin.trim()).not.toBe('');
      expect(w.english.trim()).not.toBe('');
      expect(w.lesson).toBeGreaterThanOrEqual(1);
      expect(w.lesson).toBeLessThanOrEqual(20);
    }
  });
  it('has unique ids and unique hanzi', () => {
    expect(new Set(WORDS.map((w) => w.id)).size).toBe(WORDS.length);
    expect(new Set(WORDS.map((w) => w.hanzi)).size).toBe(WORDS.length);
  });
  it('includes core HSK 1 words', () => {
    const hz = new Set(WORDS.map((w) => w.hanzi));
    for (const h of ['你好', '谢谢', '我', '是', '学生']) expect(hz.has(h)).toBe(true);
  });
});

describe('quiz generation', () => {
  it('builds 4-option questions with the answer included exactly once', () => {
    const rng = seeded(1);
    for (const w of WORDS) {
      const q = makeQuestion(w, 'reading', WORDS, 4, rng);
      expect(q.options.length).toBe(4);
      expect(q.options.filter((o) => o.id === w.id).length).toBe(1);
      expect(q.options[q.answer].id).toBe(w.id);
      expect(new Set(q.options.map((o) => o.id)).size).toBe(4);
    }
  });
  it('never offers a distractor with the same meaning as the answer', () => {
    const rng = seeded(7);
    const norm = (s: string) => shortMeaning(s).toLowerCase().replace(/^to\s+/, '');
    for (const w of WORDS) {
      const q = makeQuestion(w, 'listening', WORDS, 4, rng);
      const meanings = q.options.map((o) => norm(o.english));
      expect(new Set(meanings).size).toBe(4);
    }
  });
  it('practice quizzes prefer review-queue words', () => {
    const s = emptyState();
    s.mistakes = [42, 7];
    const picked = pickQuizWords(10, s, WORDS, seeded(3)).map((w) => w.id);
    expect(picked.slice(0, 2).sort((a, b) => a - b)).toEqual([7, 42]);
    expect(makeQuiz('listening', 10, s, seeded(3)).length).toBe(10);
    expect(makeQuiz('reading', 15, s, seeded(3)).length).toBe(15);
  });
  it('mock test has 20 listening then 20 reading with distinct words', () => {
    const qs = makeMockTest(20, seeded(5));
    expect(qs.length).toBe(40);
    expect(qs.slice(0, 20).every((q) => q.kind === 'listening')).toBe(true);
    expect(qs.slice(20).every((q) => q.kind === 'reading')).toBe(true);
    expect(new Set(qs.map((q) => q.word.id)).size).toBe(40);
    for (const q of qs) expect(q.options[q.answer].id).toBe(q.word.id);
  });
});

describe('scoring', () => {
  const qs = makeMockTest(20, seeded(9));
  it('perfect test scores 200/200 and passes', () => {
    const r = scoreTest(qs, qs.map((q) => q.answer));
    expect(r.correct).toBe(40);
    expect(r.scaled).toBe(200);
    expect(r.listeningScaled).toBe(100);
    expect(r.readingScaled).toBe(100);
    expect(r.passed).toBe(true);
    expect(r.wrongWordIds).toEqual([]);
  });
  it('all wrong or unanswered scores 0 and lists every word as a mistake', () => {
    const r = scoreTest(qs, qs.map(() => null));
    expect(r.scaled).toBe(0);
    expect(r.passed).toBe(false);
    expect(r.wrongWordIds.length).toBe(40);
  });
  it('scales each section to 100 and applies the 120 pass mark', () => {
    const answers = qs.map((q, i) => (i < 12 || (i >= 20 && i < 32) ? q.answer : (q.answer + 1) % q.options.length));
    const r = scoreTest(qs, answers);
    expect(r.listeningCorrect).toBe(12);
    expect(r.readingCorrect).toBe(12);
    expect(r.listeningScaled).toBe(60);
    expect(r.scaled).toBe(120);
    expect(r.passed).toBe(true);
    expect(r.wrongWordIds.length).toBe(16);
  });
});

describe('persistence and progress', () => {
  it('saves and loads state', () => {
    const st = new MemStorage();
    const s = emptyState();
    recordWord(s, 1, true, '2026-12-23');
    recordWord(s, 2, false, '2026-12-23');
    saveState(st, s);
    const loaded = loadState(st);
    expect(loaded.mastered).toEqual([1]);
    expect(loaded.mistakes).toEqual([2]);
    expect(todayCount(loaded, '2026-12-23')).toBe(2);
  });
  it('returns empty state for missing or corrupt storage', () => {
    const st = new MemStorage();
    expect(loadState(st)).toEqual(emptyState());
    st.setItem(STORAGE_KEY, '{not json');
    expect(loadState(st)).toEqual(emptyState());
    expect(loadState(null)).toEqual(emptyState());
  });
  it('drops unknown word ids when loading', () => {
    const st = new MemStorage();
    st.setItem(STORAGE_KEY, JSON.stringify({ mastered: [1, 9999, 'x'], mistakes: [2, -4] }));
    const s = loadState(st);
    expect(s.mastered).toEqual([1]);
    expect(s.mistakes).toEqual([2]);
  });
  it('knowing a word masters it and removes it from mistakes; missing it does the reverse', () => {
    const s = emptyState();
    recordWord(s, 5, false, '2026-12-23');
    expect(s.mistakes).toEqual([5]);
    recordWord(s, 5, true, '2026-12-23');
    expect(s.mastered).toEqual([5]);
    expect(s.mistakes).toEqual([]);
    recordWord(s, 5, false, '2026-12-23');
    expect(s.mastered).toEqual([]);
    expect(s.mistakes).toEqual([5]);
    expect(accuracy(s)).toBe(33);
  });
  it('counts the streak across consecutive days and resets after a gap', () => {
    const s = emptyState();
    recordWord(s, 1, true, '2026-12-20');
    expect(s.streak).toBe(1);
    recordWord(s, 2, true, '2026-12-21');
    recordWord(s, 3, true, '2026-12-21');
    expect(s.streak).toBe(2);
    recordWord(s, 4, true, '2026-12-22');
    expect(s.streak).toBe(3);
    expect(currentStreak(s, '2026-12-23')).toBe(3); // yesterday still counts
    expect(currentStreak(s, '2026-12-24')).toBe(0); // missed a day
    recordWord(s, 5, true, '2026-12-25');
    expect(s.streak).toBe(1);
  });
  it('handles month boundaries in the streak', () => {
    const s = emptyState();
    recordWord(s, 1, true, '2026-12-31');
    recordWord(s, 2, true, '2027-01-01');
    expect(s.streak).toBe(2);
  });
  it('resets the daily goal count on a new day', () => {
    const s = emptyState();
    recordWord(s, 1, true, '2026-12-22');
    expect(todayCount(s, '2026-12-22')).toBe(1);
    expect(todayCount(s, '2026-12-23')).toBe(0);
  });
  it('records scores and best mock score', () => {
    const s = emptyState();
    recordScore(s, { type: 'mock', correct: 30, total: 40, scaled: 150, at: '2026-12-23T10:00:00Z' }, '2026-12-23');
    recordScore(s, { type: 'mock', correct: 25, total: 40, scaled: 125, at: '2026-12-23T11:00:00Z' }, '2026-12-23');
    recordScore(s, { type: 'listening', correct: 8, total: 10, at: '2026-12-23T12:00:00Z' }, '2026-12-23');
    expect(s.scores.length).toBe(3);
    expect(s.scores[0].type).toBe('listening');
    expect(s.bestMock).toBe(150);
  });
  it('reset clears stored progress', () => {
    const st = new MemStorage();
    const s = emptyState();
    recordWord(s, 1, true, '2026-12-23');
    saveState(st, s);
    const r = resetState(st);
    expect(r).toEqual(emptyState());
    expect(st.getItem(STORAGE_KEY)).toBeNull();
  });
  it('readiness is 0 at start and grows with mastery', () => {
    const s = emptyState();
    expect(readiness(s)).toBe(0);
    WORDS.forEach((w) => recordWord(s, w.id, true, '2026-12-23'));
    expect(readiness(s)).toBe(100);
  });
});

describe('speech and videos', () => {
  it('uses 1.0x normal and 0.8x slow rates', () => {
    expect(RATES.normal).toBe(1.0);
    expect(RATES.slow).toBe(0.8);
  });
  it('formats the mock timer clock', () => {
    expect(formatClock(2400)).toBe('40:00');
    expect(formatClock(1120)).toBe('18:40');
    expect(formatClock(-3)).toBe('0:00');
  });
  it('links only well-formed YouTube ids from the verified channel list', () => {
    expect(VIDEOS.length).toBeGreaterThanOrEqual(4);
    for (const v of VIDEOS) expect(/^[A-Za-z0-9_-]{11}$/.test(v.id)).toBe(true);
    expect(new Set(VIDEOS.map((v) => v.id)).size).toBe(VIDEOS.length);
    expect(SERIES_PLAYLIST_ID).toBe('PLLWplOd0Iggw');
  });
});
