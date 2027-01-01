import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');
const main = read('src/main.ts');
const source = read('../How-to-add-Lets-Learn-Chinese-app-on-your-Home-Screen.html');

const TITLE = 'How to Add Let’s Learn Chinese App to Your Home Screen';
const INTRO = 'Access the free HSK 1–6 Mandarin practice web app directly on your phone with no sign-up required. Follow this visually guided guide to install it like a native app.';
const TIP = 'Tip: Listen to the welcome message by tapping the red speaker button next to the Chinese title once loaded.';
const APP = 'https://johndimalanta-cmd.github.io/hsk1-practice-v2/';

describe('Home Screen guide: source doc text', () => {
  it('the Drive HTML contains John\'s title, intro, link and tip', () => {
    expect(source).toContain(TITLE);
    expect(source).toContain(INTRO);
    expect(source).toContain(TIP);
    expect(source).toContain('href="' + APP + '"');
  });
});

describe('Home Screen guide: in-app route #/install', () => {
  it('router handles the install route', () => {
    expect(main).toMatch(/case 'install': renderInstallGuide\(\); break;/);
  });
  it('renders John\'s exact title and text', () => {
    const fn = main.slice(main.indexOf('function renderInstallGuide'), main.indexOf('function youtubeQrCard'));
    expect(fn).toContain(TITLE);
    expect(fn).toContain(INTRO);
    expect(fn).toContain(TIP);
    expect(fn).toContain('App Link: ');
    expect(fn).toContain('${APP_URL}');
    expect(main).toContain("const APP_URL = '" + APP + "';");
  });
  it('shows the extracted 8-step infographic, tappable full size', () => {
    const fn = main.slice(main.indexOf('function renderInstallGuide'), main.indexOf('function youtubeQrCard'));
    expect(main).toContain("const INSTALL_GUIDE_IMAGE = './images/add-to-home-screen.jpg';");
    expect(fn).toMatch(/href="\$\{INSTALL_GUIDE_IMAGE\}" target="_blank"/);
    expect(fn).toContain('id="install-img"');
  });
  it('has a Back button, Copy App Link and Open Standalone Guide', () => {
    const fn = main.slice(main.indexOf('function renderInstallGuide'), main.indexOf('function youtubeQrCard'));
    expect(fn).toContain("topbar('Add to Home Screen', '', '#/home')");
    expect(fn).toContain('id="copy-app-link"');
    expect(fn).toContain('href="./install.html"');
    expect(fn).toContain('Open Standalone Guide');
  });
  it('has entry points on Home and Progress', () => {
    const home = main.slice(main.indexOf('function renderHome'), main.indexOf('// ---------- Add to Home Screen guide'));
    expect(home).toContain('${homeScreenGuideCard()}');
    expect(main).toMatch(/class="install-card card" id="home-install-card" href="#\/install"/);
    expect(main).toContain('Add App to Home Screen');
    const prog = main.slice(main.indexOf('function renderProgress'), main.indexOf('// ---------- Lessons'));
    expect(prog).toContain('id="progress-install-link"');
    expect(prog).toContain('href="#/install"');
  });
});

describe('Home Screen guide: files', () => {
  it('extracted image is the original JPEG bytes from the doc', () => {
    const img = fs.readFileSync(path.join(root, 'public/images/add-to-home-screen.jpg'));
    expect(img[0]).toBe(0xff); expect(img[1]).toBe(0xd8);
    const m = source.match(/data:image\/jpeg;base64,([A-Za-z0-9+/=]+)/);
    expect(m).toBeTruthy();
    expect(Buffer.compare(img, Buffer.from(m![1], 'base64'))).toBe(0);
    expect(img.readUInt16BE(0) && img.length).toBeGreaterThan(300000);
  });
  it('public/install.html is the standalone doc, minus Google Docs scripts, plus deliberate additions', () => {
    const stripped = source.replace(/<script\b[^>]*>[\s\S]*?<\/script>\s*/g, '').replace('</html\n</body>\n</html>', '</html>\n');
    const body = (h: string) => h.slice(h.indexOf('<body'), h.indexOf('</body>'));
    // Deliberate additions on top of the Drive copy: learner quote, platform
    // links/headings, the Android section, and the GoatCounter script.
    // Everything else must match the Drive copy.
    const noQuote = (h: string) => h
      .replace(/<figure class="learner-quote" id="learner-quote">[\s\S]*?<\/figure>/, '')
      .replace(/<p class="platform-links">[\s\S]*?<\/p>/, '')
      .replace(/<h2 class="platform-title" id="iphone">iPhone \/ iPad<\/h2>/, '')
      .replace(/<section class="android-guide" id="android">[\s\S]*?<\/section>\n/, '')
      .replace(/<script>window\.goatcounter=[\s\S]*?<\/script>\n<script data-goatcounter=[\s\S]*?<\/script>\n/, '');
    expect(body(noQuote(read('public/install.html')))).toBe(body(stripped));
    // Only the two GoatCounter scripts; no leftover Google Docs scripts.
    expect(read('public/install.html').match(/<script/g)).toHaveLength(2);
    expect(read('public/install.html')).toContain('gc.zgo.at/count.js');
    // visible doc markup + styles identical to the Drive copy
    const doc = (h: string) => h.slice(h.indexOf('<div class="c7 doc-content">'), h.indexOf('</div></div>', h.indexOf('<div class="c7 doc-content">')));
    expect(doc(noQuote(read('public/install.html')))).toBe(doc(source));
    const html = read('public/install.html');
    expect(html).toContain(TITLE);
    expect(html).toContain('data:image/jpeg;base64,');
  });
  it('service worker precaches the guide page and images, cache bumped for the Android infographic', () => {
    const sw = read('public/sw.js');
    expect(sw).toContain("'./install.html'");
    expect(sw).toContain("'./images/add-to-home-screen.jpg'");
    expect(sw).toContain("'./images/add-to-home-screen-android.svg'");
    expect(sw).toContain("const CACHE = 'hsk1-practice-v2-phase7';");
  });
  it('shows the Android infographic in-app, tappable full size', () => {
    const fn = main.slice(main.indexOf('function renderInstallGuide'), main.indexOf('function youtubeQrCard'));
    expect(main).toContain("const INSTALL_GUIDE_ANDROID_IMAGE = './images/add-to-home-screen-android.svg';");
    expect(fn).toMatch(/href="\$\{INSTALL_GUIDE_ANDROID_IMAGE\}" target="_blank"/);
    expect(fn).toContain('id="android-install-img"');
    expect(fn.indexOf('id="install-android"')).toBeLessThan(fn.indexOf('id="android-install-img"'));
  });
  it('standalone guide embeds the Android infographic in the Android section', () => {
    const html = read('public/install.html');
    const section = html.slice(html.indexOf('<section class="android-guide" id="android">'), html.indexOf('</section>', html.indexOf('id="android"')));
    expect(section).toContain('src="./images/add-to-home-screen-android.svg"');
    expect(section).toContain('href="./images/add-to-home-screen-android.svg" target="_blank"');
    expect(section).toContain('id="android-install-img"');
  });
  it('Android infographic SVG carries the approved title and steps, no scripts or external refs', () => {
    const svg = read('public/images/add-to-home-screen-android.svg');
    expect(svg).toContain('viewBox="0 0 1824 2336"');
    expect(svg).toContain("How to Add Let's Learn Chinese Web App");
    expect(svg).toContain('to Your Android Home Screen');
    for (const step of ['Step 1:', 'Step 2:', 'Step 3:', 'Step 4:', 'Step 5:', 'Samsung:']) {
      expect(svg).toContain(step);
    }
    expect(svg).toContain('johndimalanta-cmd.github.io/hsk1-practice-v2/');
    expect(svg).not.toContain('<script');
    expect(svg).not.toMatch(/href="https?:/);
  });
  it('image is styled responsive', () => {
    const css = read('src/style.css');
    expect(css).toMatch(/\.install-img \{[^}]*width: 100%; height: auto;/);
  });
});
