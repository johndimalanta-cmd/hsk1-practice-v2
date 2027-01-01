// SUPERSEDED Jan 2027: word data now follows the 2025 HSK exam syllabus.
// Do not run — this generated the old GF0025-2021-based lists.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const PHASE1_WORDS = '/workspace/hsk1-phase1/src/words.json';
const HSK_SRC_DIR = '/workspace/hsk-practice/public/data';
const CEDICT_PATH = '/workspace/hsk-wordlist/cedict_1_0_ts_utf-8_mdbg.txt';
const OUT_DIR = '/workspace/hsk1-phase1/public/data';

mkdirSync(OUT_DIR, { recursive: true });

// 1. Parse CC-CEDICT: map simplified -> Set of traditional forms (and preferred first non-variant traditional)
const cedictLines = readFileSync(CEDICT_PATH, 'utf8').split(/\r?\n/);
const cedictMap = new Map(); // simp -> { trads: Set<string>, first: string }
for (const line of cedictLines) {
  if (!line || line.startsWith('#')) continue;
  const m = line.match(/^(\S+)\s+(\S+)\s+\[([^\]]+)\]\s+\/(.+)\/$/);
  if (!m) continue;
  const [, trad, simp, , defs] = m;
  let entry = cedictMap.get(simp);
  if (!entry) {
    entry = { trads: new Set(), first: null, fallback: trad };
    cedictMap.set(simp, entry);
  }
  entry.trads.add(trad);
  // Prefer entries that aren't purely "variant of" or "old variant of" or "surname"
  if (!entry.first && !/^(old |archaic )?variant of|^surname /i.test(defs)) {
    entry.first = trad;
  }
}

function verifyTraditional(hanzi, existingTrad) {
  const entry = cedictMap.get(hanzi);
  if (!entry) {
    return existingTrad && existingTrad.trim() ? existingTrad.trim() : hanzi;
  }
  if (existingTrad && entry.trads.has(existingTrad)) {
    return existingTrad;
  }
  return entry.first || entry.fallback || existingTrad || hanzi;
}

// 2. Build HSK 1 from curated Phase 1 words.json (preserving exact IDs 1..300 and all CC-CEDICT fixes)
const hsk1Raw = JSON.parse(readFileSync(PHASE1_WORDS, 'utf8'));
const hsk1 = hsk1Raw.map((w) => ({
  ...w,
  level: 1,
}));
writeFileSync(resolve(OUT_DIR, 'hsk-1.json'), JSON.stringify(hsk1));

const LEVEL_META = [
  { level: 1, title: 'HSK 1', zh: '一级', subtitle: 'Foundations & everyday greetings', cefr: 'Pre-A1', guidesFile: 'data/hsk-1-guides.json' },
  { level: 2, title: 'HSK 2', zh: '二级', subtitle: 'Daily life & basic conversations', cefr: 'A1', guidesFile: 'data/hsk-2-guides.json' },
  { level: 3, title: 'HSK 3', zh: '三级', subtitle: 'Travel, study & work topics', cefr: 'A2', guidesFile: null },
  { level: 4, title: 'HSK 4', zh: '四级', subtitle: 'Fluent discussion on everyday themes', cefr: 'B1', guidesFile: null },
  { level: 5, title: 'HSK 5', zh: '五级', subtitle: 'Reading news & expressing viewpoints', cefr: 'B2', guidesFile: null },
  { level: 6, title: 'HSK 6', zh: '六级', subtitle: 'Advanced comprehension & expression', cefr: 'C1', guidesFile: null },
];

const manifestLevels = [
  {
    ...LEVEL_META[0],
    wordCount: hsk1.length,
    lessonCount: new Set(hsk1.map((w) => w.lesson)).size,
    idStart: 1,
    idEnd: hsk1.length,
    file: 'data/hsk-1.json',
  },
];

let totalWords = hsk1.length;

for (let lvl = 2; lvl <= 6; lvl++) {
  const raw = JSON.parse(readFileSync(resolve(HSK_SRC_DIR, `hsk-${lvl}.json`), 'utf8'));
  const baseId = lvl * 10000;
  let tradUpdated = 0;
  const seenHanzi = new Set();
  const cleaned = [];

  for (const item of raw) {
    const hanzi = String(item.hanzi || '').trim();
    const pinyin = String(item.pinyin || '').trim();
    const english = String(item.english || '').trim();
    if (!hanzi || !pinyin || !english) continue;
    // Deduplicate identical hanzi+pinyin within the same level if any
    const key = `${hanzi}|${pinyin}`;
    if (seenHanzi.has(key)) continue;
    seenHanzi.add(key);

    const verifiedTrad = verifyTraditional(hanzi, String(item.traditional || '').trim());
    if (verifiedTrad !== String(item.traditional || '').trim()) tradUpdated++;

    const idx = cleaned.length + 1;
    const lesson = Number(item.lesson) || Math.ceil(idx / 20);
    cleaned.push({
      id: baseId + idx,
      level: lvl,
      hanzi,
      traditional: verifiedTrad,
      pinyin,
      english,
      pos: String(item.pos || '').trim(),
      lesson,
      lessonZh: `第 ${lesson} 课`,
      lessonEn: `HSK ${lvl} · Lesson ${lesson}`,
    });
  }

  writeFileSync(resolve(OUT_DIR, `hsk-${lvl}.json`), JSON.stringify(cleaned));
  const lessonCount = new Set(cleaned.map((w) => w.lesson)).size;
  totalWords += cleaned.length;

  manifestLevels.push({
    ...LEVEL_META[lvl - 1],
    wordCount: cleaned.length,
    lessonCount,
    idStart: baseId + 1,
    idEnd: baseId + cleaned.length,
    file: `data/hsk-${lvl}.json`,
  });

  console.log(`HSK ${lvl}: ${cleaned.length} words, ${lessonCount} lessons, IDs ${baseId + 1}..${baseId + cleaned.length}, trad updated via CC-CEDICT: ${tradUpdated}`);
}

const manifest = {
  version: 2,
  source: "HSK 3.0 (Level 1 curated from Let's Learn Chinese; Levels 2–6 from drkameleon/complete-hsk-vocabulary, Traditional cross-checked with CC-CEDICT)",
  totalWords,
  levels: manifestLevels,
};

writeFileSync(resolve(OUT_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2));
console.log(`Total words across HSK 1-6: ${totalWords}`);
