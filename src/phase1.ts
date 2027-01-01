// Phase 1 helpers (pure, no DOM): lessons, word search, script + tone-color settings,
// tone-colored pinyin, and progress backup export/import.
import { WORDS, STORAGE_KEY, type Word, type ProgressState, type StorageLike, emptyState } from './logic';

// ---------- Script (Simplified / Traditional) ----------
export type Script = 'simp' | 'trad';

/** The characters to show for a word in the chosen script. */
export function displayHanzi(w: Pick<Word, 'hanzi' | 'traditional'>, script: Script): string {
  return script === 'trad' && w.traditional ? w.traditional : w.hanzi;
}

/** Web Speech language for the chosen script. */
export function speechLang(script: Script): 'zh-CN' | 'zh-TW' {
  return script === 'trad' ? 'zh-TW' : 'zh-CN';
}

// ---------- Lessons ----------
export interface LessonInfo {
  lesson: number;
  lessonZh: string;
  lessonEn: string;
  words: Word[];
  total: number;
  mastered: number;
}

export function lessonWords(lesson: number, pool: readonly Word[] = WORDS): Word[] {
  return pool.filter((w) => w.lesson === lesson);
}

export function listLessons(mastered: readonly number[] = [], pool: readonly Word[] = WORDS): LessonInfo[] {
  const done = new Set(mastered);
  const map = new Map<number, LessonInfo>();
  for (const w of pool) {
    let l = map.get(w.lesson);
    if (!l) { l = { lesson: w.lesson, lessonZh: w.lessonZh, lessonEn: w.lessonEn, words: [], total: 0, mastered: 0 }; map.set(w.lesson, l); }
    l.words.push(w);
    l.total++;
    if (done.has(w.id)) l.mastered++;
  }
  return [...map.values()].sort((a, b) => a.lesson - b.lesson);
}

// ---------- Pinyin normalization & word search ----------
const TONE_MAP: Record<string, [string, number]> = {
  'ā': ['a', 1], 'á': ['a', 2], 'ǎ': ['a', 3], 'à': ['a', 4],
  'ē': ['e', 1], 'é': ['e', 2], 'ě': ['e', 3], 'è': ['e', 4],
  'ī': ['i', 1], 'í': ['i', 2], 'ǐ': ['i', 3], 'ì': ['i', 4],
  'ō': ['o', 1], 'ó': ['o', 2], 'ǒ': ['o', 3], 'ò': ['o', 4],
  'ū': ['u', 1], 'ú': ['u', 2], 'ǔ': ['u', 3], 'ù': ['u', 4],
  'ǖ': ['ü', 1], 'ǘ': ['ü', 2], 'ǚ': ['ü', 3], 'ǜ': ['ü', 4],
  'Ā': ['A', 1], 'Á': ['A', 2], 'Ǎ': ['A', 3], 'À': ['A', 4],
};

/** Removes tone marks: "nǐ hǎo" -> "ni hao". Keeps ü. */
export function stripTones(s: string): string {
  return s.normalize('NFC').split('').map((c) => (TONE_MAP[c] ? TONE_MAP[c][0] : c)).join('');
}

/** Search key for pinyin: no tones, lowercase, no spaces/apostrophes, ü written as v (also matches u). */
function pinyinKey(s: string, uForUmlaut = false): string {
  let t = stripTones(s).toLowerCase().replace(/[\s'’\-]/g, '').replace(/[1-5]/g, '');
  t = t.replace(/u:/g, 'ü').replace(/ü/g, uForUmlaut ? 'u' : 'v');
  return t;
}

/** Instant word search across Simplified, Traditional, Pinyin (with or without tone marks) and English. */
export function searchWords(query: string, pool: readonly Word[] = WORDS): Word[] {
  const q = query.trim();
  if (!q) return [];
  const ql = q.toLowerCase();
  const qpy = pinyinKey(q);
  const qpyU = pinyinKey(q, true);
  const hasCjk = /[\u3400-\u9fff\uf900-\ufaff]/.test(q);
  const scored: { w: Word; s: number }[] = [];
  for (const w of pool) {
    let s = 0;
    if (hasCjk) {
      if (w.hanzi === q || w.traditional === q) s = 100;
      else if (w.hanzi.includes(q) || w.traditional.includes(q)) s = 80;
    } else {
      const plain = pinyinKey(w.pinyin);
      const plainU = pinyinKey(w.pinyin, true);
      if (plain === qpy || plainU === qpyU) s = 70;
      else if (qpy && (plain.startsWith(qpy) || plainU.startsWith(qpyU))) s = 55;
      else if (qpy && (plain.includes(qpy) || plainU.includes(qpyU))) s = 40;
      const en = w.english.toLowerCase();
      const senses = en.split(/;|,|\(|（|\//).map((x) => x.trim().replace(/^to\s+/, ''));
      if (senses.includes(ql) || senses.includes(ql.replace(/^to\s+/, ''))) s = Math.max(s, 75);
      else if (senses.some((x) => x.startsWith(ql))) s = Math.max(s, 50);
      else if (en.includes(ql)) s = Math.max(s, 30);
    }
    if (s) scored.push({ w, s });
  }
  return scored.sort((a, b) => b.s - a.s || a.w.id - b.w.id).map((x) => x.w);
}

// ---------- Tone-colored pinyin ----------
export interface PinyinPart { text: string; tone: 0 | 1 | 2 | 3 | 4 | null; } // null = separator

const INITIALS = ['zh', 'ch', 'sh', 'b', 'p', 'm', 'f', 'd', 't', 'n', 'l', 'g', 'k', 'h', 'j', 'q', 'x', 'r', 'z', 'c', 's', 'y', 'w'];
const FINALS = ['iang', 'iong', 'uang', 'ueng', 'iao', 'ian', 'uai', 'uan', 'ang', 'eng', 'ong', 'ing', 'ai', 'ei', 'ao', 'ou', 'an', 'en', 'ia', 'ie', 'iu', 'in', 'ua', 'uo', 'ui', 'un', 'üe', 'üan', 'ün', 'ue', 'er', 'a', 'o', 'e', 'i', 'u', 'ü', 'ê', 'n', 'm', 'ng'];

/** Splits one run of pinyin letters (no spaces) into syllables, e.g. "xièxie" -> ["xiè", "xie"]. */
function splitRun(run: string): string[] {
  const plain = stripTones(run).toLowerCase().replace(/u:/g, 'ü');
  const cuts: number[] = [0];
  let i = 0;
  let guard = 0;
  while (i < plain.length && guard++ < 50) {
    const start = i;
    const ini = INITIALS.find((x) => plain.startsWith(x, i));
    // "y", "w" etc. are initials only when a final follows; try initial first, then bare final.
    let j = i + (ini ? ini.length : 0);
    let fin = FINALS.find((f) => plain.startsWith(f, j));
    if (!fin && ini) { j = i; fin = FINALS.find((f) => plain.startsWith(f, j)); }
    if (!fin) { i++; continue; } // unknown letter: keep going inside this syllable
    i = j + fin.length;
    // A final ending in -n/-ng followed by a vowel: the n starts the next syllable (qù|nián, nǚ|ér is split by ’).
    if (/n$/.test(fin) && i < plain.length && /[aeiouü]/.test(plain[i])) i -= fin.endsWith('ng') ? 2 : 1;
    // Erhua: trailing r belongs to this syllable unless it starts the next one (e.g. "rén").
    if (plain[i] === 'r' && !(i + 1 < plain.length && /[aeiouü]/.test(plain[i + 1]))) i++;
    // Apostrophe-like separators are handled by the caller.
    if (i <= start) i = start + 1;
    if (i < plain.length) cuts.push(i);
  }
  cuts.push(run.length);
  const out: string[] = [];
  for (let k = 0; k < cuts.length - 1; k++) if (cuts[k + 1] > cuts[k]) out.push(run.slice(cuts[k], cuts[k + 1]));
  return out.length ? out : [run];
}

function toneOf(syllable: string): 0 | 1 | 2 | 3 | 4 {
  let tone: 0 | 1 | 2 | 3 | 4 = 0;
  for (const c of syllable) {
    const m = TONE_MAP[c];
    if (m) tone = m[1] as 1 | 2 | 3 | 4;
    else if (/[1-5]$/.test(c)) tone = c === '5' ? 0 : (Number(c) as 1 | 2 | 3 | 4);
  }
  return tone;
}

/** Splits pinyin into syllables (each with its tone; 0 = neutral) and separators (spaces, /, ’). */
export function parsePinyinTones(pinyin: string): PinyinPart[] {
  const parts: PinyinPart[] = [];
  let cur = '';
  const flush = () => {
    if (!cur) return;
    for (const syl of splitRun(cur)) parts.push({ text: syl, tone: toneOf(syl) });
    cur = '';
  };
  for (const c of pinyin.normalize('NFC')) {
    if (/[\s/’',;]/.test(c)) { flush(); parts.push({ text: c, tone: null }); continue; }
    cur += c;
  }
  flush();
  return parts;
}

// ---------- Display settings (persisted separately from progress) ----------
export const SETTINGS_KEY = 'hsk1-practice-settings-v1';

export interface DisplaySettings {
  script: Script;
  toneColors: boolean;
  hidePinyin: boolean;
}

export function defaultSettings(): DisplaySettings {
  return { script: 'simp', toneColors: true, hidePinyin: false };
}

export function loadSettings(storage: StorageLike | null): DisplaySettings {
  const d = defaultSettings();
  if (!storage) return d;
  try {
    const raw = storage.getItem(SETTINGS_KEY);
    if (!raw) return d;
    const p = JSON.parse(raw) as Partial<DisplaySettings>;
    return {
      script: p.script === 'trad' ? 'trad' : 'simp',
      toneColors: typeof p.toneColors === 'boolean' ? p.toneColors : true,
      hidePinyin: typeof p.hidePinyin === 'boolean' ? p.hidePinyin : false,
    };
  } catch {
    return d;
  }
}

export function saveSettings(storage: StorageLike | null, s: DisplaySettings): void {
  if (!storage) return;
  try { storage.setItem(SETTINGS_KEY, JSON.stringify(s)); } catch { /* ignore */ }
}

// ---------- Progress backup ----------
// Version 2 exports ALL learner state: progress (mastery, mistakes, SRS, streak,
// daily counts, scores) plus display settings, active level, and writing prefs.
// Version 1 files (progress only) and raw progress objects still import.
// The analytics first-open flag is deliberately excluded: it is a device
// counting marker, not learner state, and must not move between phones.
export const BACKUP_APP = 'hsk1-practice';

export interface BackupWritePrefs { mode: 'watch' | 'trace'; speed: 'normal' | 'slow'; outline: boolean; }

export interface BackupExtras {
  settings?: DisplaySettings;
  activeLevel?: number;
  writePrefs?: BackupWritePrefs;
}

export interface BackupFile {
  app: typeof BACKUP_APP;
  kind: 'progress-backup';
  version: 2;
  exportedAt: string;
  progress: ProgressState;
  settings?: DisplaySettings;
  activeLevel?: number;
  writePrefs?: BackupWritePrefs;
}

export function makeBackup(state: ProgressState, now: Date = new Date(), extras: BackupExtras = {}): BackupFile {
  const b: BackupFile = { app: BACKUP_APP, kind: 'progress-backup', version: 2, exportedAt: now.toISOString(), progress: JSON.parse(JSON.stringify(state)) as ProgressState };
  if (extras.settings) b.settings = { ...extras.settings };
  if (extras.activeLevel !== undefined) b.activeLevel = extras.activeLevel;
  if (extras.writePrefs) b.writePrefs = { ...extras.writePrefs };
  return b;
}

export function backupFilename(now: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `lets-learn-chinese-progress-${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}.json`;
}

export type BackupResult =
  | { ok: true; state: ProgressState; exportedAt: string | null; settings: DisplaySettings | null; activeLevel: number | null; writePrefs: BackupWritePrefs | null }
  | { ok: false; error: string };

const isIdArray = (v: unknown) => Array.isArray(v) && v.every((x) => typeof x === 'number' && Number.isInteger(x));
const isCount = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * Validates a backup file's text. Accepts the exported wrapper ({ app, kind, progress, ... })
 * at version 1 or 2, or a raw saved progress object. Returns a cleaned state
 * (unknown word ids dropped) plus any settings/level/write prefs, or a clear
 * error. Nothing is applied by this function, so a bad file changes nothing.
 */
export function parseBackup(text: string, sanitize: (p: Partial<ProgressState>) => ProgressState): BackupResult {
  let data: unknown;
  try { data = JSON.parse(text); } catch { return { ok: false, error: 'That file isn’t valid JSON. Please choose a Let’s Learn Chinese progress backup file.' }; }
  if (!isObj(data)) return { ok: false, error: 'That file isn’t a Let’s Learn Chinese progress backup.' };
  const obj = data;
  let exportedAt: string | null = null;
  let prog: unknown = obj;
  let settings: DisplaySettings | null = null;
  let activeLevel: number | null = null;
  let writePrefs: BackupWritePrefs | null = null;
  if ('progress' in obj || 'kind' in obj || 'app' in obj) {
    if (obj.app !== undefined && obj.app !== BACKUP_APP) return { ok: false, error: 'That backup is from a different app.' };
    if (obj.kind !== undefined && obj.kind !== 'progress-backup') return { ok: false, error: 'That file isn’t a Let’s Learn Chinese progress backup.' };
    if (obj.version !== undefined && obj.version !== 1 && obj.version !== 2) return { ok: false, error: 'This backup was made by a newer version of the app.' };
    prog = obj.progress;
    exportedAt = typeof obj.exportedAt === 'string' ? obj.exportedAt : null;
    if (obj.settings !== undefined) {
      if (!isObj(obj.settings)) return { ok: false, error: 'The backup has invalid display settings.' };
      const st = obj.settings;
      if ((st.script !== undefined && st.script !== 'simp' && st.script !== 'trad')
        || (st.toneColors !== undefined && typeof st.toneColors !== 'boolean')
        || (st.hidePinyin !== undefined && typeof st.hidePinyin !== 'boolean')) {
        return { ok: false, error: 'The backup has invalid display settings.' };
      }
      settings = {
        script: st.script === 'trad' ? 'trad' : 'simp',
        toneColors: typeof st.toneColors === 'boolean' ? st.toneColors : true,
        hidePinyin: typeof st.hidePinyin === 'boolean' ? st.hidePinyin : false,
      };
    }
    if (obj.activeLevel !== undefined) {
      if (typeof obj.activeLevel !== 'number' || !Number.isInteger(obj.activeLevel) || obj.activeLevel < 1 || obj.activeLevel > 6) {
        return { ok: false, error: 'The backup has an invalid HSK level.' };
      }
      activeLevel = obj.activeLevel;
    }
    if (obj.writePrefs !== undefined) {
      if (!isObj(obj.writePrefs)) return { ok: false, error: 'The backup has invalid writing settings.' };
      const wp = obj.writePrefs;
      if ((wp.mode !== undefined && wp.mode !== 'watch' && wp.mode !== 'trace')
        || (wp.speed !== undefined && wp.speed !== 'normal' && wp.speed !== 'slow')
        || (wp.outline !== undefined && typeof wp.outline !== 'boolean')) {
        return { ok: false, error: 'The backup has invalid writing settings.' };
      }
      writePrefs = {
        mode: wp.mode === 'trace' ? 'trace' : 'watch',
        speed: wp.speed === 'slow' ? 'slow' : 'normal',
        outline: wp.outline !== false,
      };
    }
  }
  if (!isObj(prog)) return { ok: false, error: 'The backup has no progress data inside.' };
  const p = prog;
  if (p.version !== undefined && p.version !== 1) return { ok: false, error: 'This backup was made by a newer version of the app.' };
  if (!isIdArray(p.mastered) || !isIdArray(p.mistakes)) return { ok: false, error: 'The backup is missing its mastered words or mistakes list.' };
  if (!isCount(p.answered) || !isCount(p.correct) || !isCount(p.streak)) return { ok: false, error: 'The backup has invalid score or streak numbers.' };
  if (p.scores !== undefined && !Array.isArray(p.scores)) return { ok: false, error: 'The backup has an invalid score history.' };
  if (Array.isArray(p.scores) && !p.scores.every((r) => r && typeof r === 'object' && isCount((r as Record<string, unknown>).correct) && isCount((r as Record<string, unknown>).total) && typeof (r as Record<string, unknown>).at === 'string' && ['listening', 'reading', 'mock'].includes(String((r as Record<string, unknown>).type)))) {
    return { ok: false, error: 'The backup has an invalid score history.' };
  }
  if (p.srs !== undefined && !isObj(p.srs)) {
    return { ok: false, error: 'The backup has invalid spaced-repetition data.' };
  }
  const state = sanitize(p as Partial<ProgressState>);
  return { ok: true, state, exportedAt, settings, activeLevel, writePrefs };
}

export { STORAGE_KEY, emptyState };
