import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Word } from '../src/logic';
import {
  EXPORT_CREDIT, pinyinToToneNumbers, toAnkiText, toPlecoText, toCsvText, exportFilename,
} from '../src/export';

const w = (p: Partial<Word>): Word => ({
  id: 1, level: 1, hanzi: '爱', traditional: '愛', pinyin: 'ài',
  english: 'to love; to be fond of', pos: '动', lesson: 17,
  lessonZh: '我会说中文', lessonEn: 'x', ...p,
});

describe('pinyinToToneNumbers', () => {
  it('converts tone marks, neutral tone, ü, spaces, slash readings, erhua', () => {
    expect(pinyinToToneNumbers('nǐ hǎo')).toBe('ni3hao3');
    expect(pinyinToToneNumbers('xièxie')).toBe('xie4xie5');
    expect(pinyinToToneNumbers('cèlüè')).toBe('ce4lve4');
    expect(pinyinToToneNumbers('nǚ’ér')).toBe('nv3er2');
    expect(pinyinToToneNumbers('shéi/shuí')).toBe('shei2');
    expect(pinyinToToneNumbers('Zhōngguó')).toBe('zhong1guo2');
    expect(pinyinToToneNumbers('ǹg')).toBe('ng4');
    expect(pinyinToToneNumbers('hǎowánr')).toBe('hao3wanr2');
    expect(pinyinToToneNumbers('bù hǎoyìsi')).toBe('bu4hao3yi4si5');
    expect(pinyinToToneNumbers('a')).toBe('a5');
  });

  it('converts every pinyin in the 5,400-word data to syllable+tone-number form', () => {
    let total = 0;
    for (let level = 1; level <= 6; level++) {
      const words = JSON.parse(readFileSync(resolve(__dirname, `../public/data/hsk-${level}.json`), 'utf8')) as Word[];
      total += words.length;
      for (const word of words) {
        const out = pinyinToToneNumbers(word.pinyin);
        expect(out, `${word.hanzi} ${word.pinyin}`).toMatch(/^[a-z]+[1-5]([a-z]+[1-5])*$/);
      }
    }
    expect(total).toBe(5400);
  });
});

describe('export formats', () => {
  const scope = { slug: 'hsk1', label: 'HSK 1' };
  const words = [w({}), w({ id: 2, hanzi: '你好', traditional: '你好', pinyin: 'nǐ hǎo', english: 'hello', lesson: 1 })];

  it('Anki: headers, front/back/tags, credit comment', () => {
    const txt = toAnkiText(words, scope);
    const lines = txt.trimEnd().split('\n');
    expect(lines[0]).toBe('#separator:Tab');
    expect(lines[1]).toBe('#html:true');
    expect(lines[2]).toBe('#columns:Front\tBack\tTags');
    expect(lines[3]).toBe('#tags column:3');
    expect(txt).toContain('CC-CEDICT');
    expect(lines[6]).toBe('爱\tài<br>to love; to be fond of<br>繁體 愛\tHSK1 HSK1::Lesson17');
    expect(lines[7].split('\t')).toHaveLength(3);
  });

  it('Pleco: category line, simplified[traditional], tone numbers, credit', () => {
    const txt = toPlecoText(words, scope);
    const lines = txt.trimEnd().split('\n');
    expect(lines[0]).toBe("//Let's Learn Chinese HSK 1");
    expect(lines[1]).toBe('爱[愛]\tai4\tto love; to be fond of');
    expect(lines[2]).toBe('你好\tni3hao3\thello');
    expect(lines[3]).toContain('//Credit:');
    expect(lines[3]).toContain('CC BY-SA 4.0');
    for (const line of lines.slice(1, 3)) expect(line.split('\t')).toHaveLength(3);
  });

  it('CSV: header, quoting, credit in Source column', () => {
    const txt = toCsvText([w({ english: 'to love, "really"' })]);
    const lines = txt.trimEnd().split('\r\n');
    expect(lines[0]).toContain('Simplified,Traditional,Pinyin');
    expect(lines[1]).toContain('"to love, ""really"""');
    expect(lines[1]).toContain('CC-CEDICT');
  });

  it('credit names CC-CEDICT, MDBG, license, and share-alike', () => {
    expect(EXPORT_CREDIT).toContain('CC-CEDICT');
    expect(EXPORT_CREDIT).toContain('MDBG');
    expect(EXPORT_CREDIT).toContain('Attribution-ShareAlike 4.0');
    expect(EXPORT_CREDIT).toContain('same license');
  });

  it('service worker precaches shell, bundle discovery, and all level data', () => {
    const sw = readFileSync(resolve(__dirname, '../public/sw.js'), 'utf8');
    expect(sw).toContain("const CACHE = 'hsk1-practice-v2-phase7';");
    for (let level = 1; level <= 6; level++) expect(sw).toContain(`'./data/hsk-${level}.json'`);
    expect(sw).toContain("'./data/hsk3-speaking.json'");
    expect(sw).toContain('bundleAssets');
    expect(sw).toContain('STROKE_CACHE');
  });

  it('filenames carry scope, format, date', () => {
    expect(exportFilename(scope, 'anki', new Date('2027-01-01T12:00:00Z')))
      .toBe('lets-learn-chinese-hsk1-anki-2027-01-01.txt');
    expect(exportFilename({ slug: 'mistakes', label: 'My mistakes' }, 'csv', new Date('2027-01-01T12:00:00Z')))
      .toBe('lets-learn-chinese-mistakes-csv-2027-01-01.csv');
  });
});
