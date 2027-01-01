import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { timingLabel, timerSeconds, type SpeakingPack } from '../src/speaking';

const pack = JSON.parse(readFileSync(new URL('../public/data/hsk3-speaking.json', import.meta.url), 'utf8')) as SpeakingPack;

describe('HSK 3 speaking pack', () => {
  it('has 3 mock sets of 15 prompts (45 total) in official proportions', () => {
    expect(pack.sets).toHaveLength(3);
    let total = 0;
    for (const set of pack.sets) {
      expect(set.items).toHaveLength(15);
      total += set.items.length;
      expect(set.items.filter((i) => i.section === 1)).toHaveLength(8);
      expect(set.items.filter((i) => i.section === 2)).toHaveLength(5);
      expect(set.items.filter((i) => i.section === 3)).toHaveLength(2);
    }
    expect(total).toBe(45);
  });

  it('every prompt and model answer has Simplified, Traditional, pinyin, English', () => {
    for (const set of pack.sets) {
      for (const item of set.items) {
        for (const text of [item.prompt, item.model_answer]) {
          expect(text.simplified.length).toBeGreaterThan(0);
          expect(text.traditional.length).toBeGreaterThan(0);
          expect(text.pinyin.length).toBeGreaterThan(0);
          expect(text.english.length).toBeGreaterThan(0);
        }
        if (item.section === 2) expect(item.prompt.picture_scene_en?.length).toBeGreaterThan(0);
      }
    }
  });

  it('format facts and timing labels match the verified exam format', () => {
    expect(pack.format.total_questions).toBe(15);
    expect(pack.format.pass_mark).toBe(60);
    expect(pack.format.max_score).toBe(100);
    const [r, p, q] = [pack.sets[0].items[0], pack.sets[0].items[8], pack.sets[0].items[13]];
    expect(timingLabel(r)).toBe('10 seconds to repeat');
    expect(timingLabel(p)).toBe('15 seconds · one sentence');
    expect(timingLabel(q)).toBe('3 minutes to prepare · 90 seconds to answer');
    expect(timerSeconds(q)).toBe(270);
  });
});
