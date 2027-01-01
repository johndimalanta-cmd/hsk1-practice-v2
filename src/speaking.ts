// HSK 3 Speaking practice prompts (3 mock sets, 45 prompts).
// Format verified Dec 31, 2026 against CTI's HSK (Level 3) Speaking page:
// 15 questions, ~15 minutes including 6 minutes of preparation;
// 8 listen-and-repeat, 5 picture description, 2 answer-the-questions;
// pass mark 60/100, scores valid two years. Model answers are practice
// aids written for this app, not official answer keys.

export interface SpeakingText {
  simplified: string;
  traditional: string;
  pinyin: string;
  english: string;
  picture_scene_en?: string;
  note?: string;
}

export interface SpeakingItem {
  id: string;
  set: number;
  section: 1 | 2 | 3;
  section_zh: string;
  section_en: string;
  answer_seconds: number;
  prep_seconds: number;
  prompt: SpeakingText;
  model_answer: SpeakingText;
}

export interface SpeakingSet {
  set: number;
  items: SpeakingItem[];
}

export interface SpeakingPack {
  title: string;
  format: {
    total_questions: number;
    total_minutes: number;
    prep_minutes_included: number;
    max_score: number;
    pass_mark: number;
    notes: string[];
  };
  sets: SpeakingSet[];
}

export const SPEAKING_FILE = 'data/hsk3-speaking.json';

let cache: SpeakingPack | null = null;

export async function loadSpeakingPack(fetcher: typeof fetch = fetch): Promise<SpeakingPack> {
  if (cache) return cache;
  const res = await fetcher(`./${SPEAKING_FILE}`);
  if (!res.ok) throw new Error(`speaking pack ${res.status}`);
  cache = (await res.json()) as SpeakingPack;
  return cache;
}

export function getCachedSpeakingPack(): SpeakingPack | null {
  return cache;
}

/** Exam timing label for one item, e.g. "10 seconds to repeat". */
export function timingLabel(item: SpeakingItem): string {
  if (item.section === 1) return `${item.answer_seconds} seconds to repeat`;
  if (item.section === 2) return `${item.answer_seconds} seconds · one sentence`;
  const prep = item.prep_seconds >= 60 ? `${item.prep_seconds / 60} minutes to prepare` : `${item.prep_seconds} seconds to prepare`;
  return `${prep} · ${item.answer_seconds} seconds to answer`;
}

/** Total seconds a countdown for this item runs (prep + answer). */
export function timerSeconds(item: SpeakingItem): number {
  return item.prep_seconds + item.answer_seconds;
}
