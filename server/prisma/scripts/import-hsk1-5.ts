import { PrismaClient } from '@prisma/client';
import fs from 'fs';
import path from 'path';
import { pinyin as toPinyin } from 'pinyin-pro';

const prisma = new PrismaClient();

const KRMANIK_2025_WORDS_BASE =
  'https://raw.githubusercontent.com/krmanik/HSK-3.0/main/New%20HSK%20(2025)/HSK%20Words/';
const KRMANIK_2025_HANDWRITTEN_BASE =
  'https://raw.githubusercontent.com/krmanik/HSK-3.0/main/New%20HSK%20(2025)/HSK%20Handwritten/';

const MOCHI_URL =
  'https://raw.githubusercontent.com/mochikemdaub-stack/hsk-flashcard-app/main/js/data.js';
const DRKAMELEON_NEW_BASE =
  'https://raw.githubusercontent.com/drkameleon/complete-hsk-vocabulary/main/wordlists/exclusive/new/';
const BINBEO_URL =
  'https://raw.githubusercontent.com/binbeo987/hsk-vietnamese/main/data/hsk-words.json';
const CVDICT_URL =
  'https://raw.githubusercontent.com/ph0ngp/CVDICT/main/CVDICT.u8';

const TOPIC_BY_LEVEL: Record<number, string> = {
  1: 'HSK 3.0 · Cấp 1',
  2: 'HSK 3.0 · Cấp 2',
  3: 'HSK 3.0 · Cấp 3',
  4: 'HSK 3.0 · Cấp 4',
  5: 'HSK 3.0 · Cấp 5'
};

const POS_VI_MAP: Record<string, string> = {
  n: 'Danh từ',
  nr: 'Danh từ riêng',
  ns: 'Địa danh',
  nt: 'Tên tổ chức',
  nz: 'Danh từ riêng',
  v: 'Động từ',
  vn: 'Động từ',
  vg: 'Động từ',
  vd: 'Động từ',
  a: 'Tính từ',
  ad: 'Tính từ',
  an: 'Tính từ',
  ag: 'Tính từ',
  d: 'Phó từ',
  q: 'Lượng từ',
  r: 'Đại từ',
  c: 'Liên từ',
  p: 'Giới từ',
  u: 'Trợ từ',
  e: 'Thán từ',
  y: 'Trợ từ ngữ khí',
  m: 'Số từ',
  t: 'Danh từ thời gian',
  f: 'Phương vị từ',
  s: 'Phương vị từ',
  b: 'Từ phân biệt',
  l: 'Thành ngữ / Quán dụng ngữ',
  i: 'Thành ngữ',
  o: 'Từ tượng thanh'
};

export interface NormalizedVocabInput {
  hanzi: string;
  pinyin: string;
  meaning: string;
  pos: string;
  hskLevel: number;
  topic: string;
  exampleHanzi: string;
  examplePinyin: string;
  exampleVi: string;
}

function capitalizeFirst(str: string): string {
  const s = str.trim();
  if (!s) return s;
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function cleanPos(rawPos?: string): string {
  const cleaned = (rawPos || '')
    .trim()
    .replace(/[,;、\s]+$/g, '')
    .trim();
  if (!cleaned) return 'Từ vựng';
  return capitalizeFirst(cleaned);
}

function mapDrkPos(posArr?: string[]): string {
  if (!Array.isArray(posArr) || posArr.length === 0) return 'Từ vựng';
  const mapped: string[] = [];
  for (const code of posArr) {
    const label = POS_VI_MAP[String(code).toLowerCase()];
    if (label && !mapped.includes(label)) mapped.push(label);
    if (mapped.length >= 2) break;
  }
  return mapped.length > 0 ? mapped.join(', ') : 'Từ vựng';
}

function generateExamplePinyin(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return '';
  return toPinyin(trimmed, { toneType: 'symbol', type: 'string' })
    .replace(/\s+([,.;!?，。？！；：])/g, '$1')
    .trim();
}

function cleanCvdictMeaning(rawDef: string): string {
  const cleaned = rawDef
    .replace(/\s+/g, ' ')
    .replace(/\[[^\]]+\]/g, '')
    .trim();
  return capitalizeFirst(cleaned || 'Từ vựng HSK 3.0');
}

function cleanOfficialWord(raw: string): { clean: string; alternates: string[] } {
  const strippedNum = raw.replace(/[0-9]+$/g, '').trim();
  const withoutParens = strippedNum.replace(/（.*?）|\(.*?\)/g, '').trim();
  const withParens = strippedNum.replace(/[（）()]/g, '').trim();
  const alternates = Array.from(new Set([withoutParens, withParens].filter(Boolean)));
  return { clean: withoutParens || withParens, alternates };
}

async function fetchHandwritten2025() {
  console.log('[HSK 3.0 Handwritten] Downloading official 2025 handwritten char lists...');
  const files = [
    { key: '1-2', file: 'HSK_Level_1-2_handwritten.txt' },
    { key: '3', file: 'HSK_Level_3_handwritten.txt' },
    { key: '4', file: 'HSK_Level_4_handwritten.txt' },
    { key: '5', file: 'HSK_Level_5_handwritten.txt' }
  ];

  const byFile: Record<string, string[]> = {};
  for (const f of files) {
    const res = await fetch(KRMANIK_2025_HANDWRITTEN_BASE + encodeURIComponent(f.file));
    if (!res.ok) throw new Error(`Không tải được ${f.file} (HTTP ${res.status})`);
    const txt = await res.text();
    byFile[f.key] = Array.from(
      new Set(
        txt
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter((s) => /[\u4e00-\u9fff]/.test(s))
      )
    );
  }

  const payload = {
    standard: 'hsk-syllabus-2025',
    note: 'HSK 1 chỉ yêu cầu nhận diện 246 chữ (chưa bắt buộc viết tay); từ HSK 2 bắt buộc viết tay theo lộ trình tích lũy 100 / 250 / 400 / 550 chữ.',
    levels: {
      '1': byFile['1-2'],
      '2': byFile['1-2'],
      '3': byFile['3'],
      '4': byFile['4'],
      '5': byFile['5']
    },
    cumulativeTotals: {
      '1': 0,
      '2': byFile['1-2'].length,
      '3': byFile['1-2'].length + byFile['3'].length,
      '4': byFile['1-2'].length + byFile['3'].length + byFile['4'].length,
      '5': byFile['1-2'].length + byFile['3'].length + byFile['4'].length + byFile['5'].length
    }
  };

  const serverDataPath = path.resolve(__dirname, '../data/hsk30-handwritten.json');
  const clientDataPath = path.resolve(__dirname, '../../../client/src/data/hsk30-handwritten.json');
  fs.mkdirSync(path.dirname(serverDataPath), { recursive: true });
  fs.mkdirSync(path.dirname(clientDataPath), { recursive: true });
  fs.writeFileSync(serverDataPath, JSON.stringify(payload, null, 2), 'utf8');
  fs.writeFileSync(clientDataPath, JSON.stringify(payload, null, 2), 'utf8');
  console.log(
    `[HSK 3.0 Handwritten] Saved cumulative ${JSON.stringify(payload.cumulativeTotals)} to server & client.`
  );
}

async function buildEnrichmentDictionaries(localExistingPath: string) {
  console.log('[HSK 3.0 Vocab] Loading Vietnamese & Pinyin enrichment sources...');
  const localMap = new Map<string, NormalizedVocabInput>();
  if (fs.existsSync(localExistingPath)) {
    const existingArr = JSON.parse(fs.readFileSync(localExistingPath, 'utf8')) as NormalizedVocabInput[];
    for (const item of existingArr) {
      if (item.hanzi && !localMap.has(item.hanzi)) {
        localMap.set(item.hanzi, item);
      }
    }
  }

  const [mochiRes, binRes, cvRes, ...drkNewRes] = await Promise.all([
    fetch(MOCHI_URL),
    fetch(BINBEO_URL),
    fetch(CVDICT_URL),
    ...[1, 2, 3, 4, 5].map((lv) => fetch(`${DRKAMELEON_NEW_BASE}${lv}.json`))
  ]);

  if (mochiRes.ok) {
    const text = await mochiRes.text();
    const match = text.match(/const HSK_DATA = (\[[\s\S]*\]);/);
    if (match) {
      const rawItems = JSON.parse(match[1]) as Array<{
        lv: number;
        w: string;
        p: string;
        posVi?: string;
        m: string;
        ex?: string;
        exVi?: string;
      }>;
      for (const item of rawItems) {
        const w = (item.w || '').trim();
        if (!w || localMap.has(w)) continue;
        const exH = (item.ex || '').trim();
        localMap.set(w, {
          hanzi: w,
          pinyin: (item.p || '').trim(),
          meaning: capitalizeFirst(item.m || ''),
          pos: cleanPos(item.posVi),
          hskLevel: Number(item.lv) || 1,
          topic: 'HSK 3.0',
          exampleHanzi: exH,
          examplePinyin: exH ? generateExamplePinyin(exH) : '',
          exampleVi: (item.exVi || '').trim()
        });
      }
    }
  }

  const binMap = new Map<string, { pinyin: string; pos: string; meaning: string }>();
  if (binRes.ok) {
    const binArr = (await binRes.json()) as Array<[string, string, string, string, number, string]>;
    for (const row of binArr) {
      if (!Array.isArray(row) || row.length < 4) continue;
      const hanzi = String(row[0] || '').trim();
      if (hanzi && !binMap.has(hanzi)) {
        binMap.set(hanzi, {
          pinyin: String(row[1] || '').trim(),
          pos: cleanPos(String(row[2] || '')),
          meaning: capitalizeFirst(String(row[3] || ''))
        });
      }
    }
  }

  const cvMap = new Map<string, string>();
  if (cvRes.ok) {
    const cvText = await cvRes.text();
    for (const line of cvText.split('\n')) {
      if (!line || line.startsWith('#')) continue;
      const m = line.match(/^(\S+)\s+(\S+)\s+\[([^\]]+)\]\s+\/(.+)\/\s*$/);
      if (!m) continue;
      const simp = m[2].trim();
      const defs = m[4]
        .split('/')
        .map((s) => s.trim())
        .filter((s) => s && !s.startsWith('CL:'))
        .slice(0, 3)
        .join('; ');
      if (simp && defs && !cvMap.has(simp)) {
        cvMap.set(simp, cleanCvdictMeaning(defs));
      }
    }
  }

  const drkMap = new Map<string, { pinyin: string; pos: string; meaningEn: string }>();
  for (const res of drkNewRes) {
    if (!res.ok) continue;
    const items = (await res.json()) as Array<{
      simplified: string;
      pos?: string[];
      forms?: Array<{ transcriptions?: { pinyin?: string }; meanings?: string[] }>;
    }>;
    for (const item of items) {
      const hanzi = (item.simplified || '').trim();
      if (!hanzi || drkMap.has(hanzi)) continue;
      drkMap.set(hanzi, {
        pinyin: (item.forms?.[0]?.transcriptions?.pinyin || '').replace(/\s+/g, ' ').trim(),
        pos: mapDrkPos(item.pos),
        meaningEn: capitalizeFirst(item.forms?.[0]?.meanings?.[0] || '')
      });
    }
  }

  return { localMap, binMap, cvMap, drkMap };
}

const MANUAL_VI_OVERRIDES: Record<string, { pinyin: string; pos: string; meaning: string }> = {
  '有点儿': { pinyin: 'yǒudiǎnr', pos: 'Phó từ', meaning: 'Hơi, có chút' },
  '有时': { pinyin: 'yǒushí', pos: 'Phó từ', meaning: 'Đôi khi, thỉnh thoảng' },
  '差点儿': { pinyin: 'chàdiǎnr', pos: 'Phó từ', meaning: 'Suýt chút nữa, xém nữa' },
  '系领带': { pinyin: 'xì lǐngdài', pos: 'Động từ', meaning: 'Thắt cà vạt' }
};

async function fetchOfficialHsk30Words2025(localExistingPath: string): Promise<NormalizedVocabInput[]> {
  const { localMap, binMap, cvMap, drkMap } = await buildEnrichmentDictionaries(localExistingPath);

  console.log('[HSK 3.0 Vocab] Downloading official 2025 wordlists (HSK 1–5)...');
  const levelFiles = await Promise.all(
    [1, 2, 3, 4, 5].map(async (lv) => {
      const url = `${KRMANIK_2025_WORDS_BASE}HSK_Level_${lv}_words.txt`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Không tải được ${url} (HTTP ${res.status})`);
      return { lv, text: await res.text() };
    })
  );

  const normalized: NormalizedVocabInput[] = [];
  const seenPerLevel = new Set<string>();

  for (const { lv, text } of levelFiles) {
    const lines = text
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);

    for (const raw of lines) {
      const { clean, alternates } = cleanOfficialWord(raw);
      if (!clean) continue;

      const dedupeKey = `${lv}::${clean}`;
      if (seenPerLevel.has(dedupeKey)) continue;
      seenPerLevel.add(dedupeKey);

      let localMatch: NormalizedVocabInput | undefined;
      let binMatch: { pinyin: string; pos: string; meaning: string } | undefined;
      let cvMeaning = '';
      let drkMatch: { pinyin: string; pos: string; meaningEn: string } | undefined;

      for (const alt of alternates) {
        if (!localMatch) localMatch = localMap.get(alt);
        if (!binMatch) binMatch = binMap.get(alt);
        if (!cvMeaning) cvMeaning = cvMap.get(alt) || '';
        if (!drkMatch) drkMatch = drkMap.get(alt);
      }

      const manual = MANUAL_VI_OVERRIDES[clean];
      let pinyin =
        manual?.pinyin ||
        localMatch?.pinyin ||
        binMatch?.pinyin ||
        drkMatch?.pinyin ||
        generateExamplePinyin(clean);
      let pos = cleanPos(manual?.pos || localMatch?.pos || binMatch?.pos || drkMatch?.pos);
      let meaning = capitalizeFirst(
        manual?.meaning ||
          localMatch?.meaning ||
          binMatch?.meaning ||
          cvMeaning ||
          drkMatch?.meaningEn ||
          'Từ vựng HSK 3.0'
      );

      if (clean === '调' && pinyin === 'tiáo') {
        meaning = 'Điều chỉnh, điều hòa, pha chế';
      }

      const exampleHanzi = (localMatch?.exampleHanzi || '').trim();
      const examplePinyin = exampleHanzi
        ? (localMatch?.examplePinyin || '').trim() || generateExamplePinyin(exampleHanzi)
        : '';
      const exampleVi = (localMatch?.exampleVi || '').trim();

      normalized.push({
        hanzi: clean,
        pinyin: pinyin.trim(),
        meaning,
        pos,
        hskLevel: lv,
        topic: TOPIC_BY_LEVEL[lv] || `HSK 3.0 · Cấp ${lv}`,
        exampleHanzi,
        examplePinyin,
        exampleVi
      });
    }
  }

  return normalized;
}

async function main() {
  const outDir = path.resolve(__dirname, '../data');
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, 'hsk1-5.json');

  await fetchHandwritten2025();
  const officialWords = await fetchOfficialHsk30Words2025(outPath);

  fs.writeFileSync(outPath, JSON.stringify(officialWords, null, 2), 'utf8');
  console.log(`[HSK 3.0 Vocab] Saved ${officialWords.length} official HSK 3.0 (2025) words to ${outPath}`);

  // Sync cleanly to PostgreSQL: preserve matching rows (so UserVocabProgress stays intact),
  // update metadata to HSK 3.0 (2025), insert missing rows, and remove old HSK 2.0-only rows.
  const existing = await prisma.vocabulary.findMany({ orderBy: { id: 'asc' } });
  const poolByHanzi = new Map<string, typeof existing>();
  for (const row of existing) {
    const arr = poolByHanzi.get(row.hanzi) || [];
    arr.push(row);
    poolByHanzi.set(row.hanzi, arr);
  }

  const matchedIds = new Set<number>();
  const toInsert: NormalizedVocabInput[] = [];
  let updatedCount = 0;

  for (const entry of officialWords) {
    const candidates = (poolByHanzi.get(entry.hanzi) || []).filter((r) => !matchedIds.has(r.id));
    const exactLv = candidates.find((r) => r.hskLevel === entry.hskLevel);
    const chosen = exactLv || candidates[0];

    if (chosen) {
      matchedIds.add(chosen.id);
      const needsUpdate =
        chosen.hskLevel !== entry.hskLevel ||
        chosen.topic !== entry.topic ||
        chosen.pinyin !== entry.pinyin ||
        chosen.meaning !== entry.meaning ||
        chosen.pos !== entry.pos ||
        chosen.exampleHanzi !== entry.exampleHanzi ||
        chosen.examplePinyin !== entry.examplePinyin ||
        chosen.exampleVi !== entry.exampleVi;

      if (needsUpdate) {
        await prisma.vocabulary.update({
          where: { id: chosen.id },
          data: entry
        });
        updatedCount += 1;
      }
    } else {
      toInsert.push(entry);
    }
  }

  const idsToDelete = existing.filter((r) => !matchedIds.has(r.id)).map((r) => r.id);
  let deletedCount = 0;
  if (idsToDelete.length > 0) {
    const delRes = await prisma.vocabulary.deleteMany({
      where: { id: { in: idsToDelete } }
    });
    deletedCount = delRes.count;
  }

  const BATCH_SIZE = 500;
  for (let i = 0; i < toInsert.length; i += BATCH_SIZE) {
    const batch = toInsert.slice(i, i + BATCH_SIZE);
    await prisma.vocabulary.createMany({ data: batch });
  }

  const counts = await prisma.vocabulary.groupBy({
    by: ['hskLevel'],
    _count: { _all: true },
    orderBy: { hskLevel: 'asc' }
  });
  const total = await prisma.vocabulary.count();
  console.log(
    `[HSK 3.0 Vocab] Synced! Updated=${updatedCount}, Inserted=${toInsert.length}, DeletedOld20=${deletedCount}, Total=${total}`
  );
  for (const c of counts) {
    console.log(`  HSK 3.0 Cấp ${c.hskLevel}: ${c._count._all} từ`);
  }
}

main()
  .catch((err) => {
    console.error('[HSK 3.0 Vocab] Failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
