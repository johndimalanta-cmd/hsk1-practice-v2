import './style.css';
import {
  WORDS, TOTAL_WORDS, DAILY_GOAL, type Word, type Question, type ProgressState, type StorageLike,
  loadState, saveState, resetState, recordWord, recordScore, currentStreak, todayCount, accuracy, readiness,
  makeQuestion, pickQuizWords, makeMockTest, scoreTest, shortMeaning, formatClock, dayKey,
} from './logic';
import { speak, stopSpeaking, speechSupported, playJohnClip, toggleGreetingClip, setSpeechLang, JOHN_CLIPS, type Speed } from './speech';
import {
  displayHanzi, speechLang, listLessons, lessonWords, searchWords, parsePinyinTones,
  loadSettings, saveSettings, makeBackup, backupFilename, parseBackup, type DisplaySettings,
} from './phase1';
import { sanitizeState } from './logic';
import { VIDEOS, CHANNEL_URL, SERIES_PLAYLIST_URL, watchUrl, thumbUrl } from './videos';

const storage: StorageLike | null = (() => { try { const s = window.localStorage; s.getItem('x'); return s; } catch { return null; } })();
let state: ProgressState = loadState(storage);
const save = () => saveState(storage, state);

let settings: DisplaySettings = loadSettings(storage);
const savePrefs = () => saveSettings(storage, settings);
setSpeechLang(speechLang(settings.script));

const app = document.getElementById('app')!;
const wordById = new Map(WORDS.map((w) => [w.id, w]));

// ---------- helpers ----------
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const LETTERS = ['A', 'B', 'C', 'D'];

// Phase 1 display helpers: script (简/繁) and tone-colored pinyin.
const hz = (w: Word) => displayHanzi(w, settings.script);
const zhLang = () => (settings.script === 'trad' ? 'zh-Hant' : 'zh-Hans');
function py(pinyin: string): string {
  if (!settings.toneColors) return esc(pinyin);
  return parsePinyinTones(pinyin).map((p) => (p.tone === null ? esc(p.text) : `<span class="tone tone-${p.tone}">${esc(p.text)}</span>`)).join('');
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

// Lesson scope for Flashcards / Listening / Reading launched from a lesson (null = all 300 words).
let sessionLesson: number | null = null;
function lessonFromHash(): number | null {
  const q = location.hash.split('?')[1] || '';
  const n = Number(new URLSearchParams(q).get('lesson'));
  return Number.isInteger(n) && n >= 1 && n <= 20 ? n : null;
}
function scopePool(): readonly Word[] {
  return sessionLesson ? lessonWords(sessionLesson) : WORDS;
}
function scopeLabel(): string {
  return sessionLesson ? ` · Lesson ${sessionLesson}` : '';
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
  return `<nav class="tabbar" aria-label="Main">${item('home', 'Home', 'home')}${item('practice', 'Practice', 'target')}${item('videos', 'Videos', 'play')}${item('progress', 'Progress', 'chart')}</nav>`;
}

function topbar(title: string, right = '', closeTo = '#/home'): string {
  return `<header class="topbar"><a class="round-btn" href="${closeTo}" aria-label="Close">${icon('close')}</a><h1>${esc(title)}</h1><div class="topbar-right">${right}</div></header>`;
}

function progressBar(done: number, total: number): string {
  const pct = total ? Math.round((done / total) * 100) : 0;
  return `<div class="pbar" role="progressbar" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${done}"><div style="width:${pct}%"></div></div>`;
}

function ring(pct: number, big: string, small: string, size = 'md'): string {
  const r = 52, c = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(100, pct));
  return `<div class="ring ring-${size}"><svg viewBox="0 0 120 120"><circle class="ring-bg" cx="60" cy="60" r="${r}"/><circle class="ring-fg" cx="60" cy="60" r="${r}" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - p / 100)}" transform="rotate(-90 60 60)"/></svg><div class="ring-label"><strong>${big}</strong><span>${small}</span></div></div>`;
}

let toastTimer: number | undefined;
function toast(msg: string) {
  let el = document.getElementById('toast');
  if (!el) { el = document.createElement('div'); el.id = 'toast'; el.className = 'toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
  el.textContent = msg;
  el.classList.add('show');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el!.classList.remove('show'), 2600);
}

function playWord(w: Word, speed: Speed) {
  // 你好 plays in John's real voice when we have his recording.
  if (JOHN_CLIPS[w.hanzi] && playJohnClip(w.hanzi, speed)) return;
  if (!speak(hz(w), speed)) toast('Audio isn’t available in this browser. Read the pinyin instead.');
}

function playGreeting() {
  const btn = document.getElementById('greet-audio');
  const word = document.getElementById('greet-word');
  const setPlaying = (on: boolean) => {
    btn?.classList.toggle('playing', on);
    btn?.setAttribute('aria-pressed', on ? 'true' : 'false');
    btn?.setAttribute('aria-label', on ? "Stop John's welcome message" : "Play John's welcome message");
    word?.setAttribute('aria-label', "你好，我是約翰。跟我一起學中文吧。 " + (on ? "Stop John's welcome message" : "Play in John's voice"));
    const sp = btn?.querySelector('.ico-speaker');
    const pa = btn?.querySelector('.ico-pause');
    sp?.classList.toggle('hidden', on);
    pa?.classList.toggle('hidden', !on);
  };
  // Tap once to play, tap again to stop.
  const res = toggleGreetingClip(() => setPlaying(true), () => setPlaying(false));
  if (res === 'stopped') setPlaying(false);
  else if (res === 'unavailable') { setPlaying(false); toast('Audio isn’t available in this browser.'); }
}

function speedButtons(id: string): string {
  return `<div class="speeds"><button class="chip-btn" data-speak="normal" data-word="${id}">${icon('speaker')} Normal</button><button class="chip-btn" data-speak="slow" data-word="${id}">${icon('speaker')} Slow 0.8×</button></div>${!speechSupported() ? '<p class="muted small">Audio isn’t supported in this browser. Use the pinyin to practice.</p>' : ''}`;
}

function bindSpeak(root: ParentNode = app) {
  root.querySelectorAll<HTMLElement>('[data-speak]').forEach((b) => b.addEventListener('click', () => {
    const w = wordById.get(Number(b.dataset.word));
    if (w) playWord(w, (b.dataset.speak as Speed) || 'normal');
  }));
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
    <h2 class="section-title">Practice</h2>
    <div class="grid">
      ${practiceCard('#/flashcards', 'cards', 'red', 'Flashcards', '单词卡', `${DAILY_GOAL} words today`)}
      ${practiceCard('#/listening', 'headphones', 'blue', 'Listening', '听力', '10 questions')}
      ${practiceCard('#/reading', 'book', 'green', 'Reading', '阅读', '15 questions')}
      ${practiceCard('#/videos', 'play', 'amber', 'Videos', '视频', 'New lessons')}
      ${practiceCard('#/mock', 'trophy', 'amber', 'Mock Test', '模拟考试', '40 questions · HSK 1')}
      ${practiceCard('#/progress', 'chart', 'red', 'Progress', '我的进步', `${state.mistakes.length} to review`)}
      ${practiceCard('#/lessons', 'book', 'blue', 'Lessons', '课程', '20 lessons · word search')}
    </div>
    ${displayPrefsBar()}
    <details class="hsk-info" id="hsk-info">
      <summary><span class="hsk-info-q" aria-hidden="true">?</span><span>What is HSK 3.0?</span><span class="hsk-info-chev" aria-hidden="true">›</span></summary>
      <div class="hsk-info-body">
        <p><strong>What is HSK?</strong> HSK (汉语水平考试) is China's official standardized exam for Mandarin learners.</p>
        <p><strong>Why HSK 3.0?</strong> The updated HSK 3.0 standard expands Level 1 from the older 150-word list to 300 everyday words, matching the current standard and giving beginners a more practical foundation from day one.</p>
      </div>
    </details>
    ${youtubeQrCard()}`, 'home');
  document.getElementById('greet-word')?.addEventListener('click', playGreeting);
  document.getElementById('greet-audio')?.addEventListener('click', playGreeting);
  bindDisplayPrefs(renderHome);
}


function youtubeQrCard(): string {
  const YT = "https://youtube.com/@kuai4zi";
  return `<section class="yt-qr card" aria-label="Let's Learn Chinese on YouTube">
      <a class="yt-qr-img" href="${YT}" target="_blank" rel="noopener noreferrer" aria-label="Open Let's Learn Chinese on YouTube"><img src="./youtube-qr.png" width="112" height="112" alt="QR code for youtube.com/@kuai4zi" decoding="async"></a>
      <div class="yt-qr-text"><strong>Let's Learn Chinese on YouTube</strong><span class="yt-qr-sub">Scan or tap for HSK 3.0 lessons &amp; Playlists 101–105</span><a class="yt-qr-link" href="${YT}" target="_blank" rel="noopener noreferrer">${icon('yt')} youtube.com/@kuai4zi</a></div>
    </section>`;
}

function practiceCard(href: string, ic: string, color: string, title: string, zh: string, sub: string): string {
  return `<a class="pcard" href="${href}"><span class="pcard-ico ${color}">${icon(ic)}</span><strong>${title}</strong><span class="zh">${zh}</span><span class="sub">${sub}</span></a>`;
}

function renderPracticeHub() {
  render(`
    <h1 class="page-title">Practice</h1><p class="page-sub zh-line">练习 · Pick a practice mode</p>
    <div class="grid">
      ${practiceCard('#/flashcards', 'cards', 'red', 'Flashcards', '单词卡', `${DAILY_GOAL} words today`)}
      ${practiceCard('#/listening', 'headphones', 'blue', 'Listening', '听力', '10 questions')}
      ${practiceCard('#/reading', 'book', 'green', 'Reading', '阅读', '15 questions')}
      ${practiceCard('#/mock', 'trophy', 'amber', 'Mock Test', '模拟考试', '40 questions · HSK 1')}
      ${practiceCard('#/lessons', 'book', 'blue', 'Lessons', '课程', '20 lessons · word search')}
    </div>
    <p class="muted small scope-note">Flashcards, Listening, and Reading use <strong>All ${TOTAL_WORDS} words</strong> here. To practice one lesson, open <a href="#/lessons">Lessons</a>.</p>
    ${displayPrefsBar()}
    ${state.mistakes.length ? `<a class="btn btn-outline review-link" href="#/review">Review mistakes (${state.mistakes.length})</a>` : ''}`, 'practice');
  bindDisplayPrefs(renderPracticeHub);
}

// ---------- Flashcards ----------
interface FlashSession { deck: Word[]; index: number; flipped: boolean; known: number; again: number; review: boolean; lesson: number | null; }
let flash: FlashSession | null = null;

function buildDeck(review: boolean): Word[] {
  if (review) return state.mistakes.map((id) => wordById.get(id)!).filter(Boolean);
  if (sessionLesson) return lessonWords(sessionLesson); // a lesson deck: every word in that lesson, in order
  const picked = pickQuizWords(DAILY_GOAL, state);
  // Keep lesson order inside the deck so related words come together.
  return picked;
}

function startFlash(review: boolean) {
  flash = { deck: buildDeck(review), index: 0, flipped: false, known: 0, again: 0, review, lesson: review ? null : sessionLesson };
  renderFlash();
}

function renderFlash() {
  if (!flash) return startFlash(false);
  const f = flash;
  if (!f.deck.length) {
    render(`${topbar(f.review ? 'Review Mistakes' : 'Flashcards', '', backTo())}<div class="empty card"><p>${f.review ? 'No mistakes to review right now. 很好！' : 'No cards available.'}</p><a class="btn btn-primary" href="#/practice">Back to Practice</a></div>`);
    return;
  }
  if (f.index >= f.deck.length) {
    render(`${topbar(f.review ? 'Review Mistakes' : 'Flashcards', '', backTo())}
      <div class="done card">
        <div class="done-emoji">🎉</div><h2>Session complete!</h2>
        <p class="muted">You knew <strong>${f.known}</strong> and marked <strong>${f.again}</strong> to review again.</p>
        <button class="btn btn-primary" id="flash-again">${f.lesson ? `Practice Lesson ${f.lesson} again` : `Practice ${DAILY_GOAL} more`}</button>
        ${f.lesson ? `<a class="btn btn-outline" href="#/lesson/${f.lesson}">Back to Lesson ${f.lesson}</a>` : ''}
        <a class="btn btn-outline" href="#/home">Back to Home</a>
      </div>`);
    document.getElementById('flash-again')!.addEventListener('click', () => { sessionLesson = f.lesson; startFlash(false); });
    return;
  }
  const w = f.deck[f.index];
  render(`
    ${topbar((f.review ? 'Review Mistakes' : 'Flashcards') + (f.lesson ? ` · L${f.lesson}` : ''), `<span class="count">${f.index + 1}/${f.deck.length}</span>`, f.lesson ? `#/lesson/${f.lesson}` : '#/practice')}
    ${progressBar(f.index, f.deck.length)}
    ${displayPrefsBar(switchToggle('pinyin-toggle', 'Hide pinyin', settings.hidePinyin))}
    <div class="flashcard card" id="flashcard" role="button" tabindex="0" aria-label="Flashcard. Tap to flip.">
      <div class="fc-top">
        <span class="tag">Lesson ${w.lesson} · <span lang="${zhLang()}">${esc(w.lessonZh)}</span></span>
        <button class="round-btn small red-soft" data-speak="normal" data-word="${w.id}" aria-label="Play pronunciation">${icon('speaker')}</button>
      </div>
      <div class="fc-body">
        <div class="hanzi" lang="${zhLang()}">${esc(hz(w))}</div>
        <div class="pinyin ${f.flipped && !settings.hidePinyin ? '' : 'hidden-soft'}">${py(w.pinyin)}</div>
        <div class="english ${f.flipped ? '' : 'hidden-soft'}">${esc(w.english)}</div>
      </div>
      <div class="fc-foot">${icon('flip')} ${f.flipped ? 'Tap to hide meaning' : 'Tap to flip'}</div>
    </div>
    ${speedButtons(String(w.id))}
    <div class="fc-actions">
      <button class="pill-btn again" id="fc-again">← Review again</button>
      <button class="pill-btn know" id="fc-know">I know it →</button>
    </div>`);
  const flip = () => { f.flipped = !f.flipped; renderFlash(); };
  const card = document.getElementById('flashcard')!;
  card.addEventListener('click', (e) => { if ((e.target as HTMLElement).closest('[data-speak]')) return; flip(); });
  card.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); flip(); } });
  const answer = (known: boolean) => {
    recordWord(state, w.id, known, dayKey());
    save();
    if (known) f.known++; else { f.again++; if (!f.review) { /* stays in queue */ } }
    if (!known && f.review) f.deck.push(w); // see it again later in this review session
    f.index++; f.flipped = false;
    renderFlash();
  };
  document.getElementById('fc-again')!.addEventListener('click', () => answer(false));
  document.getElementById('fc-know')!.addEventListener('click', () => answer(true));
  bindSpeak();
  bindDisplayPrefs(renderFlash);
}

// ---------- Listening & Reading quizzes ----------
interface QuizSession { kind: 'listening' | 'reading'; qs: Question[]; index: number; selected: number | null; checked: boolean; correct: number; wrong: number[]; lesson: number | null; }
let quiz: QuizSession | null = null;

function startQuiz(kind: 'listening' | 'reading') {
  const count = kind === 'listening' ? 10 : 15;
  const pool = scopePool();
  quiz = { kind, qs: pickQuizWords(count, state, pool).map((w) => makeQuestion(w, kind)), index: 0, selected: null, checked: false, correct: 0, wrong: [], lesson: sessionLesson };
  renderQuiz();
  if (kind === 'listening') autoPlay();
}

function autoPlay() {
  if (quiz && quiz.kind === 'listening' && quiz.index < quiz.qs.length) {
    window.setTimeout(() => { if (quiz && route() === 'listening' && quiz.index < quiz.qs.length) playWord(quiz.qs[quiz.index].word, 'normal'); }, 350);
  }
}

function optionButtons(q: Question, selected: number | null, checked: boolean, letters = true): string {
  return q.options.map((o, i) => {
    let cls = '';
    if (checked) {
      if (i === q.answer) cls = 'correct';
      else if (i === selected) cls = 'wrong';
    } else if (i === selected) cls = 'selected';
    return `<button class="opt ${cls}" data-opt="${i}" ${checked ? 'disabled' : ''} aria-pressed="${i === selected}">${letters ? `<span class="letter">${LETTERS[i]}</span>` : ''}<span class="opt-text">${esc(shortMeaning(o.english))}</span>${checked && i === q.answer ? icon('check', 'opt-check') : ''}</button>`;
  }).join('');
}

function renderQuiz() {
  if (!quiz) return;
  const s = quiz;
  const title = s.kind === 'listening' ? 'Listening' : 'Reading';
  if (s.index >= s.qs.length) {
    const total = s.qs.length;
    render(`${topbar(title + (s.lesson ? ` · L${s.lesson}` : ''), `<span class="count">${s.correct}/${total}</span>`, s.lesson ? `#/lesson/${s.lesson}` : '#/practice')}
      <div class="done card">
        <div class="done-emoji">${s.correct / total >= 0.8 ? '🎉' : '💪'}</div>
        <h2>${s.correct} / ${total} correct</h2>
        <p class="muted">${s.wrong.length ? `${s.wrong.length} word${s.wrong.length === 1 ? '' : 's'} added to your review queue.` : 'Perfect! No mistakes.'}</p>
        ${s.wrong.length ? '<a class="btn btn-primary" href="#/review">Review mistakes</a>' : ''}
        <button class="btn ${s.wrong.length ? 'btn-outline' : 'btn-primary'}" id="quiz-again">${s.lesson ? `Try Lesson ${s.lesson} again` : `Try another ${total}`}</button>
        ${s.lesson ? `<a class="btn btn-outline" href="#/lesson/${s.lesson}">Back to Lesson ${s.lesson}</a>` : ''}
        <a class="btn btn-outline" href="#/home">Back to Home</a>
      </div>`);
    document.getElementById('quiz-again')!.addEventListener('click', () => { sessionLesson = s.lesson; startQuiz(s.kind); });
    return;
  }
  const q = s.qs[s.index];
  const w = q.word;
  const prompt = s.kind === 'listening'
    ? `<h2 class="q-title">Listen and choose the meaning</h2><p class="q-sub">听音频，选意思</p>
       <div class="audio-hero"><button class="play-big" data-speak="normal" data-word="${w.id}" aria-label="Play audio">${icon('playSolid')}</button></div>
       <div class="wave" aria-hidden="true">${Array.from({ length: 22 }, (_, i) => `<i style="height:${8 + ((i * 7) % 5) * 5}px" class="${i < 6 ? 'on' : ''}"></i>`).join('')}</div>
       ${speedButtons(String(w.id))}
       ${s.checked ? `<p class="reveal"><span class="hz" lang="${zhLang()}">${esc(hz(w))}</span> <span class="py">${py(w.pinyin)}</span></p>` : ''}`
    : `<h2 class="q-title">What does this word mean?</h2><p class="q-sub">选词义</p>
       <div class="prompt-card card"><div class="hanzi" lang="${zhLang()}">${esc(hz(w))}</div>${settings.hidePinyin ? '' : `<div class="pinyin">${py(w.pinyin)}</div>`}
       <button class="round-btn small red-soft prompt-audio" data-speak="normal" data-word="${w.id}" aria-label="Play pronunciation">${icon('speaker')}</button></div>`;
  const feedback = s.checked
    ? `<p class="feedback ${s.selected === q.answer ? 'ok' : 'bad'}">${s.selected === q.answer ? 'Correct! 对了' : `Not quite. Answer: ${esc(shortMeaning(w.english))}`} · <span lang="${zhLang()}">${esc(hz(w))}</span> ${s.kind === 'reading' && settings.hidePinyin ? '' : py(w.pinyin)}</p>`
    : '';
  render(`
    ${topbar(title + (s.lesson ? ` · L${s.lesson}` : ''), `<span class="count">${s.index + 1}/${s.qs.length}</span>`, s.lesson ? `#/lesson/${s.lesson}` : '#/practice')}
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
    s.index++; s.selected = null; s.checked = false;
    if (s.index >= s.qs.length) {
      recordScore(state, { type: s.kind, correct: s.correct, total: s.qs.length, at: new Date().toISOString() }, dayKey());
      save();
    }
    renderQuiz();
    if (s.index < s.qs.length) autoPlay();
  });
  bindSpeak();
  bindDisplayPrefs(renderQuiz);
}

// ---------- Mock test ----------
const MOCK_SECONDS = 40 * 60;
interface MockSession { qs: Question[]; answers: (number | null)[]; index: number; startedAt: number; remaining: number; timer: number | null; finished: boolean; result?: ReturnType<typeof scoreTest>; elapsed: number; }
let mock: MockSession | null = null;

function stopMockTimer() { if (mock?.timer) { window.clearInterval(mock.timer); mock.timer = null; } }

function renderMockIntro() {
  stopMockTimer();
  render(`
    ${topbar('Mock Test', '', '#/practice')}
    <div class="card intro">
      <span class="pcard-ico amber big">${icon('trophy')}</span>
      <h2>HSK 1 Mock Test</h2>
      <p class="muted">模拟考试 · 40 questions</p>
      <ul class="intro-list">
        <li>${icon('headphones', 'blue-t')} <span><strong>20 listening</strong> questions: hear the word, choose the meaning</span></li>
        <li>${icon('book', 'green-t')} <span><strong>20 reading</strong> questions: read the word, choose the meaning</span></li>
        <li>${icon('clock')} <span><strong>40:00</strong> time limit · scored out of 200 · pass mark 120</span></li>
      </ul>
      ${state.bestMock !== null ? `<p class="muted">Best score: <strong>${state.bestMock}/200</strong></p>` : ''}
      <button class="btn btn-primary" id="mock-start">Start mock test</button>
    </div>`);
  document.getElementById('mock-start')!.addEventListener('click', () => {
    mock = { qs: makeMockTest(20), answers: Array(40).fill(null), index: 0, startedAt: Date.now(), remaining: MOCK_SECONDS, timer: null, finished: false, elapsed: 0 };
    mock.timer = window.setInterval(() => {
      if (!mock) return;
      mock.remaining = MOCK_SECONDS - Math.floor((Date.now() - mock.startedAt) / 1000);
      const el = document.getElementById('mock-clock');
      if (el) el.textContent = formatClock(mock.remaining);
      if (mock.remaining <= 0) finishMock();
    }, 500);
    renderMock();
  });
}

function renderMock() {
  if (!mock || mock.finished) return renderMockIntro();
  const m = mock;
  const q = m.qs[m.index];
  const w = q.word;
  const isL = q.kind === 'listening';
  const answeredL = m.answers.slice(0, 20).filter((a) => a !== null).length;
  const answeredR = m.answers.slice(20).filter((a) => a !== null).length;
  const prompt = isL
    ? `<div class="prompt-card card listening-prompt"><button class="play-mid" data-speak="normal" data-word="${w.id}" aria-label="Play audio">${icon('playSolid')}</button><p class="muted">Listen and choose the meaning · 听音频，选意思</p>${speedButtons(String(w.id))}</div>`
    : `<div class="prompt-card card"><p class="muted">What does this word mean?</p><div class="hanzi" lang="${zhLang()}">${esc(hz(w))}</div>${settings.hidePinyin ? '' : `<div class="pinyin">${py(w.pinyin)}</div>`}</div>`;
  const opts = q.options.map((o, i) => `<button class="opt row ${m.answers[m.index] === i ? 'selected' : ''}" data-opt="${i}"><span class="letter">${LETTERS[i]}</span><span class="opt-text">${esc(shortMeaning(o.english))}</span></button>`).join('');
  const last = m.index === m.qs.length - 1;
  render(`
    ${topbar('Mock Test', `<span class="count">${m.index + 1}/${m.qs.length}</span>`, '#/practice')}
    <div class="mock-meta"><div><strong>Question ${m.index + 1} of ${m.qs.length}</strong><span class="muted small">HSK 1 · 20 listening + 20 reading</span></div><span class="timer">${icon('clock')} <span id="mock-clock">${formatClock(m.remaining)}</span></span></div>
    ${progressBar(m.index + 1, m.qs.length)}
    ${displayPrefsBar(!isL ? switchToggle('pinyin-toggle', 'Hide pinyin', settings.hidePinyin) : '')}
    <div class="mock-chips"><span class="chip green">${isL ? '' : '✓ '}Listening ${answeredL}/20</span><span class="chip red">Reading ${answeredR}/20</span></div>
    ${prompt}
    <div class="options">${opts}</div>
    <div class="bottom-action two">
      <button class="btn btn-outline" id="mock-prev" ${m.index === 0 ? 'disabled' : ''}>Previous</button>
      <button class="btn btn-primary" id="mock-next">${last ? 'Finish' : 'Next'}</button>
    </div>`);
  app.querySelectorAll<HTMLButtonElement>('[data-opt]').forEach((b) => b.addEventListener('click', () => { m.answers[m.index] = Number(b.dataset.opt); renderMock(); }));
  document.getElementById('mock-prev')!.addEventListener('click', () => { m.index--; renderMock(); });
  document.getElementById('mock-next')!.addEventListener('click', () => {
    if (last) {
      const unanswered = m.answers.filter((a) => a === null).length;
      if (unanswered && !window.confirm(`You have ${unanswered} unanswered question${unanswered === 1 ? '' : 's'}. Finish anyway?`)) return;
      finishMock();
    } else { m.index++; renderMock(); if (m.qs[m.index]?.kind === 'listening') window.setTimeout(() => playWord(m.qs[m.index].word, 'normal'), 300); }
  });
  bindSpeak();
  bindDisplayPrefs(renderMock);
  if (isL && m.answers[m.index] === null) window.setTimeout(() => { if (route() === 'mock' && mock === m && m.qs[m.index] === q) playWord(w, 'normal'); }, 350);
}

function finishMock() {
  if (!mock || mock.finished) return;
  const m = mock;
  stopMockTimer();
  m.finished = true;
  m.elapsed = Math.min(MOCK_SECONDS, Math.floor((Date.now() - m.startedAt) / 1000));
  m.result = scoreTest(m.qs, m.answers);
  m.result.wrongWordIds.forEach((id) => recordWord(state, id, false, dayKey()));
  m.qs.forEach((q, i) => { if (m.answers[i] === q.answer) recordWord(state, q.word.id, true, dayKey()); });
  recordScore(state, { type: 'mock', correct: m.result.correct, total: m.result.total, scaled: m.result.scaled, at: new Date().toISOString() }, dayKey());
  save();
  stopSpeaking();
  if (route() !== 'results') location.hash = '#/results'; else renderResults();
}

function renderResults() {
  if (!mock || !mock.finished || !mock.result) {
    render(`${topbar('Mock Test Results', '', '#/practice')}<div class="empty card"><p>No mock test finished yet.</p><a class="btn btn-primary" href="#/mock">Start a mock test</a></div>`);
    return;
  }
  const r = mock.result;
  render(`
    ${topbar('Mock Test Results', `<span class="count">${r.correct}/${r.total}</span>`, '#/practice')}
    <div class="results-ring">${ring((r.scaled / 200) * 100, String(r.scaled), 'out of 200', 'lg')}</div>
    <h2 class="results-title">${r.passed ? 'Great job! <span class="zh">你真棒</span>' : 'Keep practicing! <span class="zh">加油</span>'}</h2>
    <p class="muted center">You finished ${r.correct} of ${r.total} correct in ${formatClock(mock.elapsed)} · ${r.passed ? 'Passed' : 'Pass mark 120'}</p>
    <div class="breakdown card"><span class="pcard-ico blue">${icon('headphones')}</span><div class="bd-text"><strong>Listening</strong><span class="muted small">${r.listeningCorrect}/${r.listeningTotal} questions</span></div><span class="bd-score">${r.listeningScaled}/100</span></div>
    <div class="breakdown card"><span class="pcard-ico green">${icon('book')}</span><div class="bd-text"><strong>Reading</strong><span class="muted small">${r.readingCorrect}/${r.readingTotal} questions</span></div><span class="bd-score">${r.readingScaled}/100</span></div>
    <div class="bottom-action stack">
      ${r.wrongWordIds.length ? '<button class="btn btn-primary" id="res-review">Review mistakes</button>' : ''}
      <button class="btn btn-outline" id="res-retry">Retry mock test</button>
      <a class="btn btn-outline" href="#/practice">Back to Practice</a>
    </div>`);
  document.getElementById('res-review')?.addEventListener('click', () => { location.hash = '#/review'; });
  document.getElementById('res-retry')!.addEventListener('click', () => { mock = null; location.hash = '#/mock'; renderMockIntro(); });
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
function whenLabel(iso: string): string {
  const d = new Date(iso);
  const today = dayKey();
  const k = dayKey(d);
  if (k === today) return 'Today';
  const y = new Date(); y.setDate(y.getDate() - 1);
  if (k === dayKey(y)) return 'Yesterday';
  return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}

function renderProgress() {
  const ready = readiness(state);
  const acc = accuracy(state);
  const streak = currentStreak(state);
  const scores = state.scores.slice(0, 6);
  const avg = state.scores.length ? Math.round(state.scores.reduce((a, s) => a + (s.total ? (s.correct / s.total) * 100 : 0), 0) / state.scores.length) : null;
  const names = { listening: 'Listening quiz', reading: 'Reading quiz', mock: 'Mock test' } as const;
  const ic = { listening: ['headphones', 'blue'], reading: ['book', 'green'], mock: ['trophy', 'amber'] } as const;
  const mistakes = state.mistakes.map((id) => wordById.get(id)!).filter(Boolean);
  render(`
    <h1 class="page-title">Progress</h1><p class="page-sub zh red-text">我的进步</p>
    <div class="card readiness">${ring(ready, `${ready}%`, 'ready')}
      <div><strong class="ready-title">HSK 1 readiness</strong><p class="muted small">${ready >= 85 ? 'Test-ready! Keep reviewing to stay sharp.' : state.mastered.length ? 'Keep going! A little practice every day adds up.' : 'Start with flashcards to build your readiness.'}</p><span class="tag">Test-ready at 85%</span></div></div>
    <div class="stats">
      <div class="card stat"><strong>${state.mastered.length}</strong><span>Words learned</span><span class="muted small">of ${TOTAL_WORDS} in HSK 1</span></div>
      <div class="card stat"><strong>${streak}</strong><span>Day streak</span><span class="muted small">${streak ? 'Keep it going!' : 'Practice today to start'}</span></div>
      <div class="card stat"><strong>${acc === null ? '–' : acc + '%'}</strong><span>Accuracy</span><span class="muted small">${state.correct}/${state.answered} answers</span></div>
    </div>
    <div class="group-head"><h2>Quiz scores</h2><span class="muted small">${avg === null ? '' : `Average ${avg}%`}</span></div>
    ${scores.length ? scores.map((s) => `<div class="breakdown card"><span class="pcard-ico ${ic[s.type][1]}">${icon(ic[s.type][0])}</span><div class="bd-text"><strong>${names[s.type]}</strong><span class="muted small">${whenLabel(s.at)}</span></div><span class="bd-score">${s.type === 'mock' && s.scaled !== undefined ? `${s.scaled}/200` : `${s.correct}/${s.total}`}</span></div>`).join('') : '<p class="muted card empty-line">No quizzes yet. Try Listening or Reading!</p>'}
    <div class="group-head"><h2>Review mistakes <span class="zh">错题</span></h2><span class="muted small">${mistakes.length} word${mistakes.length === 1 ? '' : 's'}</span></div>
    ${mistakes.length ? `<div class="card mistakes">${mistakes.slice(0, 12).map((w) => `<span class="mistake"><b lang="${zhLang()}">${esc(hz(w))}</b> ${py(w.pinyin)}</span>`).join('')}${mistakes.length > 12 ? `<span class="mistake muted">+${mistakes.length - 12} more</span>` : ''}</div><a class="btn btn-primary" href="#/review">Review mistakes</a>` : '<p class="muted card empty-line">No mistakes in your queue. 很好！</p>'}
    <div class="group-head"><h2>Backup <span class="zh">备份</span></h2></div>
    <div class="card backup">
      <p class="muted small">Save your progress to a file, or restore it on this or a new phone. Everything stays on your device.</p>
      <div class="backup-actions">
        <button class="btn btn-outline" id="backup-export">Export Backup (JSON)</button>
        <button class="btn btn-outline" id="backup-import">Import Backup (JSON)</button>
      </div>
      <input type="file" id="backup-file" accept="application/json,.json" hidden>
      <p class="backup-msg" id="backup-msg" role="status" aria-live="polite" hidden></p>
    </div>
    <button class="btn btn-danger-outline" id="reset">Reset progress</button>`, 'progress');
  document.getElementById('reset')!.addEventListener('click', () => {
    if (window.confirm('Reset all progress? This clears mastered words, mistakes, streak, and scores on this device.')) {
      state = resetState(storage);
      mock = null; flash = null; quiz = null;
      toast('Progress reset.');
      renderProgress();
    }
  });
  const msg = (text: string, ok: boolean) => {
    const el = document.getElementById('backup-msg');
    if (!el) return;
    el.hidden = false;
    el.textContent = text;
    el.className = `backup-msg ${ok ? 'ok' : 'bad'}`;
  };
  document.getElementById('backup-export')!.addEventListener('click', () => {
    try {
      const now = new Date();
      const blob = new Blob([JSON.stringify(makeBackup(state, now), null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = backupFilename(now);
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      msg(`Backup saved as ${a.download}. Keep it somewhere safe.`, true);
    } catch {
      msg('Couldn’t create the backup file in this browser.', false);
    }
  });
  const fileInput = document.getElementById('backup-file') as HTMLInputElement;
  document.getElementById('backup-import')!.addEventListener('click', () => { fileInput.value = ''; fileInput.click(); });
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    if (file.size > 2_000_000) { msg('That file is too large to be an HSK 1 progress backup.', false); return; }
    let text = '';
    try { text = await file.text(); } catch { msg('Couldn’t read that file.', false); return; }
    const res = parseBackup(text, sanitizeState);
    if (!res.ok) { msg(res.error + ' Your current progress was not changed.', false); return; }
    const when = res.exportedAt ? ` from ${new Date(res.exportedAt).toLocaleString()}` : '';
    if (!window.confirm(`Restore this backup${when}? It replaces the progress currently saved on this device.`)) { msg('Import cancelled. Your current progress was not changed.', false); return; }
    state = res.state;
    save();
    mock = null; flash = null; quiz = null;
    const summary = `Backup restored: ${state.mastered.length} mastered word${state.mastered.length === 1 ? '' : 's'}, ${state.scores.length} saved score${state.scores.length === 1 ? '' : 's'}.`;
    renderProgress();
    msg(summary, true);
    toast('Progress restored.');
  });
}

// ---------- Lessons & word search (Phase 1) ----------
let lessonQuery = '';

function wordRow(w: Word): string {
  const mastered = state.mastered.includes(w.id);
  return `<div class="word-row card">
    <div class="word-hz" lang="${zhLang()}">${esc(hz(w))}</div>
    <div class="word-info"><div class="word-py">${py(w.pinyin)}</div><div class="word-en">${esc(w.english)}</div><div class="muted small">Lesson ${w.lesson}${mastered ? ' · <span class="ok-text">✓ mastered</span>' : ''}</div></div>
    <button class="round-btn small red-soft" data-speak="normal" data-word="${w.id}" aria-label="Play ${esc(w.pinyin)}">${icon('speaker')}</button>
    <button class="round-btn small" data-speak="slow" data-word="${w.id}" aria-label="Play ${esc(w.pinyin)} slowly">${icon('speaker')}<span class="slow-tag">0.8×</span></button>
  </div>`;
}

function lessonListHtml(): string {
  const lessons = listLessons(state.mastered);
  return `<a class="lesson-row card all-words" href="#/practice"><span class="lesson-num">全</span><span class="lesson-text"><strong>All ${TOTAL_WORDS} Words</strong><span class="muted small">${state.mastered.length} / ${TOTAL_WORDS} mastered · practice from the Practice tab</span></span><span class="chev">›</span></a>
  ${lessons.map((l) => `<a class="lesson-row card" href="#/lesson/${l.lesson}" data-lesson="${l.lesson}">
    <span class="lesson-num">${l.lesson}</span>
    <span class="lesson-text"><strong><span lang="zh-Hans">${esc(l.lessonZh)}</span></strong><span class="muted small">${esc(l.lessonEn)}</span><span class="lesson-meta">${l.total} words · <span class="${l.mastered === l.total ? 'ok-text' : ''}">${l.mastered} / ${l.total} mastered</span></span></span>
    <span class="chev">›</span></a>`).join('')}`;
}

function searchResultsHtml(): string {
  const found = searchWords(lessonQuery);
  if (!lessonQuery.trim()) return lessonListHtml();
  if (!found.length) return `<p class="muted card empty-line">No words match “${esc(lessonQuery)}”. Try Simplified or Traditional characters, pinyin (nǐ hǎo or nihao), or English.</p>`;
  return `<p class="muted small search-count">${found.length} word${found.length === 1 ? '' : 's'} found</p>` + found.map(wordRow).join('');
}

function renderLessons() {
  render(`
    <h1 class="page-title">Lessons</h1><p class="page-sub zh-line">课程 · 20 HSK 1 lessons</p>
    <div class="search-box card">
      <span class="search-ico" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg></span>
      <input id="word-search" type="search" inputmode="search" autocomplete="off" placeholder="Search 爱, 愛, ài, ai, love…" aria-label="Search words by characters, pinyin, or English" value="${esc(lessonQuery)}">
      <button class="search-clear ${lessonQuery ? '' : 'hidden'}" id="search-clear" aria-label="Clear search">${icon('close')}</button>
    </div>
    ${displayPrefsBar()}
    <div id="lessons-body">${searchResultsHtml()}</div>`, 'practice');
  const input = document.getElementById('word-search') as HTMLInputElement;
  const body = document.getElementById('lessons-body')!;
  const clear = document.getElementById('search-clear')!;
  const refresh = () => { body.innerHTML = searchResultsHtml(); clear.classList.toggle('hidden', !lessonQuery); bindSpeak(body); };
  input.addEventListener('input', () => { lessonQuery = input.value; refresh(); });
  clear.addEventListener('click', () => { lessonQuery = ''; input.value = ''; refresh(); input.focus(); });
  bindSpeak();
  bindDisplayPrefs(() => { const pos = input.selectionStart; renderLessons(); const i = document.getElementById('word-search') as HTMLInputElement; if (lessonQuery) { i.focus(); try { i.setSelectionRange(pos, pos); } catch { /* ignore */ } } });
}

function lessonFromRoute(): number | null {
  const m = route().match(/^lesson\/(\d+)$/);
  const n = m ? Number(m[1]) : NaN;
  return Number.isInteger(n) && n >= 1 && n <= 20 ? n : null;
}

function renderLessonDetail(lesson: number) {
  const words = lessonWords(lesson);
  if (!words.length) { location.hash = '#/lessons'; return; }
  const mastered = words.filter((w) => state.mastered.includes(w.id)).length;
  render(`
    ${topbar(`Lesson ${lesson}`, `<span class="count">${mastered}/${words.length}</span>`, '#/lessons')}
    <div class="lesson-head card">
      <span class="tag">Lesson ${lesson} of 20</span>
      <h2 class="lesson-zh" lang="zh-Hans">${esc(words[0].lessonZh)}</h2>
      <p class="muted">${esc(words[0].lessonEn)}</p>
      <p class="lesson-meta">${words.length} words · ${mastered} / ${words.length} mastered</p>
      ${progressBar(mastered, words.length)}
      <div class="lesson-actions">
        <a class="btn btn-primary" href="#/flashcards?lesson=${lesson}">${icon('cards')} Flashcards</a>
        <a class="btn btn-outline" href="#/listening?lesson=${lesson}">${icon('headphones')} Listening Quiz</a>
        <a class="btn btn-outline" href="#/reading?lesson=${lesson}">${icon('book')} Reading Quiz</a>
      </div>
    </div>
    ${displayPrefsBar()}
    <div class="group-head"><h2>Words <span class="zh">生词</span></h2><span class="muted small">${words.length} words</span></div>
    ${words.map(wordRow).join('')}
    <div class="lesson-nav">
      ${lesson > 1 ? `<a class="btn btn-outline" href="#/lesson/${lesson - 1}">← Lesson ${lesson - 1}</a>` : '<span></span>'}
      ${lesson < 20 ? `<a class="btn btn-outline" href="#/lesson/${lesson + 1}">Lesson ${lesson + 1} →</a>` : '<span></span>'}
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
  const key = r + '|' + (lessonFromHash() ?? '');
  switch (r) {
    case 'home': renderHome(); break;
    case 'practice': renderPracticeHub(); break;
    case 'lessons': renderLessons(); break;
    case 'flashcards':
      sessionLesson = lessonFromHash();
      if (lastRoute !== key || !flash || flash.review || flash.lesson !== sessionLesson) startFlash(false); else renderFlash();
      break;
    case 'review': sessionLesson = null; startFlash(true); break;
    case 'listening':
      sessionLesson = lessonFromHash();
      if (lastRoute !== key || !quiz || quiz.kind !== 'listening' || quiz.lesson !== sessionLesson) startQuiz('listening'); else renderQuiz();
      break;
    case 'reading':
      sessionLesson = lessonFromHash();
      if (lastRoute !== key || !quiz || quiz.kind !== 'reading' || quiz.lesson !== sessionLesson) startQuiz('reading'); else renderQuiz();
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
}

window.addEventListener('hashchange', router);
document.addEventListener('visibilitychange', () => { if (document.hidden) stopSpeaking(); });
router();

// ---------- PWA service worker ----------
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('./sw.js').catch(() => { /* offline support is optional */ }); });
}

