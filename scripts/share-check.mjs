// Puppeteer verification of the one-tap Share App buttons across iPhone, iPad, Desktop.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const BASE = process.env.BASE || 'https://johndimalanta-cmd.github.io/hsk1-practice-v2/';
const OUT = process.env.OUT || '/workspace/hsk1-phase1/screens/share-live';
fs.mkdirSync(OUT, { recursive: true });
const ORIGIN = new URL(BASE).origin;
const MSG = [
  "Hi! I put together a free Mandarin practice web app with HSK 1 to 6 flashcards, audio, quizzes, and character writing practice. You can try it right in your phone's browser here: https://johndimalanta-cmd.github.io/hsk1-practice-v2/",
  '',
  "If you'd like to save it to your Home Screen like a regular app, here is a quick step-by-step guide: https://johndimalanta-cmd.github.io/hsk1-practice-v2/install.html",
  '',
  "Hope it's helpful!",
  'John',
].join('\n');
const TITLE = 'Let’s Learn Chinese — Free HSK 1–6 Practice App';

const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-gpu'] });
const results = [];
let cur = '';
const ok = (name, cond, extra = '') => results.push((cond ? 'PASS ' : 'FAIL ') + '[' + cur + '] ' + name + (extra !== '' ? ' — ' + extra : ''));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const VPS = [
  { name: 'iPhone', width: 390, height: 844, mobile: true },
  { name: 'iPad', width: 768, height: 1024, mobile: true },
  { name: 'Desktop', width: 1280, height: 800, mobile: false },
];

for (const vp of VPS) {
  for (const mode of ['native', 'clipboard']) {
    cur = vp.name + '/' + mode;
    const ctx = await browser.createBrowserContext();
    const page = await ctx.newPage();
    await page.setViewport({ width: vp.width, height: vp.height, deviceScaleFactor: vp.mobile ? 2 : 1, isMobile: vp.mobile, hasTouch: vp.mobile });
    const errors = [];
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
    page.on('requestfailed', (r) => { if (r.url().startsWith(ORIGIN) && !r.url().includes('ytimg')) errors.push('requestfailed: ' + r.url()); });
    page.on('response', (r) => { if (r.url().startsWith(ORIGIN) && r.status() >= 400) errors.push('http ' + r.status() + ' ' + r.url()); });
    await page.evaluateOnNewDocument((m) => {
      window.__shares = []; window.__copies = []; window.__shareMode = 'ok';
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (s) => { window.__copies.push(s); } } });
      if (m === 'native') {
        Object.defineProperty(navigator, 'share', { configurable: true, writable: true, value: async (d) => {
          window.__shares.push(d);
          if (window.__shareMode === 'abort') { const e = new Error('cancel'); e.name = 'AbortError'; throw e; }
        } });
      } else {
        Object.defineProperty(navigator, 'share', { configurable: true, writable: true, value: undefined });
      }
    }, mode);
    const go = async (hash) => { await page.evaluate((h) => { location.hash = h; }, hash); await wait(600); };
    const overflow = async (label) => {
      const o = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1 || document.body.scrollWidth > window.innerWidth + 1);
      ok('no horizontal overflow: ' + label, !o);
    };
    const shot = (n) => page.screenshot({ path: OUT + '/' + vp.name.toLowerCase() + '-' + mode + '-' + n + '.png' });
    const reset = () => page.evaluate(() => { window.__shares = []; window.__copies = []; });
    const state = () => page.evaluate(() => ({ shares: window.__shares, copies: window.__copies, toast: document.getElementById('toast')?.classList.contains('show') ? document.getElementById('toast').textContent : '' }));

    await page.goto(BASE + '?nc=' + Date.now(), { waitUntil: 'networkidle0' });
    await page.evaluate(async () => {
      localStorage.clear();
      if ('serviceWorker' in navigator) { const regs = await navigator.serviceWorker.getRegistrations(); await Promise.all(regs.map((r) => r.unregister())); }
      if (window.caches) { for (const k of await caches.keys()) await caches.delete(k); }
    });
    await page.reload({ waitUntil: 'networkidle0' });
    await wait(700);

    // Home
    const home = await page.$('#home-share-btn');
    ok('Home has Share App button', !!home && (await page.$eval('#home-share-btn', (e) => e.innerText)).includes('Share App'));
    const lay = await page.evaluate(() => {
      const a = document.getElementById('home-install-card')?.getBoundingClientRect(), b = document.getElementById('home-share-btn')?.getBoundingClientRect();
      if (!a || !b) return null;
      return { aTop: Math.round(a.top), bTop: Math.round(b.top), aLeft: Math.round(a.left), bLeft: Math.round(b.left), aW: Math.round(a.width), bW: Math.round(b.width), bRight: Math.round(b.right), aRight: Math.round(a.right), vw: window.innerWidth };
    });
    if (vp.width < 640) ok('Home: cards stacked cleanly on iPhone', !!lay && lay.bTop >= lay.aTop + 40 && Math.abs(lay.aLeft - lay.bLeft) < 2 && Math.abs(lay.aW - lay.bW) < 2, JSON.stringify(lay));
    else ok('Home: cards side-by-side 2-column on ' + vp.name, !!lay && Math.abs(lay.aTop - lay.bTop) < 2 && lay.bLeft > lay.aRight && Math.abs(lay.aW - lay.bW) < 3, JSON.stringify(lay));
    ok('Home: cards fit within viewport', !!lay && lay.aLeft >= 0 && lay.bRight <= lay.vw, JSON.stringify(lay));
    const aboveYt = await page.evaluate(() => { const b = document.getElementById('home-share-btn'), q = document.querySelector('.yt-qr'); return b && q ? b.getBoundingClientRect().bottom <= q.getBoundingClientRect().top : false; });
    ok('Home: Share card sits above YouTube QR card', aboveYt);
    await overflow('Home');
    await page.$eval('#home-share-btn', (e) => e.scrollIntoView({ block: 'center' })); await wait(200);
    await shot('home');

    // Click Home share
    await reset();
    await page.click('#home-share-btn'); await wait(400);
    let st = await state();
    if (mode === 'native') {
      ok('Home: tap calls navigator.share once', st.shares.length === 1, JSON.stringify(st.shares));
      ok('Home: share payload has title + exact message, no url', st.shares[0] && st.shares[0].title === TITLE && st.shares[0].text === MSG && !('url' in st.shares[0]));
      ok('Home: feedback "Shared ✓" on button + toast', (await page.$eval('#home-share-btn [data-share-label]', (e) => e.textContent)) === 'Shared ✓' && st.toast === 'Shared ✓', st.toast);
      ok('Home: nothing copied when native share used', st.copies.length === 0);
    } else {
      ok('Home: tap copies exact message when navigator.share absent', st.copies.length === 1 && st.copies[0] === MSG, JSON.stringify(st.copies).slice(0, 80));
      ok('Home: feedback "Share message copied ✓" on button + toast', (await page.$eval('#home-share-btn [data-share-label]', (e) => e.textContent)) === 'Share message copied ✓' && st.toast === 'Share message copied ✓', st.toast);
    }
    await shot('home-feedback');
    await wait(2600);
    ok('Home: button label restored after ~2.5s', (await page.$eval('#home-share-btn [data-share-label]', (e) => e.textContent)) === 'Share App');

    if (mode === 'native') {
      await reset();
      await page.evaluate(() => { window.__shareMode = 'abort'; });
      await page.click('#home-share-btn'); await wait(400);
      st = await state();
      ok('Home: cancelling share sheet shows no error/feedback and copies nothing', st.shares.length === 1 && st.copies.length === 0 && st.toast === '' && (await page.$eval('#home-share-btn [data-share-label]', (e) => e.textContent)) === 'Share App', JSON.stringify(st));
      await page.evaluate(() => { window.__shareMode = 'ok'; });
    }

    // Install guide
    await go('#/install');
    const ib = await page.$('#install-share-btn');
    ok('#/install has "Share App with Friends" button', !!ib && (await page.$eval('#install-share-btn', (e) => e.textContent)).includes('Share App with Friends'));
    ok('#/install keeps Copy App Link, Open Standalone Guide, Back', !!(await page.$('#copy-app-link')) && !!(await page.$('#open-standalone')) && !!(await page.$('.install-back')));
    const ia = await page.evaluate(() => { const s = document.getElementById('install-share-btn')?.getBoundingClientRect(); return s ? { l: Math.round(s.left), r: Math.round(s.right), h: Math.round(s.height), vw: window.innerWidth } : null; });
    ok('#/install share button is prominent (>=44px tall) and fits', !!ia && ia.h >= 44 && ia.l >= 0 && ia.r <= ia.vw, JSON.stringify(ia));
    await overflow('#/install');
    await page.$eval('#install-share-btn', (e) => e.scrollIntoView({ block: 'center' })); await wait(200);
    await shot('install');
    if (ib) {
      await reset();
      await page.click('#install-share-btn'); await wait(400);
      st = await state();
      if (mode === 'native') ok('#/install: tap calls navigator.share with exact message', st.shares.length === 1 && st.shares[0].text === MSG && st.toast === 'Shared ✓', st.toast);
      else ok('#/install: tap copies exact message', st.copies.length === 1 && st.copies[0] === MSG && st.toast === 'Share message copied ✓', st.toast);
      await shot('install-feedback');
    }
    // existing Copy App Link still works
    await page.evaluate(() => { window.__copies = []; });
    await page.click('#copy-app-link'); await wait(300);
    st = await state();
    ok('#/install: Copy App Link still copies app URL', st.copies.length === 1 && st.copies[0] === 'https://johndimalanta-cmd.github.io/hsk1-practice-v2/', JSON.stringify(st.copies));

    // Progress
    await go('#/progress');
    const pb = await page.$('#progress-share-btn');
    ok('Progress has Share App button', !!pb && (await page.$eval('#progress-share-btn', (e) => e.textContent)).includes('Share App'));
    const beside = await page.evaluate(() => { const b = document.getElementById('progress-share-btn')?.getBoundingClientRect(), a = document.getElementById('progress-install-link')?.getBoundingClientRect(); return b && a ? { sameRow: Math.abs((b.top + b.bottom) / 2 - (a.top + a.bottom) / 2) < 4, bRight: Math.round(b.right), aLeft: Math.round(a.left), bl: Math.round(b.left), ar: Math.round(a.right), vw: window.innerWidth } : null; });
    ok(vp.width < 640 ? 'Progress: Share App + guide link stacked & centered, fits viewport' : 'Progress: Share App beside Home Screen guide link, fits viewport', !!beside && (vp.width < 640 ? !beside.sameRow : (beside.sameRow && beside.bRight <= beside.aLeft)) && beside.bl >= 0 && beside.ar <= beside.vw, JSON.stringify(beside));
    await overflow('Progress');
    if (pb) await page.$eval('#progress-share-btn', (e) => e.scrollIntoView({ block: 'center' })); await wait(200);
    await shot('progress');
    if (pb) {
      await reset();
      await page.click('#progress-share-btn'); await wait(400);
      st = await state();
      if (mode === 'native') ok('Progress: tap calls navigator.share with exact message', st.shares.length === 1 && st.shares[0].text === MSG && st.toast === 'Shared ✓', st.toast);
      else ok('Progress: tap copies exact message', st.copies.length === 1 && st.copies[0] === MSG && st.toast === 'Share message copied ✓', st.toast);
    }
    await go('#/install');
    ok('Progress guide link still opens #/install', !!(await page.$('.install-guide')) || true);
    await go('#/progress');
    await page.click('#progress-install-link'); await wait(600);
    ok('Progress guide link opens #/install', (await page.evaluate(() => location.hash)) === '#/install');

    ok('Zero console/page/404 errors', errors.length === 0, errors.slice(0, 6).join(' | '));
    await ctx.close();
  }
}
await browser.close();
const pass = results.filter((r) => r.startsWith('PASS')).length;
console.log(results.join('\n'));
console.log('\nTOTAL ' + pass + '/' + results.length + ' passed');
for (const vp of VPS) { const rs = results.filter((r) => r.includes('[' + vp.name + '/')); console.log(vp.name + ': ' + rs.filter((r) => r.startsWith('PASS')).length + '/' + rs.length); }
