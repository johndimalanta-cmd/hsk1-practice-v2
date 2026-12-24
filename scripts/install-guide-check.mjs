// Puppeteer verification of the Add to Home Screen guide (#/install + /install.html) across iPhone, iPad, Desktop.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const BASE = process.env.BASE || 'https://johndimalanta-cmd.github.io/hsk1-practice-v2/';
const OUT = process.env.OUT || '/workspace/hsk1-phase1/screens/install-live';
fs.mkdirSync(OUT, { recursive: true });
const ORIGIN = new URL(BASE).origin;
const TITLE = 'How to Add Let’s Learn Chinese App to Your Home Screen';
const INTRO = 'Access the free HSK 1–6 Mandarin practice web app directly on your phone with no sign-up required. Follow this visually guided guide to install it like a native app.';
const TIP = 'Tip: Listen to the welcome message by tapping the red speaker button next to the Chinese title once loaded.';
const APP = 'https://johndimalanta-cmd.github.io/hsk1-practice-v2/';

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
  cur = vp.name;
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: vp.width, height: vp.height, deviceScaleFactor: vp.mobile ? 2 : 1, isMobile: vp.mobile, hasTouch: vp.mobile });
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('requestfailed', (r) => { if (r.url().startsWith(ORIGIN) && !r.url().includes('ytimg')) errors.push('requestfailed: ' + r.url()); });
  page.on('response', (r) => { if (r.url().startsWith(ORIGIN) && r.status() >= 400) errors.push('http ' + r.status() + ' ' + r.url()); });
  const go = async (hash) => { await page.evaluate((h) => { location.hash = h; }, hash); await wait(500); };
  const overflow = async (label) => {
    const o = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1 || document.body.scrollWidth > window.innerWidth + 1);
    ok('no horizontal overflow: ' + label, !o);
  };
  const shot = (n, full = false) => page.screenshot({ path: OUT + '/' + vp.name.toLowerCase() + '-' + n + '.png', fullPage: full });

  await page.goto(BASE + '?nc=' + Date.now(), { waitUntil: 'networkidle0' });
  await page.evaluate(async () => {
    localStorage.clear();
    if ('serviceWorker' in navigator) { const regs = await navigator.serviceWorker.getRegistrations(); await Promise.all(regs.map((r) => r.unregister())); }
    if (window.caches) { for (const k of await caches.keys()) await caches.delete(k); }
  });
  await page.reload({ waitUntil: 'networkidle0' });
  await wait(600);

  // Home entry card
  const card = await page.$('#home-install-card');
  ok('Home has "Add App to Home Screen" card linking to #/install', !!card && (await page.$eval('#home-install-card', (e) => e.getAttribute('href'))) === '#/install');
  const cardTxt = card ? await page.$eval('#home-install-card', (e) => e.innerText) : '';
  ok('Home card text "Add App to Home Screen"', cardTxt.includes('Add App to Home Screen'), cardTxt.replace(/\n/g, ' | '));
  const pos = await page.evaluate(() => { const c = document.getElementById('home-install-card'), q = document.querySelector('.yt-qr'); return c && q ? c.getBoundingClientRect().top < q.getBoundingClientRect().top : false; });
  ok('Home card sits just above the YouTube QR card', pos);
  await overflow('Home');
  await page.$eval('#home-install-card', (e) => e.scrollIntoView({ block: 'center' })); await wait(200);
  await shot('home-card');

  // Tap it
  await page.click('#home-install-card'); await wait(700);
  ok('Tapping Home card navigates to #/install', (await page.evaluate(() => location.hash)) === '#/install', await page.evaluate(() => location.hash));
  const t = await page.evaluate(() => document.querySelector('.install-guide')?.innerText || '');
  ok('#/install shows John\'s exact title', t.includes(TITLE));
  ok('#/install shows John\'s exact intro', t.includes(INTRO));
  ok('#/install shows "App Link:" + app URL', t.includes('App Link:') && t.includes(APP));
  ok('#/install shows John\'s exact tip', t.includes(TIP));
  ok('Top bar title "Add to Home Screen" with Back button', (await page.$eval('.topbar h1', (e) => e.textContent)) === 'Add to Home Screen' && (await page.$eval('.topbar a.round-btn', (e) => e.getAttribute('href'))) === '#/home');
  await page.$eval('#install-img', (img) => img.decode().catch(() => {}));
  const img = await page.$eval('#install-img', (e) => ({ nw: e.naturalWidth, nh: e.naturalHeight, w: Math.round(e.getBoundingClientRect().width), h: Math.round(e.getBoundingClientRect().height), r: getComputedStyle(e).borderRadius, src: e.currentSrc }));
  ok('Infographic loads (naturalWidth > 0) at original 912x1168', img.nw === 912 && img.nh === 1168, JSON.stringify(img));
  ok('Infographic keeps aspect ratio and fits width', Math.abs(img.w / img.h - 912 / 1168) < 0.02 && img.w <= vp.width, 'w=' + img.w + ' h=' + img.h);
  ok('Infographic has rounded corners', parseFloat(img.r) > 0, img.r);
  const link = await page.$eval('.install-img-link', (e) => ({ href: e.href, target: e.target }));
  ok('Infographic is tappable to open full size in new tab', link.target === '_blank' && link.href.endsWith('/images/add-to-home-screen.jpg'), link.href);
  ok('Copy App Link + Open Standalone Guide buttons present', !!(await page.$('#copy-app-link')) && (await page.$eval('#open-standalone', (e) => e.getAttribute('href'))) === './install.html');
  await overflow('#/install');
  await page.evaluate(() => window.scrollTo(0, 0)); await wait(150);
  await shot('install-top');
  await shot('install-full', true);

  // Copy button
  await page.evaluate(() => { window.__copied = null; try { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (s) => { window.__copied = s; } } }); } catch {} });
  await page.click('#copy-app-link'); await wait(300);
  const copied = await page.evaluate(() => window.__copied);
  const toastTxt = await page.evaluate(() => document.getElementById('toast')?.textContent || '');
  ok('Copy App Link copies the app URL', copied === APP || toastTxt.includes('copied'), 'copied=' + copied + ' toast=' + toastTxt);

  // Back to home via top bar
  await page.click('.topbar a.round-btn'); await wait(500);
  ok('Back button returns to Home', (await page.evaluate(() => location.hash)) === '#/home');

  // Progress link
  await go('#/progress');
  const pl = await page.$('#progress-install-link');
  ok('Progress has link to #/install', !!pl && (await page.$eval('#progress-install-link', (e) => e.getAttribute('href'))) === '#/install');
  if (pl) { await page.click('#progress-install-link'); await wait(600); }
  ok('Progress link opens #/install', (await page.evaluate(() => location.hash)) === '#/install');
  await overflow('Progress→install');

  // Direct deep link
  await page.goto(BASE + '?nc=' + Date.now() + '#/install', { waitUntil: 'networkidle0' }); await wait(600);
  ok('Direct link …/#/install opens the guide', !!(await page.$('.install-guide')));

  // Standalone page
  const resp = await page.goto(BASE + 'install.html', { waitUntil: 'networkidle0' }); await wait(500);
  ok('/install.html returns HTTP 200', resp && resp.status() === 200, 'status=' + (resp && resp.status()));
  const st = await page.evaluate(() => document.body.innerText);
  ok('/install.html shows John\'s title, intro, tip', st.includes(TITLE) && st.includes(INTRO) && st.includes(TIP));
  const si = await page.evaluate(() => { const i = document.querySelector('img'); return i ? { nw: i.naturalWidth, w: Math.round(i.getBoundingClientRect().width) } : null; });
  ok('/install.html infographic renders (naturalWidth > 0)', !!si && si.nw > 0, JSON.stringify(si));
  await overflow('/install.html');
  await shot('standalone', true);

  // Service worker caches
  await page.goto(BASE + '?nc=' + Date.now(), { waitUntil: 'networkidle0' }); await wait(1500);
  const swc = await page.evaluate(async () => { if (!('serviceWorker' in navigator)) return null; await navigator.serviceWorker.ready; const ks = await caches.keys(); const c = await caches.open(ks[0]); const keys = (await c.keys()).map((r) => new URL(r.url).pathname); return { ks, keys }; });
  ok('Service worker precaches install.html + image', !!swc && swc.keys.some((k) => k.endsWith('/install.html')) && swc.keys.some((k) => k.endsWith('/images/add-to-home-screen.jpg')), JSON.stringify(swc && swc.ks));

  ok('Zero console/page/404 errors', errors.length === 0, errors.slice(0, 6).join(' | '));
  await ctx.close();
}
await browser.close();
const pass = results.filter((r) => r.startsWith('PASS')).length;
console.log(results.join('\n'));
console.log('\nTOTAL ' + pass + '/' + results.length + ' passed');
for (const vp of VPS) { const rs = results.filter((r) => r.includes('[' + vp.name + ']')); console.log(vp.name + ': ' + rs.filter((r) => r.startsWith('PASS')).length + '/' + rs.length); }
