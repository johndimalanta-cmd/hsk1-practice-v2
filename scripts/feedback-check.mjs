// Puppeteer verification: anonymous learner quote on install guide + 喂 spoken-tone note.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
const BASE = process.env.BASE || 'https://johndimalanta-cmd.github.io/hsk1-practice-v2/';
const OUT = process.env.OUT || '/workspace/hsk1-phase1/screens/feedback';
fs.mkdirSync(OUT, { recursive: true });
const ORIGIN = new URL(BASE).origin;
const NOTE = "Tone note: Standard HSK lists 4th tone (wèi); in everyday speech when answering the phone, you'll also often hear 2nd tone (wéi).";
const QUOTE = '“This is very well designed!”';
const BY = '— Early HSK 1 learner (30 cards completed in one sitting)';
const results = []; let cur = '';
const ok = (n, c, x = '') => results.push((c ? 'PASS ' : 'FAIL ') + '[' + cur + '] ' + n + (x !== '' ? ' — ' + x : ''));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const VPS = [{ name: 'iPhone', width: 390, height: 844, mobile: true }, { name: 'iPad', width: 768, height: 1024, mobile: true }, { name: 'Desktop', width: 1280, height: 800, mobile: false }];
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-gpu'] });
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
  const overflow = async (label) => ok('no horizontal overflow: ' + label, !(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1 || document.body.scrollWidth > window.innerWidth + 1)));
  const go = async (h) => { await page.evaluate((x) => { location.hash = x; }, h); await wait(700); };
  const shot = (n) => page.screenshot({ path: `${OUT}/${vp.name.toLowerCase()}-${n}.png` });
  const quoteCheck = async (label) => {
    const q = await page.evaluate(() => { const el = document.getElementById('learner-quote'); if (!el) return null; const r = el.getBoundingClientRect(); return { text: el.textContent.replace(/\s+/g, ' ').trim(), left: r.left, right: r.right, w: r.width }; });
    ok(label + ': quote present', !!q && q.text.includes(QUOTE) && q.text.includes(BY), q ? q.text : 'missing');
    ok(label + ': quote inside viewport', !!q && q.left >= -1 && q.right <= vp.width + 1);
  };
  const noteCheck = async (label, hanziExpected = '喂') => {
    const n = await page.evaluate(() => { const el = document.querySelector('.word-note'); if (!el) return null; const r = el.getBoundingClientRect(); const p = el.parentElement.getBoundingClientRect(); return { text: el.textContent.trim(), left: r.left, right: r.right, inside: r.left >= p.left - 1 && r.right <= p.right + 1, count: document.querySelectorAll('.word-note').length, body: document.body.innerText }; });
    ok(label + ': 喂 tone note shown', !!n && n.text === NOTE && n.body.includes(hanziExpected), n ? n.text : 'missing');
    ok(label + ': note fits container & viewport', !!n && n.inside && n.left >= -1 && n.right <= vp.width + 1);
    await overflow(label);
  };

  // install.html
  const resp = await page.goto(BASE + 'install.html?nc=' + Date.now(), { waitUntil: 'networkidle0' }); await wait(400);
  ok('install.html HTTP 200', resp.status() === 200);
  await quoteCheck('install.html');
  const docOk = await page.evaluate(() => document.body.innerText.includes('How to Add Let’s Learn Chinese App to Your Home Screen') && !!document.querySelector('img') && document.body.innerText.includes('Tip: Listen to the welcome message') && document.scripts.length === 0);
  ok('install.html: guide text + infographic intact, zero scripts', docOk);
  await overflow('install.html'); await shot('install-html');

  // #/install
  await page.goto(BASE + '?nc=' + Date.now() + '#/install', { waitUntil: 'networkidle0' }); await wait(700);
  await quoteCheck('#/install');
  ok('#/install: guide text + infographic intact', await page.evaluate(() => !!document.querySelector('.install-intro') && !!document.getElementById('install-img') && !!document.querySelector('.install-tip')));
  await overflow('#/install'); await shot('install-route');

  // Lesson 1 word row
  await go('#/lesson/1'); await page.waitForSelector('.word-row'); await wait(500);
  await page.evaluate(() => document.querySelector('.word-note')?.scrollIntoView({ block: 'center' }));
  await noteCheck('lesson 1 row');
  ok('lesson 1: only one note', (await page.$$('.word-note')).length === 1);
  await shot('lesson1');

  // Flashcards lesson 1: step until 喂
  await go('#/flashcards?lesson=1'); await page.waitForSelector('#fcard');
  let found = false;
  for (let i = 0; i < 40; i++) {
    const hz = await page.$eval('.hanzi-xl', (e) => e.textContent.trim());
    const frontNote = await page.$('.word-note');
    if (frontNote) ok('flashcard front shows no note (back only)', false);
    if (hz === '喂') { found = true; break; }
    await page.evaluate(() => { (document.getElementById('btn-flip'))?.click(); }); await wait(200);
    await page.evaluate(() => { document.getElementById('btn-know')?.click(); }); await wait(250);
    if (!(await page.$('#fcard'))) break;
  }
  ok('flashcards: reached 喂', found);
  await page.click('#btn-flip'); await wait(400);
  await noteCheck('flashcard back');
  await shot('flashcard');

  // Writing practice lesson 1
  await go('#/write?lesson=1'); await wait(1500);
  found = false;
  for (let i = 0; i < 60; i++) {
    const hz = await page.$eval('.write-hanzi', (e) => e.textContent.trim()).catch(() => '');
    if (hz === '喂') { found = true; break; }
    await page.evaluate(() => document.getElementById('write-next')?.click()); await wait(350);
  }
  ok('writing: reached 喂', found);
  await page.evaluate(() => document.querySelector('.word-note')?.scrollIntoView({ block: 'center' }));
  await noteCheck('writing practice');
  await shot('write');

  // Traditional + Hide pinyin on writing & lesson
  await page.evaluate(() => { document.querySelector('[data-script="trad"]')?.click(); }); await wait(600);
  await page.evaluate(() => { const t = document.getElementById('pinyin-toggle'); if (t && t.getAttribute('aria-checked') !== 'true') t.click(); }); await wait(600);
  const hzNow = await page.$eval('.write-hanzi', (e) => e.textContent.trim()).catch(() => '');
  await noteCheck('writing 喂 (Traditional + Hide pinyin)', hzNow);
  await shot('write-trad-hidepinyin');
  await go('#/lesson/1'); await wait(600);
  await noteCheck('lesson 1 (Traditional + Hide pinyin)');
  await page.evaluate(() => { document.querySelector('[data-script="simp"]')?.click(); }); await wait(400);

  // Smart Review: seed state so 喂 (id 218) is the only due card
  await page.evaluate(() => {
    const srs = {};
    for (let id = 1; id <= 300; id++) srs[id] = { intervalDays: 30, dueAt: id === 218 ? '2000-01-01' : '2099-01-01', reps: 1, lapses: 0 };
    const prev = JSON.parse(localStorage.getItem('hsk1-practice-v1') || '{}');
    localStorage.setItem('hsk1-practice-v1', JSON.stringify({ ...prev, srs }));
  });
  await page.goto(BASE + '?nc=' + Date.now() + '#/srs', { waitUntil: 'networkidle0' }); await wait(900);
  const srsHz = await page.$eval('.hanzi-xl', (e) => e.textContent.trim()).catch(() => '');
  ok('SRS: first card is 喂', srsHz === '喂', srsHz);
  ok('SRS front: no note before reveal', !(await page.$('.word-note')));
  await page.click('#srs-flip'); await wait(400);
  await noteCheck('SRS card back');
  await shot('srs');

  ok('zero console/page/404 errors', errors.length === 0, errors.join(' | '));
  await ctx.close();
}
await browser.close();
const fails = results.filter((r) => r.startsWith('FAIL'));
console.log(results.join('\n'));
console.log(`\n${results.length - fails.length}/${results.length} passed`);
process.exit(fails.length ? 1 : 0);
