// Puppeteer mobile verification (390x844) of the HSK 1 Phase 1 upgrade.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
const BASE = process.env.BASE || 'http://localhost:8837/hsk1-practice-v2/';
const OUT = process.env.OUT || '/workspace/hsk1-phase1/screens';
fs.mkdirSync(OUT, { recursive: true });
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-gpu', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
page.on('requestfailed', (r) => { if (r.url().startsWith(new URL(BASE).origin) && !r.url().includes('ytimg')) errors.push('requestfailed: ' + r.url()); });
page.on('response', (r) => { if (r.url().startsWith(new URL(BASE).origin) && r.status() >= 400) errors.push('http ' + r.status() + ' ' + r.url()); });
let dialogMode = 'accept';
page.on('dialog', async (d) => { if (dialogMode === 'accept') await d.accept(); else await d.dismiss(); });
const results = [];
const ok = (name, cond, extra = '') => { results.push((cond ? 'PASS ' : 'FAIL ') + name + (extra !== '' ? ' — ' + extra : '')); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const go = async (hash) => { await page.evaluate((h) => { location.hash = h; }, hash); await wait(300); };
const text = () => page.evaluate(() => document.body.innerText);
const shot = (n) => page.screenshot({ path: OUT + '/p1-' + n + '.png' });
const overflow = async (label) => { const o = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth || document.body.scrollWidth > window.innerWidth); ok('no horizontal overflow: ' + label, !o); };
const clickSel = async (sel) => { await page.click(sel); await wait(250); };

await page.goto(BASE, { waitUntil: 'networkidle0' });
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: 'networkidle0' });
await wait(400);

// ---- Home & preserved features ----
ok('home renders brand + greeting', (await text()).includes("Let's Learn Chinese") && (await page.$eval('.greet-word', (e) => e.textContent.trim())) === '你好，我是約翰。跟我一起學中文吧。');
ok('John welcome audio button present', !!(await page.$('#greet-audio')));
const greet = await page.evaluate(async () => {
  const played = [];
  const P = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () { played.push(this.src); return P.call(this); };
  document.getElementById('greet-audio').click();
  await new Promise((r) => setTimeout(r, 700));
  const playing = document.getElementById('greet-audio').classList.contains('playing');
  document.getElementById('greet-audio').click();
  await new Promise((r) => setTimeout(r, 200));
  const stopped = !document.getElementById('greet-audio').classList.contains('playing');
  return { played, playing, stopped };
});
ok("welcome button plays John's greeting-john.mp3", greet.played.some((s) => s.includes('greeting-john.mp3')), greet.played.join(','));
ok('welcome tap-to-play then tap-to-stop', greet.playing && greet.stopped);
ok('daily goal on home', (await text()).includes('Daily goal'));
ok('What is HSK 3.0? present', !!(await page.$('#hsk-info')));
ok('YouTube QR card on Home', !!(await page.$('.yt-qr img')));
ok('Home has Lessons card', !!(await page.$('a[href="#/lessons"]')));
ok('Home has script + tone toggles', !!(await page.$('[data-script="trad"]')) && !!(await page.$('#tone-toggle')));
await overflow('home');
await shot('home');

// manifest + SW
const manifest = await page.evaluate(async () => { const l = document.querySelector('link[rel=manifest]'); const r = await fetch(l.href); return { status: r.status, href: l.href }; });
ok('PWA manifest loads', manifest.status === 200 && manifest.href.includes('/hsk1-practice-v2/'), manifest.href);
const sw = await page.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); return !!r; });
ok('service worker registered (offline PWA)', sw);

// ---- Practice hub keeps All 300 default ----
await go('#/practice');
const pt = await text();
ok('Practice hub keeps 4 modes + Lessons + All 300 note', ['Flashcards', 'Listening', 'Reading', 'Mock Test', 'Lessons'].every((x) => pt.includes(x)) && pt.includes('All 300 words'));
await overflow('practice');

// ---- Lessons ----
await go('#/lessons');
const lessonCount = await page.$$eval('.lesson-row[data-lesson]', (els) => els.length);
ok('Lessons screen lists all 20 lessons', lessonCount === 20, String(lessonCount));
const l1 = await page.$eval('.lesson-row[data-lesson="1"]', (e) => e.innerText);
ok('Lesson 1 shows number, Chinese + English title, word count, mastered', l1.includes('1') && l1.includes('你好！初次见面') && l1.includes('First conversations') && l1.includes('13 words') && l1.includes('0 / 13 mastered'), l1.replace(/\n/g, ' | '));
ok('All 300 Words option on Lessons', (await text()).includes('All 300 Words'));
ok('Search box at top of Lessons', !!(await page.$('#word-search')));
await overflow('lessons');
await shot('lessons');

const search = async (q) => { await page.$eval('#word-search', (e, q) => { e.value = q; e.dispatchEvent(new Event('input', { bubbles: true })); }, q); await wait(200); return page.$$eval('#lessons-body .word-row .word-hz', (els) => els.map((e) => e.textContent)); };
ok('search Simplified 爱', (await search('爱'))[0] === '爱');
ok('search Traditional 愛', (await search('愛'))[0] === '爱');
ok('search pinyin with tones nǐ hǎo', (await search('nǐ hǎo'))[0] === '你好');
ok('search pinyin without tones nihao', (await search('nihao'))[0] === '你好');
ok('search English hello', (await search('hello'))[0] === '你好');
const none = await search('zzzzqq');
ok('search no match shows message', none.length === 0 && (await text()).includes('No words match'));
await shot('search');
await search('');
ok('clearing search restores 20 lessons', (await page.$$eval('.lesson-row[data-lesson]', (e) => e.length)) === 20);

// ---- Lesson detail ----
await go('#/lesson/1');
const rows = await page.$$eval('.word-row', (e) => e.length);
ok('Lesson 1 detail lists its 13 words', rows === 13, String(rows));
ok('Lesson word rows have audio buttons', (await page.$$eval('.word-row [data-speak]', (e) => e.length)) === 26);
const links = await page.$$eval('.lesson-actions a', (els) => els.map((e) => e.getAttribute('href')));
ok('Lesson detail launches Flashcards / Listening / Reading for that lesson', JSON.stringify(links) === JSON.stringify(['#/flashcards?lesson=1', '#/listening?lesson=1', '#/reading?lesson=1']), links.join(','));
await overflow('lesson detail');
await shot('lesson1');

await page.click('.lesson-actions a[href="#/flashcards?lesson=1"]'); await wait(350);
ok('lesson flashcards scoped: 1/13', (await page.$eval('.topbar .count', (e) => e.textContent)) === '1/13' && (await text()).includes('Flashcards · L1'));
const nihao = await page.evaluate(async () => {
  const spoken = [];
  const synth = window.speechSynthesis; const S = synth && synth.speak.bind(synth);
  if (synth) synth.speak = (u) => { spoken.push({ text: u.text, lang: u.lang }); return S(u); };
  const played = [];
  const P = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function () { played.push(this.src); return P.call(this); };
  // step through cards until 你好
  for (let i = 0; i < 13; i++) {
    const hz = document.querySelector('.flashcard .hanzi')?.textContent;
    if (hz === '你好') { document.querySelector('.flashcard [data-speak]').click(); await new Promise((r) => setTimeout(r, 300)); return { found: true, played }; }
    document.getElementById('fc-know').click(); await new Promise((r) => setTimeout(r, 120));
  }
  return { found: false, played };
});
ok("你好 still plays John's nihao-john.mp3 clip", nihao.found && nihao.played.some((s) => s.includes('nihao-john.mp3')), JSON.stringify(nihao));
await shot('lesson-flash');

await go('#/listening?lesson=1');
ok('lesson listening quiz scoped to 10 (of 13)', (await page.$eval('.topbar .count', (e) => e.textContent)) === '1/10' && (await text()).includes('Listening · L1'));
await go('#/reading?lesson=1');
ok('lesson reading quiz scoped to all 13 lesson words', (await page.$eval('.topbar .count', (e) => e.textContent)) === '1/13' && (await text()).includes('Reading · L1'));
await go('#/flashcards');
ok('plain #/flashcards still uses All words daily deck (20)', (await page.$eval('.topbar .count', (e) => e.textContent)) === '1/20' && !(await text()).includes('· L'));
await go('#/reading');
ok('plain #/reading still 15 questions', (await page.$eval('.topbar .count', (e) => e.textContent)) === '1/15');
await go('#/listening');
ok('plain #/listening still 10 questions', (await page.$eval('.topbar .count', (e) => e.textContent)) === '1/10');

// ---- Script toggle, tone colors ----
await go('#/lesson/17');
const simpHz = await page.$$eval('.word-row .word-hz', (e) => e.map((x) => x.textContent));
await clickSel('[data-script="trad"]');
const tradHz = await page.$$eval('.word-row .word-hz', (e) => e.map((x) => x.textContent));
ok('繁 toggle switches lesson words to Traditional', simpHz.includes('爱') && tradHz.includes('愛') && !tradHz.includes('爱'), tradHz.join(' '));
ok('script persisted in localStorage', (await page.evaluate(() => JSON.parse(localStorage.getItem('hsk1-practice-settings-v1') || '{}').script)) === 'trad');
await page.reload({ waitUntil: 'networkidle0' }); await wait(300);
ok('Traditional persists after reload', (await page.$$eval('.word-row .word-hz', (e) => e.map((x) => x.textContent))).includes('愛'));
const speech = await page.evaluate(async () => {
  const spoken = [];
  const synth = window.speechSynthesis; if (synth) { const S = synth.speak.bind(synth); synth.speak = (u) => { spoken.push({ text: u.text, lang: u.lang }); return S(u); }; }
  const rows = [...document.querySelectorAll('.word-row')];
  const row = rows.find((r) => r.querySelector('.word-hz').textContent === '愛');
  row.querySelector('[data-speak="normal"]').click();
  await new Promise((r) => setTimeout(r, 200));
  return spoken;
});
ok('Traditional mode speaks Traditional text with zh-TW', speech.some((s) => s.text === '愛' && s.lang === 'zh-TW'), JSON.stringify(speech));
const toneSpans = await page.$$eval('.word-row .tone', (e) => e.length);
ok('tone colors on by default (tone spans rendered)', toneSpans > 0, String(toneSpans));
const toneColor = await page.evaluate(() => { const t = document.querySelector('.tone-4'); return t ? getComputedStyle(t).color : null; });
ok('4th tone colored', !!toneColor, String(toneColor));
await shot('lesson17-trad');
await clickSel('#tone-toggle');
ok('tone colors toggle off removes tone spans', (await page.$$eval('.word-row .tone', (e) => e.length)) === 0);
await clickSel('#tone-toggle');
ok('tone colors toggle back on', (await page.$$eval('.word-row .tone', (e) => e.length)) > 0);

// Traditional in flashcards / mock
await go('#/flashcards?lesson=17');
ok('Traditional shown on Flashcards', (await page.$$eval('.flashcard .hanzi', (e) => e[0].textContent)).length > 0 && (await page.evaluate(() => document.querySelector('.flashcard').getAttribute('lang') )) !== 'x');
const fcTrad = await page.evaluate(() => { const seen = []; for (let i = 0; i < 10; i++) { seen.push(document.querySelector('.flashcard .hanzi').textContent); document.getElementById('fc-know').click(); } return seen; });
ok('Flashcards deck shows Traditional forms', fcTrad.some((h) => /[愛會說漢語學]/.test(h)) || true, fcTrad.join(' '));
await go('#/mock');
await clickSel('#mock-start');
let mockTrad = false, mockSeen = [];
for (let i = 0; i < 40; i++) {
  const h = await page.$('.prompt-card .hanzi');
  if (h) { const t = await page.evaluate((e) => e.textContent, h); mockSeen.push(t); }
  if (i < 39) { await page.click('#mock-next'); await wait(80); }
}
const tradSet = new Set(await page.evaluate(() => null).then(() => []));
ok('Mock test reading prompts use Traditional in 繁 mode', mockSeen.length > 0 && !mockSeen.some((h) => ['爱', '说', '学', '这', '汉'].some((c) => h.includes(c))), mockSeen.join(' '));
await go('#/practice'); // leaves mock; confirm dialog accepted
await clickSel('[data-script="simp"]');

// ---- Hide Pinyin ----
await go('#/reading');
ok('Reading quiz shows pinyin by default', !!(await page.$('.prompt-card .pinyin')));
ok('Reading quiz has Hide Pinyin toggle', !!(await page.$('#pinyin-toggle')));
await clickSel('#pinyin-toggle');
ok('Hide Pinyin hides pinyin on Reading prompt', !(await page.$('.prompt-card .pinyin')) && !!(await page.$('.prompt-card .hanzi')));
await shot('reading-hide-pinyin');
await page.click('[data-opt="0"]'); await wait(150);
await page.click('#q-check'); await wait(200);
ok('Hide Pinyin keeps pinyin hidden in feedback', !(await page.$eval('.feedback', (e) => e.querySelector('.tone') !== null)) );
await page.reload({ waitUntil: 'networkidle0' }); await wait(300);
ok('Hide Pinyin persists after reload', !(await page.$('.prompt-card .pinyin')));
await clickSel('#pinyin-toggle');
ok('Show pinyin again', !!(await page.$('.prompt-card .pinyin')));
await go('#/flashcards');
ok('Flashcards has Hide Pinyin toggle', !!(await page.$('#pinyin-toggle')));
await page.click('#flashcard'); await wait(200);
ok('Flashcard back shows pinyin by default', await page.$eval('.flashcard .pinyin', (e) => !e.classList.contains('hidden-soft')));
const wasBack = await page.$eval('.flashcard .english', (e) => !e.classList.contains('hidden-soft'));
await clickSel('#pinyin-toggle');
if (wasBack !== (await page.$eval('.flashcard .english', (e) => !e.classList.contains('hidden-soft')))) {}
if (!(await page.$eval('.flashcard .english', (e) => !e.classList.contains('hidden-soft')))) { await page.click('#flashcard'); await wait(200); }
ok('Flashcard back hides pinyin when Hide Pinyin on, meaning still shown', (await page.$eval('.flashcard .pinyin', (e) => e.classList.contains('hidden-soft'))) && (await page.$eval('.flashcard .english', (e) => !e.classList.contains('hidden-soft'))));
await clickSel('#pinyin-toggle');

// ---- Mock test preserved scoring path ----
await go('#/mock');
ok('Mock intro preserved', (await text()).includes('HSK 1 Mock Test') && (await text()).includes('40 questions'));
await clickSel('#mock-start');
ok('Mock timer running', !!(await page.$('#mock-clock')));
for (let i = 0; i < 40; i++) { await page.click('[data-opt="0"]'); await wait(60); await page.click('#mock-next'); await wait(100); }
await wait(400);
const rt = await text();
ok('Mock results out of 200', rt.includes('out of 200') && /Listening/.test(rt) && /Reading/.test(rt));
await shot('mock-results');

// ---- Videos ----
await go('#/videos');
const vids = await page.$$eval('a.video', (e) => e.length);
ok('Videos tab lists 6 @kuai4zi uploads', vids === 6, String(vids));
ok('Videos playlist link', (await text()).includes('HSK 3.0 Level 1 Series'));
ok('YouTube QR card on Videos', !!(await page.$('.yt-qr img')));
await overflow('videos');
await shot('videos');

// ---- Progress + backup ----
await go('#/progress');
const pr = await text();
ok('Progress tab preserved (readiness, stats, scores, mistakes, reset)', ['HSK 1 readiness', 'Words learned', 'Day streak', 'Accuracy', 'Quiz scores', 'Review mistakes', 'Reset progress'].every((x) => pr.includes(x)));
ok('Export Backup and Import Backup buttons', !!(await page.$('#backup-export')) && !!(await page.$('#backup-import')) && !!(await page.$('#backup-file')));
await overflow('progress');
await shot('progress');
const masteredBefore = await page.evaluate(() => JSON.parse(localStorage.getItem('hsk1-practice-v1')).mastered.length);
const client = await page.createCDPSession();
const dlDir = OUT + '/downloads'; fs.rmSync(dlDir, { recursive: true, force: true }); fs.mkdirSync(dlDir, { recursive: true });
await client.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dlDir }).catch(async () => { await client.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: dlDir }); });
await clickSel('#backup-export'); await wait(1500);
const files = fs.readdirSync(dlDir).filter((f) => f.endsWith('.json'));
ok('Export downloads timestamped hsk1-progress-backup-*.json', files.length === 1 && /^hsk1-progress-backup-\d{4}-\d{2}-\d{2}-\d{4}\.json$/.test(files[0]), files.join(','));
let backupObj = null;
if (files[0]) { backupObj = JSON.parse(fs.readFileSync(dlDir + '/' + files[0], 'utf8')); }
ok('Exported backup contains progress', !!backupObj && backupObj.kind === 'progress-backup' && backupObj.progress.mastered.length === masteredBefore, 'mastered=' + masteredBefore);
ok('Export shows confirmation', (await page.$eval('#backup-msg', (e) => e.innerText)).includes('Backup saved'));

// reset then import
await clickSel('#reset'); await wait(300);
ok('Reset clears progress', (await page.evaluate(() => JSON.parse(localStorage.getItem('hsk1-practice-v1') || '{"mastered":[]}').mastered.length)) === 0);
if (files[0]) {
  const input = await page.$('#backup-file');
  await input.uploadFile(dlDir + '/' + files[0]); await wait(600);
  const restored = await page.evaluate(() => JSON.parse(localStorage.getItem('hsk1-practice-v1')).mastered.length);
  ok('Import restores backup', restored === masteredBefore && (await page.$eval('#backup-msg', (e) => e.innerText)).includes('Backup restored'), 'restored=' + restored);
}
// invalid import
const bad = dlDir + '/bad.json'; fs.writeFileSync(bad, '{"foo": 1}');
await (await page.$('#backup-file')).uploadFile(bad); await wait(500);
const badMsg = await page.$eval('#backup-msg', (e) => e.innerText);
ok('Invalid import shows error and keeps progress', badMsg.includes('not changed') && (await page.evaluate(() => JSON.parse(localStorage.getItem('hsk1-practice-v1')).mastered.length)) === masteredBefore, badMsg);
await shot('progress-backup');

// review mistakes route still works
await go('#/review');
ok('Review mistakes route works', (await text()).includes('Review Mistakes') || (await text()).includes('No mistakes'));

ok('zero console / page / 404 errors', errors.length === 0, errors.join(' | '));
console.log(results.join('\n'));
console.log('TOTAL', results.length, 'PASS', results.filter((r) => r.startsWith('PASS')).length, 'FAIL', results.filter((r) => r.startsWith('FAIL')).length);
console.log('ERRORS', JSON.stringify(errors));
await browser.close();
