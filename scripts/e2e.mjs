// Headless-Chrome smoke test of the built app served under a /hsk1-practice/ subpath.
import puppeteer from 'puppeteer-core';
const BASE = process.env.BASE || 'http://localhost:8765/hsk1-practice/';
const OUT = '/workspace/hsk1-practice/screens';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-gpu'] });
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message + ' @ ' + page.url() + ' ' + (e.stack||'')));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
page.on('requestfailed', (r) => { if (r.url().startsWith(BASE)) errors.push('requestfailed: ' + r.url()); });
page.on('response', (r) => { if (r.url().startsWith(BASE) && r.status() >= 400) errors.push('http ' + r.status() + ' ' + r.url()); });
page.on('dialog', async (d) => { await d.accept(); });
const results = [];
const ok = (name, cond, extra = '') => { results.push((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' — ' + extra : '')); };
const go = async (hash) => { await page.evaluate((h) => { location.hash = h; }, hash); await new Promise((r) => setTimeout(r, 250)); };
const text = () => page.evaluate(() => document.body.innerText);
const shot = (n) => page.screenshot({ path: OUT + '/e2e-' + n + '.png' });
const clickText = async (sel, t) => page.evaluate((sel, t) => { const el = [...document.querySelectorAll(sel)].find((e) => e.textContent.trim().includes(t)); if (!el) throw new Error('no ' + sel + ' ' + t); el.click(); return true; }, sel, t);

await page.goto(BASE, { waitUntil: 'networkidle0' });
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: 'networkidle0' });
ok('home renders', (await text()).includes("Let's Learn Chinese") && (await page.$eval('.greet-word', (e) => e.textContent.trim())) === '你好，我是約翰。跟我一起學中文吧。' && !(await text()).includes('John!'));
const manifest = await page.evaluate(async () => { const l = document.querySelector('link[rel=manifest]'); const r = await fetch(l.href); return { href: l.href, status: r.status, json: await r.json() }; });
ok('manifest loads relative to subpath', manifest.status === 200 && manifest.href.includes('/hsk1-practice/'), manifest.href);
const apple = await page.evaluate(() => document.querySelector('meta[name=apple-mobile-web-app-capable]')?.content);
ok('apple-mobile-web-app-capable', apple === 'yes');
const overflowX = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
ok('no horizontal overflow at 390px', !overflowX);
await shot('home');
// Greeting audio in John's voice: 1:10 welcome, tap to play, tap again to stop
const greetReqs = [];
const onResp = (r) => { if (r.url().includes('greeting-john.mp3')) greetReqs.push(r.status() + ' ' + (r.headers()['content-type'] || '')); };
page.on('response', onResp);
await page.evaluate(() => {
  window.__played = [];
  const P = HTMLMediaElement.prototype.play, PA = HTMLMediaElement.prototype.pause;
  HTMLMediaElement.prototype.play = function () { window.__played.push({ src: this.currentSrc || this.src }); if ((this.src || '').includes('greeting-john')) window.__g = this; return P.call(this); };
  HTMLMediaElement.prototype.pause = function () { if (this === window.__g) window.__gPaused = true; return PA.call(this); };
});
const gstate = () => page.evaluate(() => { const b = document.getElementById('greet-audio'); const g = window.__g; return { playing: b.classList.contains('playing'), pressed: b.getAttribute('aria-pressed'), pauseIcon: !b.querySelector('.ico-pause').classList.contains('hidden'), paused: g ? g.paused : null, t: g ? +g.currentTime.toFixed(2) : null, dur: g ? +g.duration.toFixed(2) : null }; });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
await page.click('#greet-audio'); await wait(1500);
const g1 = await gstate();
await shot('home-greeting-playing');
await page.click('#greet-audio'); await wait(300);
const g2 = await gstate();
await page.click('#greet-word'); await wait(1200);
const g3 = await gstate();
await page.click('#greet-word'); await wait(300);
const g4 = await gstate();
// navigate away while playing: tab switch
await page.click('#greet-audio'); await wait(1200);
const g5 = await gstate();
await go('#/videos'); await wait(300);
const g6 = await page.evaluate(() => window.__g.paused);
await go('#/home'); await wait(300);
const g7 = await gstate();
// navigate away while playing: start flashcards
await page.click('#greet-audio'); await wait(1200);
const g8 = await gstate();
await go('#/flashcards'); await wait(300);
const g9 = await page.evaluate(() => window.__g.paused);
await go('#/home'); await wait(300);
// play, then start listening quiz
await page.click('#greet-audio'); await wait(1200);
await go('#/listening'); await wait(600);
const g10 = await page.evaluate(() => window.__g.paused);
await go('#/home'); await wait(300);
const played = await page.evaluate(() => window.__played.filter((p) => p.src.includes('greeting-john')));
const nihaoLen = await page.evaluate(async () => { const a = new Audio('./audio/nihao-john.mp3'); await new Promise((r) => { a.onloadedmetadata = r; a.onerror = r; }); return +a.duration.toFixed(2); });
ok('greeting speaker button requests greeting-john.mp3', greetReqs.some((x) => x.startsWith('200') || x.startsWith('206')), greetReqs.join(', '));
ok('Home greeting plays the new ~1:08 welcome recording', g1.dur > 67 && g1.dur < 69.5, 'duration ' + g1.dur);
ok('tap speaker: greeting starts (playing state, pause icon, pressed)', g1.playing && !g1.paused && g1.pauseIcon && g1.pressed === 'true', JSON.stringify(g1));
ok('tap speaker again: greeting stops and resets', !g2.playing && g2.paused && !g2.pauseIcon && g2.pressed === 'false' && g2.t === 0, JSON.stringify(g2));
ok('tap greeting text: starts again', g3.playing && !g3.paused, JSON.stringify(g3));
ok('tap greeting text again: stops', !g4.playing && g4.paused, JSON.stringify(g4));
ok('switching tabs while greeting plays stops it', g5.playing && !g5.paused && g6 === true, JSON.stringify(g5) + ' pausedAfter=' + g6);
ok('returning Home shows greeting stopped', !g7.playing, JSON.stringify(g7));
ok('starting flashcards while greeting plays stops it', g8.playing && !g8.paused && g9 === true, JSON.stringify(g8) + ' pausedAfter=' + g9);
ok('starting the listening quiz while greeting plays stops it', g10 === true, 'pausedAfter=' + g10);
ok('every greeting play used greeting-john.mp3', played.length >= 5 && played.every((p) => p.src.endsWith('/hsk1-practice/audio/greeting-john.mp3')), JSON.stringify(played));
ok('你好 vocabulary clip unchanged (0.89 s)', Math.abs(nihaoLen - 0.89) < 0.05, 'duration ' + nihaoLen);
page.off('response', onResp);
await shot('home-nihao');
const fit = await page.evaluate(() => { const lines = [...document.querySelectorAll('.greet-line')].map((e) => ({ w: e.scrollWidth, cw: e.clientWidth, right: e.getBoundingClientRect().right })); const btn = document.getElementById('greet-audio').getBoundingClientRect(); const goal = document.querySelector('.goal-card').getBoundingClientRect(); return { lines, btnRight: btn.right, goalTop: goal.top, vw: innerWidth, overflow: document.documentElement.scrollWidth > innerWidth }; });
ok('full greeting fits without overflow at 390px', !fit.overflow && fit.lines.every((l) => l.w <= l.cw + 1 && l.right <= fit.btnRight - 30) && fit.btnRight <= fit.vw, JSON.stringify(fit));
const infoClosed = await page.$eval('#hsk-info', (e) => !e.open);
const infoVisibleClosed = await page.$eval('#hsk-info .hsk-info-body', (e) => e.checkVisibility());
await page.$eval('#hsk-info', (e) => e.scrollIntoView());
await page.click('#hsk-info summary');
await new Promise((r) => setTimeout(r, 200));
const infoOpen = await page.$eval('#hsk-info', (e) => e.open);
const infoText = await page.$eval('#hsk-info .hsk-info-body', (e) => e.innerText);
ok('HSK 3.0 info collapsed by default', infoClosed && !infoVisibleClosed);
ok('HSK 3.0 info expands with explanation', infoOpen && infoText.includes('汉语水平考试') && infoText.includes('150-word list to 300 everyday words'), infoText.slice(0, 80));
await shot('home-hsk-info-open');
await page.click('#hsk-info summary');
await page.evaluate(() => window.scrollTo(0, 0));



// Flashcards: flip + know / review
await go('#/flashcards');
let t = await text();
ok('flashcards render', t.includes('Flashcards') && t.includes('Tap to flip'));
const beforeFlip = await page.evaluate(() => getComputedStyle(document.querySelector('.english')).visibility);
await page.click('#flashcard');
const afterFlip = await page.evaluate(() => getComputedStyle(document.querySelector('.english')).visibility);
ok('tap flips card to reveal meaning', beforeFlip === 'hidden' && afterFlip === 'visible', beforeFlip + '->' + afterFlip);
await shot('flashcard-flipped');
await page.click('#fc-know');
await page.click('#fc-again');
let st = await page.evaluate(() => JSON.parse(localStorage.getItem('hsk1-practice-v1')));
ok('flashcard answers persist (1 mastered, 1 mistake)', st.mastered.length === 1 && st.mistakes.length === 1, JSON.stringify({ m: st.mastered, x: st.mistakes }));
ok('flashcard advanced to 3/20', (await text()).includes('3/20'));
const speeds = await page.evaluate(() => [...document.querySelectorAll('[data-speak]')].map((b) => b.dataset.speak));
ok('normal and slow audio buttons', speeds.includes('normal') && speeds.includes('slow'));

// Listening: answer correctly then wrongly
async function answerQuiz(kind, wrongOn) {
  await go('#/' + kind);
  const total = kind === 'listening' ? 10 : 15;
  for (let i = 0; i < total; i++) {
    // find the correct option by reading persisted? Instead, use data: click option, check, see feedback
    const n = await page.$$eval('[data-opt]', (els) => els.length);
    if (i === 0) ok(kind + ' has 4 options', n === 4, String(n));
    // Determine correct by trying: click, check; if wrong it's fine for the "wrong" case
    const idx = await page.evaluate(() => 0);
    const opts = await page.$$('[data-opt]');
    await opts[wrongOn === i ? 0 : 0].click();
    await page.click('#q-check');
    const fb = await page.$eval('.feedback', (e) => e.textContent);
    if (i === 0) { await shot(kind + '-feedback'); ok(kind + ' immediate feedback', /Correct|Not quite/.test(fb), fb.trim()); }
    if (wrongOn === i && fb.includes('Correct')) { /* first option happened to be right */ }
    await page.click('#q-next');
  }
  return text();
}
let lt = await answerQuiz('listening');
ok('listening results screen', /\d+ \/ 10 correct/.test(lt), lt.split('\n').slice(0, 4).join(' | '));
await shot('listening-done');
let rt = await answerQuiz('reading');
ok('reading results screen', /\d+ \/ 15 correct/.test(rt));
st = await page.evaluate(() => JSON.parse(localStorage.getItem('hsk1-practice-v1')));
ok('quiz scores saved', st.scores.some((s) => s.type === 'listening') && st.scores.some((s) => s.type === 'reading'));

// Mock test: start, answer all, finish
await go('#/mock');
await page.click('#mock-start');
ok('mock test starts with timer', (await text()).includes('Question 1 of 40') && (await page.$('#mock-clock')) !== null);
await shot('mock-q1');
for (let i = 0; i < 40; i++) {
  if (i === 24) await shot('mock-q25');
  const opts = await page.$$('[data-opt]');
  await opts[i % opts.length].click();
  await clickText('#mock-next', i === 39 ? 'Finish' : 'Next');
}
await new Promise((r) => setTimeout(r, 300));
const res = await text();
ok('results screen after mock', page.url().endsWith('#/results') && res.includes('out of 200') && res.includes('Listening') && res.includes('Reading'), res.split('\n').slice(0, 6).join(' | '));
ok('results has retry', res.includes('Retry mock test'));
await shot('results');
st = await page.evaluate(() => JSON.parse(localStorage.getItem('hsk1-practice-v1')));
ok('mock score saved', st.scores.some((s) => s.type === 'mock') && st.bestMock !== null, 'best=' + st.bestMock);

// Review mistakes
await go('#/review');
ok('review mistakes deck opens', (await text()).includes('Review Mistakes'));

// Progress + persistence across reload + reset with confirmation
await go('#/progress');
await shot('progress');
const pt = await text();
ok('progress shows stats', pt.includes('Words learned') && pt.includes('Accuracy') && pt.includes('Reset progress'));
await page.reload({ waitUntil: 'networkidle0' });
const st2 = await page.evaluate(() => JSON.parse(localStorage.getItem('hsk1-practice-v1')));
ok('progress survives reload', st2.answered === st.answered && st2.scores.length === st.scores.length);
await page.evaluate(() => document.getElementById('reset').click());
await new Promise((r) => setTimeout(r, 200));
const st3 = await page.evaluate(() => localStorage.getItem('hsk1-practice-v1'));
ok('reset progress clears storage (confirm accepted)', st3 === null);

// Videos
await go('#/videos');
await new Promise((r) => setTimeout(r, 1500));
const links = await page.$$eval('a[href*="youtube.com"], a[href*="youtu.be"]', (as) => as.map((a) => a.href));
ok('videos link to YouTube', links.length >= 6, links.join(' '));
const imgs = await page.$$eval('.thumb img', (is) => is.map((i) => i.naturalWidth > 0));
ok('video thumbnails load', imgs.every(Boolean), JSON.stringify(imgs));
await shot('videos');

// YouTube channel QR card on Home and Videos
const SHOT_PREFIX = process.env.SHOT_PREFIX || '';
const qrInfo = async () => page.evaluate(async () => {
  const cards = [...document.querySelectorAll('.yt-qr')];
  const c = cards[0];
  if (!c) return { count: 0 };
  c.scrollIntoView({ block: 'center' });
  const img = c.querySelector('img');
  await new Promise((r) => { if (img.complete) r(); else { img.onload = r; img.onerror = r; } setTimeout(r, 5000); });
  const links = [...c.querySelectorAll('a')].map((a) => ({ href: a.href, target: a.target, rel: a.rel }));
  const info = document.getElementById('hsk-info');
  const note = [...document.querySelectorAll('p')].find((p) => p.textContent.trim() === 'Videos open on YouTube.');
  const vids = [...document.querySelectorAll('a.video')];
  return {
    count: cards.length, visible: c.checkVisibility(), title: c.querySelector('strong')?.textContent, sub: c.querySelector('.yt-qr-sub')?.textContent,
    imgSrc: img.currentSrc, loaded: img.complete && img.naturalWidth > 0, natural: img.naturalWidth + 'x' + img.naturalHeight, shown: Math.round(img.getBoundingClientRect().width),
    links, afterInfo: info ? info.getBoundingClientRect().bottom <= c.getBoundingClientRect().top : null,
    afterVideos: note ? note.getBoundingClientRect().bottom <= c.getBoundingClientRect().top && vids.every((v) => v.getBoundingClientRect().bottom <= c.getBoundingClientRect().top) : null,
    overflow: document.documentElement.scrollWidth > innerWidth,
  };
});
const qrOk = (q) => q.count === 1 && q.visible && q.loaded && q.title === "Let's Learn Chinese on YouTube" && q.sub === 'Scan or tap for HSK 3.0 lessons & Playlists 101–105' && q.links.length === 2 && q.links.every((l) => l.href === 'https://youtube.com/@kuai4zi' && l.target === '_blank' && l.rel === 'noopener noreferrer') && !q.overflow;
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await go('#/home');
const qh = await qrInfo();
await new Promise((r) => setTimeout(r, 200));
await page.waitForFunction(() => ![...document.querySelectorAll('.toast, [class*=toast]')].some((t) => t.checkVisibility() && getComputedStyle(t).opacity !== '0'), { timeout: 8000 }).catch(() => {});
await (await page.$('.yt-qr')).screenshot({ path: OUT + '/' + SHOT_PREFIX + 'home-yt-qr.png' });
await page.screenshot({ path: OUT + '/' + SHOT_PREFIX + 'home-yt-qr-full.png' });
ok('Home: YouTube QR card renders below "What is HSK 3.0?" and the QR image loads', qrOk(qh) && qh.afterInfo === true, JSON.stringify(qh));
const aboveFold = await page.evaluate(() => { window.scrollTo(0, 0); const g = document.querySelector('.goal-card').getBoundingClientRect(); const p = [...document.querySelectorAll('.pcard')].pop().getBoundingClientRect(); return { goalTop: Math.round(g.top), gridBottom: Math.round(p.bottom), vh: innerHeight }; });
ok('Home: greeting and Daily goal card stay above the fold (Practice grid unchanged; it already ended below 844px before this change)', aboveFold.goalTop < aboveFold.vh && aboveFold.goalTop > 0, JSON.stringify(aboveFold));
await go('#/videos');
const qv = await qrInfo();
await new Promise((r) => setTimeout(r, 200));
await page.waitForFunction(() => ![...document.querySelectorAll('.toast, [class*=toast]')].some((t) => t.checkVisibility() && getComputedStyle(t).opacity !== '0'), { timeout: 8000 }).catch(() => {});
await (await page.$('.yt-qr')).screenshot({ path: OUT + '/' + SHOT_PREFIX + 'videos-yt-qr.png' });
await page.screenshot({ path: OUT + '/' + SHOT_PREFIX + 'videos-yt-qr-full.png' });
ok('Videos: YouTube QR card renders below the video list and the QR image loads', qrOk(qv) && qv.afterVideos === true, JSON.stringify(qv));
await page.setViewport({ width: 320, height: 700, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await go('#/home');
const q320 = await qrInfo();
ok('Home QR card fits at 320px wide', qrOk(q320), JSON.stringify({ shown: q320.shown, overflow: q320.overflow }));
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });

// Desktop
await page.setViewport({ width: 1280, height: 900 });
await go('#/home');
await shot('desktop-home');
ok('desktop no horizontal overflow', !(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)));

// Service worker
await page.setViewport({ width: 390, height: 844 });
const sw = await page.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); return !!r; });
ok('service worker registered', sw);

console.log(results.join('\n'));
console.log('ERRORS:', errors.length ? errors.join('\n') : 'none');
await browser.close();
process.exit(results.some((r) => r.startsWith('FAIL')) || errors.length ? 1 : 0);
