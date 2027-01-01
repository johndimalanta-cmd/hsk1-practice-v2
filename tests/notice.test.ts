import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
const main = readFileSync(resolve(__dirname, '../src/main.ts'), 'utf8');
describe('home notice', () => {
  it('shows exact approved text with versioned dismissal key', () => {
    expect(main).toContain('notice-2027-01-export-offline');
    expect(main).toContain('Export word lists to Anki, Pleco, or a spreadsheet (Progress tab)');
    expect(main).toContain('works offline after one online visit');
    expect(main).toContain('localStorage.setItem(HOME_NOTICE_KEY');
  });
});
