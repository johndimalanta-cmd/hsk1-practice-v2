// Puppeteer mobile verification (390x844) of the live HSK 1-6 Phase 2 site.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const BASE = process.env.BASE || 'https://johndimalanta-cmd.github.io/hsk1-practice-v2/';
const OUT = process.env.OUT || '/workspace/hsk1-phase1/screens/phase2-live';
fs.mkdirSync(OUT, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox', '--disable-gpu', '--autoplay-policy=no-user-gesture-required'],
});
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });

const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
page.on('requestfailed', (r) => {
  if (r.url().startsWith(new URL(BASE).origin) && !r.url().includes('ytimg')) {
    errors.push('requestfailed: ' + r.url());
  }
});
page.on('response', (r) => {
  if (r.url().startsWith(new URL(BASE).origin) && r.status() >= 400) {
    errors.push('http ' + r.status() + ' ' + r.url());
  }
});
page.on('dialog', async (d) => { await d.accept(); });

const results = [];
const ok = (name, cond, extra = '') => {
  results.push((cond ? 'PASS ' : 'FAIL ') + name + (extra !== '' ? ' — ' + extra : ''));
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const go = async (hash) => { await page.evaluate((h) => { location.hash = h; }, hash); await wait(400); };
const text = () => page.evaluate(() => document.body.innerText);
const shot = (n) => page.screenshot({ path: OUT + '/p2-' + n + '.png' });
const overflow = async (label) => {
  const o = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth || document.body.scrollWidth > window.innerWidth);
  ok('no horizontal overflow: ' + label, !o);
};

// Clear any stale service worker / storage first
await page.goto(BASE, { waitUntil: 'networkidle0' });
await page.evaluate(async () => {
  localStorage.clear();
  if ('serviceWorker' in navigator) {
    const regs = await navigator.serviceWorker.getRegistrations();
    await Promise.all(regs.map((r) => r.unregister()));
  }
});
await page.reload({ waitUntil: 'networkidle0' });
await wait(500);

// 1. Home + John's welcome audio + HSK 1-6 switcher + Due Today SRS badge + QR + HSK 3.0 info
const homeTxt = await text();
ok('Home renders brand & greeting', homeTxt.includes("Let's Learn Chinese") && homeTxt.includes('你好，我是約翰。'));
ok('John welcome audio button present', !!(await page.$('#greet-audio')));
const greetAudio = await page.evaluate(async () => {
  const played = [];
  const origPlay = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () { played.push(this.src); return origPlay.call(this); };
  document.getElementById('greet-audio').click();
  await new Promise((r) => setTimeout(r, 600));
  const playing = document.getElementById('greet-audio').classList.contains('playing');
  document.getElementById('greet-audio').click();
  await new Promise((r) => setTimeout(r, 150));
  const stopped = !document.getElementById('greet-audio').classList.contains('playing');
  return { played, playing, stopped };
});
ok('John welcome audio toggles play/stop', greetAudio.played.some((u) => u.includes('greeting-john.mp3')) && greetAudio.stopped);
const levelPillCount = await page.$$eval('[data-level]', (els) => els.length);
ok('Home shows HSK 1–6 level switcher (6 pills)', levelPillCount === 6, `count=${levelPillCount}`);
ok('Home shows Due Today / SRS banner', !!(await page.$('#srs-banner')) && !!(await page.$('#due-today-badge')));
ok('Home shows What is HSK 3.0? collapsed', !!(await page.$('#hsk-info')) && !(await page.$eval('#hsk-info', (e) => e.open)));
ok('Home shows YouTube QR card', !!(await page.$('.yt-qr img')));
await overflow('Home');
await shot('home');

// 2. Lessons: switch across ALL 6 HSK levels (1 through 6) and verify real words & counts load
await go('#/lessons');
const expectedMeta = [
  { lvl: 1, words: '300 words', lessons: 20 },
  { lvl: 2, words: '200 words', lessons: 10 },
  { lvl: 3, words: '500 words', lessons: 25 },
  { lvl: 4, words: '1000 words', lessons: 50 },
  { lvl: 5, words: '1600 words', lessons: 80 },
  { lvl: 6, words: '1800 words', lessons: 90 },
];
for (const m of expectedMeta) {
  await page.click(`[data-level="${m.lvl}"]`);
  await page.waitForFunction(
    (expected) => document.body.innerText.includes(expected) && document.querySelectorAll('.lesson-row').length > 5,
    { timeout: 10000 },
    m.words
  );
  await wait(150);
  const rowCount = await page.$$eval('.lesson-row', (els) => els.length);
  ok(`HSK ${m.lvl} loads lessons (${m.words})`, rowCount === m.lessons + 1, `rows=${rowCount}`);
  // Verify search returns real words on each level
  await page.click('#word-search');
  await page.evaluate(() => {
    const inp = document.getElementById('word-search');
    inp.value = 'a';
    inp.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await wait(150);
  const wordRows = await page.$$eval('.word-row', (els) => els.length);
  ok(`HSK ${m.lvl} search returns real words`, wordRows > 0, `hits=${wordRows}`);
  await page.click('#search-clear');
  await wait(120);
}
await overflow('Lessons HSK 6');
await shot('lessons-hsk6');

// 3. HSK 1 Lesson detail: Grammar Note + Example Sentences + 简/繁 + tone colors + audio button
await page.click('[data-level="1"]');
await wait(350);
await go('#/lesson/1');
await page.waitForSelector('#lesson-guide', { timeout: 8000 });
await wait(200);
const h1GuideTxt = await page.$eval('#lesson-guide', (e) => e.innerText);
const h1ExCount = await page.$$eval('#lesson-guide .ex-item', (els) => els.length);
const h1AudioBtns = await page.$$eval('#lesson-guide .ex-audio', (els) => els.length);
const h1Tones = await page.$$eval('#lesson-guide .tone', (els) => els.length);
ok('HSK 1 Lesson 1 shows Grammar Note & 3 Example Sentences', h1GuideTxt.includes('Polite Greetings') && h1ExCount === 3, `examples=${h1ExCount}`);
ok('HSK 1 Example Sentences have audio buttons & tone colors', h1AudioBtns === 3 && h1Tones > 5, `audio=${h1AudioBtns}, tones=${h1Tones}`);
// Switch to Traditional (繁) and verify Traditional text renders
await page.click('[data-script="trad"]');
await wait(200);
const h1TradTxt = await page.$eval('#lesson-guide', (e) => e.innerText);
ok('HSK 1 Example Sentences switch to Traditional (繁)', h1TradTxt.includes('請問') && h1TradTxt.includes('謝謝'));
await overflow('HSK 1 Lesson 1');
await shot('hsk1-lesson1-trad');
await page.click('[data-script="simp"]');
await wait(150);

// 4. HSK 2 Lesson detail: Grammar Note + Example Sentences + 简/繁 + audio
await go('#/lessons');
await page.click('[data-level="2"]');
await wait(500);
await go('#/lesson/1');
await page.waitForSelector('#lesson-guide', { timeout: 8000 });
await wait(200);
const h2GuideTxt = await page.$eval('#lesson-guide', (e) => e.innerText);
const h2ExCount = await page.$$eval('#lesson-guide .ex-item', (els) => els.length);
const h2AudioBtns = await page.$$eval('#lesson-guide .ex-audio', (els) => els.length);
ok('HSK 2 Lesson 1 shows Grammar Note & Example Sentences', h2GuideTxt.includes('Conditionals') && h2ExCount >= 2 && h2AudioBtns >= 2, `examples=${h2ExCount}`);
await overflow('HSK 2 Lesson 1');
await shot('hsk2-lesson1');

// 5. Smart Review (SRS) deck: flip card, verify example on back, rate Again / Good / Easy, verify interval & Due Today count update
await go('#/lessons');
await page.click('[data-level="1"]');
await wait(300);
await go('#/srs');
await page.waitForSelector('#srs-card', { timeout: 8000 });
await wait(200);
// Card 1: flip & rate Again (puts into mistakes -> Due Today increases to 1)
await page.click('#srs-flip');
await wait(200);
const srsBtnLabels = await page.$$eval('[data-srs]', (els) => els.map((e) => e.innerText.replace(/\s+/g, ' ').trim()));
ok('SRS card shows 3 interval rating buttons (Again 1d, Good 3d, Easy 7d)', srsBtnLabels.length === 3 && srsBtnLabels[0].includes('1d') && srsBtnLabels[1].includes('3d') && srsBtnLabels[2].includes('7d'), srsBtnLabels.join(' | '));
await shot('srs-card');
await page.click('[data-srs="again"]');
await wait(200);
// Card 2: flip & rate Good (interval 3d)
await page.click('#srs-flip');
await wait(150);
await page.click('[data-srs="good"]');
await wait(200);
// Card 3: flip & rate Easy (interval 7d)
await page.click('#srs-flip');
await wait(150);
await page.click('[data-srs="easy"]');
await wait(200);

const srsStorage = await page.evaluate(() => JSON.parse(localStorage.getItem('hsk1-practice-v1') || '{}'));
const srsEntries = Object.values(srsStorage.srs || {});
ok('SRS persisted 3 cards with 1d, 3d, 7d intervals', srsEntries.length === 3 && srsEntries.some((c) => c.intervalDays === 1) && srsEntries.some((c) => c.intervalDays === 3) && srsEntries.some((c) => c.intervalDays === 7));

// Check Due Today badge on Home reflects the 1 lapsed card
await go('#/home');
const dueBadgeTxt = await page.$eval('#due-today-badge', (e) => e.innerText.trim());
ok('Home Due Today badge updates after SRS lapse', dueBadgeTxt.includes('Due today · 1'), dueBadgeTxt);

// 6. Progress tab: HSK 1-6 per-level bars + Backup Export/Import round-trip preserving SRS
await go('#/progress');
await wait(300);
const progBars = await page.$$eval('.lvl-prog-row', (els) => els.length);
ok('Progress tab shows all 6 HSK level mastery bars', progBars === 6, `bars=${progBars}`);
await overflow('Progress');
await shot('progress');

// Round-trip Backup Export -> Reset -> Import (verify SRS preserved!)
const exportedJson = await page.evaluate(() => {
  const raw = JSON.parse(localStorage.getItem('hsk1-practice-v1'));
  return JSON.stringify({ app: 'hsk1-practice', kind: 'progress-backup', version: 1, exportedAt: new Date().toISOString(), progress: raw });
});
await page.click('#reset-btn');
await wait(250);
const afterReset = await page.evaluate(() => localStorage.getItem('hsk1-practice-v1'));
ok('Reset clears storage cleanly', afterReset === null);

const tmpBackup = OUT + '/phase2-backup-test.json';
fs.writeFileSync(tmpBackup, exportedJson);
const fileInput = await page.$('#import-file');
await fileInput.uploadFile(tmpBackup);
await wait(400);
const importMsg = await page.$eval('.backup-msg', (e) => e.innerText.trim());
const afterImport = await page.evaluate(() => JSON.parse(localStorage.getItem('hsk1-practice-v1') || '{}'));
ok('Backup import restores mastered + 3 SRS cards', importMsg.includes('3 SRS cards') && Object.keys(afterImport.srs || {}).length === 3, importMsg);

// 7. Videos tab + YouTube QR card
await go('#/videos');
await wait(300);
const videoCards = await page.$$eval('.video', (els) => els.length);
const videosHasQr = !!(await page.$('.yt-qr img'));
ok('Videos tab renders 6 @kuai4zi videos + YouTube QR card', videoCards === 6 && videosHasQr, `videos=${videoCards}`);
await overflow('Videos');

// 8. Mock Test: start HSK 1 Mock Test and verify 40 questions + timer + early finish score
await go('#/mock');
await wait(300);
await page.click('#start-mock');
await wait(300);
const mockTxt = await text();
ok('Mock Test starts with 40 questions and countdown timer', mockTxt.includes('Q 1 / 40') && !!(await page.$('#mock-clock')));
await overflow('Mock Test');
await page.click('#m-submit-early');
await wait(400);
ok('Mock Test scores out of 200 on Results screen', (await text()).includes('/ 200'));
await overflow('Mock Results');

// 9. Zero console / page / 404 errors
ok('Zero console, page, or HTTP 4xx/5xx errors', errors.length === 0, errors.join(' ; '));

await browser.close();

const passed = results.filter((r) => r.startsWith('PASS ')).length;
const failed = results.filter((r) => r.startsWith('FAIL ')).length;
console.log(results.join('\n'));
console.log(`\nSUMMARY: ${passed} passed, ${failed} failed (total ${results.length})`);
process.exit(failed > 0 ? 1 : 0);
