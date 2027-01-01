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
  levelOfWordId,
} from './phase2';
import {
  wordChars, strokeDataUrl, strokeLookup, parseWriteParams, writeHref, buildWritingDeck, wrapIndex,
  loadWritePrefs, saveWritePrefs, animationSpeed, type WritePrefs,
} from './phase3';
import { shareApp, shareFeedback } from './share';
import { loadSpeakingPack, getCachedSpeakingPack, timingLabel, timerSeconds, type SpeakingItem } from './speaking';
import { initAnalytics, canPromptInstall, promptInstall } from './analytics';
import { buildExport, exportFilename, type ExportFormat, type ExportScope } from './export';

initAnalytics();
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

function wordNoteHtml(w: Word): string {
  if (!w.note) return '';
  return `<p class="word-note" data-word-note="${w.id}">${esc(w.note)}</p>`;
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
    render(`<div class="card loading-card"><strong>Loading HSK ${level}…</strong><p class="muted small">Fetching ${getLevelMeta(level).wordCount} words</p></div>`, tab);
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
  pen: '<svg viewBox="0 0 24 24"><path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17z"/><path d="m13.5 6.5 3 3"/><path d="M14 20h6"/></svg>',
  phone: '<svg viewBox="0 0 24 24"><rect x="6.5" y="2.5" width="11" height="19" rx="2.6"/><path d="M12 6.5v6M9 9.5h6"/><path d="M10.8 18.6h2.4"/></svg>',
  copy: '<svg viewBox="0 0 24 24"><rect x="8.5" y="8.5" width="12" height="12" rx="2.5"/><path d="M15.5 8.5V6a2.5 2.5 0 0 0-2.5-2.5H6A2.5 2.5 0 0 0 3.5 6v7A2.5 2.5 0 0 0 6 15.5h2.5"/></svg>',
  external: '<svg viewBox="0 0 24 24"><path d="M14 4h6v6"/><path d="M20 4 11 13"/><path d="M18 14.5V19a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 19V8a1.5 1.5 0 0 1 1.5-1.5H10"/></svg>',
  share: '<svg viewBox="0 0 24 24"><path d="M12 15V3.5"/><path d="m7.5 8 4.5-4.5L16.5 8"/><path d="M8 11H6.5A1.5 1.5 0 0 0 5 12.5V19a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 19v-6.5A1.5 1.5 0 0 0 17.5 11H16"/></svg>',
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

// ---------- HSK certificate guide + sample Score Report facsimile ----------
const CHINESETEST_URL = 'https://www.chinesetest.cn/';
let certSampleSeq = 0;

function qrPatternSvg(x: number, y: number, size: number): string {
  const n = 21;
  const cell = size / n;
  let seed = 20260516;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const inFinder = (r: number, c: number) => (r < 8 && c < 8) || (r < 8 && c >= n - 8) || (r >= n - 8 && c < 8);
  let out = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    if (inFinder(r, c)) continue;
    if (rnd() > 0.52) out += '<rect x="' + (x + c * cell).toFixed(2) + '" y="' + (y + r * cell).toFixed(2) + '" width="' + (cell + 0.15).toFixed(2) + '" height="' + (cell + 0.15).toFixed(2) + '"/>';
  }
  const finder = (fr: number, fc: number) => {
    const fx = x + fc * cell, fy = y + fr * cell;
    return '<rect x="' + fx.toFixed(2) + '" y="' + fy.toFixed(2) + '" width="' + (7 * cell).toFixed(2) + '" height="' + (7 * cell).toFixed(2) + '"/>'
      + '<rect fill="#fff" x="' + (fx + cell).toFixed(2) + '" y="' + (fy + cell).toFixed(2) + '" width="' + (5 * cell).toFixed(2) + '" height="' + (5 * cell).toFixed(2) + '"/>'
      + '<rect x="' + (fx + 2 * cell).toFixed(2) + '" y="' + (fy + 2 * cell).toFixed(2) + '" width="' + (3 * cell).toFixed(2) + '" height="' + (3 * cell).toFixed(2) + '"/>';
  };
  return '<g fill="#2a211e">' + out + finder(0, 0) + finder(0, n - 7) + finder(n - 7, 0) + '</g>';
}

/** Clean custom-drawn SAMPLE facsimile of the bilingual CTI / CLEC HSK Examination Score Report (inline SVG, no images). */
function hskCertSampleSvg(): string {
  const uid = 'cert' + (++certSampleSeq);
  const serif = "'Songti SC','STSong','Noto Serif SC','SimSun',serif";
  const sans = "-apple-system,BlinkMacSystemFont,'PingFang SC','Noto Sans SC','Segoe UI',Roboto,sans-serif";
  const row = (y: number, label: string, value: string) =>
    '<text x="46" y="' + y + '" font-size="12.5" fill="#4a3f3a">' + label + '</text>'
    + '<text x="214" y="' + y + '" font-size="13" font-weight="600" fill="#1f1a18">' + value + '</text>'
    + '<line x1="208" y1="' + (y + 5) + '" x2="374" y2="' + (y + 5) + '" stroke="#cfc3b4" stroke-width="0.8"/>';
  const scoreRow = (y: number, label: string, score: string, max: string, bold = false) =>
    '<text x="58" y="' + y + '" font-size="13" ' + (bold ? 'font-weight="700" ' : '') + 'fill="#1f1a18">' + label + '</text>'
    + '<text x="262" y="' + y + '" font-size="13.5" font-weight="700" text-anchor="middle" fill="' + (bold ? '#b42318' : '#1f1a18') + '">' + score + '</text>'
    + '<text x="334" y="' + y + '" font-size="13" text-anchor="middle" fill="#4a3f3a">' + max + '</text>';
  return '<svg class="hsk-cert-svg" viewBox="0 0 420 600" role="img" aria-label="Sample HSK Level 1 Examination Score Report facsimile for Sample Learner: Listening 92 of 100, Reading 86 of 100, total 178 of 200. Sample only, not a real certificate." xmlns="http://www.w3.org/2000/svg">'
    + '<defs><clipPath id="' + uid + '-clip"><rect x="10" y="10" width="400" height="580" rx="4"/></clipPath></defs>'
    + '<rect x="10" y="10" width="400" height="580" rx="4" fill="#fffdf8" stroke="#b9a58c" stroke-width="1.2"/>'
    + '<rect x="18" y="18" width="384" height="564" rx="2" fill="none" stroke="#c8102e" stroke-width="1.6" opacity="0.75"/>'
    + '<rect x="22" y="22" width="376" height="556" fill="none" stroke="#c8102e" stroke-width="0.6" opacity="0.45"/>'
    + '<g font-family="' + serif + '" text-anchor="middle">'
    + '<text x="210" y="58" font-size="25" font-weight="700" letter-spacing="6" fill="#1f1a18">中文水平考试</text>'
    + '<text x="210" y="78" font-size="13" letter-spacing="1.2" fill="#3a302c" font-family="' + sans + '">Chinese Proficiency Test</text>'
    + '<text x="210" y="108" font-size="18" font-weight="700" letter-spacing="2" fill="#1f1a18">HSK（一级）成绩报告</text>'
    + '<text x="210" y="128" font-size="12.5" fill="#3a302c" font-family="' + sans + '">HSK (Level 1) Examination Score Report</text>'
    + '<text x="210" y="150" font-size="11.5" fill="#6b5d55" font-family="' + sans + '">汉考国际 · Chinese Testing International (CTI)</text>'
    + '</g>'
    + '<line x1="46" y1="162" x2="374" y2="162" stroke="#c8102e" stroke-width="1" opacity="0.6"/>'
    + '<g font-family="' + sans + '">'
    + row(190, 'Name / 姓名', 'Sample Learner')
    + row(216, 'Nationality / 国籍', 'United States')
    + row(242, 'Exam Date / 考试时间', '2026-05-16')
    + row(268, 'Certificate No. / 编号', 'H12026000000')
    + '</g>'
    + '<g font-family="' + sans + '">'
    + '<rect x="46" y="292" width="328" height="30" fill="#f8efe2" stroke="#b9a58c" stroke-width="0.9"/>'
    + '<text x="58" y="312" font-size="12.5" font-weight="700" fill="#1f1a18">Section / 部分</text>'
    + '<text x="262" y="312" font-size="12.5" font-weight="700" text-anchor="middle" fill="#1f1a18">Score / 分数</text>'
    + '<text x="334" y="312" font-size="12.5" font-weight="700" text-anchor="middle" fill="#1f1a18">Full / 满分</text>'
    + '<rect x="46" y="322" width="328" height="120" fill="none" stroke="#b9a58c" stroke-width="0.9"/>'
    + '<line x1="46" y1="352" x2="374" y2="352" stroke="#d9ccbb" stroke-width="0.8"/>'
    + '<line x1="46" y1="382" x2="374" y2="382" stroke="#d9ccbb" stroke-width="0.8"/>'
    + '<line x1="46" y1="412" x2="374" y2="412" stroke="#b9a58c" stroke-width="0.9"/>'
    + '<line x1="226" y1="292" x2="226" y2="412" stroke="#d9ccbb" stroke-width="0.8"/>'
    + '<line x1="300" y1="292" x2="300" y2="412" stroke="#d9ccbb" stroke-width="0.8"/>'
    + scoreRow(342, 'Listening / 听力', '92', '100')
    + scoreRow(372, 'Reading / 阅读', '86', '100')
    + scoreRow(402, 'Total Score / 总分', '178', '200', true)
    + '<text x="58" y="432" font-size="12" fill="#4a3f3a">Passing Score / 合格线: 120</text>'
    + '</g>'
    + '<line x1="46" y1="446" x2="374" y2="446" stroke="#c8102e" stroke-width="0.8" opacity="0.45"/>'
    // red SAMPLE seal
    + '<g transform="translate(112 512)" fill="none" stroke="#c8102e" opacity="0.82">'
    + '<circle r="40" stroke-width="2.4"/><circle r="34" stroke-width="0.9"/>'
    + '<path id="' + uid + '-arc" d="M -27 0 A 27 27 0 0 1 27 0" />'
    + '<text font-family="' + sans + '" font-size="8.5" font-weight="700" letter-spacing="1.5" fill="#c8102e" stroke="none"><textPath href="#' + uid + '-arc" startOffset="50%" text-anchor="middle">CHINESE TESTING INTL.</textPath></text>'
    + '<text y="5" text-anchor="middle" font-family="' + sans + '" font-size="15" font-weight="800" letter-spacing="1.5" fill="#c8102e" stroke="none">SAMPLE</text>'
    + '<text y="20" text-anchor="middle" font-family="' + serif + '" font-size="11" font-weight="700" fill="#c8102e" stroke="none">样张</text>'
    + '<text y="-12" text-anchor="middle" font-family="' + serif + '" font-size="9" fill="#c8102e" stroke="none">汉考国际</text>'
    + '</g>'
    // QR-style verification box
    + '<g><rect x="282" y="462" width="92" height="92" rx="3" fill="#fff" stroke="#b9a58c" stroke-width="0.9"/>'
    + qrPatternSvg(288, 468, 80)
    + '<text x="328" y="570" text-anchor="middle" font-family="' + sans + '" font-size="10" fill="#4a3f3a">Verification QR · chinesetest.cn</text></g>'
    + '<text x="112" y="570" text-anchor="middle" font-family="' + sans + '" font-size="10" fill="#8c817a">Facsimile for practice only</text>'
    // diagonal watermark
    + '<g clip-path="url(#' + uid + '-clip)" font-family="' + sans + '" text-anchor="middle" fill="#c8102e" opacity="0.11">'
    + '<text x="210" y="300" font-size="64" font-weight="800" letter-spacing="8" transform="rotate(-32 210 300)">SAMPLE</text>'
    + '<text x="210" y="352" font-size="40" font-weight="700" letter-spacing="14" transform="rotate(-32 210 352)">样张</text>'
    + '</g>'
    + '</svg>';
}

function hskCertSampleToggle(): string {
  return '<details class="hsk-cert-sample-toggle">'
    + '<summary><span class="hsk-cert-sample-ico" aria-hidden="true">▤</span><span>Preview sample HSK Score Report</span><span class="hsk-info-chev" aria-hidden="true">›</span></summary>'
    + '<div class="hsk-cert-sample-body">' + hskCertSampleSvg()
    + '<p class="hsk-cert-sample-note">Sample only · 样张. Your real report shows your own name, scores, certificate number, and verification QR code.</p></div>'
    + '</details>';
}

function hskCertLink(): string {
  return '<a class="hsk-cert-link" href="' + CHINESETEST_URL + '" target="_blank" rel="noopener noreferrer">chinesetest.cn</a>';
}

function hskCertCard(): string {
  return '<details class="hsk-info hsk-cert" id="hsk-cert">'
    + '<summary><span class="hsk-info-q" aria-hidden="true">证</span><span>How to Get Your HSK Certificate</span><span class="hsk-info-chev" aria-hidden="true">›</span></summary>'
    + '<div class="hsk-info-body">'
    + '<p>Pass the official exam and you earn an official <strong>HSK Examination Score Report</strong> from Chinese Testing International (CTI). It is accepted worldwide for Chinese university admissions, scholarships (valid 2 years), and career credentials.</p>'
    + '<p><strong>How to take it:</strong></p>'
    + '<ol class="hsk-cert-steps">'
    + '<li>Practice with this app and pass the Mock Test here first.</li>'
    + '<li>Find an official test center (1,500+ centers worldwide, plus online home-based options where available) and register at ' + hskCertLink() + '.</li>'
    + '<li>Take the exam. Online results post in about 15 days (computer/online) or about 1 month (paper), with a certificate number and QR code you can verify. In-person exams send a free printed score report to the test center (about 45–60 days), while <strong>online / Home Edition</strong> test takers get the <strong>downloadable official PDF score report</strong> (with the verification QR code) in their chinesetest.cn account in about 15 days, and can optionally request a mailed paper copy through the Extra Score Report service for a fee.</li>'
    + '</ol>'
    + '<p class="hsk-cert-pass-marks"><strong>Pass marks:</strong> HSK 1 requires <strong>120 / 200</strong>; HSK 2–4 require <strong>180 / 300</strong>.</p>'
    + hskCertSampleToggle()
    + '<p class="hsk-cert-faq"><a class="hsk-cert-link" href="./faq.html">Have questions about fees, speaking tests, or retakes? Read the HSK Exam FAQ &rarr;</a></p>'
    + '</div></details>';
}

function hskCertPassCallout(): string {
  return '<div class="card hsk-cert-pass" id="hsk-cert-pass">'
    + '<strong class="hsk-cert-pass-title">🎓 Ready for the official HSK certificate?</strong>'
    + '<p>Great work passing the mock test! When you feel ready, register for the official exam at ' + hskCertLink() + ' to earn your official HSK Examination Score Report.</p>'
    + hskCertSampleToggle()
    + '</div>';
}


// ---------- Home notice (dismissible, remembered on device) ----------
const HOME_NOTICE_KEY = 'notice-2027-01-export-offline';
const HOME_NOTICE_TEXT = 'New: Export word lists to Anki, Pleco, or a spreadsheet (Progress tab). The app now also works offline after one online visit \u2014 all 5,400 words, HSK 1\u20136, following the 2025 exam syllabus.';
function homeNoticeHtml(): string {
  try { if (localStorage.getItem(HOME_NOTICE_KEY)) return ''; } catch { /* storage unavailable: show notice */ }
  return `<section class="card home-notice" id="home-notice"><p>${HOME_NOTICE_TEXT}</p><button type="button" class="home-notice-dismiss" id="home-notice-dismiss" aria-label="Dismiss notice">&times;</button></section>`;
}
function bindHomeNotice() {
  document.getElementById('home-notice-dismiss')?.addEventListener('click', () => {
    try { localStorage.setItem(HOME_NOTICE_KEY, 'dismissed'); } catch { /* ignore */ }
    document.getElementById('home-notice')?.remove();
  });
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
    ${homeNoticeHtml()}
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
      ${practiceCard('#/write', 'pen', 'green', 'Writing', '写汉字', 'Stroke order · trace')}
    </div>
    ${displayPrefsBar()}
    <details class="hsk-info" id="hsk-info">
      <summary><span class="hsk-info-q" aria-hidden="true">?</span><span>What is HSK 3.0?</span><span class="hsk-info-chev" aria-hidden="true">›</span></summary>
      <div class="hsk-info-body">
        <p><strong>What is HSK?</strong> HSK (汉语水平考试) is China's official standardized exam for Mandarin learners.</p>
        <p><strong>Why HSK 3.0?</strong> This app follows the 2025 HSK exam syllabus (《HSK考试大纲》), the list the current exam tests: Level 1 has 300 words, well beyond the older 150-word list, and all 6 core levels together have ${ALL_HSK_TOTAL_WORDS.toLocaleString()} words across HSK 1–6 so you can grow step by step.</p>
        <p><strong>Dictionary credit.</strong> Some English meanings and Traditional forms come from CC-CEDICT, a Chinese-English dictionary published by MDBG, licensed under Creative Commons Attribution-ShareAlike 4.0 (CC BY-SA 4.0). Word-list downloads from the Progress page carry the same credit.</p>
      </div>
    </details>
    ${hskCertCard()}
    <div class="home-install-share">
      ${homeScreenGuideCard()}
      ${shareAppCard()}
    </div>
    ${youtubeQrCard()}
    <nav class="app-footer" aria-label="More from Let's Learn Chinese">
      <a href="#/install" id="footer-install-link">Add to Home Screen</a>
      <span aria-hidden="true">&middot;</span>
      <a href="./faq.html" id="footer-faq-link">HSK Exam FAQ</a>
    </nav>`, 'home');
  bindShareButtons();
  bindHomeNotice();
  document.getElementById('greet-word')?.addEventListener('click', playGreeting);
  document.getElementById('greet-audio')?.addEventListener('click', playGreeting);
  bindLevelSwitcher(renderHome, 'home');
  bindDisplayPrefs(renderHome);
}

// ---------- Add to Home Screen guide (John's doc) ----------
const APP_URL = 'https://johndimalanta-cmd.github.io/hsk1-practice-v2/';
const INSTALL_GUIDE_IMAGE = './images/add-to-home-screen.jpg';
const INSTALL_GUIDE_ANDROID_IMAGE = './images/add-to-home-screen-android.svg';
const INSTALL_GUIDE_ANDROID_ALT = "Visual infographic guide titled 'How to Add Let's Learn Chinese Web App to Your Android Home Screen'. Step 1: Open the app in Chrome: johndimalanta-cmd.github.io/hsk1-practice-v2/. Step 2: Tap the ⋮ menu next to the address bar. Step 3: Tap 'Install and create shortcut'. Older Chrome says 'Add to Home screen' or 'Install app'. Step 4: Tap 'Install' if Chrome offers it. If not, tap 'Create shortcut', then 'Add'. Step 5: Open the new icon on your Home Screen once to check it works. Samsung: In Samsung Internet, tap the menu, then 'Add page to', then 'Home screen'.";
const INSTALL_GUIDE_ALT = "A clean, modern visual infographic guide titled 'How to Add Let's Learn Chinese Web App to Your iPhone Home Screen'. Set in a Nano Banana visual style with bright yellow, sleek card layouts, rounded UI panels, and clear step-by-step illustrations for iOS Safari users. Step 1: Open Safari app. Step 2: Tap the tabs/double-square button. Step 3: Tap the plus (+) icon to open a new tab. Step 4: Paste the web link https://johndimalanta-cmd.github.io/hsk1-practice-v2/ into the URL address bar and press Go/Arrow. Step 5: On the website page, tap the 3-line menu button located at the bottom-left of the browser bar. The popup menu card containing options like 'Ask Siri', 'Translate Website...', and 'Share' is positioned neatly to the left side of the screen, keeping the 3-line menu button on the bottom left fully uncovered and clearly visible. Step 6: Select 'Share' from the menu. Step 7: Tap 'View More' if needed and select 'Add to Home Screen'. Step 8: Tap 'Add' at the top right to save the app icon directly to your home screen.";

function homeScreenGuideCard(): string {
  return `<a class="install-card card" id="home-install-card" href="#/install" aria-label="Add App to Home Screen: how-to guide">
      <span class="install-card-ico">${icon('phone')}</span>
      <span class="install-card-text"><strong>Add App to Home Screen</strong><span>Step-by-step picture guide</span></span>
      <span class="chev" aria-hidden="true">›</span>
    </a>`;
}

// ---------- Share App (one tap) ----------
function shareAppCard(): string {
  return `<button type="button" class="install-card share-card card" id="home-share-btn" data-share-app aria-label="Share App with friends">
      <span class="install-card-ico share-card-ico">${icon('share')}</span>
      <span class="install-card-text"><strong data-share-label>Share App</strong><span data-share-sub>Send it to friends in one tap</span></span>
      <span class="chev" aria-hidden="true">›</span>
    </button>`;
}

const shareLabelTimers = new WeakMap<HTMLElement, number>();
function bindShareButtons() {
  app.querySelectorAll<HTMLButtonElement>('[data-share-app]').forEach((btn) => btn.addEventListener('click', async () => {
    if (btn.dataset.busy === '1') return;
    btn.dataset.busy = '1';
    const result = await shareApp();
    btn.dataset.busy = '';
    const msg = shareFeedback(result);
    if (!msg || !btn.isConnected) return;
    const label = btn.querySelector<HTMLElement>('[data-share-label]');
    if (label) {
      if (!label.dataset.orig) label.dataset.orig = label.textContent || '';
      label.textContent = msg;
      btn.classList.add('shared-done');
      clearTimeout(shareLabelTimers.get(btn));
      shareLabelTimers.set(btn, window.setTimeout(() => {
        label.textContent = label.dataset.orig || '';
        btn.classList.remove('shared-done');
      }, 2500));
    }
    toast(msg);
  }));
}

function learnerQuoteCard(): string {
  return `<figure class="card learner-quote" id="learner-quote">
      <blockquote class="learner-quote-text">“This is very well designed!”</blockquote>
      <figcaption class="learner-quote-by">— Early HSK 1 learner (30 cards completed in one sitting)</figcaption>
    </figure>`;
}

function renderInstallGuide() {
  render(`
    ${topbar('Add to Home Screen', '', '#/home')}
    <article class="install-guide">
      <div class="card install-text">
        <h2 class="install-title">How to Add Let’s Learn Chinese App to Your Home Screen</h2>
        <p class="install-intro">Access the free HSK 1–6 Mandarin practice web app directly on your phone with no sign-up required. Follow this visually guided guide to install it like a native app.</p>
        <div class="install-platforms">
          <button type="button" class="btn btn-outline" data-scroll-to="install-iphone">iPhone / iPad</button>
          <button type="button" class="btn btn-outline" data-scroll-to="install-android">Android</button>
        </div>
      </div>
      ${learnerQuoteCard()}
      <h3 class="install-platform-title" id="install-iphone">iPhone / iPad</h3>
      <figure class="card install-figure">
        <a class="install-img-link" href="${INSTALL_GUIDE_IMAGE}" target="_blank" rel="noopener" aria-label="Open the 8-step picture guide full size in a new tab">
          <img class="install-img" id="install-img" src="${INSTALL_GUIDE_IMAGE}" width="912" height="1168" alt="${esc(INSTALL_GUIDE_ALT)}" decoding="async">
        </a>
        <figcaption class="install-caption">${icon('external')} Tap the picture to open it full size</figcaption>
      </figure>
      <div class="card install-text" id="install-android">
        <h3 class="install-platform-title">Android</h3>
        <p class="install-intro">Use Chrome on your Android phone:</p>
        <ol class="install-steps">
          <li>Open the app in Chrome: <a class="install-app-link" href="${APP_URL}" target="_blank" rel="noopener">${APP_URL}</a></li>
          <li>Tap the <strong>⋮</strong> menu next to the address bar.</li>
          <li>Tap <strong>Install and create shortcut</strong>. Older Chrome says <strong>Add to Home screen</strong> or <strong>Install app</strong>.</li>
          <li>Tap <strong>Install</strong> if Chrome offers it. If not, tap <strong>Create shortcut</strong>, then <strong>Add</strong>.</li>
          <li>Open the new icon on your Home Screen once to check it works.</li>
        </ol>
        <p class="install-tip">Choose <strong>Install</strong> when Chrome offers it, so the app opens on its own like a native app. Menu names can vary a little by phone and Chrome version. In Samsung Internet, tap the menu, then <strong>Add page to</strong>, then <strong>Home screen</strong>.</p>
        <figure class="install-figure">
          <a class="install-img-link" href="${INSTALL_GUIDE_ANDROID_IMAGE}" target="_blank" rel="noopener" aria-label="Open the Android picture guide full size in a new tab">
            <img class="install-img" id="android-install-img" src="${INSTALL_GUIDE_ANDROID_IMAGE}" width="912" height="1168" alt="${esc(INSTALL_GUIDE_ANDROID_ALT)}" decoding="async">
          </a>
          <figcaption class="install-caption">${icon('external')} Tap the picture to open it full size</figcaption>
        </figure>
        <button type="button" class="btn btn-primary" id="android-install-btn" ${canPromptInstall() ? '' : 'hidden'}>Install App</button>
      </div>
      <div class="card install-text">
        <p class="install-link-line"><strong>App Link: </strong><a class="install-app-link" href="${APP_URL}" target="_blank" rel="noopener">${APP_URL}</a></p>
        <p class="install-tip"><em>Tip: Listen to the welcome message by tapping the red speaker button next to the Chinese title once loaded.</em></p>
        <div class="install-actions">
          <button type="button" class="btn btn-primary install-share-btn" id="install-share-btn" data-share-app>${icon('share')} <span data-share-label>Share App with Friends</span></button>
          <button type="button" class="btn btn-outline" id="copy-app-link">${icon('copy')} Copy App Link</button>
          <a class="btn btn-outline" id="open-standalone" href="./install.html" target="_blank" rel="noopener">${icon('external')} Open Standalone Guide</a>
        </div>
      </div>
      <a class="btn btn-outline install-back" href="#/home">Back to Home</a>
    </article>`, 'home');
  app.querySelectorAll<HTMLButtonElement>('[data-scroll-to]').forEach((b) => b.addEventListener('click', () => {
    document.getElementById(b.dataset.scrollTo || '')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }));
  document.getElementById('android-install-btn')?.addEventListener('click', async () => {
    if (await promptInstall()) toast('App installed. Open it from your Home Screen.');
  });
  document.getElementById('copy-app-link')?.addEventListener('click', async () => {
    let done = false;
    try { await navigator.clipboard.writeText(APP_URL); done = true; } catch { /* fall back below */ }
    if (!done) {
      try {
        const ta = document.createElement('textarea');
        ta.value = APP_URL; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select();
        done = document.execCommand('copy');
        ta.remove();
      } catch { done = false; }
    }
    toast(done ? 'App link copied!' : 'Copy didn’t work — long-press the App Link above to copy it.');
  });
  bindShareButtons();
}

function youtubeQrCard(): string {
  const YT = "https://youtube.com/@kuai4zi";
  return `<section class="yt-qr card" aria-label="Let's Learn Chinese on YouTube">
      <a class="yt-qr-img" href="${YT}" target="_blank" rel="noopener noreferrer" aria-label="Open Let's Learn Chinese on YouTube"><img src="./youtube-qr.png" width="112" height="112" alt="QR code for youtube.com/@kuai4zi" decoding="async"></a>
      <div class="yt-qr-text"><strong>Let's Learn Chinese on YouTube</strong><span class="yt-qr-sub">Scan or tap for HSK 3.0 lessons &amp; Playlists 101–106</span><a class="yt-qr-link" href="${YT}" target="_blank" rel="noopener noreferrer">${icon('yt')} youtube.com/@kuai4zi</a></div>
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
      ${practiceCard('#/write', 'pen', 'green', 'Writing', '写汉字', 'Stroke order · trace')}
      ${practiceCard('#/speaking', 'speaker', 'blue', 'HSK 3 Speaking', '口语', '3 mock sets · 45 prompts')}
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
        ${wordNoteHtml(w)}
        ${writeCardLink(w)}
      ` : '<p class="flip-hint">Tap anywhere on the card to reveal</p>'}
    </div>
    ${speedButtons(String(w.id))}
    ${flash.flipped
      ? `<div class="two-actions"><button class="btn btn-soft-red" id="btn-again">Again · 再来</button><button class="btn btn-green" id="btn-know">Know it · 认识</button></div>`
      : `<button class="btn btn-primary" id="btn-flip">${icon('flip')} Flip card</button>`}`);
  bindSpeak();
  bindDisplayPrefs(renderFlash);
  const flip = () => { flash!.flipped = !flash!.flipped; renderFlash(); };
  document.getElementById('fcard')?.addEventListener('click', (e) => { if (!(e.target as HTMLElement).closest('button, a')) flip(); });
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
        ${wordNoteHtml(w)}
        ${writeCardLink(w)}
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
  document.getElementById('srs-card')?.addEventListener('click', (e) => { if (!(e.target as HTMLElement).closest('button, a')) flip(); });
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
    </div>
    ${hskCertCard()}`);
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
    ${b.passed ? hskCertPassCallout() : ''}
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
      <div class="video-list">${g.items.map((v) => `<a class="video card" href="${watchUrl(v)}" target="_blank" rel="noopener">
        <span class="thumb"><img src="${thumbUrl(v.id)}" alt="" loading="lazy" onerror="this.style.display='none'"><span class="thumb-play">${icon('playSolid')}</span><span class="dur">${esc(v.duration)}</span></span>
        <span class="video-text"><strong>${esc(v.title)}</strong><span class="muted small">${esc(v.subtitle)}</span></span></a>`).join('')}</div>`).join('')}
    <p class="muted small center">Videos open on YouTube.</p>
    ${youtubeQrCard()}`, 'videos');
}

// ---------- Progress ----------
let backupNotice: { ok: boolean; text: string } | null = null;
let exportNotice: { ok: boolean; text: string } | null = null;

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
    <h2 class="section-title">Export word lists</h2>
    <div class="card backup">
      <p class="muted small">Download words to study in Anki or Pleco, or as a spreadsheet (CSV). Free, no account. The file includes a credit line for CC-CEDICT, the dictionary some meanings come from (CC BY-SA 4.0).</p>
      <div class="export-controls">
        <label class="export-field">Words
          <select id="export-scope">
            <option value="level">All of ${meta.title} (${meta.wordCount} words)</option>
            <option value="lesson">One ${meta.title} lesson</option>
            <option value="mistakes">My mistakes (${state.mistakes.length})</option>
          </select>
        </label>
        <label class="export-field" id="export-lesson-field" hidden>Lesson
          <select id="export-lesson">
            ${Array.from({ length: meta.lessonCount }, (_, i) => `<option value="${i + 1}">Lesson ${i + 1}</option>`).join('')}
          </select>
        </label>
      </div>
      <div class="backup-actions">
        <button class="btn btn-outline" data-export-format="anki">Download for Anki (.txt)</button>
        <button class="btn btn-outline" data-export-format="pleco">Download for Pleco (.txt)</button>
        <button class="btn btn-outline" data-export-format="csv">Download spreadsheet (.csv)</button>
      </div>
      ${exportNotice ? `<p class="backup-msg ${exportNotice.ok ? 'ok' : 'bad'}" role="status">${esc(exportNotice.text)}</p>` : ''}
    </div>
    <h2 class="section-title">Backup &amp; restore</h2>
    <div class="card backup">
      <p class="muted small">Your progress is saved on this phone only. Export a backup file to move to a new phone or keep a copy. Nothing is sent anywhere.</p>
      <div class="backup-actions">
        <button class="btn btn-outline" id="export-btn">Export progress file</button>
        <button class="btn btn-outline" id="copy-backup-btn">Copy backup text</button>
        <button class="btn btn-outline" id="import-btn">Import progress file</button>
        <input type="file" id="import-file" accept=".json,application/json" hidden />
      </div>
      ${backupNotice ? `<p class="backup-msg ${backupNotice.ok ? 'ok' : 'bad'}" role="status">${esc(backupNotice.text)}</p>` : ''}
    </div>
    <div class="progress-install-link progress-share-links">
      <button type="button" class="progress-share-btn" id="progress-share-btn" data-share-app>${icon('share')} <span data-share-label>Share App</span></button>
      <a href="#/install" id="progress-install-link">${icon('phone')} How to add this app to your Home Screen</a>
      <a href="./faq.html" id="progress-faq-link">HSK Exam FAQ</a>
    </div>
    <button class="link-btn danger-link" id="reset-btn">Reset progress</button>`, 'progress');
  bindSpeak();
  bindShareButtons();
  app.querySelectorAll<HTMLButtonElement>('[data-prog-level]').forEach((b) => b.addEventListener('click', () => {
    const lvl = Number(b.dataset.progLevel) as HskLevel;
    if (lvl >= 1 && lvl <= 6) {
      activeLevel = lvl;
      saveActiveLevel(storage, activeLevel);
      ensureLevelLoaded(activeLevel, renderProgress, 'progress');
    }
  }));
  const scopeSelect = document.getElementById('export-scope') as HTMLSelectElement | null;
  const lessonField = document.getElementById('export-lesson-field');
  scopeSelect?.addEventListener('change', () => {
    if (lessonField) lessonField.hidden = scopeSelect.value !== 'lesson';
  });
  app.querySelectorAll<HTMLButtonElement>('[data-export-format]').forEach((b) => b.addEventListener('click', async () => {
    const format = b.dataset.exportFormat as ExportFormat;
    const scopeKind = scopeSelect?.value ?? 'level';
    try {
      let words: Word[] = [];
      let scope: ExportScope;
      if (scopeKind === 'mistakes') {
        const levels = [...new Set(state.mistakes.map((id) => levelOfWordId(id)).filter((l): l is HskLevel => l !== null))];
        await Promise.all(levels.map((l) => loadLevelWords(l)));
        words = state.mistakes.map((id) => getWordById(id)).filter((w): w is Word => Boolean(w));
        scope = { slug: 'mistakes', label: 'My mistakes' };
        if (!words.length) {
          exportNotice = { ok: false, text: 'No mistakes to export yet. Words you miss in practice will collect here.' };
          renderProgress(); return;
        }
      } else if (scopeKind === 'lesson') {
        const lesson = Number((document.getElementById('export-lesson') as HTMLSelectElement | null)?.value ?? 1);
        words = (await loadLevelWords(activeLevel)).filter((w) => w.lesson === lesson);
        scope = { slug: `hsk${activeLevel}-lesson${lesson}`, label: `${meta.title} Lesson ${lesson}` };
      } else {
        words = await loadLevelWords(activeLevel);
        scope = { slug: `hsk${activeLevel}`, label: meta.title };
      }
      const blob = new Blob([buildExport(words, scope, format)], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = exportFilename(scope, format);
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      exportNotice = { ok: true, text: `Exported ${words.length} words (${scope.label}) for ${format === 'csv' ? 'a spreadsheet' : format === 'anki' ? 'Anki' : 'Pleco'}.` };
    } catch {
      exportNotice = { ok: false, text: 'Export did not work. Check your connection and try again.' };
    }
    renderProgress();
  }));
  const backupText = () => JSON.stringify(makeBackup(state, new Date(), {
    settings, activeLevel, writePrefs: loadWritePrefs(storage),
  }), null, 2);
  document.getElementById('export-btn')?.addEventListener('click', () => {
    const blob = new Blob([backupText()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = backupFilename();
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    backupNotice = { ok: true, text: 'Progress file exported. Keep it somewhere safe (like iCloud Drive or Files).' };
    renderProgress();
  });
  document.getElementById('copy-backup-btn')?.addEventListener('click', async () => {
    const text = backupText();
    try {
      await navigator.clipboard.writeText(text);
      backupNotice = { ok: true, text: 'Backup text copied. Paste it into a note or file to keep it.' };
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      let copied = false;
      try { copied = document.execCommand('copy'); } catch { copied = false; }
      ta.remove();
      backupNotice = copied
        ? { ok: true, text: 'Backup text copied. Paste it into a note or file to keep it.' }
        : { ok: false, text: 'Copy did not work on this phone. Use Export progress file instead.' };
    }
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
      const incoming = res.state;
      const srsCount = incoming.srs ? Object.keys(incoming.srs).length : 0;
      const when = res.exportedAt ? new Date(res.exportedAt).toLocaleDateString() : null;
      const summary = [
        when ? `Exported ${when}.` : null,
        `${incoming.mastered.length} mastered words, ${incoming.streak}-day streak${srsCount ? `, ${srsCount} review cards` : ''}.`,
        res.settings ? 'Display settings included.' : null,
      ].filter(Boolean).join(' ');
      if (!confirm(`Import this progress? ${summary} It will replace the progress on this phone (${state.mastered.length} mastered words).`)) {
        backupNotice = { ok: false, text: 'Import cancelled. Your progress on this phone was not changed.' };
        renderProgress(); return;
      }
      state = incoming; save();
      if (res.settings) { settings = res.settings; savePrefs(); setSpeechLang(speechLang(settings.script)); }
      if (res.activeLevel !== null) { activeLevel = res.activeLevel as HskLevel; saveActiveLevel(storage, activeLevel); }
      if (res.writePrefs) { writePrefs = res.writePrefs; saveWritePrefs(storage, res.writePrefs); }
      backupNotice = { ok: true, text: `Progress imported: ${state.mastered.length} mastered words, ${state.streak}-day streak${srsCount ? `, ${srsCount} review cards` : ''}.` };
      ensureLevelLoaded(activeLevel, renderProgress, 'progress');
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
  return `<div class="card word-row${w.note ? ' has-note' : ''}">
    <div class="word-hz" lang="${zhLang()}">${esc(hz(w))}</div>
    <div class="word-info">
      <div class="word-py">${py(w.pinyin)}</div>
      <div class="word-en">${esc(w.english)}</div>
      ${showLesson ? `<div class="muted small">Lesson ${w.lesson} · ${esc(w.lessonZh)}</div>` : ''}
    </div>
    <button class="round-btn small red-soft" data-speak="normal" data-word="${w.id}" aria-label="Play ${esc(hz(w))}">${icon('speaker')}</button>
    <button class="round-btn small" data-speak="slow" data-word="${w.id}" aria-label="Play ${esc(hz(w))} slowly">${icon('speaker')}<span class="slow-tag">0.8×</span></button>
    <a class="round-btn small write-link" href="${writeHref(w.id)}" aria-label="Practice writing ${esc(hz(w))}" title="Write">${icon('pen')}</a>
    ${wordNoteHtml(w)}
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
        <a class="btn btn-outline" href="${writeHref(null, lesson)}">${icon('pen')} Writing Practice</a>
      </div>
    </div>
    ${displayPrefsBar(switchToggle('pinyin-toggle', 'Hide pinyin', settings.hidePinyin))}
    ${guideHtml}
    <div class="group-head"><h2>Words <span class="zh">生词</span></h2><span class="muted small">${words.length} words</span></div>
    <div class="word-grid-2">${words.map((w) => wordRow(w, false)).join('')}</div>
    <div class="lesson-nav">
      ${lesson > 1 ? `<a class="btn btn-outline" href="#/lesson/${lesson - 1}">← Lesson ${lesson - 1}</a>` : '<span></span>'}
      ${lesson < meta.lessonCount ? `<a class="btn btn-outline" href="#/lesson/${lesson + 1}">Lesson ${lesson + 1} →</a>` : '<span></span>'}
    </div>`);
  bindSpeak();
  bindDisplayPrefs(() => renderLessonDetail(lesson));
}

// ---------- Writing Practice (Phase 3: stroke order + tracing) ----------
let writePrefs: WritePrefs = loadWritePrefs(storage);
interface WriteSession {
  deck: Word[];
  index: number;
  charIndex: number;
  lesson: number | null;
  level: HskLevel;
  key: string;
  doneChars: number;
}
let writeSession: WriteSession | null = null;
type HWModule = typeof import('hanzi-writer');
let hwModule: Promise<HWModule['default']> | null = null;
function loadHanziWriter(): Promise<HWModule['default']> {
  if (!hwModule) hwModule = import('hanzi-writer').then((m) => m.default).catch((e) => { hwModule = null; throw e; });
  return hwModule;
}
interface WriterLike {
  animateCharacter(o?: { onComplete?: (r: { canceled: boolean }) => void }): Promise<unknown>;
  quiz(o?: Record<string, unknown>): Promise<unknown>;
  cancelQuiz(): void;
  showOutline(): Promise<unknown>;
  hideOutline(): Promise<unknown>;
  showCharacter(): Promise<unknown>;
  hideCharacter(): Promise<unknown>;
}
let activeWriter: WriterLike | null = null;
let writerToken = 0;
let autoAdvanceTimer = 0;
const strokeCache = new Map<string, Promise<unknown>>();

function writeCardLink(w: Word): string {
  return `<a class="card-write" href="${writeHref(w.id)}" aria-label="Practice writing ${esc(hz(w))}">${icon('pen')} Write ✍️</a>`;
}

function fetchStrokeData(ch: string): Promise<unknown> {
  const url = strokeDataUrl(ch);
  let p = strokeCache.get(url);
  if (!p) {
    p = fetch(url).then(async (res) => {
      if (!res.ok) throw new Error('stroke data ' + res.status);
      const data = await res.json();
      if (!data || !Array.isArray(data.strokes) || !data.strokes.length) throw new Error('bad stroke data');
      return data;
    }).catch((e) => { strokeCache.delete(url); throw e; });
    strokeCache.set(url, p);
  }
  return p;
}

function startWrite() {
  const params = parseWriteParams(location.hash, activeMeta().lessonCount);
  const pool = activeWords();
  const deck = buildWritingDeck(pool, { wordId: params.wordId, lesson: params.lesson });
  const first = deck[0];
  const chars = first ? wordChars(first, settings.script) : [];
  const lesson = params.lesson;
  writeSession = {
    deck,
    index: 0,
    charIndex: params.charIndex !== null ? Math.min(params.charIndex, Math.max(0, chars.length - 1)) : 0,
    lesson,
    level: activeLevel,
    key: location.hash,
    doneChars: 0,
  };
  renderWrite();
}

function writeScopeText(s: WriteSession): string {
  if (s.lesson) return `${activeMeta().title} · Lesson ${s.lesson}`;
  return `All ${activeMeta().title} words`;
}

function lessonPickerHtml(s: WriteSession): string {
  const lessons = listLessons([], activeWords());
  return `<label class="write-lesson"><span class="muted small">Lesson</span>
    <select id="write-lesson-select" aria-label="Choose lesson for writing practice">
      <option value="">All ${activeMeta().title} words</option>
      ${lessons.map((l) => `<option value="${l.lesson}" ${s.lesson === l.lesson ? 'selected' : ''}>${l.lesson}. ${esc(l.lessonZh)} (${l.total})</option>`).join('')}
    </select></label>`;
}

function charPillsHtml(chars: string[], active: number): string {
  if (chars.length < 2) return '';
  return `<div class="char-pills" role="group" aria-label="Choose a character">${chars.map((c, i) =>
    `<button type="button" class="char-pill ${i === active ? 'on' : ''}" data-char-index="${i}" aria-pressed="${i === active}" lang="${zhLang()}">${esc(c)}</button>`).join('<span class="pill-sep" aria-hidden="true">|</span>')}</div>`;
}

function renderWrite() {
  if (!writeSession || writeSession.level !== activeLevel) return startWrite();
  const s = writeSession;
  clearTimeout(autoAdvanceTimer);
  const token = ++writerToken;
  activeWriter = null;
  const meta = activeMeta();
  const back = s.lesson ? `#/lesson/${s.lesson}` : '#/practice';
  if (!s.deck.length) {
    render(`${topbar('Writing Practice', '', back)}<div class="card center empty"><h2>No characters here yet</h2><a class="btn btn-primary" href="#/practice">Back to Practice</a></div>`);
    return;
  }
  s.index = wrapIndex(s.index, s.deck.length);
  const w = s.deck[s.index];
  const chars = wordChars(w, settings.script);
  s.charIndex = Math.min(s.charIndex, Math.max(0, chars.length - 1));
  const ch = chars[s.charIndex] ?? '';
  const lookup = strokeLookup(ch);
  const trace = writePrefs.mode === 'trace';
  const total = chars.length;

  render(`
    ${topbar(`Writing · ${meta.title}`, `<span class="count">${s.index + 1}/${s.deck.length}</span>`, back)}
    ${levelSwitcher()}
    <div class="write-layout" id="write-layout">
      <section class="write-stage">
        <div class="write-grid" id="write-grid" aria-label="Character writing grid for ${esc(ch)}">
          <svg class="grid-lines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <rect x="1" y="1" width="98" height="98"/>
            <line x1="50" y1="0" x2="50" y2="100"/><line x1="0" y1="50" x2="100" y2="50"/>
            <line x1="0" y1="0" x2="100" y2="100"/><line x1="100" y1="0" x2="0" y2="100"/>
          </svg>
          <div class="writer-target" id="writer-target"></div>
          <div class="write-loading" id="write-loading">Loading strokes…</div>
          <div class="write-fallback hidden" id="write-fallback">
            <div class="fallback-char" lang="${zhLang()}">${esc(ch)}</div>
            <p><strong>Stroke guide unavailable</strong></p>
            <p class="muted small" id="fallback-reason">This character’s stroke data couldn’t load. You can still copy it by eye, or try again when online.</p>
            <button type="button" class="btn btn-outline" id="write-retry-load">Try again</button>
          </div>
        </div>
        <div class="write-status" id="write-status" aria-live="polite">${trace ? 'Trace each stroke in order with your finger or mouse.' : 'Tap “Animate stroke order” to watch how it is written.'}</div>
        <div class="write-celebrate hidden" id="write-celebrate" role="status"></div>
      </section>
      <section class="write-side">
        <div class="card write-word">
          <div class="write-word-top">
            <span class="badge">${esc(writeScopeText(s))} · L${w.lesson}</span>
            <button type="button" class="round-btn small red-soft" id="write-listen" aria-label="Listen to ${esc(hz(w))}">${icon('speaker')}</button>
          </div>
          <div class="write-hanzi" lang="${zhLang()}">${esc(hz(w))}</div>
          ${settings.hidePinyin ? '' : `<div class="write-py">${py(w.pinyin)}</div>`}
          <div class="write-en">${esc(shortMeaning(w.english))}</div>
          ${wordNoteHtml(w)}
          ${charPillsHtml(chars, s.charIndex)}
          ${total > 1 ? `<p class="muted small char-pos">Character ${s.charIndex + 1} of ${total}${lookup.substituted ? ` · showing standard form ${esc(lookup.dataChar)}` : ''}</p>` : (lookup.substituted ? `<p class="muted small char-pos">Showing standard form ${esc(lookup.dataChar)}</p>` : '')}
        </div>
        <div class="write-modes seg" role="group" aria-label="Writing mode">
          <button type="button" class="seg-btn ${!trace ? 'on' : ''}" data-write-mode="watch" aria-pressed="${!trace}">👀 Watch</button>
          <button type="button" class="seg-btn ${trace ? 'on' : ''}" data-write-mode="trace" aria-pressed="${trace}">✍️ Trace</button>
        </div>
        <div class="write-controls">
          ${trace ? '' : `<button type="button" class="btn btn-primary" id="write-animate">${icon('playSolid')} Animate stroke order</button>`}
          <div class="write-toggles">
            <div class="seg" role="group" aria-label="Animation speed">
              <button type="button" class="seg-btn ${writePrefs.speed === 'normal' ? 'on' : ''}" data-anim-speed="normal" aria-pressed="${writePrefs.speed === 'normal'}">Normal</button>
              <button type="button" class="seg-btn ${writePrefs.speed === 'slow' ? 'on' : ''}" data-anim-speed="slow" aria-pressed="${writePrefs.speed === 'slow'}">Slow</button>
            </div>
            ${switchToggle('outline-toggle', trace ? 'Show outline' : 'Show outline', writePrefs.outline)}
          </div>
          ${trace ? `<button type="button" class="btn btn-outline" id="write-hint">${icon('playSolid')} Watch strokes</button>` : ''}
          <button type="button" class="btn btn-outline" id="write-clear">${icon('flip')} ${trace ? 'Clear / Retry' : 'Replay'}</button>
        </div>
        <div class="write-nav">
          <button type="button" class="btn btn-outline" id="write-prev">← Prev</button>
          <button type="button" class="btn btn-primary" id="write-next">Next →</button>
        </div>
        ${displayPrefsBar(switchToggle('pinyin-toggle', 'Hide pinyin', settings.hidePinyin))}
        ${lessonPickerHtml(s)}
      </section>
    </div>`, 'practice');

  bindLevelSwitcher(() => { writeSession = null; startWrite(); }, 'practice');
  bindDisplayPrefs(renderWrite);
  bindWriteControls(s, ch, token);
  void mountWriter(s, ch, token);
}

function setWriteStatus(msg: string) {
  const el = document.getElementById('write-status');
  if (el) el.textContent = msg;
}

function gotoChar(s: WriteSession, dir: 1 | -1) {
  const chars = wordChars(s.deck[s.index], settings.script);
  if (dir === 1) {
    if (s.charIndex + 1 < chars.length) { s.charIndex++; renderWrite(); return; }
    s.index = wrapIndex(s.index + 1, s.deck.length);
    s.charIndex = 0;
  } else {
    if (s.charIndex > 0) { s.charIndex--; renderWrite(); return; }
    s.index = wrapIndex(s.index - 1, s.deck.length);
    s.charIndex = Math.max(0, wordChars(s.deck[s.index], settings.script).length - 1);
  }
  renderWrite();
}

function gotoWord(s: WriteSession, dir: 1 | -1) {
  s.index = wrapIndex(s.index + dir, s.deck.length);
  s.charIndex = 0;
  renderWrite();
}

async function mountWriter(s: WriteSession, ch: string, token: number) {
  const grid = document.getElementById('write-grid');
  const target = document.getElementById('writer-target');
  if (!grid || !target || !ch) return;
  const fail = (reason?: string) => {
    if (token !== writerToken) return;
    document.getElementById('write-loading')?.classList.add('hidden');
    const fb = document.getElementById('write-fallback');
    fb?.classList.remove('hidden');
    if (reason) { const r = document.getElementById('fallback-reason'); if (r) r.textContent = reason; }
    setWriteStatus('Stroke guide unavailable for this character.');
  };
  try {
    const [HanziWriter, data] = await Promise.all([loadHanziWriter(), fetchStrokeData(ch)]);
    if (token !== writerToken || !document.getElementById('writer-target')) return;
    const size = Math.max(160, Math.floor(grid.clientWidth));
    target.innerHTML = '';
    const trace = writePrefs.mode === 'trace';
    const strokes = (data as { strokes: string[] }).strokes.length;
    const writer = HanziWriter.create(target, ch, {
      width: size,
      height: size,
      padding: Math.round(size * 0.06),
      showOutline: writePrefs.outline,
      showCharacter: !trace,
      strokeColor: '#2a211e',
      outlineColor: '#e3d3bf',
      drawingColor: '#d93a2b',
      highlightColor: '#e0a020',
      strokeAnimationSpeed: animationSpeed(writePrefs.speed),
      delayBetweenStrokes: writePrefs.speed === 'slow' ? 450 : 200,
      drawingWidth: 28,
      charDataLoader: (_c: string, onLoad: (d: never) => void) => { onLoad(data as never); },
    }) as unknown as WriterLike;
    activeWriter = writer;
    document.getElementById('write-loading')?.classList.add('hidden');
    grid.dataset.strokes = String(strokes);
    grid.dataset.char = ch;
    if (trace) {
      setWriteStatus(`Stroke 1 of ${strokes} · trace each stroke in order.`);
      void writer.quiz({
        showHintAfterMisses: 2,
        highlightOnComplete: true,
        onCorrectStroke: (d: { strokeNum: number; strokesRemaining: number }) => {
          if (token !== writerToken) return;
          if (d.strokesRemaining > 0) setWriteStatus(`Stroke ${d.strokeNum + 2} of ${strokes} · nice!`);
        },
        onMistake: (d: { strokeNum: number; mistakesOnStroke: number }) => {
          if (token !== writerToken) return;
          setWriteStatus(d.mistakesOnStroke >= 2
            ? `Stroke ${d.strokeNum + 1} of ${strokes} · here’s a hint — follow the highlighted stroke.`
            : `Stroke ${d.strokeNum + 1} of ${strokes} · try again.`);
        },
        onComplete: (sum: { totalMistakes: number }) => {
          if (token !== writerToken) return;
          celebrate(s, ch, sum.totalMistakes);
        },
      });
    } else {
      setWriteStatus(`${strokes} stroke${strokes === 1 ? '' : 's'} · tap “Animate stroke order” to watch.`);
    }
  } catch {
    fail(typeof navigator !== 'undefined' && navigator.onLine === false
      ? 'You’re offline and this character’s strokes aren’t saved yet. Try again when online.'
      : undefined);
  }
}

function celebrate(s: WriteSession, ch: string, mistakes: number) {
  s.doneChars++;
  const chars = wordChars(s.deck[s.index], settings.script);
  const moreInWord = s.charIndex + 1 < chars.length;
  const label = moreInWord ? `Next character: ${chars[s.charIndex + 1]}` : 'Next word →';
  setWriteStatus(`Done! ${mistakes === 0 ? 'Perfect — no mistakes.' : `${mistakes} mistake${mistakes === 1 ? '' : 's'}.`}`);
  const box = document.getElementById('write-celebrate');
  if (box) {
    box.innerHTML = `<span class="celebrate-emoji" aria-hidden="true">🎉</span><strong>太棒了! You wrote ${esc(ch)}</strong><span class="muted small">${mistakes === 0 ? 'Perfect strokes' : `${mistakes} mistake${mistakes === 1 ? '' : 's'}`} · moving on in <span id="celebrate-count">3</span>s</span><button type="button" class="btn btn-primary" id="celebrate-next">${esc(label)}</button>`;
    box.classList.remove('hidden');
    document.getElementById('celebrate-next')?.addEventListener('click', () => { clearTimeout(autoAdvanceTimer); gotoChar(s, 1); });
  }
  let left = 3;
  const tick = () => {
    left--;
    const c = document.getElementById('celebrate-count');
    if (c) c.textContent = String(Math.max(0, left));
    if (left <= 0) { if (route() === 'write') gotoChar(s, 1); return; }
    autoAdvanceTimer = window.setTimeout(tick, 1000);
  };
  clearTimeout(autoAdvanceTimer);
  autoAdvanceTimer = window.setTimeout(tick, 1000);
}

function bindWriteControls(s: WriteSession, ch: string, token: number) {
  const w = s.deck[s.index];
  document.getElementById('write-listen')?.addEventListener('click', () => playWord(w));
  app.querySelectorAll<HTMLButtonElement>('[data-char-index]').forEach((b) => b.addEventListener('click', () => {
    s.charIndex = Number(b.dataset.charIndex) || 0;
    renderWrite();
  }));
  app.querySelectorAll<HTMLButtonElement>('[data-write-mode]').forEach((b) => b.addEventListener('click', () => {
    writePrefs.mode = b.dataset.writeMode === 'trace' ? 'trace' : 'watch';
    saveWritePrefs(storage, writePrefs);
    renderWrite();
  }));
  app.querySelectorAll<HTMLButtonElement>('[data-anim-speed]').forEach((b) => b.addEventListener('click', () => {
    writePrefs.speed = b.dataset.animSpeed === 'slow' ? 'slow' : 'normal';
    saveWritePrefs(storage, writePrefs);
    renderWrite();
  }));
  document.getElementById('outline-toggle')?.addEventListener('click', () => {
    writePrefs.outline = !writePrefs.outline;
    saveWritePrefs(storage, writePrefs);
    const btn = document.getElementById('outline-toggle');
    btn?.classList.toggle('on', writePrefs.outline);
    btn?.setAttribute('aria-checked', String(writePrefs.outline));
    if (activeWriter) void (writePrefs.outline ? activeWriter.showOutline() : activeWriter.hideOutline());
  });
  const animate = async () => {
    const wr = activeWriter;
    if (!wr) return;
    setWriteStatus('Watch the stroke order…');
    await wr.showCharacter().catch(() => {});
    await wr.animateCharacter({ onComplete: (r) => { if (!r.canceled && token === writerToken && writePrefs.mode === 'watch') setWriteStatus('Done! Try tracing it yourself with ✍️ Trace.'); } }).catch(() => {});
  };
  document.getElementById('write-animate')?.addEventListener('click', () => { void animate(); });
  document.getElementById('write-hint')?.addEventListener('click', async () => {
    const wr = activeWriter;
    if (!wr) return;
    clearTimeout(autoAdvanceTimer);
    wr.cancelQuiz();
    setWriteStatus('Watch the stroke order…');
    await wr.showCharacter().catch(() => {});
    await wr.animateCharacter().catch(() => {});
    if (token === writerToken) renderWrite();
  });
  document.getElementById('write-clear')?.addEventListener('click', () => {
    if (writePrefs.mode === 'trace') renderWrite();
    else void animate();
  });
  document.getElementById('write-retry-load')?.addEventListener('click', () => renderWrite());
  document.getElementById('write-prev')?.addEventListener('click', () => gotoWord(s, -1));
  document.getElementById('write-next')?.addEventListener('click', () => gotoWord(s, 1));
  document.getElementById('write-lesson-select')?.addEventListener('change', (e) => {
    const v = (e.target as HTMLSelectElement).value;
    location.hash = v ? `#/write?lesson=${v}` : '#/write';
    if (!v) { writeSession = null; startWrite(); }
  });
  void ch;
}


// ---------- HSK 3 Speaking ----------
let speakingSet = 1;
const speakingRevealed = new Set<string>();
const speakingTextShown = new Set<string>();
let speakingTimer = 0;

function stopSpeakingTimer() {
  if (speakingTimer) { clearInterval(speakingTimer); speakingTimer = 0; }
}

function speakingTextHtml(t: SpeakingItem['prompt'], cls: string): string {
  const zh = settings.script === 'trad' ? t.traditional : t.simplified;
  return `<div class="${cls}" lang="${zhLang()}">${esc(zh)}</div>`
    + (settings.hidePinyin ? '' : `<div class="speak-py">${py(t.pinyin)}</div>`)
    + `<div class="speak-en">${esc(t.english)}</div>`;
}

function speakingItemHtml(item: SpeakingItem, indexInSection: number): string {
  const revealed = speakingRevealed.has(item.id);
  const zh = settings.script === 'trad' ? item.prompt.traditional : item.prompt.simplified;
  let promptHtml = '';
  if (item.section === 1) {
    const shown = speakingTextShown.has(item.id);
    promptHtml = `<p class="muted small">Listen, then repeat the sentence out loud. Text is hidden, like the exam.</p>
      <div class="speak-actions">
        <button type="button" class="chip-btn" data-speak-text="${esc(zh)}">${icon('speaker')} Play sentence</button>
        <button type="button" class="chip-btn" data-speaking-show="${item.id}" aria-expanded="${shown}">${shown ? 'Hide text' : 'Show text'}</button>
      </div>
      ${shown ? speakingTextHtml(item.prompt, 'speak-zh') : ''}`;
  } else if (item.section === 2) {
    promptHtml = `<div class="speak-scene"><span class="speak-scene-label">Picture (scene description)</span><p>${esc(item.prompt.picture_scene_en ?? '')}</p></div>
      ${speakingTextHtml(item.prompt, 'speak-zh small-zh')}
      <p class="muted small">Say one sentence about the picture, out loud.</p>`;
  } else {
    promptHtml = `${speakingTextHtml(item.prompt, 'speak-zh')}
      <div class="speak-actions"><button type="button" class="chip-btn" data-speak-text="${esc(zh)}">${icon('speaker')} Hear the question</button></div>`;
  }
  const modelZh = settings.script === 'trad' ? item.model_answer.traditional : item.model_answer.simplified;
  return `<article class="card speak-item" data-speaking-item="${item.id}">
    <div class="speak-item-head"><strong>${indexInSection + 1}.</strong><span class="speak-timing">${icon('clock')} ${esc(timingLabel(item))}</span>
      <button type="button" class="chip-btn speak-timer-btn" data-speaking-timer="${item.id}">Start timer</button>
      <span class="speak-clock" id="speak-clock-${item.id}" aria-live="polite"></span></div>
    ${promptHtml}
    <button type="button" class="btn btn-outline speak-reveal" data-speaking-reveal="${item.id}" aria-expanded="${revealed}">${revealed ? 'Hide model answer' : 'Show model answer'}</button>
    ${revealed ? `<div class="speak-model"><span class="speak-model-label">Model answer · practice aid, not an official answer</span>
      ${speakingTextHtml(item.model_answer, 'speak-zh')}
      ${item.model_answer.note ? `<p class="muted small">${esc(item.model_answer.note)}</p>` : ''}
      <div class="speak-actions"><button type="button" class="chip-btn" data-speak-text="${esc(modelZh)}">${icon('speaker')} Hear model answer</button></div></div>` : ''}
  </article>`;
}

function renderSpeaking() {
  const pack = getCachedSpeakingPack();
  if (!pack) {
    render(`${topbar('HSK 3 Speaking', '', '#/practice')}<div class="card loading-card"><strong>Loading speaking prompts…</strong><p class="muted small">3 mock sets · 45 prompts</p></div>`);
    loadSpeakingPack().then(() => { if (route() === 'speaking') renderSpeaking(); })
      .catch(() => { if (route() === 'speaking') toast('Could not load speaking prompts right now.'); });
    return;
  }
  const set = pack.sets.find((x) => x.set === speakingSet) ?? pack.sets[0];
  const sections = [1, 2, 3].map((sec) => {
    const items = set.items.filter((i) => i.section === sec);
    const head = items[0];
    return `<h2 class="section-title speak-section">Section ${sec} · <span lang="${zhLang()}">${esc(head.section_zh)}</span> ${esc(head.section_en)}</h2>`
      + items.map((item, i) => speakingItemHtml(item, i)).join('');
  }).join('');
  render(`
    ${topbar('HSK 3 Speaking', '', '#/practice')}
    <p class="page-sub zh-line">口语 · 3 mock sets · 45 prompts</p>
    <section class="card speak-intro">
      <p><strong>Exam format:</strong> 15 questions in about 15 minutes, including 6 minutes of preparation — 8 listen-and-repeat, 5 picture description (one sentence each), 2 answer-the-questions. Pass mark 60/100; scores are valid for two years.</p>
      <p><strong>Pinyin is a learning aid here, not exam format</strong> — pinyin is printed at HSK 1–2 only and dropped from HSK 3. Use “Hide pinyin” below for exam conditions.</p>
      <p>Model answers are practice aids, not official answers. Section 2 uses scene descriptions instead of pictures. Play buttons use your device's text-to-speech voice.</p>
    </section>
    <div class="seg speak-sets" role="group" aria-label="Mock set">
      ${pack.sets.map((x) => `<button type="button" class="seg-btn ${x.set === speakingSet ? 'on' : ''}" data-speaking-set="${x.set}" aria-pressed="${x.set === speakingSet}">Mock set ${x.set}</button>`).join('')}
    </div>
    ${displayPrefsBar(switchToggle('pinyin-toggle', 'Hide pinyin', settings.hidePinyin))}
    ${sections}
    <a class="btn btn-outline review-link" href="#/practice">Back to Practice</a>`);
  bindDisplayPrefs(renderSpeaking);
  bindSpeak();
  app.querySelectorAll<HTMLButtonElement>('[data-speaking-set]').forEach((b) => b.addEventListener('click', () => {
    speakingSet = Number(b.dataset.speakingSet) || 1;
    stopSpeakingTimer();
    renderSpeaking();
  }));
  app.querySelectorAll<HTMLButtonElement>('[data-speaking-reveal]').forEach((b) => b.addEventListener('click', () => {
    const id = b.dataset.speakingReveal!;
    if (speakingRevealed.has(id)) speakingRevealed.delete(id); else speakingRevealed.add(id);
    renderSpeaking();
    document.querySelector(`[data-speaking-item="${id}"]`)?.scrollIntoView({ block: 'start' });
  }));
  app.querySelectorAll<HTMLButtonElement>('[data-speaking-show]').forEach((b) => b.addEventListener('click', () => {
    const id = b.dataset.speakingShow!;
    if (speakingTextShown.has(id)) speakingTextShown.delete(id); else speakingTextShown.add(id);
    renderSpeaking();
    document.querySelector(`[data-speaking-item="${id}"]`)?.scrollIntoView({ block: 'start' });
  }));
  app.querySelectorAll<HTMLButtonElement>('[data-speaking-timer]').forEach((b) => b.addEventListener('click', () => {
    const item = set.items.find((i) => i.id === b.dataset.speakingTimer);
    if (!item) return;
    stopSpeakingTimer();
    let left = timerSeconds(item);
    const clock = document.getElementById(`speak-clock-${item.id}`);
    const tick = () => { if (clock) clock.textContent = left > 0 ? formatClock(left) : 'Time!'; };
    tick();
    speakingTimer = window.setInterval(() => {
      left -= 1;
      tick();
      if (left <= 0) stopSpeakingTimer();
    }, 1000);
  }));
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
  stopSpeakingTimer();
  if (r !== 'mock') stopMockTimer();
  if (r === 'write') {
    const wid = parseWriteParams(location.hash).wordId;
    const lvl = wid ? levelOfWordId(wid) : null;
    if (lvl && lvl !== activeLevel) { activeLevel = lvl; saveActiveLevel(storage, activeLevel); }
  } else if (writeSession) {
    clearTimeout(autoAdvanceTimer);
    writerToken++;
    activeWriter = null;
  }
  const lessonRoute = lessonFromRoute();
  const key = r + '|' + activeLevel + '|' + (lessonFromHash() ?? '') + (r === 'write' ? '|' + location.hash : '');
  const run = () => {
    switch (r) {
      case 'home': renderHome(); break;
      case 'practice': renderPracticeHub(); break;
      case 'lessons': renderLessons(); break;
      case 'write':
        if (lastRoute !== key || !writeSession || writeSession.level !== activeLevel) startWrite(); else renderWrite();
        break;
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
      case 'speaking': renderSpeaking(); break;
      case 'install': renderInstallGuide(); break;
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
