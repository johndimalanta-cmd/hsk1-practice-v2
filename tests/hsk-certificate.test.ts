import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const main = readFileSync(resolve(__dirname, '../src/main.ts'), 'utf8');

describe('How to Get Your HSK Certificate card + sample Score Report', () => {
  it('is a collapsed details card on Home right under What is HSK 3.0? and on the Mock Test intro', () => {
    expect(main).toContain('<details class="hsk-info hsk-cert" id="hsk-cert">');
    expect(main).toContain('How to Get Your HSK Certificate');
    expect(main.match(/\$\{hskCertCard\(\)\}/g)?.length).toBe(2);
  });
  it('links only to the official chinesetest.cn portal', () => {
    expect(main).toContain("const CHINESETEST_URL = 'https://www.chinesetest.cn/';");
    expect(main).not.toMatch(/linkedin/i);
    expect(main).not.toMatch(/affiliate|amzn/i);
  });
  it('lists the pass marks', () => {
    expect(main).toContain('HSK 1 requires <strong>120 / 200</strong>; HSK 2–4 require <strong>180 / 300</strong>.');
  });
  it('includes the SAMPLE facsimile with bilingual CTI header, watermark, seal and QR label', () => {
    for (const t of ['中文水平考试', 'Chinese Proficiency Test', 'HSK (Level 1) Examination Score Report', 'Chinese Testing International (CTI)', 'Sample Learner', 'H12026000000', 'Preview sample HSK Score Report', 'Verification QR', '样张']) {
      expect(main).toContain(t);
    }
  });
  it('shows the pass callout only when the mock test is passed', () => {
    expect(main).toContain("\${b.passed ? hskCertPassCallout() : ''}");
    expect(main).toContain('Ready for the official HSK certificate?');
  });
});
