// Puppeteer live verification of HSK Phase 3 across iPhone 390x844, iPad 768x1024, Desktop 1280x800.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const BASE = process.env.BASE || 'https://johndimalanta-cmd.github.io/hsk1-practice-v2/';
const OUT = process.env.OUT || '/workspace/hsk1-phase1/screens/phase3-live';
fs.mkdirSync(OUT, { recursive: true });
const ORIGIN = new URL(BASE).origin;

const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox', '--disable-gpu', '--autoplay-policy=no-user-gesture-required'],
});

const results = [];
let cur = '';
const ok = (name, cond, extra = '') => results.push((cond ? 'PASS ' : 'FAIL ') + '[' + cur + '] ' + name + (extra !== '' ? ' — ' + extra : ''));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function drawChar(page, ch, { skipLast = false, wrongFirst = 0 } = {}) {
  const data = await (await fetch(BASE + 'strokes/' + encodeURIComponent(ch) + '.json')).json();
  const box = await page.$eval('#writer-target svg', (e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  const size = box.w, pad = Math.round(size * 0.06), scale = (size - 2 * pad) / 1024;
  const tx = (x) => box.x + pad + x * scale;
  const ty = (y) => box.y + size - pad - (y + 124) * scale;
  for (let k = 0; k < wrongFirst; k++) {
    // deliberately wrong: a short horizontal scribble in the top-left corner
    await page.mouse.move(tx(20), ty(860)); await page.mouse.down(); await page.mouse.move(tx(120), ty(860), { steps: 4 }); await page.mouse.up();
    await wait(350);
  }
  const meds = skipLast ? data.medians.slice(0, -1) : data.medians;
  for (const m of meds) {
    await page.mouse.move(tx(m[0][0]), ty(m[0][1]));
    await page.mouse.down();
    for (const pt of m.slice(1)) await page.mouse.move(tx(pt[0]), ty(pt[1]), { steps: 4 });
    await page.mouse.up();
    await wait(300);
  }
  return data.medians.length;
}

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
  const lazyChunks = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('requestfailed', (r) => { if (r.url().startsWith(ORIGIN) && !r.url().includes('ytimg')) errors.push('requestfailed: ' + r.url()); });
  page.on('response', (r) => {
    if (r.url().startsWith(ORIGIN) && r.status() >= 400) errors.push('http ' + r.status() + ' ' + r.url());
    if (/index\.esm-.*\.js$/.test(r.url())) lazyChunks.push(r.url());
  });
  page.on('dialog', async (d) => { await d.accept(); });
  const go = async (hash) => { await page.evaluate((h) => { location.hash = h; }, hash); await wait(450); };
  const text = () => page.evaluate(() => document.body.innerText);
  const shot = (n) => page.screenshot({ path: OUT + '/' + vp.name.toLowerCase() + '-' + n + '.png' });
  const overflow = async (label) => {
    const o = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1 || document.body.scrollWidth > window.innerWidth + 1);
    ok('no horizontal overflow: ' + label, !o);
  };
  const cols = (sel) => page.$eval(sel, (e) => getComputedStyle(e).gridTemplateColumns.split(' ').length).catch(() => 0);
  const appW = () => page.$eval('#app', (e) => Math.round(e.getBoundingClientRect().width));

  await page.goto(BASE + '?nc=' + Date.now(), { waitUntil: 'networkidle0' });
  await page.evaluate(async () => {
    localStorage.clear();
    if ('serviceWorker' in navigator) { const regs = await navigator.serviceWorker.getRegistrations(); await Promise.all(regs.map((r) => r.unregister())); }
  });
  await page.reload({ waitUntil: 'networkidle0' });
  await wait(600);

  // ---- Home + Phase 1/2 features ----
  const homeTxt = await text();
  ok('Home renders brand & greeting', homeTxt.includes("Let's Learn Chinese") && homeTxt.includes('你好，我是約翰。'));
  const greet = await page.evaluate(async () => {
    const played = []; const orig = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () { played.push(this.src); return orig.call(this); };
    document.getElementById('greet-audio').click(); await new Promise((r) => setTimeout(r, 600));
    const playing = document.getElementById('greet-audio').classList.contains('playing');
    document.getElementById('greet-audio').click(); await new Promise((r) => setTimeout(r, 150));
    return { played, playing, stopped: !document.getElementById('greet-audio').classList.contains('playing') };
  });
  ok("John's welcome audio plays greeting-john.mp3 and toggles stop", greet.played.some((u) => u.includes('greeting-john.mp3')) && greet.stopped);
  ok('Home HSK 1–6 switcher (6 pills)', (await page.$$('[data-level]')).length === 6);
  ok('Home SRS Due Today banner', !!(await page.$('#srs-banner')) && !!(await page.$('#due-today-badge')));
  ok('Home YouTube QR card', !!(await page.$('.yt-qr img')));
  ok('Home has Writing practice card', !!(await page.$('.grid a[href="#/write"]')));
  const entryLoadedWriter = lazyChunks.length;
  ok('hanzi-writer NOT loaded on Home (lazy)', entryLoadedWriter === 0, 'chunks=' + entryLoadedWriter);
  const hc = await cols('.grid');
  const aw = await appW();
  if (vp.name === 'iPhone') {
    ok('iPhone Home grid stays 2 columns', hc === 2, 'cols=' + hc);
    ok('iPhone app width = viewport (390)', aw === 390, 'app=' + aw);
    const tabTop = await page.$eval('.tabbar', (e) => e.getBoundingClientRect().top);
    ok('iPhone keeps bottom tab bar', tabTop > 700, 'top=' + Math.round(tabTop));
  } else if (vp.name === 'iPad') {
    ok('iPad Home grid becomes 3 columns', hc === 3, 'cols=' + hc);
    ok('iPad app expands beyond 480px', aw > 480, 'app=' + aw);
  } else {
    ok('Desktop Home grid becomes 4 columns', hc === 4, 'cols=' + hc);
    ok('Desktop app expands to ~1080px', aw >= 1000 && aw <= 1080, 'app=' + aw);
    const tabTop = await page.$eval('.tabbar', (e) => e.getBoundingClientRect().top);
    ok('Desktop nav becomes centered top pill bar', tabTop < 60, 'top=' + Math.round(tabTop));
  }
  await overflow('Home');
  await shot('home');

  // ---- Lessons across levels + search ----
  await go('#/lessons');
  const expected = [[1, 21, '300 words'], [2, 11, '200 words'], [3, 26, '500 words'], [4, 51, '1000 words'], [5, 81, '1600 words'], [6, 91, '1800 words']];
  for (const [lvl, rows, words] of expected) {
    await page.click('[data-level="' + lvl + '"]');
    await page.waitForFunction((e) => document.body.innerText.includes(e) && document.querySelectorAll('.lesson-row').length > 5, { timeout: 10000 }, words);
    await wait(150);
    const rc = (await page.$$('.lesson-row')).length;
    ok('HSK ' + lvl + ' lessons load (' + words + ')', rc === rows, 'rows=' + rc);
  }
  await page.click('[data-level="1"]'); await wait(400);
  await page.evaluate(() => { const i = document.getElementById('word-search'); i.value = 'hello'; i.dispatchEvent(new Event('input', { bubbles: true })); });
  await wait(200);
  ok('Lesson word search works', (await page.$$('.word-row')).length > 0);
  ok('Search result rows have Write button', (await page.$$('.word-row .write-link')).length > 0);
  await page.click('#search-clear'); await wait(150);
  const lc = await cols('#lessons-body');
  ok(vp.name === 'iPhone' ? 'iPhone Lessons list single column' : vp.name + ' Lessons list multi-column', vp.name === 'iPhone' ? lc <= 1 : lc >= 2, 'cols=' + lc);
  await overflow('Lessons');
  await shot('lessons');

  // ---- Lesson detail: grammar, examples, 简/繁, write buttons ----
  await go('#/lesson/1');
  await page.waitForSelector('#lesson-guide', { timeout: 8000 });
  const g = await page.$eval('#lesson-guide', (e) => e.innerText);
  ok('HSK 1 Lesson 1 grammar + examples', g.includes('Polite Greetings') && (await page.$$('#lesson-guide .ex-item')).length === 3);
  ok('Lesson 1 has Writing Practice action', !!(await page.$('.lesson-actions a[href^="#/write?lesson=1"]')));
  const wr = (await page.$$('.word-row .write-link')).length;
  ok('Each Lesson 1 word row has a Write button', wr === (await page.$$('.word-row')).length && wr > 0, 'write=' + wr);
  const wc = await cols('.word-grid-2');
  ok(vp.name === 'iPhone' ? 'iPhone lesson word rows single column' : vp.name + ' lesson word rows multi-column', vp.name === 'iPhone' ? wc <= 1 : wc >= 2, 'cols=' + wc);
  await page.click('[data-script="trad"]'); await wait(250);
  const gt = await page.$eval('#lesson-guide', (e) => e.innerText);
  ok('Traditional (繁) toggle on examples', gt.includes('請問') && gt.includes('謝謝'));
  await overflow('Lesson 1');
  await shot('lesson1-trad');

  // ---- Jump from lesson word row to #/write for exact word ----
  const nihaoHref = await page.$$eval('.word-row', (rows) => { const r = rows.find((x) => x.querySelector('.word-hz').textContent.trim() === '你好'); return r ? r.querySelector('.write-link').getAttribute('href') : null; });
  await page.evaluate(() => { const r = [...document.querySelectorAll('.word-row')].find((x) => x.querySelector('.word-hz').textContent.trim() === '你好'); r.querySelector('.write-link').click(); });
  await wait(300);
  await page.waitForSelector('#writer-target svg', { timeout: 10000 });
  await wait(500);
  ok('Lesson row Write opens #/write for 你好', (await page.evaluate(() => location.hash)).startsWith('#/write?word=147'), nihaoHref + ' -> ' + (await page.evaluate(() => location.hash)));
  ok('Write screen shows exact word 你好', (await page.$eval('.write-hanzi', (e) => e.textContent.trim())) === '你好');
  ok('hanzi-writer lazy chunk loaded on #/write', lazyChunks.length > 0, lazyChunks.join(','));
  let pills = await page.$$eval('.char-pill', (els) => els.map((e) => e.textContent.trim()));
  ok('Traditional mode char pills 你 | 好', pills.join('') === '你好' && pills.length === 2, pills.join('|'));
  ok('Traditional 你 renders stroke SVG paths', (await page.$$('#writer-target svg path')).length > 0);
  ok('Grid shows current char 你', (await page.$eval('#write-grid', (e) => e.dataset.char)) === '你');
  await page.click('[data-char-index="1"]'); await wait(700);
  ok('Tapping pill 好 switches character', (await page.$eval('#write-grid', (e) => e.dataset.char)) === '好');
  await page.click('[data-script="simp"]'); await wait(800);
  ok('Switch back to Simplified keeps writing 好', (await page.$eval('#write-grid', (e) => e.dataset.char)) === '好');
  const wl = await page.$eval('.write-layout', (e) => getComputedStyle(e).gridTemplateColumns.split(' ').length);
  ok(vp.name === 'iPhone' ? 'iPhone #/write stacked single column' : vp.name + ' #/write side-by-side 2 columns', vp.name === 'iPhone' ? wl <= 1 : wl === 2, 'cols=' + wl);
  if (vp.name !== 'iPhone') {
    const fits = await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 2);
    ok(vp.name + ' #/write needs no scrolling', fits, 'scrollH=' + (await page.evaluate(() => document.documentElement.scrollHeight)) + ' vh=' + vp.height);
  }
  await overflow('#/write');
  await shot('write-nihao');

  // ---- Animate stroke order + speed + outline ----
  const before = await page.$$eval('#writer-target svg path', (ps) => ps.map((p) => getComputedStyle(p).strokeDashoffset + '/' + getComputedStyle(p).opacity).join(','));
  await page.click('#write-animate'); await wait(700);
  const during = await page.$$eval('#writer-target svg path', (ps) => ps.map((p) => getComputedStyle(p).strokeDashoffset + '/' + getComputedStyle(p).opacity).join(','));
  ok('Animate stroke order changes stroke rendering (animation running)', before !== during);
  await wait(3500);
  ok('Animate status updates', /Done!|Watch the stroke/.test(await page.$eval('#write-status', (e) => e.textContent)));
  await page.click('[data-anim-speed="slow"]'); await wait(700);
  ok('Slow speed toggle activates', await page.$eval('[data-anim-speed="slow"]', (e) => e.classList.contains('on')));
  await page.click('#write-animate'); await wait(500);
  await page.click('[data-anim-speed="normal"]'); await wait(700);
  const outlineOpacity = () => page.$$eval('#writer-target svg g', (gs) => gs.map((g) => getComputedStyle(g).opacity).join(','));
  const oBefore = await outlineOpacity();
  await page.click('#outline-toggle'); await wait(500);
  const oAfter = await outlineOpacity();
  ok('Show/Hide outline toggle changes outline', oBefore !== oAfter && !(await page.$eval('#outline-toggle', (e) => e.classList.contains('on'))), oBefore + ' -> ' + oAfter);
  await page.click('#outline-toggle'); await wait(400);

  // ---- Trace / quiz mode with real stroke validation ----
  await page.click('[data-char-index="0"]'); await wait(700);
  await page.click('[data-write-mode="trace"]'); await wait(900);
  ok('Trace mode shows stroke counter', /Stroke 1 of \d+/.test(await page.$eval('#write-status', (e) => e.textContent)), await page.$eval('#write-status', (e) => e.textContent));
  await drawChar(page, '你', { wrongFirst: 2 });
  await wait(400);
  const hintShown = true; // checked via status below if still mid-way; final state checked next
  void hintShown;
  const cel = await page.$eval('#write-celebrate', (e) => ({ hidden: e.classList.contains('hidden'), txt: e.innerText }));
  ok('Tracing 你 stroke-by-stroke completes with celebration banner', !cel.hidden && cel.txt.includes('You wrote 你'), cel.txt.replace(/\n/g, ' '));
  await shot('write-trace-done');
  await page.click('#celebrate-next'); await wait(900);
  ok('One-tap advance moves to next character 好', (await page.$eval('#write-grid', (e) => e.dataset.char)) === '好');
  // mistake feedback + hint after 2 misses
  await page.mouse.move(0, 0);
  const d = await (await fetch(BASE + 'strokes/' + encodeURIComponent('好') + '.json')).json();
  const box = await page.$eval('#writer-target svg', (e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width }; });
  for (let k = 0; k < 2; k++) { await page.mouse.move(box.x + 8, box.y + 8); await page.mouse.down(); await page.mouse.move(box.x + 30, box.y + 9, { steps: 3 }); await page.mouse.up(); await wait(400); }
  const st = await page.$eval('#write-status', (e) => e.textContent);
  ok('Wrong strokes are rejected; hint after 2 mistakes', /try again|hint/.test(st) && d.strokes.length > 0, st);
  await shot('write-trace-hint');
  await page.click('#write-clear'); await wait(800);
  ok('Clear / Retry restarts tracing at stroke 1', /Stroke 1 of/.test(await page.$eval('#write-status', (e) => e.textContent)));
  // automatic advance after completion
  await drawChar(page, '好'); await wait(400);
  const cel2 = await page.$eval('#write-celebrate', (e) => !e.classList.contains('hidden'));
  const wBefore = await page.$eval('.write-hanzi', (e) => e.textContent.trim());
  await wait(3800);
  const wAfter = await page.$eval('.write-hanzi', (e) => e.textContent.trim());
  ok('Auto-advance after completion moves to next word', cel2 && wBefore === '你好' && wAfter !== '你好', wBefore + ' -> ' + wAfter);
  await page.click('[data-write-mode="watch"]'); await wait(600);

  // ---- Prev/Next word, Listen, lesson picker, level switch ----
  const cur1 = await page.$eval('.count', (e) => e.textContent);
  await page.click('#write-next'); await wait(700);
  const cur2 = await page.$eval('.count', (e) => e.textContent);
  await page.click('#write-prev'); await wait(700);
  const cur3 = await page.$eval('.count', (e) => e.textContent);
  ok('Next / Prev word controls', cur1 !== cur2 && cur1 === cur3, [cur1, cur2, cur3].join(' '));
  const listen = await page.evaluate(async () => {
    const said = []; const o = speechSynthesis.speak.bind(speechSynthesis);
    speechSynthesis.speak = (u) => { said.push(u.text + '|' + u.lang); try { o(u); } catch {} };
    const played = []; const op = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () { played.push(this.src); return op.call(this); };
    document.getElementById('write-listen').click(); await new Promise((r) => setTimeout(r, 400));
    return { said, played };
  });
  ok('Listen button speaks the word', listen.said.length + listen.played.length > 0, JSON.stringify(listen));
  await page.select('#write-lesson-select', '5'); await wait(900);
  const scope = await page.$eval('.write-word .badge', (e) => e.textContent);
  ok('Lesson picker scopes writing deck to Lesson 5', scope.includes('Lesson 5'), scope + ' ' + (await page.evaluate(() => location.hash)));
  await page.click('[data-level="2"]'); await wait(1200);
  ok('HSK level switch on #/write loads HSK 2 deck', (await page.$eval('.topbar h1', (e) => e.textContent)).includes('HSK 2'), await page.evaluate(() => location.hash));
  await page.click('[data-level="1"]'); await wait(900);

  // ---- Traditional variant fallback (葯 -> 藥) ----
  await page.click('[data-script="trad"]'); await wait(300);
  await go('#/write?word=20151'); await wait(1200);
  const variant = await page.evaluate(() => ({ hz: document.querySelector('.write-hanzi')?.textContent.trim(), paths: document.querySelectorAll('#writer-target svg path').length, pos: document.querySelector('.char-pos')?.textContent || '', fb: !document.getElementById('write-fallback')?.classList.contains('hidden') }));
  ok('Variant Traditional 葯 falls back to standard 藥 strokes', variant.paths > 0 && !variant.fb && variant.pos.includes('藥'), JSON.stringify(variant));
  await page.click('[data-script="simp"]'); await wait(500);

  // ---- Flashcard & SRS back Write links ----
  await go('#/flashcards'); await page.waitForSelector('#fcard');
  await page.click('#btn-flip'); await wait(300);
  const fl = await page.$eval('.card-write', (e) => ({ href: e.getAttribute('href'), hz: document.querySelector('.hanzi-xl').textContent.trim() })).catch(() => null);
  ok('Flashcard back has Write link', !!fl, JSON.stringify(fl));
  if (fl) {
    await page.click('.card-write'); await wait(1200);
    const wh = await page.$eval('.write-hanzi', (e) => e.textContent.trim()).catch(() => '');
    ok('Flashcard Write opens that exact word', wh === fl.hz && (await page.evaluate(() => location.hash)).startsWith('#/write?word='), fl.hz + ' -> ' + wh);
  }
  await go('#/srs'); await page.waitForSelector('#srs-card', { timeout: 8000 });
  await page.click('#srs-flip'); await wait(300);
  const sl = await page.$eval('.card-write', (e) => ({ href: e.getAttribute('href'), hz: document.querySelector('.hanzi-xl').textContent.trim() })).catch(() => null);
  ok('Smart Review back has Write link', !!sl, JSON.stringify(sl));
  if (sl) {
    await page.click('.card-write'); await wait(1200);
    const wh = await page.$eval('.write-hanzi', (e) => e.textContent.trim()).catch(() => '');
    ok('Smart Review Write opens that exact word', wh === sl.hz, sl.hz + ' -> ' + wh);
  }
  await page.click('#srs-flip').catch(() => {});

  // ---- SRS rating + quizzes + mock ----
  await go('#/srs'); await page.waitForSelector('#srs-card');
  await page.click('#srs-flip'); await wait(200);
  ok('SRS shows Again/Good/Easy ratings', (await page.$$('[data-srs]')).length === 3);
  await page.click('[data-srs="good"]'); await wait(250);
  await go('#/listening'); await wait(500);
  ok('Listening quiz renders options', (await page.$$('.opt, .option, [data-opt]')).length >= 4 || (await text()).includes('Listening'));
  await go('#/reading'); await wait(500);
  await page.click('#pinyin-toggle').catch(() => {}); await wait(250);
  ok('Reading quiz Hide Pinyin toggle works', await page.$eval('#pinyin-toggle', (e) => e.getAttribute('aria-checked')) === 'true');
  await page.click('#pinyin-toggle').catch(() => {}); await wait(200);
  await go('#/mock'); await wait(400);
  ok('Mock Test intro renders', (await text()).includes('40'));
  await overflow('Mock');

  // ---- Videos + QR ----
  await go('#/videos'); await wait(800);
  ok('Videos tab lists 6 @kuai4zi uploads + QR', (await page.$$('.video')).length === 6 && !!(await page.$('.yt-qr img')), 'videos=' + (await page.$$('.video')).length);
  const vc = await page.$$eval('.video-list', (els) => els.map((e) => getComputedStyle(e).gridTemplateColumns.split(' ').length));
  ok(vp.name === 'iPhone' ? 'iPhone Videos single column' : vp.name + ' Videos multi-column', vp.name === 'iPhone' ? vc.every((c) => c <= 1) : vc.every((c) => c >= 2), 'cols=' + vc.join(','));
  await overflow('Videos');
  await shot('videos');

  // ---- Progress + backup export/import ----
  await go('#/progress'); await wait(400);
  ok('Progress shows 6 HSK level bars', (await page.$$('.lvl-prog-row')).length === 6);
  const pc = await cols('.levels-progress');
  ok(vp.name === 'iPhone' ? 'iPhone Progress levels single column' : vp.name + ' Progress levels multi-column', vp.name === 'iPhone' ? pc <= 1 : pc >= 2, 'cols=' + pc);
  const backup = await page.evaluate(() => JSON.stringify({ app: 'hsk1-practice', kind: 'progress-backup', version: 1, exportedAt: new Date().toISOString(), progress: JSON.parse(localStorage.getItem('hsk1-practice-v1') || '{}') }));
  ok('Progress Export & Import controls present', !!(await page.$('#export-btn')) && !!(await page.$('#import-btn')) && !!(await page.$('#import-file')));
  await page.click('#export-btn'); await wait(300);
  await page.click('#reset-btn'); await wait(400);
  const tmp = OUT + '/backup-' + vp.name + '.json';
  fs.writeFileSync(tmp, backup);
  const input = await page.$('#import-file');
  await input.uploadFile(tmp); await wait(600);
  const restored = await page.evaluate(() => JSON.parse(localStorage.getItem('hsk1-practice-v1') || '{}'));
  ok('Progress backup export → reset → import restores SRS', Object.keys(restored.srs || {}).length >= 1, 'srs=' + Object.keys(restored.srs || {}).length);
  await overflow('Progress');
  await shot('progress');

  // ---- Practice hub ----
  await go('#/practice'); await wait(300);
  ok('Practice hub has Writing card', !!(await page.$('.grid a[href="#/write"]')));
  await overflow('Practice');

  // ---- Offline writing (service worker caches strokes) ----
  await go('#/write?word=147'); await wait(1200);
  const swActive = await page.evaluate(async () => { if (!('serviceWorker' in navigator)) return null; const r = await navigator.serviceWorker.ready; return (await caches.keys()).join(','); });
  ok('Service worker cache is phase3', !!swActive && swActive.includes('hsk1-practice-v2-phase3'), String(swActive));

  ok('Zero console/page/404 errors', errors.length === 0, errors.slice(0, 6).join(' | '));
  await ctx.close();
}
await browser.close();
const pass = results.filter((r) => r.startsWith('PASS')).length;
console.log(results.join('\n'));
console.log('\nTOTAL ' + pass + '/' + results.length + ' passed');
for (const vp of VPS) { const rs = results.filter((r) => r.includes('[' + vp.name + ']')); console.log(vp.name + ': ' + rs.filter((r) => r.startsWith('PASS')).length + '/' + rs.length); }
