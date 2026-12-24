import './style.css';
import {
  WORDS, DAILY_GOAL, type Word, type Question, type ProgressState, type StorageLike,
  loadState, saveState, resetState, recordWord, recordScore, currentStreak, todayCount, accuracy,
  makeQuestion, pickQuizWords, makeMockTest, scoreTest, shortMeaning, formatClock, dayKey, sanitizeState,
} from './logic';
import { speak, stopSpeaking, speechSupported, playJohnClip, toggleGreetingClip, setSpeechLang, JOHN_CLIPS, type Speed } from './speech';
import {
  displayHanzi, speechLang, listLessons, lessonWords, searchWords, parsePinyinTones,
  loadSettings, saveSettings, makeBackup, backupFilename, parseBackup, type DisplaySettings,
} from './phase1';
import {
  LEVELS, ALL_HSK_TOTAL_WORDS, getLevelMeta, levelProgress, levelReadiness,
  loadActiveLevel, saveActiveLevel, loadLevelWords, getCachedLevelWords, getWordById,
  loadLevelGuides, getCachedLevelGuides, findExampleForWord,
  previewIntervals, reviewSrsWord, dueCount, buildSrsDeck,
  type HskLevel, type LessonGuide, type ExampleSentence, type SrsRating,
} from './phase2';
import { VIDEOS, CHANNEL_URL, SERIES_PLAYLIST_URL, watchUrl, thumbUrl } from './videos';

const storage: StorageLike | null = (() => { try { const s = window.localStorage; s.getItem('x'); return s; } catch { return null; } })();
let state: ProgressState = loadState(storage);
const save = () => saveState(storage, state);

let settings: DisplaySettings = loadSettings(storage);
const savePrefs = () => saveSettings(storage, settings);
setSpeechLang(speechLang(settings.script));

let activeLevel: HskLevel = loadActiveLevel(storage);
const app = document.getElementById('app')!;

// Kick off HSK 1 guides preload quietly in the background (tiny file, non-blocking)
void loadLevelGuides(1).catch(() => {});

// ---------- helpers ----------
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const LETTERS = ['A', 'B', 'C', 'D'];

const hz = (w: Pick<Word, 'hanzi' | 'traditional'>) => displayHanzi(w, settings.script);
const zhLang = () => (settings.script === 'trad' ? 'zh-Hant' : 'zh-Hans');
function py(pinyin: string): string {
  if (!settings.toneColors) return esc(pinyin);
  return parsePinyinTones(pinyin).map((p) => (p.tone === null ? esc(p.text) : `<span class="tone tone-${p.tone}">${esc(p.text)}</span>`)).join('');
}

function activeWords(): Word[] {
  return getCachedLevelWords(activeLevel) ?? WORDS;
}
function activeMeta() {
  return getLevelMeta(activeLevel);
}

function scriptToggle(): string {
  const b = (v: 'simp' | 'trad', label: string, aria: string) =>
    `<button type="button" class="seg-btn ${settings.script === v ? 'on' : ''}" data-script="${v}" aria-pressed="${settings.script === v}" aria-label="${aria}">${label}</button>`;
  return `<div class="seg" role="group" aria-label="Character script">${b('simp', '简', 'Simplified characters')}${b('trad', '繁', 'Traditional characters')}</div>`;
}
function switchToggle(id: string, label: string, on: boolean): string {
  return `<button type="button" class="switch-btn ${on ? 'on' : ''}" id="${id}" role="switch" aria-checked="${on}"><span class="switch-dot" aria-hidden="true"></span><span>${label}</span></button>`;
}
function displayPrefsBar(extra = ''): string {
  return `<div class="prefs" aria-label="Display settings">${scriptToggle()}${switchToggle('tone-toggle', 'Tone colors', settings.toneColors)}${extra}</div>`;
}
function bindDisplayPrefs(rerender: () => void) {
  app.querySelectorAll<HTMLButtonElement>('[data-script]').forEach((b) => b.addEventListener('click', () => {
    settings.script = b.dataset.script === 'trad' ? 'trad' : 'simp';
    setSpeechLang(speechLang(settings.script));
    savePrefs();
    rerender();
  }));
  document.getElementById('tone-toggle')?.addEventListener('click', () => { settings.toneColors = !settings.toneColors; savePrefs(); rerender(); });
  document.getElementById('pinyin-toggle')?.addEventListener('click', () => { settings.hidePinyin = !settings.hidePinyin; savePrefs(); rerender(); });
}

function levelSwitcher(): string {
  const meta = activeMeta();
  const pills = LEVELS.map((l) =>
    `<button type="button" class="level-pill ${l.level === activeLevel ? 'on' : ''}" data-level="${l.level}" aria-pressed="${l.level === activeLevel}"><span>HSK ${l.level}</span><small>${l.wordCount}</small></button>`
  ).join('');
  return `<div class="level-bar" role="group" aria-label="HSK level">${pills}</div>
    <div class="level-sub"><span><strong>${meta.title}</strong> · ${esc(meta.subtitle)}</span><span>${meta.wordCount} words · ${meta.cefr}</span></div>`;
}

function ensureLevelLoaded(level: HskLevel, onReady: () => void, tab?: Tab) {
  const wordsCached = getCachedLevelWords(level);
  const guidesNeeded = Boolean(getLevelMeta(level).guidesFile) && !getCachedLevelGuides(level);
  if (wordsCached && !guidesNeeded) {
    onReady();
    return;
  }
  if (!wordsCached) {
    render(`<div class="card loading-card"><strong>Loading HSK ${level}…</strong><p class="muted small">Fetching ${getLevelMeta(level).wordCount} verified words</p></div>`, tab);
  } else {
    onReady();
  }
  Promise.all([
    wordsCached ? Promise.resolve(wordsCached) : loadLevelWords(level),
    guidesNeeded ? loadLevelGuides(level).catch(() => [] as LessonGuide[]) : Promise.resolve([]),
  ]).then(() => {
    if (activeLevel === level) onReady();
  }).catch(() => {
    if (activeLevel === level) toast(`Could not load HSK ${level} right now.`);
  });
}

function bindLevelSwitcher(rerender: () => void, tab?: Tab) {
  app.querySelectorAll<HTMLButtonElement>('[data-level]').forEach((b) => b.addEventListener('click', () => {
    const lvl = Number(b.dataset.level) as HskLevel;
    if (lvl < 1 || lvl > 6 || lvl === activeLevel) return;
    activeLevel = lvl;
    saveActiveLevel(storage, activeLevel);
    lessonQuery = '';
    flash = null;
    srsSession = null;
    quiz = null;
    ensureLevelLoaded(activeLevel, rerender, tab);
  }));
}

// Lesson scope for Flashcards / Listening / Reading launched from a lesson (null = all words in active level).
let sessionLesson: number | null = null;
function lessonFromHash(): number | null {
  const q = location.hash.split('?')[1] || '';
  const n = Number(new URLSearchParams(q).get('lesson'));
  const max = activeMeta().lessonCount;
  return Number.isInteger(n) && n >= 1 && n <= max ? n : null;
}
function scopePool(): readonly Word[] {
  const pool = activeWords();
  return sessionLesson ? lessonWords(sessionLesson, pool) : pool;
}
function scopeLabel(): string {
  return sessionLesson ? ` · ${activeMeta().title} L${sessionLesson}` : ` · ${activeMeta().title}`;
}
function backTo(): string {
  return sessionLesson ? `#/lesson/${sessionLesson}` : '#/practice';
}

const icons: Record<string, string> = {
  home: '<svg viewBox="0 0 24 24"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/></svg>',
  target: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.2"/></svg>',
  play: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M10 8.5v7l6-3.5z" fill="currentColor"/></svg>',
  playSolid: '<svg viewBox="0 0 24 24"><path d="M8 5.5v13l10.5-6.5z" fill="currentColor" stroke="none"/></svg>',
  chart: '<svg viewBox="0 0 24 24"><path d="M4 20h16"/><path d="M7 20v-6"/><path d="M12 20V8"/><path d="M17 20v-9"/></svg>',
  cards: '<svg viewBox="0 0 24 24"><path d="m12 3 9 5-9 5-9-5z"/><path d="m3 12.5 9 5 9-5"/></svg>',
  headphones: '<svg viewBox="0 0 24 24"><path d="M4 14v-2a8 8 0 0 1 16 0v2"/><rect x="3" y="14" width="4" height="6" rx="1.5"/><rect x="17" y="14" width="4" height="6" rx="1.5"/></svg>',
  book: '<svg viewBox="0 0 24 24"><path d="M12 6c-2-1.5-5-2-9-1.5v14c4-.5 7 0 9 1.5 2-1.5 5-2 9-1.5v-14C17 4 14 4.5 12 6z"/><path d="M12 6v14"/></svg>',
  trophy: '<svg viewBox="0 0 24 24"><path d="M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M7 6H4a3 3 0 0 0 3 4"/><path d="M17 6h3a3 3 0 0 1-3 4"/><path d="M12 14v4"/><path d="M8 20h8"/></svg>',
  speaker: '<svg viewBox="0 0 24 24"><path d="M4 9.5v5h3.5L12 18V6L7.5 9.5z"/><path d="M15.5 9a4 4 0 0 1 0 6"/><path d="M18 6.5a7.5 7.5 0 0 1 0 11"/></svg>',
  close: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  flip: '<svg viewBox="0 0 24 24"><path d="M3 12a9 9 0 0 1 15.5-6.2L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-15.5 6.2L3 16"/><path d="M3 21v-5h5"/></svg>',
  clock: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
  yt: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M10 8.5v7l6-3.5z" fill="currentColor"/></svg>',
};
const icon = (n: string, cls = '') => `<span class="ico ${cls}" aria-hidden="true">${icons[n]}</span>`;

type Tab = 'home' | 'practice' | 'videos' | 'progress';
function nav(active: Tab): string {
  const item = (t: Tab, label: string, ic: string) =>
    `<a href="#/${t}" class="nav-item ${active === t ? 'active' : ''}" ${active === t ? 'aria-current="page"' : ''}>${icon(ic)}<span>${label}</span></a>`;
  return `<nav class="tabbar" aria-label="Primary">${item('home', 'Home', 'home')}${item('practice', 'Practice', 'target')}${item('videos', 'Videos', 'play')}${item('progress', 'Progress', 'chart')}</nav>`;
}

function topbar(title: string, right = '', back = '#/home'): string {
  return `<header class="topbar"><a class="round-btn" href="${back}" aria-label="Close">${icon('close')}</a><h1>${esc(title)}</h1><div class="top-right">${right}</div></header>`;
}

function progressBar(done: number, total: number): string {
  const pct = total ? Math.min(100, Math.round((done / total) * 100)) : 0;
  return `<div class="pbar"><div style="width:${pct}%"></div></div>`;
}

let toastTimer = 0;
function toast(msg: string) {
  let el = document.getElementById('toast');
  if (!el) { el = document.createElement('div'); el.id = 'toast'; document.body.appendChild(el); }
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el!.classList.remove('show'), 2800);
}

/** Plays Mandarin pronunciation: uses John's clip when available, otherwise Web Speech. */
function playWord(w: Word, speed: Speed = 'normal') {
  if (JOHN_CLIPS[w.hanzi]) { if (playJohnClip(w.hanzi, speed)) return; }
  const ok = speak(hz(w), speed);
  if (!ok) toast('Audio isn’t available in this browser — practice with the pinyin shown.');
}

function playText(text: string, speed: Speed = 'normal') {
  const ok = speak(text, speed);
  if (!ok) toast('Audio isn’t available in this browser — practice with the pinyin shown.');
}

/** Toggles John's recorded Home welcome clip (tap to play, tap again to stop). */
function playGreeting() {
  const setPlaying = (on: boolean) => {
    const btn = document.getElementById('greet-audio');
    if (!btn) return;
    btn.classList.toggle('playing', on);
    btn.setAttribute('aria-pressed', String(on));
    btn.setAttribute('aria-label', on ? "Stop John's welcome message" : "Play John's welcome message");
    btn.querySelector('.ico-speaker')?.classList.toggle('hidden', on);
    btn.querySelector('.ico-pause')?.classList.toggle('hidden', !on);
  };
  const res = toggleGreetingClip(() => setPlaying(true), () => setPlaying(false));
  if (res === 'stopped') setPlaying(false);
  else if (res === 'unavailable') { setPlaying(false); toast('Audio isn’t available in this browser.'); }
}

function speedButtons(id: string): string {
  return `<div class="speeds"><button class="chip-btn" data-speak="normal" data-word="${id}">${icon('speaker')} Normal</button><button class="chip-btn" data-speak="slow" data-word="${id}">${icon('speaker')} Slow 0.8×</button></div>${!speechSupported() ? '<p class="muted small">Audio isn’t supported in this browser. Use the pinyin to practice.</p>' : ''}`;
}

function bindSpeak(root: ParentNode = app) {
  root.querySelectorAll<HTMLElement>('[data-speak]').forEach((b) => b.addEventListener('click', () => {
    const w = getWordById(Number(b.dataset.word));
    if (w) playWord(w, (b.dataset.speak as Speed) || 'normal');
  }));
  root.querySelectorAll<HTMLElement>('[data-speak-text]').forEach((b) => b.addEventListener('click', (e) => {
    e.stopPropagation();
    const txt = b.dataset.speakText;
    if (txt) playText(txt, 'normal');
  }));
}

function srsBannerHtml(): string {
  const today = dayKey();
  const levelDue = dueCount(state, today, activeLevel);
  const allDue = dueCount(state, today);
  const badgeText = levelDue > 0 ? `Due today · ${levelDue}` : 'All caught up';
  const sub = levelDue > 0
    ? `${levelDue} ${activeMeta().title} word${levelDue === 1 ? '' : 's'} ready for spaced review` + (allDue > levelDue ? ` (${allDue} across all levels)` : '')
    : `Start a smart session to schedule ${activeMeta().title} reviews (1d → 3d → 7d → 14d → 30d)`;
  return `<section class="card srs-banner" id="srs-banner">
    <div class="srs-banner-left">
      <span class="srs-badge ${levelDue === 0 ? 'clear' : ''}" id="due-today-badge">${badgeText}</span>
      <h3>Smart Review (SRS)</h3>
      <p>${sub}</p>
    </div>
    <a class="btn btn-primary srs-go" href="#/srs">${levelDue > 0 ? 'Review now' : 'Start SRS'}</a>
  </section>`;
}

function exampleBlockHtml(ex: ExampleSentence, compact = false): string {
  const text = settings.script === 'trad' ? ex.traditional : ex.hanzi;
  const pyHtml = settings.hidePinyin ? '' : `<div class="ex-py">${py(ex.pinyin)}</div>`;
  if (compact) {
    return `<div class="card-ex">
      <div class="card-ex-top">
        <span class="card-ex-label">Example</span>
        <button type="button" class="ex-audio" data-speak-text="${esc(text)}" aria-label="Play example sentence">${icon('speaker')}</button>
      </div>
      <div class="ex-zh" lang="${zhLang()}">${esc(text)}</div>
      ${pyHtml}
      <div class="ex-en">${esc(ex.english)}</div>
    </div>`;
  }
  return `<div class="ex-item">
    <div class="ex-body">
      <div class="ex-zh" lang="${zhLang()}">${esc(text)}</div>
      ${pyHtml}
      <div class="ex-en">${esc(ex.english)}</div>
    </div>
    <button type="button" class="ex-audio" data-speak-text="${esc(text)}" aria-label="Play example sentence">${icon('speaker')}</button>
  </div>`;
}

function render(html: string, tab?: Tab) {
  app.innerHTML = `<div class="screen ${tab ? 'with-tabs' : ''}">${html}</div>${tab ? nav(tab) : ''}`;
  window.scrollTo(0, 0);
}

// ---------- Home ----------
function renderHome() {
  const today = todayCount(state);
  const streak = currentStreak(state);
  const goalLeft = Math.max(0, DAILY_GOAL - today);
  const meta = activeMeta();
  const levelDue = dueCount(state, dayKey(), activeLevel);
  render(`
    <header class="brand">
      <div class="brand-logo" aria-hidden="true">中</div>
      <div class="brand-text"><strong>Let's Learn Chinese</strong><span>一起学中文</span></div>
      <div class="avatar" aria-hidden="true">J</div>
    </header>
    <section class="greet"><div class="greet-row"><button class="greet-word" id="greet-word" lang="zh-Hant" aria-label="你好，我是約翰。跟我一起學中文吧。 Play in John's voice"><span class="greet-line">你好，我是約翰。</span><span class="greet-line">跟我一起學中文吧。</span></button><button class="greet-audio" id="greet-audio" aria-label="Play John's welcome message" aria-pressed="false">${icon('speaker', 'ico-speaker')}<span class="ico ico-pause hidden" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="6" y="5" width="4" height="14" rx="1" fill="currentColor"/><rect x="14" y="5" width="4" height="14" rx="1" fill="currentColor"/></svg></span></button></div><p>Ready for today's practice?</p></section>
    <section class="goal-card">
      <div class="goal-top"><span>Daily goal</span><span class="streak-pill">🔥 ${streak}-day streak</span></div>
      <div class="goal-num">${Math.min(today, DAILY_GOAL)} <small>/ ${DAILY_GOAL} words</small></div>
      <div class="goal-bar"><div style="width:${Math.min(100, (today / DAILY_GOAL) * 100)}%"></div></div>
      <div class="goal-foot">${goalLeft ? `${goalLeft} more word${goalLeft === 1 ? '' : 's'} to reach today's goal` : "Today's goal complete! 太棒了"}</div>
    </section>
    ${levelSwitcher()}
    ${srsBannerHtml()}
    <h2 class="section-title">Practice · ${meta.title}</h2>
    <div class="grid">
      ${practiceCard('#/flashcards', 'cards', 'red', 'Flashcards', '单词卡', `${DAILY_GOAL} words today`)}
      ${practiceCard('#/srs', 'flip', 'amber', 'Smart Review', '间隔复习', levelDue ? `${levelDue} due today` : '1d → 30d SRS')}
      ${practiceCard('#/listening', 'headphones', 'blue', 'Listening', '听力', '10 questions')}
      ${practiceCard('#/reading', 'book', 'green', 'Reading', '阅读', '15 questions')}
      ${practiceCard('#/videos', 'play', 'amber', 'Videos', '视频', 'New lessons')}
      ${practiceCard('#/mock', 'trophy', 'amber', 'Mock Test', '模拟考试', `40 questions · ${meta.title}`)}
      ${practiceCard('#/progress', 'chart', 'red', 'Progress', '我的进步', `${state.mistakes.length} to review`)}
      ${practiceCard('#/lessons', 'book', 'blue', 'Lessons', '课程', `${meta.lessonCount} lessons · search`)}
    </div>
    ${displayPrefsBar()}
    <details class="hsk-info" id="hsk-info">
      <summary><span class="hsk-info-q" aria-hidden="true">?</span><span>What is HSK 3.0?</span><span class="hsk-info-chev" aria-hidden="true">›</span></summary>
      <div class="hsk-info-body">
        <p><strong>What is HSK?</strong> HSK (汉语水平考试) is China's official standardized exam for Mandarin learners.</p>
        <p><strong>Why HSK 3.0?</strong> The updated HSK 3.0 standard expands Level 1 from the older 150-word list to 300 everyday words—and this app covers all 6 core levels (${ALL_HSK_TOTAL_WORDS.toLocaleString()} verified words across HSK 1–6) so you can grow step by step.</p>
      </div>
    </details>
    ${youtubeQrCard()}`, 'home');
  document.getElementById('greet-word')?.addEventListener('click', playGreeting);
  document.getElementById('greet-audio')?.addEventListener('click', playGreeting);
  bindLevelSwitcher(renderHome, 'home');
  bindDisplayPrefs(renderHome);
}

function youtubeQrCard(): string {
  const YT = "https://youtube.com/@kuai4zi";
  return `<section class="yt-qr card" aria-label="Let's Learn Chinese on YouTube">
      <a class="yt-qr-img" href="${YT}" target="_blank" rel="noopener noreferrer" aria-label="Open Let's Learn Chinese on YouTube"><img src="./youtube-qr.png" width="112" height="112" alt="QR code for youtube.com/@kuai4zi" decoding="async"></a>
      <div class="yt-qr-text"><strong>Let's Learn Chinese on YouTube</strong><span class="yt-qr-sub">Scan or tap for HSK 3.0 lessons &amp; Playlists 101–105</span><a class="yt-qr-link" href="${YT}" target="_blank" rel="noopener noreferrer">${icon('yt')} youtube.com/@kuai4zi</a></div>
    </section>`;
}

function practiceCard(href: string, ic: string, tone: string, title: string, zh: string, sub: string): string {
  return `<a class="pcard" href="${href}"><div class="pcard-ico ${tone}">${icon(ic)}</div><strong>${title}</strong><span class="zh">${zh}</span><small>${sub}</small></a>`;
}

function renderPracticeHub() {
  const meta = activeMeta();
  const levelDue = dueCount(state, dayKey(), activeLevel);
  render(`
    <h1 class="page-title">Practice</h1><p class="page-sub zh-line">练习 · Pick a practice mode</p>
    ${levelSwitcher()}
    ${srsBannerHtml()}
    <div class="grid">
      ${practiceCard('#/flashcards', 'cards', 'red', 'Flashcards', '单词卡', `${DAILY_GOAL} words today`)}
      ${practiceCard('#/srs', 'flip', 'amber', 'Smart Review', '间隔复习', levelDue ? `${levelDue} due today` : '1d → 30d SRS')}
      ${practiceCard('#/listening', 'headphones', 'blue', 'Listening', '听力', '10 questions')}
      ${practiceCard('#/reading', 'book', 'green', 'Reading', '阅读', '15 questions')}
      ${practiceCard('#/mock', 'trophy', 'amber', 'Mock Test', '模拟考试', `40 questions · ${meta.title}`)}
      ${practiceCard('#/lessons', 'book', 'blue', 'Lessons', '课程', `${meta.lessonCount} lessons · search`)}
    </div>
    <p class="muted small scope-note">Flashcards, Listening, and Reading use <strong>All ${meta.wordCount} ${meta.title} words</strong> here. To practice one lesson, open <a href="#/lessons">Lessons</a>.</p>
    ${displayPrefsBar()}
    ${state.mistakes.length ? `<a class="btn btn-outline review-link" href="#/review">Review mistakes (${state.mistakes.length})</a>` : ''}`, 'practice');
  bindLevelSwitcher(renderPracticeHub, 'practice');
  bindDisplayPrefs(renderPracticeHub);
}

// ---------- Flashcards ----------
interface FlashSession { deck: Word[]; index: number; flipped: boolean; known: number; again: number; review: boolean; lesson: number | null; level: HskLevel; }
let flash: FlashSession | null = null;

function buildDeck(review: boolean): Word[] {
  const pool = activeWords();
  if (review) {
    const knownWords = state.mistakes.map((id) => getWordById(id)).filter((w): w is Word => Boolean(w));
    return knownWords.length ? knownWords : pool.filter((w) => state.mistakes.includes(w.id));
  }
  if (sessionLesson) return lessonWords(sessionLesson, pool);
  return pickQuizWords(DAILY_GOAL, state, pool);
}

function startFlash(review: boolean) {
  flash = { deck: buildDeck(review), index: 0, flipped: false, known: 0, again: 0, review, lesson: review ? null : sessionLesson, level: activeLevel };
  renderFlash();
}

function renderFlash() {
  if (!flash) return startFlash(false);
  const title = flash.review ? 'Review Mistakes' : `Flashcards${scopeLabel()}`;
  const back = flash.review ? '#/progress' : backTo();
  if (!flash.deck.length) {
    render(`${topbar(title, '', back)}<div class="card center empty"><h2>All caught up! 太棒了</h2><p class="muted">No missed words waiting for review.</p><a class="btn btn-primary" href="#/practice">Back to Practice</a></div>`);
    return;
  }
  if (flash.index >= flash.deck.length) {
    render(`
      ${topbar(title, '', back)}
      <div class="card center summary">
        <div class="big-emoji">🎉</div>
        <h2>Session complete!</h2>
        <p class="muted">You reviewed ${flash.deck.length} words · <strong>${flash.known} known</strong>, ${flash.again} to review again.</p>
        <div class="stack">
          <button class="btn btn-primary" id="again-btn">Practice another set</button>
          ${flash.lesson ? `<a class="btn btn-outline" href="#/lesson/${flash.lesson}">Back to Lesson ${flash.lesson}</a>` : ''}
          <a class="btn btn-outline" href="#/home">Back to Home</a>
        </div>
      </div>`);
    document.getElementById('again-btn')?.addEventListener('click', () => startFlash(flash!.review));
    return;
  }
  const w = flash.deck[flash.index];
  const guides = getCachedLevelGuides(activeLevel) ?? [];
  const ex = flash.flipped ? findExampleForWord(w, guides) : null;
  render(`
    ${topbar(title, `<span class="count">${flash.index + 1}/${flash.deck.length}</span>`, back)}
    ${progressBar(flash.index, flash.deck.length)}
    ${displayPrefsBar(switchToggle('pinyin-toggle', 'Hide pinyin', settings.hidePinyin))}
    <div class="fcard ${flash.flipped ? 'flipped' : ''}" id="fcard" role="button" tabindex="0" aria-label="Flip flashcard">
      <div class="fcard-top"><span class="badge">L${w.lesson} · ${esc(w.lessonZh)}</span><span class="muted small">${flash.flipped ? 'Meaning' : 'Tap card to flip'}</span></div>
      <div class="hanzi-xl" lang="${zhLang()}">${esc(hz(w))}</div>
      ${flash.flipped ? `
        ${settings.hidePinyin ? '' : `<div class="pinyin-lg">${py(w.pinyin)}</div>`}
        <div class="english-lg">${esc(shortMeaning(w.english))}</div>
        ${shortMeaning(w.english) !== w.english ? `<p class="muted small">${esc(w.english)}</p>` : ''}
        ${ex ? exampleBlockHtml(ex, true) : ''}
      ` : '<p class="flip-hint">Tap anywhere on the card to reveal</p>'}
    </div>
    ${speedButtons(String(w.id))}
    ${flash.flipped
      ? `<div class="two-actions"><button class="btn btn-soft-red" id="btn-again">Again · 再来</button><button class="btn btn-green" id="btn-know">Know it · 认识</button></div>`
      : `<button class="btn btn-primary" id="btn-flip">${icon('flip')} Flip card</button>`}`);
  bindSpeak();
  bindDisplayPrefs(renderFlash);
  const flip = () => { flash!.flipped = !flash!.flipped; renderFlash(); };
  document.getElementById('fcard')?.addEventListener('click', (e) => { if (!(e.target as HTMLElement).closest('button')) flip(); });
  document.getElementById('fcard')?.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flip(); } });
  document.getElementById('btn-flip')?.addEventListener('click', flip);
  const answer = (known: boolean) => {
    recordWord(state, w.id, known, dayKey());
    save();
    if (known) flash!.known++; else flash!.again++;
    flash!.index++; flash!.flipped = false;
    renderFlash();
  };
  document.getElementById('btn-again')?.addEventListener('click', () => answer(false));
  document.getElementById('btn-know')?.addEventListener('click', () => answer(true));
}

// ---------- Smart Review (SRS) ----------
interface SrsSession { deck: Word[]; index: number; flipped: boolean; reviewed: number; again: number; level: HskLevel; initialDue: number; initialNew: number; }
let srsSession: SrsSession | null = null;

function startSrs() {
  const built = buildSrsDeck(state, activeWords(), dayKey(), 20);
  srsSession = {
    deck: built.words,
    index: 0,
    flipped: false,
    reviewed: 0,
    again: 0,
    level: activeLevel,
    initialDue: built.dueCount,
    initialNew: built.newCount,
  };
  renderSrs();
}

function renderSrs() {
  if (!srsSession || srsSession.level !== activeLevel) return startSrs();
  const s = srsSession;
  const title = `Smart Review · ${activeMeta().title}`;
  if (!s.deck.length) {
    render(`${topbar(title, '', '#/home')}<div class="card center empty"><h2>All caught up! 太棒了</h2><p class="muted">Every word in ${activeMeta().title} is scheduled for future review.</p><a class="btn btn-primary" href="#/home">Back to Home</a></div>`);
    return;
  }
  if (s.index >= s.deck.length) {
    const remainingDue = dueCount(state, dayKey(), activeLevel);
    render(`
      ${topbar(title, '', '#/home')}
      <div class="card center summary">
        <div class="big-emoji">🧠</div>
        <h2>Smart Review complete!</h2>
        <p class="muted">Reviewed ${s.reviewed} ${activeMeta().title} words · <strong>${s.reviewed - s.again} scheduled forward</strong> (1d → 3d → 7d → 14d → 30d).</p>
        <p class="muted small">Due today in ${activeMeta().title}: <strong>${remainingDue}</strong></p>
        <div class="stack">
          <button class="btn btn-primary" id="srs-more">Review another batch</button>
          <a class="btn btn-outline" href="#/progress">See Progress</a>
          <a class="btn btn-outline" href="#/home">Back to Home</a>
        </div>
      </div>`);
    document.getElementById('srs-more')?.addEventListener('click', startSrs);
    return;
  }
  const w = s.deck[s.index];
  const iv = previewIntervals(state.srs?.[w.id]);
  const guides = getCachedLevelGuides(activeLevel) ?? [];
  const ex = s.flipped ? findExampleForWord(w, guides) : null;
  render(`
    ${topbar(title, `<span class="count">${s.index + 1}/${s.deck.length}</span>`, '#/home')}
    ${progressBar(s.index, s.deck.length)}
    ${displayPrefsBar(switchToggle('pinyin-toggle', 'Hide pinyin', settings.hidePinyin))}
    <div class="fcard ${s.flipped ? 'flipped' : ''}" id="srs-card" role="button" tabindex="0" aria-label="Flip smart review card">
      <div class="fcard-top"><span class="badge">${state.srs?.[w.id] ? `Interval · ${state.srs[w.id].intervalDays}d` : 'New SRS card'}</span><span class="muted small">L${w.lesson}</span></div>
      <div class="hanzi-xl" lang="${zhLang()}">${esc(hz(w))}</div>
      ${s.flipped ? `
        ${settings.hidePinyin ? '' : `<div class="pinyin-lg">${py(w.pinyin)}</div>`}
        <div class="english-lg">${esc(shortMeaning(w.english))}</div>
        ${shortMeaning(w.english) !== w.english ? `<p class="muted small">${esc(w.english)}</p>` : ''}
        ${ex ? exampleBlockHtml(ex, true) : ''}
      ` : '<p class="flip-hint">Tap to reveal meaning & rate recall</p>'}
    </div>
    ${speedButtons(String(w.id))}
    ${s.flipped
      ? `<div class="srs-actions">
          <button type="button" class="srs-btn again" data-srs="again"><span>Again</span><small>${iv.again}d</small></button>
          <button type="button" class="srs-btn good" data-srs="good"><span>Good</span><small>${iv.good}d</small></button>
          <button type="button" class="srs-btn easy" data-srs="easy"><span>Easy</span><small>${iv.easy}d</small></button>
        </div>`
      : `<button class="btn btn-primary" id="srs-flip">${icon('flip')} Reveal answer</button>`}`);
  bindSpeak();
  bindDisplayPrefs(renderSrs);
  const flip = () => { s.flipped = !s.flipped; renderSrs(); };
  document.getElementById('srs-card')?.addEventListener('click', (e) => { if (!(e.target as HTMLElement).closest('button')) flip(); });
  document.getElementById('srs-card')?.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flip(); } });
  document.getElementById('srs-flip')?.addEventListener('click', flip);
  app.querySelectorAll<HTMLButtonElement>('[data-srs]').forEach((b) => b.addEventListener('click', () => {
    const rating = b.dataset.srs as SrsRating;
    reviewSrsWord(state, w.id, rating, dayKey());
    save();
    s.reviewed++;
    if (rating === 'again') s.again++;
    s.index++;
    s.flipped = false;
    renderSrs();
  }));
}

// ---------- Listening & Reading Quizzes ----------
interface QuizSession { kind: 'listening' | 'reading'; qs: Question[]; index: number; selected: number | null; checked: boolean; correct: number; wrong: number[]; lesson: number | null; level: HskLevel; }
let quiz: QuizSession | null = null;

function startQuiz(kind: 'listening' | 'reading') {
  const pool = scopePool();
  const levelPool = activeWords();
  const count = Math.min(kind === 'listening' ? 10 : 15, pool.length);
  const qs = pickQuizWords(count, state, pool).map((w) => makeQuestion(w, kind, levelPool, 4));
  quiz = { kind, qs, index: 0, selected: null, checked: false, correct: 0, wrong: [], lesson: sessionLesson, level: activeLevel };
  renderQuiz();
}

function optionButtons(q: Question, selected: number | null, checked: boolean, showPinyin: boolean): string {
  return q.options.map((o, i) => {
    let cls = 'opt';
    if (checked) {
      if (i === q.answer) cls += ' correct';
      else if (i === selected) cls += ' wrong';
    } else if (i === selected) cls += ' selected';
    const label = showPinyin ? esc(shortMeaning(o.english)) : `<span class="opt-hz" lang="${zhLang()}">${esc(hz(o))}</span><span class="opt-en">${esc(shortMeaning(o.english))}</span>`;
    return `<button class="${cls}" data-opt="${i}" ${checked ? 'disabled' : ''}><span class="opt-key">${LETTERS[i]}</span><span class="opt-body">${label}</span></button>`;
  }).join('');
}

function renderQuiz() {
  if (!quiz) return;
  const s = quiz;
  const q = s.qs[s.index];
  const w = q.word;
  const title = s.kind === 'listening' ? 'Listening Quiz' : 'Reading Quiz';
  const prompt = s.kind === 'listening'
    ? `<div class="card center listen-prompt">
        <button class="big-play" data-speak="normal" data-word="${w.id}" aria-label="Play audio">${icon('speaker')}</button>
        <p class="prompt-q">Tap to listen, then choose the word</p>
        ${speedButtons(String(w.id))}
      </div>`
    : `<div class="card center read-prompt">
        <div class="hanzi-xl" lang="${zhLang()}">${esc(hz(w))}</div>
        ${settings.hidePinyin ? '<p class="muted small pinyin-hidden-note">Pinyin hidden · character mode</p>' : `<div class="pinyin-lg">${py(w.pinyin)}</div>`}
        <button class="round-btn small red-soft prompt-audio" data-speak="normal" data-word="${w.id}" aria-label="Play pronunciation">${icon('speaker')}</button></div>`;
  const feedback = s.checked
    ? `<p class="feedback ${s.selected === q.answer ? 'ok' : 'bad'}">${s.selected === q.answer ? 'Correct! 对了' : `Not quite. Answer: ${esc(shortMeaning(w.english))}`} · <span lang="${zhLang()}">${esc(hz(w))}</span> ${s.kind === 'reading' && settings.hidePinyin ? '' : py(w.pinyin)}</p>`
    : '';
  render(`
    ${topbar(title + (s.lesson ? ` · L${s.lesson}` : ` · HSK ${s.level}`), `<span class="count">${s.index + 1}/${s.qs.length}</span>`, s.lesson ? `#/lesson/${s.lesson}` : '#/practice')}
    ${progressBar(s.index, s.qs.length)}
    ${displayPrefsBar(s.kind === 'reading' ? switchToggle('pinyin-toggle', 'Hide pinyin', settings.hidePinyin) : '')}
    ${prompt}
    <div class="options ${s.kind === 'listening' ? 'options-grid' : ''}">${optionButtons(q, s.selected, s.checked, s.kind !== 'listening')}</div>
    ${feedback}
    <div class="bottom-action">
      ${s.checked
        ? `<button class="btn btn-primary" id="q-next">${s.index + 1 === s.qs.length ? 'See results' : 'Next'}</button>`
        : `<button class="btn btn-primary" id="q-check" ${s.selected === null ? 'disabled' : ''}>Check answer</button>`}
    </div>`);
  app.querySelectorAll<HTMLButtonElement>('[data-opt]').forEach((b) => b.addEventListener('click', () => { s.selected = Number(b.dataset.opt); renderQuiz(); }));
  document.getElementById('q-check')?.addEventListener('click', () => {
    if (s.selected === null) return;
    s.checked = true;
    const ok = s.selected === q.answer;
    if (ok) s.correct++; else s.wrong.push(w.id);
    recordWord(state, w.id, ok, dayKey());
    save();
    renderQuiz();
  });
  document.getElementById('q-next')?.addEventListener('click', () => {
    if (s.index + 1 < s.qs.length) { s.index++; s.selected = null; s.checked = false; renderQuiz(); }
    else {
      recordScore(state, { type: s.kind, correct: s.correct, total: s.qs.length, level: s.level, at: new Date().toISOString() }, dayKey());
      save();
      renderQuizResults(s);
    }
  });
  bindSpeak();
  bindDisplayPrefs(renderQuiz);
}

function renderQuizResults(s: QuizSession) {
  const pct = Math.round((s.correct / s.qs.length) * 100);
  const title = s.kind === 'listening' ? 'Listening Quiz' : 'Reading Quiz';
  render(`
    ${topbar(`${title} Results`, '', '#/practice')}
    <div class="card center summary">
      <div class="score-ring" style="--pct:${pct}%"><div><strong>${pct}%</strong><span>${s.correct}/${s.qs.length}</span></div></div>
      <h2>${pct >= 80 ? 'Great job! 太棒了' : pct >= 60 ? 'Good progress! 不错' : 'Keep going! 加油'}</h2>
      <p class="muted">${s.wrong.length ? `${s.wrong.length} missed word${s.wrong.length === 1 ? '' : 's'} added to your review queue.` : 'Every single answer correct!'}</p>
      <div class="stack">
        ${s.wrong.length ? '<a class="btn btn-primary" href="#/review">Review mistakes</a>' : `<button class="btn btn-primary" id="retry-q">Try another ${title}</button>`}
        ${s.lesson ? `<a class="btn btn-outline" href="#/lesson/${s.lesson}">Back to Lesson ${s.lesson}</a>` : ''}
        <a class="btn btn-outline" href="#/home">Back to Home</a>
      </div>
    </div>`);
  document.getElementById('retry-q')?.addEventListener('click', () => startQuiz(s.kind));
}

// ---------- Timed HSK Mock Test ----------
const MOCK_SECONDS = 35 * 60;
interface MockSession { qs: Question[]; answers: (number | null)[]; index: number; startedAt: number; remaining: number; timer: number | null; finished: boolean; level: HskLevel; }
let mock: MockSession | null = null;
let lastMockBreakdown: ReturnType<typeof scoreTest> | null = null;

function stopMockTimer() { if (mock?.timer) { clearInterval(mock.timer); mock.timer = null; } }

function renderMockIntro() {
  const meta = activeMeta();
  render(`
    ${topbar(`${meta.title} Mock Test`, '', '#/practice')}
    ${levelSwitcher()}
    <div class="card mock-intro">
      <span class="badge">Exam simulation · ${meta.title}</span>
      <h2>${meta.title} Practice Exam</h2>
      <p class="muted">Follows the real HSK 200-point format: 20 Listening + 20 Reading questions, scored out of 200 (120 to pass).</p>
      <ul class="facts">
        <li><strong>40 questions</strong> · 20 Listening, 20 Reading</li>
        <li><strong>35-minute timer</strong> · you can submit anytime</li>
        <li><strong>Instant review</strong> · missed words join your review queue</li>
      </ul>
      <button class="btn btn-primary" id="start-mock">Start ${meta.title} Mock Test</button>
    </div>`);
  bindLevelSwitcher(renderMockIntro);
  document.getElementById('start-mock')?.addEventListener('click', startMock);
}

function startMock() {
  stopMockTimer();
  const qs = makeMockTest(20, Math.random, activeWords());
  mock = { qs, answers: qs.map(() => null), index: 0, startedAt: Date.now(), remaining: MOCK_SECONDS, timer: null, finished: false, level: activeLevel };
  mock.timer = window.setInterval(() => {
    if (!mock || mock.finished) return stopMockTimer();
    mock.remaining = MOCK_SECONDS - Math.floor((Date.now() - mock.startedAt) / 1000);
    const el = document.getElementById('mock-clock');
    if (el) el.textContent = formatClock(mock.remaining);
    if (mock.remaining <= 0) finishMock();
  }, 500);
  renderMock();
}

function finishMock() {
  if (!mock || mock.finished) return;
  mock.finished = true;
  stopMockTimer();
  const b = scoreTest(mock.qs, mock.answers);
  lastMockBreakdown = b;
  const today = dayKey();
  mock.qs.forEach((q, i) => recordWord(state, q.word.id, mock!.answers[i] === q.answer, today));
  recordScore(state, { type: 'mock', correct: b.correct, total: b.total, scaled: b.scaled, level: mock.level, at: new Date().toISOString() }, today);
  save();
  location.hash = '#/results';
}

function renderMock() {
  if (!mock || mock.finished) return renderMockIntro();
  const m = mock;
  const q = m.qs[m.index];
  const w = q.word;
  const answered = m.answers.filter((a) => a !== null).length;
  const section = q.kind === 'listening' ? 'Listening · 听力' : 'Reading · 阅读';
  const prompt = q.kind === 'listening'
    ? `<div class="card center listen-prompt"><button class="big-play" data-speak="normal" data-word="${w.id}" aria-label="Play audio">${icon('speaker')}</button><p class="prompt-q">Listen and choose the matching word</p>${speedButtons(String(w.id))}</div>`
    : `<div class="card center read-prompt"><div class="hanzi-xl" lang="${zhLang()}">${esc(hz(w))}</div>${settings.hidePinyin ? '<p class="muted small pinyin-hidden-note">Pinyin hidden · character mode</p>' : `<div class="pinyin-lg">${py(w.pinyin)}</div>`}<button class="round-btn small red-soft prompt-audio" data-speak="normal" data-word="${w.id}" aria-label="Play">${icon('speaker')}</button></div>`;
  render(`
    ${topbar(`HSK ${m.level} Mock`, `<span class="clock-pill">${icon('clock')}<span id="mock-clock">${formatClock(m.remaining)}</span></span>`, '#/practice')}
    <div class="mock-meta"><span class="badge">${section}</span><span class="muted small">Q ${m.index + 1} / ${m.qs.length} · ${answered} answered</span></div>
    ${progressBar(m.index + 1, m.qs.length)}
    ${prompt}
    <div class="options ${q.kind === 'listening' ? 'options-grid' : ''}">${optionButtons(q, m.answers[m.index], false, q.kind !== 'listening')}</div>
    <div class="two-actions">
      <button class="btn btn-outline" id="m-prev" ${m.index === 0 ? 'disabled' : ''}>Previous</button>
      ${m.index + 1 === m.qs.length
        ? `<button class="btn btn-primary" id="m-finish">Submit (${answered}/${m.qs.length})</button>`
        : `<button class="btn btn-primary" id="m-next">Next</button>`}
    </div>
    <button class="link-btn center-link" id="m-submit-early">Finish &amp; score test now</button>`);
  app.querySelectorAll<HTMLButtonElement>('[data-opt]').forEach((b) => b.addEventListener('click', () => { m.answers[m.index] = Number(b.dataset.opt); renderMock(); }));
  document.getElementById('m-prev')?.addEventListener('click', () => { m.index--; renderMock(); });
  document.getElementById('m-next')?.addEventListener('click', () => { m.index++; renderMock(); });
  document.getElementById('m-finish')?.addEventListener('click', finishMock);
  document.getElementById('m-submit-early')?.addEventListener('click', finishMock);
  bindSpeak();
}

function renderResults() {
  const b = lastMockBreakdown;
  if (!b) { location.hash = '#/mock'; return; }
  const pct = Math.round((b.scaled / 200) * 100);
  const wrongWords = b.wrongWordIds.map((id) => getWordById(id)).filter((w): w is Word => Boolean(w));
  const lvl = mock?.level ?? activeLevel;
  render(`
    ${topbar(`HSK ${lvl} Mock Results`, '', '#/home')}
    <div class="card center summary">
      <span class="badge ${b.passed ? 'badge-green' : 'badge-red'}">${b.passed ? 'PASSED · 通过 (≥120)' : 'Keep practicing · Pass mark 120/200'}</span>
      <div class="score-ring" style="--pct:${pct}%"><div><strong>${b.scaled}</strong><span>/ 200</span></div></div>
      <div class="split-scores">
        <div><span>Listening 听力</span><strong>${b.listeningScaled} / 100</strong><small>${b.listeningCorrect}/${b.listeningTotal}</small></div>
        <div><span>Reading 阅读</span><strong>${b.readingScaled} / 100</strong><small>${b.readingCorrect}/${b.readingTotal}</small></div>
      </div>
      <div class="stack">
        ${wrongWords.length ? '<a class="btn btn-primary" href="#/review">Review missed words</a>' : ''}
        <button class="btn btn-outline" id="retake-mock">Take another HSK ${lvl} Mock Test</button>
        <a class="btn btn-outline" href="#/home">Back to Home</a>
      </div>
    </div>
    ${wrongWords.length ? `<h2 class="section-title">Missed words (${wrongWords.length})</h2>
      <div class="card list">${wrongWords.map((w) => `<div class="list-row"><span class="hz" lang="${zhLang()}">${esc(hz(w))}</span><div><strong>${py(w.pinyin)}</strong><small>${esc(shortMeaning(w.english))}</small></div><button class="round-btn small" data-speak="normal" data-word="${w.id}" aria-label="Play">${icon('speaker')}</button></div>`).join('')}</div>` : ''}`);
  document.getElementById('retake-mock')?.addEventListener('click', () => { location.hash = '#/mock'; startMock(); });
  bindSpeak();
}

// ---------- Videos ----------
function renderVideos() {
  const groups: { name: string; zh: string; items: typeof VIDEOS }[] = [];
  for (const v of VIDEOS) {
    let g = groups.find((x) => x.name === v.group);
    if (!g) { g = { name: v.group, zh: v.groupZh, items: [] }; groups.push(g); }
    g.items.push(v);
  }
  render(`
    <header class="videos-head"><div><h1 class="page-title">Videos</h1><p class="page-sub">Let's Learn Chinese · 一起学中文</p></div><a class="channel-pill" href="${CHANNEL_URL}" target="_blank" rel="noopener">${icon('yt')} @kuai4zi</a></header>
    <a class="playlist card" href="${SERIES_PLAYLIST_URL}" target="_blank" rel="noopener"><span class="pcard-ico red">${icon('play')}</span><div><strong>HSK 3.0 Level 1 Series</strong><span class="muted small">Full playlist on YouTube</span></div><span class="chev">›</span></a>
    ${groups.map((g) => `
      <div class="group-head"><h2>${esc(g.name)} <span class="zh">${esc(g.zh)}</span></h2><a href="${SERIES_PLAYLIST_URL}" target="_blank" rel="noopener">See all</a></div>
      ${g.items.map((v) => `<a class="video card" href="${watchUrl(v)}" target="_blank" rel="noopener">
        <span class="thumb"><img src="${thumbUrl(v.id)}" alt="" loading="lazy" onerror="this.style.display='none'"><span class="thumb-play">${icon('playSolid')}</span><span class="dur">${esc(v.duration)}</span></span>
        <span class="video-text"><strong>${esc(v.title)}</strong><span class="muted small">${esc(v.subtitle)}</span></span></a>`).join('')}`).join('')}
    <p class="muted small center">Videos open on YouTube.</p>
    ${youtubeQrCard()}`, 'videos');
}

// ---------- Progress ----------
let backupNotice: { ok: boolean; text: string } | null = null;

function renderProgress() {
  const meta = activeMeta();
  const lp = levelProgress(state, activeLevel);
  const acc = accuracy(state);
  const rdy = levelReadiness(state, activeLevel);
  const streak = currentStreak(state);
  const totalDue = dueCount(state, dayKey());
  const mistakes = state.mistakes.map((id) => getWordById(id)).filter((w): w is Word => Boolean(w));
  const totalMastered = state.mastered.length;

  const levelBars = LEVELS.map((l) => {
    const p = levelProgress(state, l.level);
    return `<button type="button" class="lvl-prog-row ${l.level === activeLevel ? 'active' : ''}" data-prog-level="${l.level}">
      <div class="lvl-prog-top"><strong>${l.title} <span class="zh">${l.zh}</span></strong><span>${p.mastered} / ${p.total} (${p.pct}%)</span></div>
      ${progressBar(p.mastered, p.total)}
    </button>`;
  }).join('');

  render(`
    <h1 class="page-title">Progress</h1><p class="page-sub zh-line">我的进步 · ${totalMastered} / ${ALL_HSK_TOTAL_WORDS.toLocaleString()} words across HSK 1–6</p>
    <div class="card center readiness">
      <div class="score-ring" style="--pct:${rdy}%"><div><strong>${rdy}%</strong><span>${meta.title}</span></div></div>
      <div class="stats-grid">
        <div><strong>🔥 ${streak}</strong><span>Day streak</span></div>
        <div><strong>${lp.mastered}/${lp.total}</strong><span>${meta.title} mastered</span></div>
        <div><strong>${acc === null ? '—' : acc + '%'}</strong><span>Accuracy</span></div>
        <div><strong>${totalDue}</strong><span>Due today</span></div>
      </div>
    </div>
    <section class="card levels-progress" id="hsk-levels-progress">
      <h2>HSK 1–6 Progress</h2>
      ${levelBars}
    </section>
    ${state.mistakes.length ? `
      <div class="group-head"><h2>Mistakes to review (${state.mistakes.length})</h2><a class="link-btn" href="#/review">Review all →</a></div>
      <div class="card list">${mistakes.slice(0, 8).map((w) => `<div class="list-row"><span class="hz" lang="${zhLang()}">${esc(hz(w))}</span><div><strong>${py(w.pinyin)}</strong><small>${esc(shortMeaning(w.english))}</small></div><button class="round-btn small" data-speak="normal" data-word="${w.id}" aria-label="Play">${icon('speaker')}</button></div>`).join('')}</div>` : ''}
    ${state.scores.length ? `
      <h2 class="section-title">Recent scores</h2>
      <div class="card list">${state.scores.slice(0, 8).map((s) => `<div class="list-row"><div><strong>${s.type === 'mock' ? 'Mock Test' : s.type === 'listening' ? 'Listening' : 'Reading'}${s.level ? ` · HSK ${s.level}` : ''}</strong><small>${new Date(s.at).toLocaleDateString()}</small></div><strong class="score-pill">${s.type === 'mock' && s.scaled !== undefined ? `${s.scaled}/200` : `${s.correct}/${s.total}`}</strong></div>`).join('')}</div>` : ''}
    <h2 class="section-title">Backup &amp; restore</h2>
    <div class="card backup">
      <p class="muted small">Progress and spaced-repetition schedules stay on this phone. Save a backup file before switching devices or clearing Safari.</p>
      <div class="backup-actions">
        <button class="btn btn-outline" id="export-btn">Save backup file</button>
        <button class="btn btn-outline" id="import-btn">Restore from backup</button>
        <input type="file" id="import-file" accept=".json,application/json" hidden />
      </div>
      ${backupNotice ? `<p class="backup-msg ${backupNotice.ok ? 'ok' : 'bad'}" role="status">${esc(backupNotice.text)}</p>` : ''}
    </div>
    <button class="link-btn danger-link" id="reset-btn">Reset progress</button>`, 'progress');
  bindSpeak();
  app.querySelectorAll<HTMLButtonElement>('[data-prog-level]').forEach((b) => b.addEventListener('click', () => {
    const lvl = Number(b.dataset.progLevel) as HskLevel;
    if (lvl >= 1 && lvl <= 6) {
      activeLevel = lvl;
      saveActiveLevel(storage, activeLevel);
      ensureLevelLoaded(activeLevel, renderProgress, 'progress');
    }
  }));
  document.getElementById('export-btn')?.addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(makeBackup(state), null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = backupFilename();
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    backupNotice = { ok: true, text: 'Backup file saved. Keep it somewhere safe (like iCloud Drive or Files).' };
    renderProgress();
  });
  const fileInput = document.getElementById('import-file') as HTMLInputElement | null;
  document.getElementById('import-btn')?.addEventListener('click', () => fileInput?.click());
  fileInput?.addEventListener('change', () => {
    const f = fileInput.files?.[0];
    if (!f) return;
    f.text().then((txt) => {
      const res = parseBackup(txt, sanitizeState);
      if (!res.ok) { backupNotice = { ok: false, text: res.error }; renderProgress(); return; }
      state = res.state; save();
      const srsCount = state.srs ? Object.keys(state.srs).length : 0;
      backupNotice = { ok: true, text: `Progress restored: ${state.mastered.length} mastered words, ${state.streak}-day streak${srsCount ? `, ${srsCount} SRS cards` : ''}.` };
      renderProgress();
    }).catch(() => { backupNotice = { ok: false, text: 'Could not read that file. Please try again.' }; renderProgress(); });
  });
  document.getElementById('reset-btn')?.addEventListener('click', () => {
    if (confirm('Reset all mastery, SRS schedules, streak, and mock scores?')) { state = resetState(storage); backupNotice = null; toast('Progress cleared'); renderProgress(); }
  });
}

// ---------- Lessons & Word Search ----------
let lessonQuery = '';

function lessonFromRoute(): number | null {
  const m = route().match(/^lesson\/(\d+)$/);
  if (!m) return null;
  const n = Number(m[1]);
  return n >= 1 && n <= activeMeta().lessonCount ? n : null;
}

function wordRow(w: Word, showLesson = false): string {
  return `<div class="card word-row">
    <div class="word-hz" lang="${zhLang()}">${esc(hz(w))}</div>
    <div class="word-info">
      <div class="word-py">${py(w.pinyin)}</div>
      <div class="word-en">${esc(w.english)}</div>
      ${showLesson ? `<div class="muted small">Lesson ${w.lesson} · ${esc(w.lessonZh)}</div>` : ''}
    </div>
    <button class="round-btn small red-soft" data-speak="normal" data-word="${w.id}" aria-label="Play ${esc(hz(w))}">${icon('speaker')}</button>
    <button class="round-btn small" data-speak="slow" data-word="${w.id}" aria-label="Play ${esc(hz(w))} slowly">${icon('speaker')}<span class="slow-tag">0.8×</span></button>
  </div>`;
}

function lessonsBodyHtml(): string {
  const pool = activeWords();
  const meta = activeMeta();
  const q = lessonQuery.trim();
  if (q) {
    const hits = searchWords(q, pool);
    if (!hits.length) return `<div class="card center empty"><p class="muted">No ${meta.title} words match “${esc(q)}”.</p><p class="muted small">Try hanzi (你好), pinyin (ni hao), or English (hello).</p></div>`;
    return `<p class="muted small search-count">${hits.length} matching word${hits.length === 1 ? '' : 's'} in ${meta.title}</p>${hits.slice(0, 60).map((w) => wordRow(w, true)).join('')}`;
  }
  const lessons = listLessons(state.mastered, pool);
  return `
    <a class="card lesson-row all-words" href="#/practice">
      <div class="lesson-num">${meta.wordCount}</div>
      <div class="lesson-text"><strong>All ${meta.title} words</strong><span class="muted small">Mixed Flashcards, Quizzes &amp; Mock Test</span></div>
      <span class="chev" aria-hidden="true">›</span>
    </a>
    ${lessons.map((l) => `
      <a class="card lesson-row" href="#/lesson/${l.lesson}">
        <div class="lesson-num">${l.lesson}</div>
        <div class="lesson-text">
          <strong>${esc(l.lessonZh)}</strong>
          <span class="muted small">${esc(l.lessonEn)}</span>
          <span class="lesson-meta">${l.total} words · ${l.mastered}/${l.total} mastered</span>
        </div>
        <span class="chev" aria-hidden="true">›</span>
      </a>`).join('')}`;
}

function renderLessons() {
  const meta = activeMeta();
  render(`
    ${topbar(`${meta.title} Lessons`, `<span class="count">${meta.wordCount} words</span>`, '#/practice')}
    ${levelSwitcher()}
    <div class="search-box card">
      <span class="search-ico" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg></span>
      <input type="search" id="word-search" value="${esc(lessonQuery)}" placeholder="Search ${meta.title}: hanzi, pinyin, or English" autocomplete="off" autocorrect="off" spellcheck="false" aria-label="Search words" />
      <button type="button" class="search-clear ${lessonQuery ? '' : 'hidden'}" id="search-clear" aria-label="Clear search">${icon('close')}</button>
    </div>
    ${displayPrefsBar()}
    <div id="lessons-body">${lessonsBodyHtml()}</div>`, 'practice');
  const body = document.getElementById('lessons-body')!;
  const input = document.getElementById('word-search') as HTMLInputElement;
  const clearBtn = document.getElementById('search-clear')!;
  const updateBody = () => { body.innerHTML = lessonsBodyHtml(); clearBtn.classList.toggle('hidden', !lessonQuery); bindSpeak(body); };
  input.addEventListener('input', () => { lessonQuery = input.value; updateBody(); });
  clearBtn.addEventListener('click', () => { lessonQuery = ''; input.value = ''; updateBody(); input.focus(); });
  bindSpeak(body);
  bindLevelSwitcher(renderLessons, 'practice');
  bindDisplayPrefs(renderLessons);
}

function renderLessonDetail(lesson: number) {
  const pool = activeWords();
  const meta = activeMeta();
  const words = lessonWords(lesson, pool);
  if (!words.length) { location.hash = '#/lessons'; return; }
  const done = new Set(state.mastered);
  const mastered = words.filter((w) => done.has(w.id)).length;
  const guides = getCachedLevelGuides(activeLevel);
  const guide = guides?.find((g) => g.lesson === lesson) ?? null;

  if (meta.guidesFile && !guides) {
    void loadLevelGuides(activeLevel).then(() => {
      if (route() === `lesson/${lesson}`) renderLessonDetail(lesson);
    }).catch(() => {});
  }

  const guideHtml = guide ? `
    <section class="card guide-card" id="lesson-guide">
      <div class="guide-head"><span class="guide-tag">Grammar &amp; Examples · ${meta.title} L${lesson}</span></div>
      <h2 class="guide-title">${esc(guide.grammarTitle)}</h2>
      <div class="guide-pattern">${esc(guide.pattern)}</div>
      <p class="guide-note">${esc(guide.grammarNote)}</p>
      <div class="ex-list">
        ${guide.examples.map((ex) => exampleBlockHtml(ex, false)).join('')}
      </div>
    </section>` : '';

  render(`
    ${topbar(`${meta.title} · Lesson ${lesson}`, `<span class="count">${lesson}/${meta.lessonCount}</span>`, '#/lessons')}
    <div class="card lesson-head">
      <span class="badge">${meta.title} · Lesson ${lesson} of ${meta.lessonCount}</span>
      <h2 class="lesson-zh">${esc(words[0].lessonZh)}</h2>
      <p class="muted">${esc(words[0].lessonEn)}</p>
      <p class="lesson-meta">${words.length} words · ${mastered} / ${words.length} mastered</p>
      ${progressBar(mastered, words.length)}
      <div class="lesson-actions">
        <a class="btn btn-primary" href="#/flashcards?lesson=${lesson}">${icon('cards')} Flashcards</a>
        <a class="btn btn-outline" href="#/listening?lesson=${lesson}">${icon('headphones')} Listening Quiz</a>
        <a class="btn btn-outline" href="#/reading?lesson=${lesson}">${icon('book')} Reading Quiz</a>
      </div>
    </div>
    ${displayPrefsBar(switchToggle('pinyin-toggle', 'Hide pinyin', settings.hidePinyin))}
    ${guideHtml}
    <div class="group-head"><h2>Words <span class="zh">生词</span></h2><span class="muted small">${words.length} words</span></div>
    ${words.map((w) => wordRow(w, false)).join('')}
    <div class="lesson-nav">
      ${lesson > 1 ? `<a class="btn btn-outline" href="#/lesson/${lesson - 1}">← Lesson ${lesson - 1}</a>` : '<span></span>'}
      ${lesson < meta.lessonCount ? `<a class="btn btn-outline" href="#/lesson/${lesson + 1}">Lesson ${lesson + 1} →</a>` : '<span></span>'}
    </div>`);
  bindSpeak();
  bindDisplayPrefs(() => renderLessonDetail(lesson));
}

// ---------- Router ----------
function route(): string {
  const h = location.hash.replace(/^#\/?/, '').split('?')[0];
  return h || 'home';
}

let lastRoute = '';
function router() {
  const r = route();
  stopSpeaking();
  if (r !== 'mock') stopMockTimer();
  const lessonRoute = lessonFromRoute();
  const key = r + '|' + activeLevel + '|' + (lessonFromHash() ?? '');
  const run = () => {
    switch (r) {
      case 'home': renderHome(); break;
      case 'practice': renderPracticeHub(); break;
      case 'lessons': renderLessons(); break;
      case 'srs':
        if (lastRoute !== key || !srsSession || srsSession.level !== activeLevel) startSrs(); else renderSrs();
        break;
      case 'flashcards':
        sessionLesson = lessonFromHash();
        if (lastRoute !== key || !flash || flash.review || flash.lesson !== sessionLesson || flash.level !== activeLevel) startFlash(false); else renderFlash();
        break;
      case 'review': sessionLesson = null; startFlash(true); break;
      case 'listening':
        sessionLesson = lessonFromHash();
        if (lastRoute !== key || !quiz || quiz.kind !== 'listening' || quiz.lesson !== sessionLesson || quiz.level !== activeLevel) startQuiz('listening'); else renderQuiz();
        break;
      case 'reading':
        sessionLesson = lessonFromHash();
        if (lastRoute !== key || !quiz || quiz.kind !== 'reading' || quiz.lesson !== sessionLesson || quiz.level !== activeLevel) startQuiz('reading'); else renderQuiz();
        break;
      case 'mock':
        if (mock && !mock.finished) {
          if (!mock.timer) mock.timer = window.setInterval(() => {
            if (!mock) return;
            mock.remaining = MOCK_SECONDS - Math.floor((Date.now() - mock.startedAt) / 1000);
            const el = document.getElementById('mock-clock');
            if (el) el.textContent = formatClock(mock.remaining);
            if (mock.remaining <= 0) finishMock();
          }, 500);
          renderMock();
        } else renderMockIntro();
        break;
      case 'results': renderResults(); break;
      case 'videos': renderVideos(); break;
      case 'progress': renderProgress(); break;
      default:
        if (lessonRoute) { renderLessonDetail(lessonRoute); break; }
        location.hash = '#/home'; return;
    }
    lastRoute = key;
  };
  const tab: Tab | undefined = (r === 'home' || r === 'practice' || r === 'videos' || r === 'progress') ? r : (r === 'lessons' ? 'practice' : undefined);
  ensureLevelLoaded(activeLevel, run, tab);
}

window.addEventListener('hashchange', router);
document.addEventListener('visibilitychange', () => { if (document.hidden) stopSpeaking(); });
router();

// ---------- PWA service worker ----------
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('./sw.js').catch(() => { /* offline support is optional */ }); });
}
