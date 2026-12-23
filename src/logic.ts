// Pure quiz, scoring, and progress logic (no DOM), shared by the app and the tests.
import wordsJson from './words.json';

export interface Word {
  id: number;
  hanzi: string;
  pinyin: string;
  english: string;
  pos: string;
  lesson: number;
  lessonZh: string;
  lessonEn: string;
  traditional: string; // Traditional characters (verified HSK 3.0 vocabulary data)
}

export const WORDS: Word[] = wordsJson as Word[];
export const TOTAL_WORDS = WORDS.length;
export const DAILY_GOAL = 20;
export const STORAGE_KEY = 'hsk1-practice-v1';

export type Rng = () => number;

export function shuffle<T>(arr: readonly T[], rng: Rng = Math.random): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Short meaning used on answer buttons: first sense, without leading "to". */
export function shortMeaning(english: string): string {
  let s = english.split(/;|\(|（|\//)[0].trim();
  if (!s) s = english.replace(/[()（）]/g, '').trim();
  return s.replace(/\s*(\.{3}|…)$/, '').trim() || english.trim();
}

function normMeaning(english: string): string {
  return shortMeaning(english).toLowerCase().replace(/^to\s+/, '').trim();
}

export type QuizKind = 'listening' | 'reading';

export interface Question {
  kind: QuizKind;
  word: Word;
  options: Word[];
  answer: number; // index into options
}

/** Builds a multiple-choice question with n options (default 4). Distractors never share the answer's meaning or hanzi. */
export function makeQuestion(word: Word, kind: QuizKind, pool: readonly Word[] = WORDS, n = 4, rng: Rng = Math.random): Question {
  const answerMeaning = normMeaning(word.english);
  const candidates = pool.filter((w) => w.id !== word.id && w.hanzi !== word.hanzi && normMeaning(w.english) !== answerMeaning);
  // Prefer distractors from the same lesson so questions feel related, then fill from the rest.
  const same = shuffle(candidates.filter((w) => w.lesson === word.lesson), rng);
  const other = shuffle(candidates.filter((w) => w.lesson !== word.lesson), rng);
  const picked: Word[] = [];
  const used = new Set<string>([answerMeaning]);
  for (const c of [...same, ...other]) {
    if (picked.length >= n - 1) break;
    const m = normMeaning(c.english);
    if (used.has(m) || picked.some((p) => p.hanzi === c.hanzi)) continue;
    used.add(m);
    picked.push(c);
  }
  const options = shuffle([word, ...picked], rng);
  return { kind, word, options, answer: options.findIndex((o) => o.id === word.id) };
}

/** Picks count words for a quiz, putting review-queue words first, then unmastered words, then the rest. */
export function pickQuizWords(count: number, state: Pick<ProgressState, 'mastered' | 'mistakes'>, pool: readonly Word[] = WORDS, rng: Rng = Math.random): Word[] {
  const mistakes = new Set(state.mistakes);
  const mastered = new Set(state.mastered);
  const a = shuffle(pool.filter((w) => mistakes.has(w.id)), rng);
  const b = shuffle(pool.filter((w) => !mistakes.has(w.id) && !mastered.has(w.id)), rng);
  const c = shuffle(pool.filter((w) => !mistakes.has(w.id) && mastered.has(w.id)), rng);
  return [...a, ...b, ...c].slice(0, Math.min(count, pool.length));
}

export function makeQuiz(kind: QuizKind, count: number, state: Pick<ProgressState, 'mastered' | 'mistakes'>, rng: Rng = Math.random): Question[] {
  return pickQuizWords(count, state, WORDS, rng).map((w) => makeQuestion(w, kind, WORDS, 4, rng));
}

/** Mock test: 20 listening + 20 reading, like the HSK 1 exam sections. */
export function makeMockTest(perSection = 20, rng: Rng = Math.random): Question[] {
  const chosen = shuffle(WORDS, rng).slice(0, perSection * 2);
  const listening = chosen.slice(0, perSection).map((w) => makeQuestion(w, 'listening', WORDS, 3, rng));
  const reading = chosen.slice(perSection).map((w, i) => makeQuestion(w, 'reading', WORDS, i % 2 === 0 ? 3 : 4, rng));
  return [...listening, ...reading];
}

export interface ScoreBreakdown {
  correct: number;
  total: number;
  listeningCorrect: number;
  listeningTotal: number;
  readingCorrect: number;
  readingTotal: number;
  scaled: number; // out of 200
  listeningScaled: number; // out of 100
  readingScaled: number; // out of 100
  passed: boolean; // HSK 1 pass mark is 120/200
  wrongWordIds: number[];
}

export function scoreTest(questions: readonly Question[], answers: readonly (number | null)[]): ScoreBreakdown {
  const b: ScoreBreakdown = { correct: 0, total: questions.length, listeningCorrect: 0, listeningTotal: 0, readingCorrect: 0, readingTotal: 0, scaled: 0, listeningScaled: 0, readingScaled: 0, passed: false, wrongWordIds: [] };
  questions.forEach((q, i) => {
    const ok = answers[i] === q.answer;
    if (q.kind === 'listening') { b.listeningTotal++; if (ok) b.listeningCorrect++; }
    else { b.readingTotal++; if (ok) b.readingCorrect++; }
    if (ok) b.correct++; else b.wrongWordIds.push(q.word.id);
  });
  b.listeningScaled = b.listeningTotal ? Math.round((b.listeningCorrect / b.listeningTotal) * 100) : 0;
  b.readingScaled = b.readingTotal ? Math.round((b.readingCorrect / b.readingTotal) * 100) : 0;
  b.scaled = b.listeningScaled + b.readingScaled;
  b.passed = b.scaled >= 120;
  return b;
}

// ---------- Persistence ----------

export interface ScoreRecord {
  type: 'listening' | 'reading' | 'mock';
  correct: number;
  total: number;
  scaled?: number;
  at: string; // ISO time
}

export interface ProgressState {
  version: 1;
  mastered: number[];
  mistakes: number[];
  streak: number;
  lastStudyDay: string | null; // YYYY-MM-DD local
  todayDay: string | null;
  todayWords: number[]; // distinct words practiced today
  answered: number;
  correct: number;
  scores: ScoreRecord[];
  bestMock: number | null;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function emptyState(): ProgressState {
  return { version: 1, mastered: [], mistakes: [], streak: 0, lastStudyDay: null, todayDay: null, todayWords: [], answered: 0, correct: 0, scores: [], bestMock: null };
}

export function dayKey(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function daysBetween(a: string, b: string): number {
  const [ay, am, ad] = a.split('-').map(Number);
  const [by, bm, bd] = b.split('-').map(Number);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86400000);
}

const validIds = new Set(WORDS.map((w) => w.id));
const cleanIds = (v: unknown): number[] => Array.isArray(v) ? [...new Set(v.filter((x): x is number => typeof x === 'number' && validIds.has(x)))] : [];

/** Cleans a parsed progress object (from storage or a backup file) into a valid state. */
export function sanitizeState(input: unknown): ProgressState {
    const p = (input && typeof input === 'object' ? input : {}) as Partial<ProgressState>;
    const s = emptyState();
    s.mastered = cleanIds(p.mastered);
    s.mistakes = cleanIds(p.mistakes).filter((id) => !s.mastered.includes(id));
    s.streak = typeof p.streak === 'number' && p.streak >= 0 ? Math.floor(p.streak) : 0;
    s.lastStudyDay = typeof p.lastStudyDay === 'string' ? p.lastStudyDay : null;
    s.todayDay = typeof p.todayDay === 'string' ? p.todayDay : null;
    s.todayWords = cleanIds(p.todayWords);
    s.answered = typeof p.answered === 'number' && p.answered >= 0 ? p.answered : 0;
    s.correct = typeof p.correct === 'number' && p.correct >= 0 ? p.correct : 0;
    s.scores = Array.isArray(p.scores) ? p.scores.filter((r) => r && typeof r.correct === 'number' && typeof r.total === 'number').slice(0, 50) : [];
    s.bestMock = typeof p.bestMock === 'number' ? p.bestMock : null;
    return s;
}

export function loadState(storage: StorageLike | null): ProgressState {
  if (!storage) return emptyState();
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return emptyState();
    return sanitizeState(JSON.parse(raw));
  } catch {
    return emptyState();
  }
}

export function saveState(storage: StorageLike | null, state: ProgressState): void {
  if (!storage) return;
  try { storage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch { /* storage full or blocked: keep going in memory */ }
}

export function resetState(storage: StorageLike | null): ProgressState {
  try { storage?.removeItem(STORAGE_KEY); } catch { /* ignore */ }
  return emptyState();
}

/** Streak shown today: 0 if the last study day was before yesterday. */
export function currentStreak(state: ProgressState, today: string = dayKey()): number {
  if (!state.lastStudyDay) return 0;
  const gap = daysBetween(state.lastStudyDay, today);
  return gap <= 1 && gap >= 0 ? state.streak : 0;
}

export function todayCount(state: ProgressState, today: string = dayKey()): number {
  return state.todayDay === today ? state.todayWords.length : 0;
}

function touchDay(state: ProgressState, today: string): void {
  if (state.todayDay !== today) { state.todayDay = today; state.todayWords = []; }
  if (state.lastStudyDay !== today) {
    const gap = state.lastStudyDay ? daysBetween(state.lastStudyDay, today) : Infinity;
    state.streak = gap === 1 ? state.streak + 1 : 1;
    state.lastStudyDay = today;
  }
}

function addMistake(state: ProgressState, id: number): void {
  state.mistakes = [id, ...state.mistakes.filter((m) => m !== id)];
}

/** Records one practiced word. known=true marks it mastered and removes it from the mistakes queue. */
export function recordWord(state: ProgressState, id: number, known: boolean, today: string = dayKey()): ProgressState {
  touchDay(state, today);
  if (!state.todayWords.includes(id)) state.todayWords.push(id);
  state.answered++;
  if (known) {
    state.correct++;
    if (!state.mastered.includes(id)) state.mastered.push(id);
    state.mistakes = state.mistakes.filter((m) => m !== id);
  } else {
    state.mastered = state.mastered.filter((m) => m !== id);
    addMistake(state, id);
  }
  return state;
}

export function recordScore(state: ProgressState, rec: ScoreRecord, today: string = dayKey()): ProgressState {
  touchDay(state, today);
  state.scores = [rec, ...state.scores].slice(0, 50);
  if (rec.type === 'mock' && typeof rec.scaled === 'number') state.bestMock = Math.max(state.bestMock ?? 0, rec.scaled);
  return state;
}

export function accuracy(state: ProgressState): number | null {
  return state.answered ? Math.round((state.correct / state.answered) * 100) : null;
}

/** Readiness blends mastery (70%) and accuracy (30%). */
export function readiness(state: ProgressState): number {
  const mastery = state.mastered.length / TOTAL_WORDS;
  const acc = state.answered ? state.correct / state.answered : 0;
  return Math.round((mastery * 0.7 + acc * 0.3) * 100);
}

export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
