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
  it('explains printed vs online / Home Edition score reports in step 3', () => {
    expect(main).toContain('In-person exams send a free printed score report to the test center (about 45–60 days)');
    expect(main).toContain('<strong>online / Home Edition</strong> test takers get the <strong>downloadable official PDF score report</strong> (with the verification QR code) in their chinesetest.cn account in about 15 days');
    expect(main).toContain('Extra Score Report service for a fee');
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

describe('HSK Exam FAQ page and links', () => {
  const faq = readFileSync(resolve(__dirname, '../public/faq.html'), 'utf8');
  it('links to the FAQ from the certificate card (Home + Mock Test intro share one card)', () => {
    expect(main).toContain('href="./faq.html">Have questions about fees, speaking tests, or retakes? Read the HSK Exam FAQ &rarr;</a>');
    expect(main.match(/\$\{hskCertCard\(\)\}/g)?.length).toBe(2);
  });
  it('links to the FAQ from the Home footer and the Progress links row', () => {
    expect(main).toContain('<nav class="app-footer"');
    expect(main).toContain('<a href="./faq.html" id="footer-faq-link">HSK Exam FAQ</a>');
    expect(main).toContain('<a href="./faq.html" id="progress-faq-link">HSK Exam FAQ</a>');
  });
  it('public/faq.html exists with a back link at top and bottom and the six questions', () => {
    expect(faq.match(/Back to HSK 1–6 Practice App/g)?.length).toBe(2);
    expect(faq.match(/class="back-link[^"]*"><a href="\.\/">/g)?.length).toBe(2);
    expect(faq.match(/<details/g)?.length).toBe(6);
    for (const q of [
      'Is there a fee to take the HSK exam? How much does it cost?',
      'Is a speaking test (HSKK) required?',
      'Can I take the HSK exam online from home?',
      'What score do I need to pass, and do I get a certificate?',
      'How long is an HSK score valid?',
      'Do I have to take HSK 1 before HSK 2?',
    ]) expect(faq).toContain(q);
    expect(faq).toContain('downloadable official PDF score report');
    expect(faq).toContain('Extra Score Report service for a fee');
    expect(faq).toContain('https://www.chinesetest.cn/');
    expect(faq).toContain('gc.zgo.at/count.js');
  });
  it('faq.html and the app links contain zero LinkedIn or affiliate links', () => {
    for (const src of [faq, main]) {
      expect(src).not.toMatch(/linkedin/i);
      expect(src).not.toMatch(/affiliate|amzn|amazon\.|[?&]tag=/i);
    }
    const hrefs = [...faq.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
    for (const h of hrefs) {
      expect(h === './' || h.startsWith('./icons/') || h === 'https://johndimalanta-cmd.github.io/hsk1-practice-v2/faq.html' || h === 'https://www.chinesetest.cn/').toBe(true);
    }
  });
});
