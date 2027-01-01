// Phase 2 helpers (pure, no DOM): HSK 1-6 metadata, lazy data & guide loaders, and Spaced Repetition (SRS).
import {
  WORDS, LEVEL_ID_RANGES, dayKey, recordWord,
  type Word, type ProgressState, type SrsCard, type StorageLike,
} from './logic';

export type HskLevel = 1 | 2 | 3 | 4 | 5 | 6;

export interface LevelMeta {
  level: HskLevel;
  title: string;
  zh: string;
  subtitle: string;
  cefr: string;
  wordCount: number;
  lessonCount: number;
  idStart: number;
  idEnd: number;
  file: string;
  guidesFile: string | null;
}

export const LEVELS: readonly LevelMeta[] = [
  { level: 1, title: 'HSK 1', zh: '一级', subtitle: 'Foundations & everyday greetings', cefr: 'Pre-A1', wordCount: 300, lessonCount: 20, idStart: 1, idEnd: 300, file: 'data/hsk-1.json', guidesFile: 'data/hsk-1-guides.json' },
  { level: 2, title: 'HSK 2', zh: '二级', subtitle: 'Daily life & basic conversations', cefr: 'A1', wordCount: 200, lessonCount: 10, idStart: 20001, idEnd: 20200, file: 'data/hsk-2.json', guidesFile: 'data/hsk-2-guides.json' },
  { level: 3, title: 'HSK 3', zh: '三级', subtitle: 'Travel, study & work topics', cefr: 'A2', wordCount: 500, lessonCount: 25, idStart: 30001, idEnd: 30500, file: 'data/hsk-3.json', guidesFile: null },
  { level: 4, title: 'HSK 4', zh: '四级', subtitle: 'Fluent discussion on everyday themes', cefr: 'B1', wordCount: 1000, lessonCount: 50, idStart: 40001, idEnd: 41000, file: 'data/hsk-4.json', guidesFile: null },
  { level: 5, title: 'HSK 5', zh: '五级', subtitle: 'Reading news & expressing viewpoints', cefr: 'B2', wordCount: 1600, lessonCount: 80, idStart: 50001, idEnd: 51600, file: 'data/hsk-5.json', guidesFile: null },
  { level: 6, title: 'HSK 6', zh: '六级', subtitle: 'Advanced comprehension & expression', cefr: 'C1', wordCount: 1800, lessonCount: 90, idStart: 60001, idEnd: 61800, file: 'data/hsk-6.json', guidesFile: null },
];

export const ALL_HSK_TOTAL_WORDS = LEVELS.reduce((sum, l) => sum + l.wordCount, 0);

export function getLevelMeta(level: HskLevel): LevelMeta {
  return LEVELS[level - 1];
}

export function levelOfWordId(id: number): HskLevel | null {
  for (const r of LEVEL_ID_RANGES) {
    if (id >= r.start && id <= r.end) return r.level;
  }
  return null;
}

export function levelProgress(state: Pick<ProgressState, 'mastered'>, level: HskLevel): { mastered: number; total: number; pct: number } {
  const meta = getLevelMeta(level);
  const mastered = state.mastered.filter((id) => id >= meta.idStart && id <= meta.idEnd).length;
  return { mastered, total: meta.wordCount, pct: Math.min(100, Math.round((mastered / meta.wordCount) * 100)) };
}

export function levelReadiness(state: ProgressState, level: HskLevel): number {
  const lp = levelProgress(state, level);
  const mastery = lp.mastered / lp.total;
  const acc = state.answered ? state.correct / state.answered : 0;
  return Math.round((Math.min(1, mastery) * 0.7 + acc * 0.3) * 100);
}

// ---------- Active level persistence ----------
export const LEVEL_KEY = 'hsk-practice-level-v2';

export function loadActiveLevel(storage: StorageLike | null): HskLevel {
  if (!storage) return 1;
  try {
    const n = Number(storage.getItem(LEVEL_KEY));
    if (n >= 1 && n <= 6 && Number.isInteger(n)) return n as HskLevel;
  } catch { /* ignore */ }
  return 1;
}

export function saveActiveLevel(storage: StorageLike | null, level: HskLevel): void {
  if (!storage) return;
  try { storage.setItem(LEVEL_KEY, String(level)); } catch { /* ignore */ }
}

// ---------- Lazy loaders (words + lesson guides) ----------
export interface ExampleSentence {
  hanzi: string;
  traditional: string;
  pinyin: string;
  english: string;
  words: string[];
}

export interface LessonGuide {
  lesson: number;
  grammarTitle: string;
  grammarNote: string;
  pattern: string;
  examples: ExampleSentence[];
}

const wordCache = new Map<HskLevel, Word[]>([[1, WORDS]]);
const wordByIdCache = new Map<number, Word>(WORDS.map((w) => [w.id, w]));
const guideCache = new Map<HskLevel, LessonGuide[]>();

export function getCachedLevelWords(level: HskLevel): Word[] | null {
  return wordCache.get(level) ?? null;
}

export function getWordById(id: number): Word | undefined {
  return wordByIdCache.get(id);
}

export async function loadLevelWords(level: HskLevel, fetcher: typeof fetch = fetch): Promise<Word[]> {
  const cached = wordCache.get(level);
  if (cached) return cached;
  const meta = getLevelMeta(level);
  const res = await fetcher(`./${meta.file}`);
  if (!res.ok) throw new Error(`Could not load ${meta.title} (${res.status})`);
  const data = (await res.json()) as Word[];
  wordCache.set(level, data);
  for (const w of data) wordByIdCache.set(w.id, w);
  return data;
}

export function getCachedLevelGuides(level: HskLevel): LessonGuide[] | null {
  return guideCache.get(level) ?? null;
}

export async function loadLevelGuides(level: HskLevel, fetcher: typeof fetch = fetch): Promise<LessonGuide[]> {
  const cached = guideCache.get(level);
  if (cached) return cached;
  const meta = getLevelMeta(level);
  if (!meta.guidesFile) {
    guideCache.set(level, []);
    return [];
  }
  const res = await fetcher(`./${meta.guidesFile}`);
  if (!res.ok) return [];
  const data = (await res.json()) as LessonGuide[];
  guideCache.set(level, data);
  return data;
}

export function findExampleForWord(word: Word, guides: readonly LessonGuide[]): ExampleSentence | null {
  const sameLesson = guides.find((g) => g.lesson === word.lesson);
  if (sameLesson) {
    const exact = sameLesson.examples.find((ex) => ex.words.includes(word.hanzi));
    if (exact) return exact;
    const sub = sameLesson.examples.find((ex) => ex.hanzi.includes(word.hanzi));
    if (sub) return sub;
  }
  for (const g of guides) {
    const exact = g.examples.find((ex) => ex.words.includes(word.hanzi));
    if (exact) return exact;
  }
  return null;
}

// ---------- Spaced Repetition (SRS) ----------
export const SRS_STEPS = [1, 3, 7, 14, 30] as const;
export type SrsRating = 'again' | 'good' | 'easy';

export function addDays(day: string, days: number): string {
  const [y, m, d] = day.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function stepIndexFor(intervalDays: number): number {
  let idx = 0;
  for (let i = 0; i < SRS_STEPS.length; i++) {
    if (intervalDays >= SRS_STEPS[i]) idx = i;
  }
  return idx;
}

export function previewIntervals(prev: SrsCard | undefined): { again: number; good: number; easy: number } {
  if (!prev) {
    return { again: SRS_STEPS[0], good: SRS_STEPS[1], easy: SRS_STEPS[2] }; // 1d, 3d, 7d
  }
  const idx = stepIndexFor(prev.intervalDays);
  return {
    again: SRS_STEPS[0],
    good: SRS_STEPS[Math.min(idx + 1, SRS_STEPS.length - 1)],
    easy: SRS_STEPS[Math.min(idx + 2, SRS_STEPS.length - 1)],
  };
}

export function nextSrsCard(prev: SrsCard | undefined, rating: SrsRating, today: string = dayKey()): SrsCard {
  const intervals = previewIntervals(prev);
  const intervalDays = intervals[rating];
  if (rating === 'again') {
    return {
      intervalDays,
      dueAt: addDays(today, intervalDays),
      reps: 0,
      lapses: (prev?.lapses ?? 0) + 1,
    };
  }
  return {
    intervalDays,
    dueAt: addDays(today, intervalDays),
    reps: (prev?.reps ?? 0) + 1,
    lapses: prev?.lapses ?? 0,
  };
}

export function reviewSrsWord(state: ProgressState, id: number, rating: SrsRating, today: string = dayKey()): ProgressState {
  recordWord(state, id, rating !== 'again', today);
  if (!state.srs) state.srs = {};
  state.srs[id] = nextSrsCard(state.srs[id], rating, today);
  return state;
}

/** Word IDs due for smart review on or before `today` (includes mistakes + due SRS cards). */
export function dueWordIds(state: ProgressState, today: string = dayKey(), level?: HskLevel): number[] {
  const inLevel = (id: number) => (level ? levelOfWordId(id) === level : true);
  const due: { id: number; dueAt: string }[] = [];
  const seen = new Set<number>();

  // Mistakes are always due right away
  for (const id of state.mistakes) {
    if (!inLevel(id) || seen.has(id)) continue;
    seen.add(id);
    due.push({ id, dueAt: '0000-00-00' });
  }

  if (state.srs) {
    for (const [k, card] of Object.entries(state.srs)) {
      const id = Number(k);
      if (!inLevel(id) || seen.has(id)) continue;
      if (card.dueAt <= today) {
        seen.add(id);
        due.push({ id, dueAt: card.dueAt });
      }
    }
  }

  return due.sort((a, b) => a.dueAt.localeCompare(b.dueAt) || a.id - b.id).map((x) => x.id);
}

export function dueCount(state: ProgressState, today: string = dayKey(), level?: HskLevel): number {
  return dueWordIds(state, today, level).length;
}

export interface SrsDeck {
  words: Word[];
  dueCount: number;
  newCount: number;
}

/** Builds a Smart Review deck for a level: due cards first, topped up with up to 10 new words if needed. */
export function buildSrsDeck(state: ProgressState, pool: readonly Word[], today: string = dayKey(), maxCards = 20): SrsDeck {
  const byId = new Map(pool.map((w) => [w.id, w]));
  const dueIds = dueWordIds(state, today);
  const dueWords = dueIds.map((id) => byId.get(id)).filter((w): w is Word => Boolean(w));
  const used = new Set(dueWords.map((w) => w.id));
  const srsMap = state.srs ?? {};
  const masteredSet = new Set(state.mastered);

  const needed = Math.max(0, Math.min(10, maxCards - dueWords.length));
  const newWords: Word[] = [];
  if (needed > 0) {
    for (const w of pool) {
      if (newWords.length >= needed) break;
      if (used.has(w.id) || srsMap[w.id] || masteredSet.has(w.id)) continue;
      newWords.push(w);
    }
  }

  const combined = [...dueWords.slice(0, maxCards), ...newWords].slice(0, maxCards);
  return {
    words: combined,
    dueCount: Math.min(dueWords.length, maxCards),
    newCount: Math.max(0, combined.length - Math.min(dueWords.length, maxCards)),
  };
}
