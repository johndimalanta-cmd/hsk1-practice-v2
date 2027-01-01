import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const main = readFileSync(resolve(__dirname, '../src/main.ts'), 'utf8');

describe('What is HSK 3.0? info block', () => {
  it('is a details block on Home, collapsed by default', () => {
    expect(main).toContain('<details class="hsk-info" id="hsk-info">');
    expect(main).not.toMatch(/<details class="hsk-info"[^>]*\sopen/);
    expect(main).toContain('What is HSK 3.0?');
  });
  it('explains what HSK is', () => {
    expect(main).toContain("HSK (汉语水平考试) is China's official standardized exam for Mandarin learners.");
  });
  it('explains why HSK 3.0 and the expansion beyond the 150-word list', () => {
    expect(main).toContain('expands Level 1 well beyond the older 150-word list');
    expect(main).toContain('Level 1 here follows the GF0025-2021 Level 1 list, plus a few everyday extras');
  });
});
