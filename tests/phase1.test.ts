import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { WORDS, TOTAL_WORDS, sanitizeState, emptyState, recordWord, type ProgressState } from '../src/logic';
import {
  displayHanzi, speechLang, listLessons, lessonWords, searchWords, stripTones, parsePinyinTones,
  loadSettings, saveSettings, defaultSettings, SETTINGS_KEY, makeBackup, backupFilename, parseBackup,
} from '../src/phase1';

function memStorage(init: Record<string, string> = {}) {
  const m = new Map(Object.entries(init));
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); }, m };
}

describe('Traditional mapping', () => {
  it('has all 271 HSK 1 words with a non-empty traditional form', () => {
    expect(TOTAL_WORDS).toBe(271);
    for (const w of WORDS) {
      expect(typeof w.traditional).toBe('string');
      expect(w.traditional.length).toBeGreaterThan(0);
      expect(w.traditional.length).toBe(w.hanzi.length);
    }
  });
  it('keeps every original field unchanged from the live HSK 1 data', () => {
    const orig = JSON.parse(readFileSync('/workspace/hsk1-practice/src/words.json', 'utf8')) as Record<string, unknown>[];
    expect(orig.length).toBe(300);
    WORDS.forEach((w, i) => {
      const { traditional, note, ...rest } = w as unknown as Record<string, unknown>;
      expect(traditional).toBeTruthy();
      expect(rest).toEqual(orig[i]);
    });
  });
  it('uses verified traditional forms, including CC-CEDICT corrections', () => {
    const t = (h: string) => WORDS.find((w) => w.hanzi === h)!.traditional;
    expect(t('爱')).toBe('愛');
    expect(t('谢谢')).toBe('謝謝');
    expect(t('中国')).toBe('中國');
    expect(t('八')).toBe('八');
    // Corrections to the raw dataset (rare variants / unconverted), verified against CC-CEDICT
    expect(t('和')).toBe('和');
    expect(t('家')).toBe('家');
    expect(t('岁')).toBe('歲');
    expect(t('后')).toBe('後');
    expect(t('几')).toBe('幾');
    expect(t('听')).toBe('聽');
    expect(t('这个')).toBe('這個');
    expect(t('那个')).toBe('那個');
    expect(t('哪个')).toBe('哪個');
    expect(t('没事')).toBe('沒事');
  });
  it('displayHanzi switches script and speech language follows it', () => {
    const ai = WORDS.find((w) => w.hanzi === '爱')!;
    expect(displayHanzi(ai, 'simp')).toBe('爱');
    expect(displayHanzi(ai, 'trad')).toBe('愛');
    expect(speechLang('simp')).toBe('zh-CN');
    expect(speechLang('trad')).toBe('zh-TW');
  });
});

describe('Lessons', () => {
  it('lists all 20 lessons in order with titles and word counts', () => {
    const ls = listLessons([]);
    expect(ls.length).toBe(20);
    expect(ls.map((l) => l.lesson)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    expect(ls.reduce((a, l) => a + l.total, 0)).toBe(271);
    expect(ls[0].lessonZh).toBe('你好！初次见面');
    expect(ls[0].total).toBe(11);
    for (const l of ls) { expect(l.lessonZh).toBeTruthy(); expect(l.lessonEn).toBeTruthy(); }
  });
  it('counts mastered words per lesson', () => {
    const l1 = lessonWords(1);
    const ls = listLessons([l1[0].id, l1[1].id, lessonWords(2)[0].id]);
    expect(ls[0].mastered).toBe(2);
    expect(ls[1].mastered).toBe(1);
    expect(ls[2].mastered).toBe(0);
  });
  it('filters words to one lesson only', () => {
    for (let n = 1; n <= 20; n++) {
      const ws = lessonWords(n);
      expect(ws.length).toBeGreaterThanOrEqual(7);
      expect(ws.every((w) => w.lesson === n)).toBe(true);
    }
    expect(lessonWords(99)).toEqual([]);
  });
});

describe('Word search', () => {
  const hanziOf = (q: string) => searchWords(q).map((w) => w.hanzi);
  it('finds by Simplified and Traditional characters', () => {
    expect(hanziOf('爱')[0]).toBe('爱');
    expect(hanziOf('愛')[0]).toBe('爱');
    expect(hanziOf('學')).toContain('学');
  });
  it('finds by pinyin with or without tone marks', () => {
    expect(hanziOf('nǐ hǎo')[0]).toBe('你好');
    expect(hanziOf('nihao')[0]).toBe('你好');
    expect(hanziOf('ni3hao3')[0]).toBe('你好');
    expect(hanziOf('nǚ')[0]).toBe('女');
    expect(hanziOf('nv')).toContain('女');
    expect(stripTones('Zhōngguó')).toBe('Zhongguo');
  });
  it('finds by English meaning', () => {
    expect(hanziOf('hello')[0]).toBe('你好');
    expect(hanziOf('thank')).toContain('谢谢');
  });
  it('returns nothing for an empty query or no match', () => {
    expect(searchWords('')).toEqual([]);
    expect(searchWords('   ')).toEqual([]);
    expect(searchWords('zzzzqqq')).toEqual([]);
  });
});

describe('Tone-colored pinyin parser', () => {
  it('detects each tone', () => {
    expect(parsePinyinTones('mā')).toEqual([{ text: 'mā', tone: 1 }]);
    expect(parsePinyinTones('má')).toEqual([{ text: 'má', tone: 2 }]);
    expect(parsePinyinTones('mǎ')).toEqual([{ text: 'mǎ', tone: 3 }]);
    expect(parsePinyinTones('mà')).toEqual([{ text: 'mà', tone: 4 }]);
    expect(parsePinyinTones('ma')).toEqual([{ text: 'ma', tone: 0 }]);
  });
  it('splits multi-syllable words and keeps separators', () => {
    expect(parsePinyinTones('nǐ hǎo')).toEqual([{ text: 'nǐ', tone: 3 }, { text: ' ', tone: null }, { text: 'hǎo', tone: 3 }]);
    expect(parsePinyinTones('xièxie')).toEqual([{ text: 'xiè', tone: 4 }, { text: 'xie', tone: 0 }]);
    expect(parsePinyinTones('shéi/shuí').map((p) => p.text)).toEqual(['shéi', '/', 'shuí']);
    expect(parsePinyinTones('nǚ’ér').map((p) => p.tone)).toEqual([3, null, 2]);
    expect(parsePinyinTones('bàba').map((p) => p.text).join('')).toBe('bàba');
  });
  it('round-trips every word pinyin and assigns a tone to toned syllables', () => {
    for (const w of WORDS) {
      const parts = parsePinyinTones(w.pinyin);
      expect(parts.map((p) => p.text).join('')).toBe(w.pinyin.normalize('NFC'));
    }
    expect(parsePinyinTones('Zhōngguó').map((p) => p.tone)).toEqual([1, 2]);
    expect(parsePinyinTones('qùnián').map((p) => p.text)).toEqual(['qù', 'nián']);
    expect(parsePinyinTones('xué')[0].tone).toBe(2);
  });
});

describe('Display settings (script, tone colors, hide pinyin)', () => {
  it('defaults to Simplified, tone colors on, pinyin shown', () => {
    expect(defaultSettings()).toEqual({ script: 'simp', toneColors: true, hidePinyin: false });
    expect(loadSettings(memStorage())).toEqual(defaultSettings());
    expect(loadSettings(null)).toEqual(defaultSettings());
  });
  it('persists and reloads settings', () => {
    const s = memStorage();
    saveSettings(s, { script: 'trad', toneColors: false, hidePinyin: true });
    expect(loadSettings(s)).toEqual({ script: 'trad', toneColors: false, hidePinyin: true });
    saveSettings(s, { script: 'simp', toneColors: true, hidePinyin: false });
    expect(loadSettings(s).hidePinyin).toBe(false);
  });
  it('falls back safely on corrupt settings', () => {
    expect(loadSettings(memStorage({ [SETTINGS_KEY]: '{bad' }))).toEqual(defaultSettings());
    expect(loadSettings(memStorage({ [SETTINGS_KEY]: '{"script":"xx","hidePinyin":"yes"}' }))).toEqual(defaultSettings());
  });
});

describe('Progress backup export/import', () => {
  function sample(): ProgressState {
    const s = emptyState();
    recordWord(s, 1, true, '2026-12-20');
    recordWord(s, 2, false, '2026-12-20');
    s.scores.push({ type: 'mock', correct: 30, total: 40, scaled: 150, at: '2026-12-20T10:00:00.000Z' });
    s.bestMock = 150;
    return s;
  }
  it('exports a wrapped backup that imports back identically', () => {
    const s = sample();
    const b = makeBackup(s, new Date('2026-12-23T12:00:00Z'));
    expect(b.app).toBe('hsk1-practice');
    expect(b.kind).toBe('progress-backup');
    const r = parseBackup(JSON.stringify(b), sanitizeState);
    expect(r.ok).toBe(true);
    if (r.ok) { expect(r.state).toEqual(s); expect(r.exportedAt).toBe('2026-12-23T12:00:00.000Z'); }
  });
  it('accepts a raw saved progress object too', () => {
    const s = sample();
    const r = parseBackup(JSON.stringify(s), sanitizeState);
    expect(r.ok && r.state).toEqual(s);
  });
  it('names the file with the date', () => {
    expect(backupFilename(new Date(2026, 11, 23, 17, 5))).toBe('lets-learn-chinese-progress-2026-12-23.json');
  });
  it('rejects invalid files with a clear error', () => {
    expect(parseBackup('not json', sanitizeState).ok).toBe(false);
    expect(parseBackup('[1,2]', sanitizeState).ok).toBe(false);
    expect(parseBackup('{"hello":"world"}', sanitizeState).ok).toBe(false);
    expect(parseBackup(JSON.stringify({ app: 'other-app', kind: 'progress-backup', progress: sample() }), sanitizeState).ok).toBe(false);
    expect(parseBackup(JSON.stringify({ ...sample(), mastered: ['a'] }), sanitizeState).ok).toBe(false);
    expect(parseBackup(JSON.stringify({ ...sample(), answered: -3 }), sanitizeState).ok).toBe(false);
    expect(parseBackup(JSON.stringify({ ...sample(), scores: [{ type: 'x' }] }), sanitizeState).ok).toBe(false);
    expect(parseBackup(JSON.stringify({ ...sample(), version: 2 }), sanitizeState).ok).toBe(false);
  });

  it('exports all learner state (settings, level, writing prefs) and imports it back', () => {
    const s = sample();
    const extras = {
      settings: { script: 'trad' as const, toneColors: false, hidePinyin: true },
      activeLevel: 3,
      writePrefs: { mode: 'trace' as const, speed: 'slow' as const, outline: false },
    };
    const b = makeBackup(s, new Date('2026-12-31T12:00:00Z'), extras);
    expect(b.version).toBe(2);
    const r = parseBackup(JSON.stringify(b), sanitizeState);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.state).toEqual(s);
      expect(r.settings).toEqual(extras.settings);
      expect(r.activeLevel).toBe(3);
      expect(r.writePrefs).toEqual(extras.writePrefs);
    }
  });
  it('still imports a version 1 progress-only backup', () => {
    const s = sample();
    const v1 = { app: 'hsk1-practice', kind: 'progress-backup', version: 1, exportedAt: '2026-12-23T12:00:00.000Z', progress: s };
    const r = parseBackup(JSON.stringify(v1), sanitizeState);
    expect(r.ok).toBe(true);
    if (r.ok) { expect(r.state).toEqual(s); expect(r.settings).toBeNull(); expect(r.activeLevel).toBeNull(); expect(r.writePrefs).toBeNull(); }
  });
  it('rejects invalid extras and newer backup versions without partial data', () => {
    const s = sample();
    const base = { app: 'hsk1-practice', kind: 'progress-backup', version: 2, exportedAt: '2026-12-31T12:00:00.000Z', progress: s };
    expect(parseBackup(JSON.stringify({ ...base, version: 3 }), sanitizeState).ok).toBe(false);
    expect(parseBackup(JSON.stringify({ ...base, settings: { script: 'xx' } }), sanitizeState).ok).toBe(false);
    expect(parseBackup(JSON.stringify({ ...base, settings: 'trad' }), sanitizeState).ok).toBe(false);
    expect(parseBackup(JSON.stringify({ ...base, activeLevel: 7 }), sanitizeState).ok).toBe(false);
    expect(parseBackup(JSON.stringify({ ...base, activeLevel: 2.5 }), sanitizeState).ok).toBe(false);
    expect(parseBackup(JSON.stringify({ ...base, writePrefs: { mode: 'draw' } }), sanitizeState).ok).toBe(false);
    expect(parseBackup(JSON.stringify({ ...base, writePrefs: { outline: 'yes' } }), sanitizeState).ok).toBe(false);
  });
  it('drops unknown word ids on import', () => {
    const r = parseBackup(JSON.stringify({ ...sample(), mastered: [1, 9999] }), sanitizeState);
    expect(r.ok && r.state.mastered).toEqual([1]);
  });
});
