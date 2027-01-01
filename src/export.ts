// Word-list export (pure, no DOM): Anki text, Pleco text, and CSV.
// Formats follow the Anki manual (text-file import headers) and the Pleco
// flashcard import format (characters[traditional]<tab>pinyin<tab>definition,
// tone numbers after each syllable, ü written as v, neutral tone = 5).
import type { Word } from './logic';
import { parsePinyinTones, stripTones } from './phase1';

export const EXPORT_CREDIT =
  'Word list: 2025 HSK exam syllabus, exported from Let\'s Learn Chinese HSK 1-6 Practice. ' +
  'Some English meanings and Traditional forms come from CC-CEDICT, a Chinese-English dictionary ' +
  'published by MDBG (https://www.mdbg.net/chinese/dictionary?page=cc-cedict), licensed under ' +
  'Creative Commons Attribution-ShareAlike 4.0 International (CC BY-SA 4.0, https://creativecommons.org/licenses/by-sa/4.0/). ' +
  'Referenced work: CEDICT, copyright 1997-1998 Paul Andrew Denisowski. ' +
  'If you share this file or a changed version of it, keep this credit and share it under the same license.';

/** "nǐ hǎo" -> "ni3hao3"; "xièxie" -> "xie4xie5"; "cèlüè" -> "ce4lve4"; "shéi/shuí" -> "shei2" (first reading). */
export function pinyinToToneNumbers(pinyin: string): string {
  const first = pinyin.split('/')[0];
  let out = '';
  for (const part of parsePinyinTones(first)) {
    if (part.tone === null) continue; // spaces, apostrophes, hyphens
    const base = stripTones(part.text)
      .replace(/ǹ/g, 'n')
      .replace(/ü/g, 'v')
      .replace(/Ü/g, 'V')
      .toLowerCase()
      .replace(/[^a-z]/g, '');
    const tone = part.text.includes('ǹ') ? 4 : part.tone === 0 ? 5 : part.tone;
    out += `${base}${tone}`;
  }
  return out;
}

export interface ExportScope {
  /** Short slug for filenames, e.g. "hsk1", "hsk1-lesson3", "mistakes". */
  slug: string;
  /** Human label, e.g. "HSK 1", "HSK 1 Lesson 3", "My mistakes". */
  label: string;
}

function levelOf(w: Word): number {
  return w.level ?? 1;
}

function cleanField(s: string): string {
  return s.replace(/[\t\r\n]+/g, ' ').trim();
}

function escHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Anki plain-text import file: Front / Back / Tags, tab separated. */
export function toAnkiText(words: readonly Word[], scope: ExportScope): string {
  const lines = [
    '#separator:Tab',
    '#html:true',
    '#columns:Front\tBack\tTags',
    '#tags column:3',
    `# ${scope.label} word list (${words.length} words)`,
    `# ${EXPORT_CREDIT}`,
  ];
  for (const w of words) {
    const back = [
      escHtml(w.pinyin),
      escHtml(w.english),
      w.traditional && w.traditional !== w.hanzi ? `繁體 ${escHtml(w.traditional)}` : '',
    ].filter(Boolean).join('<br>');
    const tags = `HSK${levelOf(w)} HSK${levelOf(w)}::Lesson${w.lesson}`;
    lines.push([cleanField(w.hanzi), back, tags].join('\t'));
  }
  return lines.join('\n') + '\n';
}

/** Pleco flashcard import text: one card per line under a // category. */
export function toPlecoText(words: readonly Word[], scope: ExportScope): string {
  const lines = [`//Let's Learn Chinese ${scope.label}`];
  for (const w of words) {
    const head = w.traditional && w.traditional !== w.hanzi
      ? `${cleanField(w.hanzi)}[${cleanField(w.traditional)}]`
      : cleanField(w.hanzi);
    lines.push([head, pinyinToToneNumbers(w.pinyin), cleanField(w.english)].join('\t'));
  }
  // Pleco has no comment syntax; a trailing // line starts an empty category
  // on import but keeps the required credit inside the file.
  lines.push(`//Credit: ${EXPORT_CREDIT}`);
  return lines.join('\n') + '\n';
}

function csvCell(s: string): string {
  const v = cleanField(s);
  return /[",]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

/** Spreadsheet CSV with a header row; the credit rides in the Source column. */
export function toCsvText(words: readonly Word[]): string {
  const lines = ['Simplified,Traditional,Pinyin,Pinyin (tone numbers),English,Part of speech,HSK level,Lesson,Source'];
  for (const w of words) {
    lines.push([
      w.hanzi,
      w.traditional ?? '',
      w.pinyin,
      pinyinToToneNumbers(w.pinyin),
      w.english,
      w.pos,
      String(levelOf(w)),
      String(w.lesson),
      EXPORT_CREDIT,
    ].map(csvCell).join(','));
  }
  return lines.join('\r\n') + '\r\n';
}

export type ExportFormat = 'anki' | 'pleco' | 'csv';

export function exportFilename(scope: ExportScope, format: ExportFormat, date: Date = new Date()): string {
  const day = date.toISOString().slice(0, 10);
  const ext = format === 'csv' ? 'csv' : 'txt';
  return `lets-learn-chinese-${scope.slug}-${format}-${day}.${ext}`;
}

export function buildExport(words: readonly Word[], scope: ExportScope, format: ExportFormat): string {
  if (format === 'anki') return toAnkiText(words, scope);
  if (format === 'pleco') return toPlecoText(words, scope);
  return toCsvText(words);
}
