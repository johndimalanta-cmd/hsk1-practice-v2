import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { SHARE_APP_TITLE, SHARE_APP_MESSAGE, shareApp, shareFeedback } from '../src/share';

const root = path.resolve(__dirname, '..');
const main = fs.readFileSync(path.join(root, 'src/main.ts'), 'utf8');
const css = fs.readFileSync(path.join(root, 'src/style.css'), 'utf8');

const APP = 'https://johndimalanta-cmd.github.io/hsk1-practice-v2/';
const GUIDE = 'https://johndimalanta-cmd.github.io/hsk1-practice-v2/install.html';
const EXPECTED = [
  "Hi! I put together a free Mandarin practice web app with HSK 1 to 6 flashcards, audio, quizzes, and character writing practice. You can try it right in your phone's browser here: " + APP,
  '',
  "If you'd like to save it to your Home Screen like a regular app, here is a quick step-by-step guide: " + GUIDE,
  '',
  "Hope it's helpful!",
  'John',
].join('\n');

describe('Share App: message', () => {
  it('is exactly John\'s approved message', () => {
    expect(SHARE_APP_MESSAGE).toBe(EXPECTED);
  });
  it('contains both the app link and the Home Screen guide link', () => {
    expect(SHARE_APP_MESSAGE).toContain(APP);
    expect(SHARE_APP_MESSAGE).toContain(GUIDE);
    expect(SHARE_APP_MESSAGE.endsWith('Hope it\'s helpful!\nJohn')).toBe(true);
  });
  it('has the share title', () => {
    expect(SHARE_APP_TITLE).toBe('Let’s Learn Chinese — Free HSK 1–6 Practice App');
  });
});

describe('Share App: shareApp()', () => {
  it('uses navigator.share with title + full text and no separate url', async () => {
    const share = vi.fn(async () => {});
    const writeText = vi.fn(async () => {});
    const r = await shareApp({ share, clipboard: { writeText } });
    expect(r).toBe('shared');
    expect(share).toHaveBeenCalledTimes(1);
    expect(share).toHaveBeenCalledWith({ title: SHARE_APP_TITLE, text: SHARE_APP_MESSAGE });
    expect((share.mock.calls[0] as unknown[])[0]).not.toHaveProperty('url');
    expect(writeText).not.toHaveBeenCalled();
  });
  it('returns "cancelled" quietly when the user closes the share sheet (AbortError)', async () => {
    const err = Object.assign(new Error('Share canceled'), { name: 'AbortError' });
    const share = vi.fn(async () => { throw err; });
    const writeText = vi.fn(async () => {});
    const r = await shareApp({ share, clipboard: { writeText } });
    expect(r).toBe('cancelled');
    expect(writeText).not.toHaveBeenCalled();
    expect(shareFeedback(r)).toBeNull();
  });
  it('falls back to clipboard copy when navigator.share is unavailable', async () => {
    const writeText = vi.fn(async () => {});
    const r = await shareApp({ clipboard: { writeText } });
    expect(r).toBe('copied');
    expect(writeText).toHaveBeenCalledWith(SHARE_APP_MESSAGE);
  });
  it('falls back to clipboard copy when navigator.share fails with a non-Abort error', async () => {
    const share = vi.fn(async () => { throw Object.assign(new Error('nope'), { name: 'NotAllowedError' }); });
    const writeText = vi.fn(async () => {});
    expect(await shareApp({ share, clipboard: { writeText } })).toBe('copied');
    expect(writeText).toHaveBeenCalledWith(SHARE_APP_MESSAGE);
  });
  it('falls back to the textarea copy when clipboard.writeText rejects', async () => {
    const writeText = vi.fn(async () => { throw new Error('denied'); });
    // node has no document, so the legacy copy can't run: result is "failed", not a crash
    expect(await shareApp({ clipboard: { writeText } })).toBe('failed');
  });
  it('handles no navigator at all', async () => {
    expect(await shareApp(undefined)).toBe('failed');
  });
  it('feedback strings', () => {
    expect(shareFeedback('shared')).toBe('Shared ✓');
    expect(shareFeedback('copied')).toBe('Share message copied ✓');
  });
});

describe('Share App: entry points', () => {
  it('Home has a Share App card next to the Add App to Home Screen card', () => {
    const home = main.slice(main.indexOf('function renderHome'), main.indexOf('// ---------- Add to Home Screen guide'));
    expect(home).toContain('<div class="home-install-share">');
    expect(home).toContain('${homeScreenGuideCard()}');
    expect(home).toContain('${shareAppCard()}');
    expect(home).toContain('bindShareButtons();');
    expect(main).toContain('id="home-share-btn" data-share-app');
    expect(main).toContain('<strong data-share-label>Share App</strong>');
  });
  it('#/install has "Share App with Friends" in the action bar', () => {
    const fn = main.slice(main.indexOf('function renderInstallGuide'), main.indexOf('function youtubeQrCard'));
    expect(fn).toContain('id="install-share-btn" data-share-app');
    expect(fn).toContain('Share App with Friends');
    expect(fn).toContain('id="copy-app-link"');
    expect(fn).toContain('Open Standalone Guide');
    expect(fn).toContain('bindShareButtons();');
  });
  it('Progress has a Share App button beside the Home Screen guide link', () => {
    const prog = main.slice(main.indexOf('function renderProgress'), main.indexOf('// ---------- Lessons'));
    expect(prog).toContain('id="progress-share-btn" data-share-app');
    expect(prog).toContain('id="progress-install-link"');
    expect(prog).toContain('bindShareButtons();');
  });
  it('responsive: stacked on phones, two columns from 640px', () => {
    expect(css).toMatch(/\.home-install-share \{[^}]*grid-template-columns: 1fr;/);
    expect(css).toMatch(/@media \(min-width: 640px\) \{\s*\.home-install-share \{ grid-template-columns: 1fr 1fr;/);
  });
});
