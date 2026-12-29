import fs from 'fs';
import os from 'os';
import path from 'path';
import zlib from 'zlib';
import { pinyin as toPinyin } from 'pinyin-pro';
import {
  AiDictionaryEnrichment,
  AiViToZhResult,
  DictionaryCharacterBreakdown,
  DictionarySenseGroup,
  lookupDictionaryWithAi,
  lookupViToZhWithAi,
  recognizeHandwritingWithVision
} from '../lib/ai-client';
import {
  bilingualDict,
  BilingualEntry,
  DictDirection,
  DictDirectionParam,
  isPlausiblePinyin,
  splitCleanGlosses
} from '../lib/bilingual-dict';
import { prisma } from '../lib/prisma';

interface IndexedVocab {
  id: number;
  hanzi: string;
  pinyin: string;
  pinyinFlat: string;
  pinyinCompact: string;
  meaning: string;
  meaningFlat: string;
  glosses: Array<{ display: string; lower: string; flat: string; tokens: string[] }>;
  pos: string;
  hskLevel: number;
  topic: string;
  exampleHanzi: string;
  examplePinyin: string;
  exampleVi: string;
}

interface CoreHanziEntry {
  t?: string;
  p: string;
  hv: string;
  r: string;
  rm: string;
  st: string;
  cp: string[];
  mv?: string;
  mn?: string;
  sh?: string;
}

interface CoreHanziDictFile {
  version: number;
  hskVocabCount: number;
  hskUniqueCharCount: number;
  totalCharCount: number;
  phraseTrad: Record<string, string>;
  chars: Record<string, CoreHanziEntry>;
}

export interface DictionarySuggestItem {
  id: number;
  hanzi: string;
  pinyin: string;
  meaning: string;
  pos: string;
  hskLevel: number;
  topic: string;
  matchedVi?: string;
  nuanceVi?: string;
  source?: 'hsk' | 'dict' | 'curated';
  direction?: DictDirection;
}

export interface ViToZhEquivalentItem {
  hanzi: string;
  traditional: string;
  pinyin: string;
  hanViet: string;
  pos: string;
  hskLevel: number | null;
  vocabId: number | null;
  userVocabStatus: 'new' | 'learning' | 'mastered' | null;
  register: string;
  meaningVi: string;
  nuanceVi: string;
  matchType: 'curated' | 'exact' | 'phrase' | 'ai';
  example?: {
    hanzi: string;
    pinyin: string;
    vi: string;
    source?: string;
  };
}

export interface ViToZhLookupResponse {
  query: string;
  queryType: 'word' | 'phrase' | 'idiom' | 'sentence';
  summaryVi: string;
  usageNote: string;
  equivalents: ViToZhEquivalentItem[];
  relatedPhrases: Array<{
    vi: string;
    hanzi: string;
    pinyin: string;
    meaning: string;
    hskLevel: number | null;
  }>;
  examples: Array<{ hanzi: string; pinyin: string; vi: string; source?: string }>;
  source: 'offline' | 'ai-cached' | 'ai-live';
  fromCache: boolean;
  isAiEnriched: boolean;
  canEnrichAi: boolean;
  offlineDictSize: number;
}

export interface BidirectionalLookupResponse {
  direction: DictDirection;
  canSwitchDirection: boolean;
  entry: DictionaryLookupResponse | null;
  viZh: ViToZhLookupResponse | null;
}

export interface DictionaryGrammarMatch {
  id: number;
  hskLevel: number;
  title: string;
  formula: string;
  explanation: string;
  examples: Array<{ hanzi?: string; pinyin?: string; vi?: string }>;
  deepLink: string;
}

export interface DictionaryLookupResponse {
  query: string;
  word: string;
  traditional: string;
  pinyin: string;
  hanViet: string;
  wordType: string;
  popularity: string;
  summaryVi: string;
  hskLevel: number | null;
  topic: string | null;
  vocabId: number | null;
  userVocabStatus: 'new' | 'learning' | 'mastered' | null;
  senses: DictionarySenseGroup[];
  synonyms: string[];
  antonyms: string[];
  collocations: Array<{ hanzi: string; pinyin: string; meaningVi: string }>;
  usageNote: string;
  characters: DictionaryCharacterBreakdown[];
  examples: Array<{ hanzi: string; pinyin: string; vi: string; source?: string }>;
  compounds: DictionarySuggestItem[];
  grammars: DictionaryGrammarMatch[];
  relatedMatches: DictionarySuggestItem[];
  fromCache: boolean;
  isAiEnriched: boolean;
  canEnrichAi: boolean;
}

function resolveServerDataFile(fileName: string): string {
  const candidates = [
    path.resolve(__dirname, '../../data', fileName),
    path.join(process.cwd(), 'server/data', fileName),
    path.join(process.cwd(), 'data', fileName)
  ];
  return candidates.find((c) => fs.existsSync(c)) || candidates[0];
}

const IS_VERCEL = process.env.VERCEL === '1';
const SEED_CACHE_FILE = resolveServerDataFile('dict-cache.json');
const SEED_VI_ZH_CACHE_FILE = resolveServerDataFile('vi-zh-cache.json');
const CACHE_FILE = IS_VERCEL
  ? path.join(os.tmpdir(), 'hanyuai-dict-cache.json')
  : SEED_CACHE_FILE;
const VI_ZH_CACHE_FILE = IS_VERCEL
  ? path.join(os.tmpdir(), 'hanyuai-vi-zh-cache.json')
  : SEED_VI_ZH_CACHE_FILE;
const CORE_DICT_FILE = resolveServerDataFile('hanzi-core-dict.json');
const HANVIET_DICT_FILE = resolveServerDataFile('hanviet-dict.json.gz');
const MAX_CACHE_ENTRIES = 1200;

interface HanVietDictFile {
  version: number;
  hvCount: number;
  s2tCount: number;
  hv: Record<string, string>;
  s2t: Record<string, string>;
}

let vocabIndex: IndexedVocab[] = [];
let vocabByHanzi = new Map<string, IndexedVocab>();
let vocabPinyinSet = new Set<string>();
let vocabIndexLoadedAt = 0;
const INDEX_TTL_MS = 10 * 60 * 1000;

interface CachedListeningRow {
  audioText: string;
  pinyin: string;
  translation: string;
  hskLevel: number;
}

interface CachedGrammarRow {
  id: number;
  hskLevel: number;
  title: string;
  titleLower: string;
  formula: string;
  formulaLower: string;
  summary: string;
  examplesJson: unknown;
}

let listeningCache: CachedListeningRow[] = [];
let listeningLoadedAt = 0;

let grammarCache: CachedGrammarRow[] = [];
let grammarLoadedAt = 0;

let coreDict: CoreHanziDictFile | null = null;
let coreDictLoaded = false;

let hanVietDict: HanVietDictFile | null = null;
let hanVietDictLoaded = false;

const aiCache = new Map<string, AiDictionaryEnrichment>();
let cacheLoaded = false;

const viZhAiCache = new Map<string, AiViToZhResult>();
let viZhCacheLoaded = false;

const telemetry = {
  totalLookups: 0,
  zeroTokenLookups: 0,
  cacheHits: 0,
  aiLookups: 0,
  viZhLookups: 0,
  viZhZeroTokenLookups: 0,
  viZhAiLookups: 0,
  handwritingCalls: 0
};

function stripAccents(input: string): string {
  return (input || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/ü/gi, 'v')
    .toLowerCase()
    .trim();
}

function normalizePinyinCompact(py: string): string {
  return stripAccents(py).replace(/[^a-z0-9]/g, '');
}

function hasHanzi(s: string): boolean {
  return /[\u4e00-\u9fff]/.test(s);
}

function extractUniqueHanzi(s: string): string[] {
  const matches = s.match(/[\u4e00-\u9fff]/g) || [];
  return Array.from(new Set(matches));
}

// Supplementary Hán-Việt readings for common Chengyu / HSK 5-7 characters absent from hanzi-core-dict.json
const EXTRA_HAN_VIET: Record<string, string> = {
  '添': 'THIÊM',
  '蛇': 'XÀ',
  '卷': 'QUYỂN',
  '醋': 'THỐ',
  '排': 'BÀI',
  '骨': 'CỐT',
  '介': 'GIỚI',
  '糊': 'HỒ',
  '涂': 'ĐỒ',
  '焦': 'TIÊU',
  '烂': 'LẠN',
  '额': 'NGẠCH',
  '拼': 'BÍNH',
  '博': 'BÁC',
  '讽': 'PHÚNG',
  '刺': 'THÍCH',
  '惭': 'TÀM',
  '愧': 'QUÝ',
  '谨': 'CẨN',
  '慎': 'THẬN',
  '尴': 'GIAM',
  '尬': 'GIỚI',
  '嚣': 'HIÊU',
  '倔': 'QUẬT',
  '犟': 'CƯỠNG'
};

/**
 * Clean emoji, zero-width characters, and stray wrapping punctuation from a lookup query.
 * When Hanzi is present alongside emojis/symbols (e.g. "你好😊🔥"), extracts the clean Hanzi span.
 */
function sanitizeDictionaryQuery(raw: string): string {
  const noEmoji = (raw || '')
    .replace(/[\u200B-\u200D\uFEFF\uFE0E\uFE0F]/g, '')
    .replace(/\p{Extended_Pictographic}/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!noEmoji) return '';
  if (hasHanzi(noEmoji)) {
    const stripped = noEmoji
      .replace(/^[^\u4e00-\u9fff\p{L}0-9]+/u, '')
      .replace(/[^\u4e00-\u9fff\p{L}0-9]+$/u, '')
      .trim();
    if (stripped) return stripped;
  }
  return noEmoji;
}

/**
 * Guardrail preventing punctuation-only, XSS/SQLi probes, spam repetition, or keyboard-smash
 * gibberish from triggering expensive live LLM calls (keeps them <10ms & 0 tokens).
 */
function isJunkOrInvalidLookupQuery(rawOriginal: string, cleaned: string): boolean {
  const orig = (rawOriginal || '').trim();
  if (!cleaned) return true;
  if (orig.length > 100) return true;
  // Must contain at least one real letter or Hanzi character
  if (!/[\p{L}\u4e00-\u9fff]/u.test(cleaned)) return true;
  // Block HTML / XSS tags & script probes
  if (/<\/?[a-z!][^>]*>/i.test(orig) || /javascript\s*:/i.test(orig)) return true;
  // Block obvious SQLi patterns
  if (
    /(?:['"`]\s*(?:or|and)\s+[\w'"=]+|--\s*$|;\s*(?:drop|select|delete|insert|update|alter)\b|\bunion\s+(?:all\s+)?select\b)/i.test(
      orig
    )
  ) {
    return true;
  }
  // Excessive character repetition (e.g. "aaaaaaaaa...")
  if (/(.)\1{5,}/u.test(cleaned)) return true;

  // For non-Hanzi queries, reject alphanumeric keyboard-smash & impossible gibberish
  if (!hasHanzi(cleaned)) {
    const flat = stripAccents(cleaned);
    // Mixed letters + 3+ digits inside the same token (e.g. "asdfghjkl99999qqq")
    if (/[a-z]{3,}\d{3,}|\d{3,}[a-z]{3,}/i.test(flat)) return true;
    // Mostly digits/symbols
    const letterCount = (flat.match(/[a-z]/g) || []).length;
    const digitCount = (flat.match(/\d/g) || []).length;
    if (letterCount === 0 || (digitCount >= 4 && digitCount >= letterCount)) return true;

    const tokens = flat.split(/\s+/).filter(Boolean);
    if (tokens.length === 1 && !isPlausiblePinyin(cleaned)) {
      const tok = tokens[0].replace(/[^a-z]/g, '');
      // Long unspaced Latin string that is not valid Pinyin and contains no Vietnamese spaces
      if (tok.length >= 14) return true;
      // 6+ pure consonants with zero vowels (e.g. "bcdfghjkl")
      if (tok.length >= 6 && !/[aeiouy]/.test(tok)) return true;
    }
  }
  return false;
}

function loadCoreDictOnce(): CoreHanziDictFile | null {
  if (coreDictLoaded) return coreDict;
  coreDictLoaded = true;
  try {
    if (fs.existsSync(CORE_DICT_FILE)) {
      coreDict = JSON.parse(fs.readFileSync(CORE_DICT_FILE, 'utf8')) as CoreHanziDictFile;
    }
  } catch (err) {
    console.warn('[Dictionary] Failed to load hanzi-core-dict.json:', err);
  }
  return coreDict;
}

function loadHanVietDictOnce(): HanVietDictFile | null {
  if (hanVietDictLoaded) return hanVietDict;
  hanVietDictLoaded = true;
  try {
    if (fs.existsSync(HANVIET_DICT_FILE)) {
      const gz = fs.readFileSync(HANVIET_DICT_FILE);
      hanVietDict = JSON.parse(zlib.gunzipSync(gz).toString('utf8')) as HanVietDictFile;
    }
  } catch (err) {
    console.warn('[Dictionary] Failed to load hanviet-dict.json.gz:', err);
  }
  return hanVietDict;
}

function loadDiskCacheOnce() {
  if (cacheLoaded) return;
  cacheLoaded = true;
  const filesToRead = IS_VERCEL ? [SEED_CACHE_FILE, CACHE_FILE] : [CACHE_FILE];
  for (const filePath of filesToRead) {
    try {
      if (fs.existsSync(filePath)) {
        const raw = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Record<string, AiDictionaryEnrichment>;
        if (raw && typeof raw === 'object') {
          for (const [k, v] of Object.entries(raw)) {
            if (v && v.word) aiCache.set(k, v);
          }
        }
      }
    } catch (err) {
      console.warn('[Dictionary] Failed to read disk cache:', err);
    }
  }
}

function persistDiskCache() {
  try {
    const dir = path.dirname(CACHE_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    while (aiCache.size > MAX_CACHE_ENTRIES) {
      const oldestKey = aiCache.keys().next().value;
      if (!oldestKey) break;
      aiCache.delete(oldestKey);
    }
    const obj: Record<string, AiDictionaryEnrichment> = {};
    for (const [k, v] of aiCache.entries()) {
      obj[k] = v;
    }
    fs.writeFileSync(CACHE_FILE, JSON.stringify(obj, null, 2), 'utf8');
  } catch (err) {
    console.warn('[Dictionary] Failed to persist disk cache:', err);
  }
}

function loadViZhCacheOnce() {
  if (viZhCacheLoaded) return;
  viZhCacheLoaded = true;
  const filesToRead = IS_VERCEL ? [SEED_VI_ZH_CACHE_FILE, VI_ZH_CACHE_FILE] : [VI_ZH_CACHE_FILE];
  for (const filePath of filesToRead) {
    try {
      if (fs.existsSync(filePath)) {
        const raw = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Record<string, AiViToZhResult>;
        if (raw && typeof raw === 'object') {
          for (const [k, v] of Object.entries(raw)) {
            if (v && Array.isArray(v.equivalents) && v.equivalents.length > 0) {
              viZhAiCache.set(k, v);
            }
          }
        }
      }
    } catch (err) {
      console.warn('[Dictionary] Failed to read vi-zh disk cache:', err);
    }
  }
}

function persistViZhCache() {
  try {
    const dir = path.dirname(VI_ZH_CACHE_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    while (viZhAiCache.size > MAX_CACHE_ENTRIES) {
      const oldestKey = viZhAiCache.keys().next().value;
      if (!oldestKey) break;
      viZhAiCache.delete(oldestKey);
    }
    const obj: Record<string, AiViToZhResult> = {};
    for (const [k, v] of viZhAiCache.entries()) {
      obj[k] = v;
    }
    fs.writeFileSync(VI_ZH_CACHE_FILE, JSON.stringify(obj, null, 2), 'utf8');
  } catch (err) {
    console.warn('[Dictionary] Failed to persist vi-zh disk cache:', err);
  }
}

function inferRegisterFromFlags(flags: number, defs: string[]): string {
  if (flags & 2) {
    const joined = defs.join(' ').toLowerCase();
    if (joined.includes('đài loan') || joined.includes('hồng kông')) return 'Đài Loan / Khu vực';
    if (joined.includes('tiếng lóng')) return 'Tiếng lóng';
    return 'Văn viết / Cổ';
  }
  if (flags & 1) return 'Danh từ riêng';
  return 'Phổ thông';
}

function buildBilingualOfflineSenses(entry: BilingualEntry): DictionarySenseGroup[] {
  if (!entry.defs.length) return [];
  return [
    {
      pos: entry.flags & 1 ? 'Danh từ riêng' : 'Từ vựng',
      definitions: entry.defs.slice(0, 6).map((d) => ({
        meaningVi: d.charAt(0).toUpperCase() + d.slice(1)
      }))
    }
  ];
}

async function ensureVocabIndex(): Promise<IndexedVocab[]> {
  if (vocabIndex.length > 0 && Date.now() - vocabIndexLoadedAt < INDEX_TTL_MS) {
    return vocabIndex;
  }
  const rows = await prisma.vocabulary.findMany({
    orderBy: [{ hskLevel: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      hanzi: true,
      pinyin: true,
      meaning: true,
      pos: true,
      hskLevel: true,
      topic: true,
      exampleHanzi: true,
      examplePinyin: true,
      exampleVi: true
    }
  });
  vocabIndex = rows.map((r) => ({
    ...r,
    pinyinFlat: stripAccents(r.pinyin).replace(/\s+/g, ' '),
    pinyinCompact: normalizePinyinCompact(r.pinyin),
    meaningFlat: stripAccents(r.meaning),
    glosses: splitCleanGlosses([r.meaning])
  }));
  const map = new Map<string, IndexedVocab>();
  for (const v of vocabIndex) {
    if (!map.has(v.hanzi)) map.set(v.hanzi, v);
  }
  vocabByHanzi = map;
  vocabPinyinSet = new Set(vocabIndex.map((v) => v.pinyinCompact).filter(Boolean));
  vocabIndexLoadedAt = Date.now();
  return vocabIndex;
}

async function ensureListeningCache(): Promise<CachedListeningRow[]> {
  if (listeningCache.length > 0 && Date.now() - listeningLoadedAt < INDEX_TTL_MS) {
    return listeningCache;
  }
  listeningCache = await prisma.listeningExercise.findMany({
    orderBy: { hskLevel: 'asc' },
    select: { audioText: true, pinyin: true, translation: true, hskLevel: true }
  });
  listeningLoadedAt = Date.now();
  return listeningCache;
}

async function ensureGrammarCache(): Promise<CachedGrammarRow[]> {
  if (grammarCache.length > 0 && Date.now() - grammarLoadedAt < INDEX_TTL_MS) {
    return grammarCache;
  }
  const rows = await prisma.grammarLesson.findMany({
    orderBy: [{ hskLevel: 'asc' }, { id: 'asc' }],
    select: { id: true, hskLevel: true, title: true, formula: true, summary: true, examplesJson: true }
  });
  grammarCache = rows.map((g) => ({
    ...g,
    titleLower: (g.title || '').toLowerCase(),
    formulaLower: (g.formula || '').toLowerCase()
  }));
  grammarLoadedAt = Date.now();
  return grammarCache;
}

function matchListeningFromCache(rows: CachedListeningRow[], terms: string[], take: number): CachedListeningRow[] {
  if (!terms.length || !rows.length) return [];
  const out: CachedListeningRow[] = [];
  for (const r of rows) {
    if (terms.some((t) => r.audioText.includes(t))) {
      out.push(r);
      if (out.length >= take) break;
    }
  }
  return out;
}

function matchGrammarsFromCache(rows: CachedGrammarRow[], terms: string[], take: number): CachedGrammarRow[] {
  if (!terms.length || !rows.length) return [];
  const lowerTerms = terms.map((t) => t.toLowerCase());
  const out: CachedGrammarRow[] = [];
  for (const g of rows) {
    if (lowerTerms.some((t) => g.titleLower.includes(t) || g.formulaLower.includes(t))) {
      out.push(g);
      if (out.length >= take) break;
    }
  }
  return out;
}

/**
 * Search live PostgreSQL Vocabulary rows for Vietnamese -> Chinese matches so ANY word
 * newly added or edited in Admin CMS is immediately searchable in Việt -> Trung (0 tokens!).
 */
function searchDbVocabViToZh(
  index: IndexedVocab[],
  rawQuery: string,
  limit = 8
): Array<{ vocab: IndexedVocab; score: number; matchType: 'exact' | 'phrase'; matchedVi: string }> {
  const qClean = (rawQuery || '').trim();
  if (!qClean) return [];
  const qLower = qClean.toLowerCase().replace(/\s+/g, ' ');
  const qFlat = stripAccents(qLower);
  const hasAccents = qLower !== qFlat;
  const qTokens = qFlat.split(/[^a-z0-9]+/).filter(Boolean);
  if (!qFlat) return [];

  const escapedLower = qLower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const escapedFlat = qFlat.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const boundaryLowerRe = new RegExp(`(?:^|\\s)${escapedLower}(?:$|\\s)`);
  const boundaryFlatRe = new RegExp(`(?:^|\\s)${escapedFlat}(?:$|\\s)`);

  const hits: Array<{ vocab: IndexedVocab; score: number; matchType: 'exact' | 'phrase'; matchedVi: string }> = [];
  for (const v of index) {
    let bestScore = 0;
    let bestType: 'exact' | 'phrase' = 'phrase';
    let bestDisplay = '';

    for (let gIdx = 0; gIdx < v.glosses.length; gIdx++) {
      const g = v.glosses[gIdx];
      const lenDiff = Math.max(0, g.tokens.length - qTokens.length);
      const primaryBoost = gIdx === 0 ? 8 : 0;

      if (hasAccents) {
        if (g.lower === qLower) {
          const sc = 190 + primaryBoost - Math.min(10, v.hskLevel);
          if (sc > bestScore) {
            bestScore = sc;
            bestType = 'exact';
            bestDisplay = g.display;
          }
        } else if (g.lower.startsWith(`${qLower} `) && lenDiff <= 3) {
          const sc = 115 + primaryBoost - lenDiff * 6;
          if (sc > bestScore) {
            bestScore = sc;
            bestType = 'phrase';
            bestDisplay = g.display;
          }
        } else if (boundaryLowerRe.test(g.lower) && lenDiff <= 3) {
          const sc = 102 + primaryBoost - lenDiff * 6;
          if (sc > bestScore) {
            bestScore = sc;
            bestType = 'phrase';
            bestDisplay = g.display;
          }
        }
      } else {
        if (g.flat === qFlat) {
          const sc = 180 + primaryBoost - Math.min(10, v.hskLevel);
          if (sc > bestScore) {
            bestScore = sc;
            bestType = 'exact';
            bestDisplay = g.display;
          }
        } else if (g.flat.startsWith(qFlat) && lenDiff <= 3) {
          const sc = 110 + primaryBoost - lenDiff * 6;
          if (sc > bestScore) {
            bestScore = sc;
            bestType = 'phrase';
            bestDisplay = g.display;
          }
        } else if (boundaryFlatRe.test(g.flat) && lenDiff <= 3) {
          const sc = 98 + primaryBoost - lenDiff * 6;
          if (sc > bestScore) {
            bestScore = sc;
            bestType = 'phrase';
            bestDisplay = g.display;
          }
        }
      }
    }

    if (bestScore > 0) {
      hits.push({ vocab: v, score: bestScore, matchType: bestType, matchedVi: bestDisplay });
    }
  }

  hits.sort((a, b) => b.score - a.score || a.vocab.hskLevel - b.vocab.hskLevel || a.vocab.hanzi.length - b.vocab.hanzi.length);
  return hits.slice(0, limit);
}

function toSuggestItem(v: IndexedVocab): DictionarySuggestItem {
  return {
    id: v.id,
    hanzi: v.hanzi,
    pinyin: v.pinyin,
    meaning: v.meaning,
    pos: v.pos,
    hskLevel: v.hskLevel,
    topic: v.topic
  };
}

function safePinyin(hanzi: string): string {
  try {
    return toPinyin(hanzi, { toneType: 'symbol', type: 'string' }).trim();
  } catch {
    return '';
  }
}

function sanitizeTraditionalVariant(trad: string | undefined, simp: string): string {
  if (!trad) return simp;
  // Never allow slash-separated variants like "很高興見到妳/你" or feminine-only Taiwan "妳" for standard "你"
  let cleaned = trad.trim();
  if (cleaned.includes('/')) {
    cleaned = cleaned.replace(/妳\/你|你\/妳/g, '你').split('/')[0].trim();
  }
  if (simp.includes('你') && !simp.includes('妳')) {
    cleaned = cleaned.replace(/妳/g, '你');
  }
  return cleaned || simp;
}

function resolveOfflineTraditional(
  word: string,
  core: CoreHanziDictFile | null,
  biHit?: BilingualEntry | null
): string {
  if (!word) return word;
  if (word === '你') return '你';
  if (biHit?.traditional && !biHit.traditional.includes('/')) {
    return sanitizeTraditionalVariant(biHit.traditional, word);
  }
  if (core?.phraseTrad[word]) {
    return sanitizeTraditionalVariant(core.phraseTrad[word], word);
  }
  const hvDict = loadHanVietDictOnce();
  const converted = [...word]
    .map((ch) => {
      if (ch === '你') return '你';
      return core?.chars[ch]?.t || hvDict?.s2t[ch] || ch;
    })
    .join('');
  return sanitizeTraditionalVariant(converted, word);
}

function resolveOfflineHanVietDetailed(
  word: string,
  core: CoreHanziDictFile | null
): { text: string; complete: boolean } {
  if (!word) return { text: '', complete: false };
  const hanziOnly = word.match(/[\u4e00-\u9fff]/g) || [];
  if (!hanziOnly.length) return { text: '', complete: false };
  const hvDict = loadHanVietDictOnce();
  const parts = hanziOnly
    .map((ch) => hvDict?.hv[ch] || core?.chars[ch]?.hv || EXTRA_HAN_VIET[ch] || '')
    .filter(Boolean);
  return {
    text: parts.join(' '),
    complete: parts.length === hanziOnly.length
  };
}

function resolveOfflineHanViet(word: string, core: CoreHanziDictFile | null): string {
  return resolveOfflineHanVietDetailed(word, core).text;
}

// Guard against LLM fabricating pure-Vietnamese translations inside the Hán-Việt field (e.g. "RẤT" instead of "NGẬN")
const NON_HAN_VIET_PROSE_RE = /\b(RẤT|KHÔNG|CỦA|ĐƯỢC|NHỮNG|NHƯNG|CŨNG|VẬY|RỒI|LẮM|QUÁ)\b|[/()]/;

function chooseReliableHanViet(
  word: string,
  aiHanViet: string | undefined,
  core: CoreHanziDictFile | null
): string {
  const det = resolveOfflineHanVietDetailed(word, core);
  // Deterministic dictionary (13,546 chars, 100% HSK 1-9) ALWAYS takes priority when complete!
  if (det.complete && det.text) return det.text;
  const aiClean = (aiHanViet || '').trim().toUpperCase();
  if (aiClean && !NON_HAN_VIET_PROSE_RE.test(aiClean)) {
    const hanziCount = (word.match(/[\u4e00-\u9fff]/g) || []).length;
    const aiSyllables = aiClean.split(/\s+/).filter(Boolean).length;
    if (aiSyllables === hanziCount) return aiClean;
  }
  return det.text || (aiClean && !NON_HAN_VIET_PROSE_RE.test(aiClean) ? aiClean : '');
}

function buildOfflineSenses(v: IndexedVocab): DictionarySenseGroup[] {
  const rawMeaning = (v.meaning || '').trim();
  if (!rawMeaning) return [];
  const parts = rawMeaning
    .split(/\s*;\s*/)
    .map((p) => p.trim())
    .filter(Boolean);

  return [
    {
      pos: v.pos || 'Từ vựng',
      definitions: parts.map((m, idx) => ({
        meaningVi: m.charAt(0).toUpperCase() + m.slice(1),
        exampleHanzi: idx === 0 && v.exampleHanzi ? v.exampleHanzi : undefined,
        examplePinyin: idx === 0 && v.examplePinyin ? v.examplePinyin : undefined,
        exampleVi: idx === 0 && v.exampleVi ? v.exampleVi : undefined
      }))
    }
  ];
}

function scoreVocabMatch(v: IndexedVocab, rawQ: string, flatQ: string, compactQ: string, qIsHanzi: boolean): number {
  if (qIsHanzi) {
    if (v.hanzi === rawQ) return 100;
    if (v.hanzi.startsWith(rawQ)) return 86 - Math.min(10, v.hanzi.length);
    if (v.hanzi.includes(rawQ)) return 68 - Math.min(10, v.hanzi.length);
    return 0;
  }

  let best = 0;
  if (compactQ && v.pinyinCompact === compactQ) best = Math.max(best, 94);
  else if (flatQ && v.pinyinFlat === flatQ) best = Math.max(best, 92);
  else if (compactQ.length >= 2 && v.pinyinCompact.startsWith(compactQ)) best = Math.max(best, 78);
  else if (compactQ.length >= 3 && v.pinyinCompact.includes(compactQ)) best = Math.max(best, 52);

  if (flatQ) {
    const meaningParts = v.meaningFlat.split(/[,;/()]+/).map((s) => s.trim()).filter(Boolean);
    if (meaningParts.includes(flatQ)) best = Math.max(best, 90);
    else if (meaningParts.some((p) => p.startsWith(flatQ))) best = Math.max(best, 74);
    else if (v.meaningFlat.includes(flatQ)) best = Math.max(best, 58);
  }

  return best;
}

function buildCharacterBreakdowns(
  word: string,
  aiChars: DictionaryCharacterBreakdown[],
  idxMap: Map<string, IndexedVocab>,
  core: CoreHanziDictFile | null
): DictionaryCharacterBreakdown[] {
  const uniq = extractUniqueHanzi(word).slice(0, 6);
  const byChar = new Map(aiChars.map((c) => [c.char, c]));
  return uniq.map((ch) => {
    const ai = byChar.get(ch);
    const offline = core?.chars[ch];
    const dbChar = idxMap.get(ch);

    const detHv = resolveOfflineHanViet(ch, core);
    return {
      char: ch,
      traditional: resolveOfflineTraditional(ch, core),
      pinyin: ai?.pinyin || offline?.p || dbChar?.pinyin || safePinyin(ch),
      hanViet: (detHv || ai?.hanViet || '').toUpperCase(),
      radical: offline?.r || ai?.radical || '',
      radicalMeaning: offline?.rm || ai?.radicalMeaning || '',
      structure: offline?.st || ai?.structure || '',
      components: ai?.components?.length ? ai.components : offline?.cp || [],
      meaningVi: ai?.meaningVi || offline?.mv || dbChar?.meaning || '',
      mnemonic: ai?.mnemonic || offline?.mn || '',
      strokeHint: offline?.sh
    };
  });
}

export const dictionaryService = {
  async suggestWithMeta(
    rawQuery: string,
    limit = 10,
    dir: DictDirectionParam = 'auto'
  ): Promise<{ suggestions: DictionarySuggestItem[]; detectedDirection: DictDirection }> {
    const q = sanitizeDictionaryQuery(rawQuery);
    if (!q || isJunkOrInvalidLookupQuery(rawQuery, q)) {
      return { suggestions: [], detectedDirection: dir === 'vi-zh' ? 'vi-zh' : 'zh-vi' };
    }
    const index = await ensureVocabIndex();
    const detectedDirection = bilingualDict.detectDirection(q, dir, vocabPinyinSet);
    const maxItems = Math.min(20, Math.max(1, limit));
    const byHanzi = vocabByHanzi;

    if (detectedDirection === 'vi-zh') {
      const dbViHits = searchDbVocabViToZh(index, q, maxItems);
      const viHits = bilingualDict.suggestViToZh(q, maxItems);
      const out: DictionarySuggestItem[] = [];
      const seenHanzi = new Set<string>();

      const pushViCandidate = (c: (typeof viHits)[number], idx: number) => {
        if (out.length >= maxItems || seenHanzi.has(c.entry.hanzi)) return;
        seenHanzi.add(c.entry.hanzi);
        const db = byHanzi.get(c.entry.hanzi);
        out.push({
          id: db?.id ?? -(idx + 1),
          hanzi: c.entry.hanzi,
          pinyin: db?.pinyin || c.entry.pinyin,
          meaning: db?.meaning || c.entry.meaningText,
          pos: db?.pos || (c.entry.flags & 1 ? 'Danh từ riêng' : 'Từ vựng'),
          hskLevel: db?.hskLevel ?? c.entry.hskLevel,
          topic: db?.topic || (c.entry.hskLevel > 0 ? `HSK 3.0 · Cấp ${c.entry.hskLevel}` : 'Từ điển Việt–Trung'),
          matchedVi: c.matchedVi,
          nuanceVi: c.nuanceVi,
          source: c.matchType === 'curated' ? 'curated' : db ? 'hsk' : 'dict',
          direction: 'vi-zh'
        });
      };

      // Tier 1: Curated high-precision Vietnamese headwords ALWAYS rank first (e.g. ăn cơm -> 吃饭, học sinh -> 学生, xin lỗi -> 对不起)
      for (let idx = 0; idx < viHits.length; idx++) {
        if (viHits[idx].matchType === 'curated') pushViCandidate(viHits[idx], idx);
      }

      // Tier 2: Live PostgreSQL exact matches (ensures Admin-added/edited vocab surfaces immediately!)
      for (const h of dbViHits) {
        if (out.length >= maxItems) break;
        if (h.matchType !== 'exact' && viHits.length > 0) continue;
        if (seenHanzi.has(h.vocab.hanzi)) continue;
        seenHanzi.add(h.vocab.hanzi);
        out.push({
          id: h.vocab.id,
          hanzi: h.vocab.hanzi,
          pinyin: h.vocab.pinyin,
          meaning: h.vocab.meaning,
          pos: h.vocab.pos,
          hskLevel: h.vocab.hskLevel,
          topic: h.vocab.topic,
          matchedVi: h.matchedVi,
          source: 'hsk',
          direction: 'vi-zh'
        });
      }

      // Tier 3: Remaining bilingual dictionary matches
      for (let idx = 0; idx < viHits.length; idx++) {
        if (viHits[idx].matchType !== 'curated') pushViCandidate(viHits[idx], idx);
      }

      // Tier 4: Remaining live DB phrase matches
      for (const h of dbViHits) {
        if (out.length >= maxItems) break;
        if (seenHanzi.has(h.vocab.hanzi)) continue;
        seenHanzi.add(h.vocab.hanzi);
        out.push({
          id: h.vocab.id,
          hanzi: h.vocab.hanzi,
          pinyin: h.vocab.pinyin,
          meaning: h.vocab.meaning,
          pos: h.vocab.pos,
          hskLevel: h.vocab.hskLevel,
          topic: h.vocab.topic,
          matchedVi: h.matchedVi,
          source: 'hsk',
          direction: 'vi-zh'
        });
      }

      return { suggestions: out, detectedDirection: 'vi-zh' };
    }

    // zh-vi mode: normalize Traditional -> Simplified seamlessly, combine HSK 3.0 DB index + 94k bilingual dictionary
    const qIsHanzi = hasHanzi(q);
    const searchQ = qIsHanzi ? bilingualDict.normalizeTraditionalToSimplified(q) : q;
    const flatQ = stripAccents(searchQ);
    const compactQ = normalizePinyinCompact(searchQ);

    const scored: Array<{ item: IndexedVocab; score: number }> = [];
    for (const v of index) {
      const s = scoreVocabMatch(v, searchQ, flatQ, compactQ, qIsHanzi);
      if (s > 0) scored.push({ item: v, score: s });
    }

    scored.sort(
      (a, b) =>
        b.score - a.score ||
        a.item.hskLevel - b.item.hskLevel ||
        a.item.hanzi.length - b.item.hanzi.length
    );

    const out: DictionarySuggestItem[] = [];
    const seen = new Set<string>();
    for (const x of scored) {
      if (seen.has(x.item.hanzi)) continue;
      seen.add(x.item.hanzi);
      out.push({
        ...toSuggestItem(x.item),
        source: 'hsk' as const,
        direction: 'zh-vi' as const
      });
      if (out.length >= maxItems) break;
    }

    if (out.length < maxItems) {
      const extra = bilingualDict.searchHanziOrPinyin(searchQ, maxItems + 4);
      let negId = -1;
      for (const e of extra) {
        if (seen.has(e.hanzi)) continue;
        seen.add(e.hanzi);
        out.push({
          id: negId--,
          hanzi: e.hanzi,
          pinyin: e.pinyin,
          meaning: e.meaningText,
          pos: e.flags & 1 ? 'Danh từ riêng' : 'Từ vựng',
          hskLevel: e.hskLevel,
          topic: e.hskLevel > 0 ? `HSK 3.0 · Cấp ${e.hskLevel}` : 'Từ điển mở rộng',
          source: 'dict',
          direction: 'zh-vi'
        });
        if (out.length >= maxItems) break;
      }
    }

    return { suggestions: out, detectedDirection: 'zh-vi' };
  },

  async suggest(rawQuery: string, limit = 10, dir: DictDirectionParam = 'auto'): Promise<DictionarySuggestItem[]> {
    const res = await this.suggestWithMeta(rawQuery, limit, dir);
    return res.suggestions;
  },

  async lookupBidirectional(
    userId: string | null,
    rawQuery: string,
    opts?: { ai?: boolean; dir?: DictDirectionParam }
  ): Promise<BidirectionalLookupResponse> {
    const rawTrimmed = (rawQuery || '').trim();
    if (!rawTrimmed) {
      throw Object.assign(new Error('Vui lòng nhập từ cần tra cứu.'), { status: 400 });
    }
    const q = sanitizeDictionaryQuery(rawTrimmed).slice(0, 80);

    // Block junk / XSS / SQLi / punctuation-only / gibberish BEFORE hitting DB or live AI (0 tokens, <5ms!)
    if (!q || isJunkOrInvalidLookupQuery(rawTrimmed, q)) {
      const stats = bilingualDict.getStats();
      const safePreview = rawTrimmed.slice(0, 48);
      return {
        direction: 'vi-zh',
        canSwitchDirection: false,
        entry: null,
        viZh: {
          query: safePreview,
          queryType: 'word',
          summaryVi: 'Từ khóa không hợp lệ hoặc không phải từ tiếng Việt/tiếng Trung. Vui lòng nhập từ vựng, Pinyin hoặc chữ Hán cần tra.',
          usageNote: '',
          equivalents: [],
          relatedPhrases: [],
          examples: [],
          source: 'offline',
          fromCache: true,
          isAiEnriched: false,
          canEnrichAi: false,
          offlineDictSize: stats.bilingualEntriesCount
        }
      };
    }

    await ensureVocabIndex();
    const direction = bilingualDict.detectDirection(q, opts?.dir || 'auto', vocabPinyinSet);
    // User can toggle direction manually whenever query isn't pure Chinese characters
    const canSwitchDirection = !hasHanzi(q);

    if (direction === 'vi-zh') {
      const viZh = await this.lookupViToZh(userId, q, { ai: opts?.ai });
      return { direction: 'vi-zh', canSwitchDirection, entry: null, viZh };
    }
    const entry = await this.lookup(userId, q, { ai: opts?.ai });
    return { direction: 'zh-vi', canSwitchDirection, entry, viZh: null };
  },

  async lookupViToZh(
    userId: string | null,
    rawQuery: string,
    opts?: { ai?: boolean }
  ): Promise<ViToZhLookupResponse> {
    loadViZhCacheOnce();
    const core = loadCoreDictOnce();

    const q = (rawQuery || '').trim().slice(0, 80);
    if (!q) {
      throw Object.assign(new Error('Vui lòng nhập từ tiếng Việt cần tra cứu.'), { status: 400 });
    }

    telemetry.totalLookups += 1;
    telemetry.viZhLookups += 1;

    const index = await ensureVocabIndex();
    const byHanzi = vocabByHanzi;

    const qLower = q.toLowerCase().replace(/\s+/g, ' ');
    const qFlat = stripAccents(qLower);
    const hasAccents = qLower !== qFlat;
    const wordCount = qFlat.split(/\s+/).filter(Boolean).length;
    const cacheKey = hasAccents ? `ex:${qLower}` : `fl:${qFlat}`;
    const forceAi = Boolean(opts?.ai);

    // 1. Run instant 0-token local search over live PostgreSQL Vocabulary + 94,386 bilingual entries + 374 curated VN->ZH entries
    const dbViHits = searchDbVocabViToZh(index, q, 8);
    const hasDbExactHit = dbViHits.some((h) => h.matchType === 'exact');
    const localSearch = bilingualDict.searchViToZh(q, 10);
    const stats = bilingualDict.getStats();

    // 2. Check permanent Viet->Zh AI cache
    let cachedAi = viZhAiCache.get(cacheKey) || null;
    if (!cachedAi && !hasAccents) {
      cachedAi = viZhAiCache.get(`ex:${qLower}`) || null;
    }

    let source: ViToZhLookupResponse['source'] = 'offline';
    let fromCache = false;
    let aiResult: AiViToZhResult | null = null;

    // Decision gate ("nạp dữ liệu vào đó trước, nếu khó quá mới gọi LLM"):
    // Strong local match = live DB exact hit, curated hit, exact gloss hit, or high-confidence short phrase hit
    const hasStrongLocalMatch =
      hasDbExactHit ||
      (localSearch.candidates.length > 0 &&
        (localSearch.hasCuratedHit ||
          localSearch.hasExactGlossHit ||
          (wordCount <= 3 &&
            localSearch.topScore >= 102 &&
            localSearch.candidates[0]?.matchType === 'phrase')));

    if (cachedAi && !forceAi) {
      aiResult = cachedAi;
      source = 'ai-cached';
      fromCache = true;
      telemetry.cacheHits += 1;
      telemetry.zeroTokenLookups += 1;
      telemetry.viZhZeroTokenLookups += 1;
    } else if (hasStrongLocalMatch && !forceAi) {
      // ZERO-TOKEN OFFLINE PATH (<5ms!)
      source = 'offline';
      fromCache = true;
      telemetry.zeroTokenLookups += 1;
      telemetry.viZhZeroTokenLookups += 1;
    } else {
      // Truly hard/idiomatic/sentence Vietnamese query OR user clicked "Phân tích sâu bằng AI"
      telemetry.aiLookups += 1;
      telemetry.viZhAiLookups += 1;
      const hints = localSearch.candidates.slice(0, 4).map((c) => ({
        hanzi: c.entry.hanzi,
        pinyin: c.entry.pinyin,
        meaning: c.entry.meaningText
      }));
      const liveAi = await lookupViToZhWithAi({ query: q, localHints: hints });
      if (liveAi) {
        aiResult = liveAi;
        source = 'ai-live';
        fromCache = false;
        viZhAiCache.set(cacheKey, liveAi);
        if (hasAccents) {
          // Also cache flat key if not already present so unaccented repeats hit cache
          if (!viZhAiCache.has(`fl:${qFlat}`)) {
            viZhAiCache.set(`fl:${qFlat}`, liveAi);
          }
        }
        persistViZhCache();
      } else {
        // Graceful fallback to best local matches if LLM unavailable
        source = 'offline';
        fromCache = true;
      }
    }

    // Build unified equivalent list (AI results first when present, merged with verified local HSK/bilingual metadata)
    const rawEquivalents: ViToZhEquivalentItem[] = [];
    const seenHanzi = new Set<string>();

    if (aiResult) {
      for (const eq of aiResult.equivalents) {
        if (!eq.hanzi) continue;
        // Guarantee 100% Simplified Chinese consistency even if LLM emits any Traditional character
        const simpHanzi = hasHanzi(eq.hanzi)
          ? bilingualDict.normalizeTraditionalToSimplified(eq.hanzi)
          : eq.hanzi;
        if (seenHanzi.has(simpHanzi)) continue;
        seenHanzi.add(simpHanzi);
        const db = byHanzi.get(simpHanzi);
        const bi = bilingualDict.getByHanzi(simpHanzi);
        const deterministicTrad = resolveOfflineTraditional(simpHanzi, core, bi);
        const reliableHanViet = chooseReliableHanViet(simpHanzi, eq.hanViet, core);
        rawEquivalents.push({
          hanzi: simpHanzi,
          traditional: deterministicTrad || sanitizeTraditionalVariant(eq.traditional, simpHanzi),
          pinyin: eq.pinyin || db?.pinyin || bi?.pinyin || safePinyin(simpHanzi),
          hanViet: reliableHanViet,
          pos: eq.pos || db?.pos || 'Từ vựng',
          hskLevel: db?.hskLevel ?? (bi?.hskLevel || null),
          vocabId: db?.id ?? null,
          userVocabStatus: db ? 'new' : null,
          register: eq.register || 'Phổ thông',
          meaningVi: db?.meaning || bi?.meaningText || eq.nuanceVi,
          nuanceVi: eq.nuanceVi || db?.meaning || bi?.meaningText || '',
          matchType: 'ai',
          example:
            eq.exampleHanzi && eq.exampleVi
              ? {
                  hanzi: eq.exampleHanzi,
                  pinyin: eq.examplePinyin || safePinyin(eq.exampleHanzi),
                  vi: eq.exampleVi,
                  source: 'Ví dụ ngữ cảnh'
                }
              : db?.exampleHanzi && db?.exampleVi
              ? {
                  hanzi: db.exampleHanzi,
                  pinyin: db.examplePinyin || safePinyin(db.exampleHanzi),
                  vi: db.exampleVi,
                  source: `HSK ${db.hskLevel}`
                }
              : undefined
        });
      }
    }

    const pushLocalCand = (cand: (typeof localSearch.candidates)[number]) => {
      if (seenHanzi.has(cand.entry.hanzi)) return false;
      seenHanzi.add(cand.entry.hanzi);
      const db = byHanzi.get(cand.entry.hanzi);
      const bi = cand.entry;
      const cleanMeaning = db?.meaning || bi.meaningText;
      rawEquivalents.push({
        hanzi: bi.hanzi,
        traditional: bi.traditional || resolveOfflineTraditional(bi.hanzi, core) || bi.hanzi,
        pinyin: db?.pinyin || bi.pinyin || safePinyin(bi.hanzi),
        hanViet: resolveOfflineHanViet(bi.hanzi, core),
        pos: db?.pos || (bi.flags & 1 ? 'Danh từ riêng' : 'Từ vựng'),
        hskLevel: db?.hskLevel ?? (bi.hskLevel > 0 ? bi.hskLevel : null),
        vocabId: db?.id ?? null,
        userVocabStatus: db ? 'new' : null,
        register: inferRegisterFromFlags(bi.flags, bi.defs),
        meaningVi: cleanMeaning,
        nuanceVi: cand.nuanceVi || cleanMeaning,
        matchType:
          cand.matchType === 'curated'
            ? 'curated'
            : cand.matchType === 'exact-accented' || cand.matchType === 'exact-flat'
            ? 'exact'
            : 'phrase',
        example:
          db?.exampleHanzi && db?.exampleVi
            ? {
                hanzi: db.exampleHanzi,
                pinyin: db.examplePinyin || safePinyin(db.exampleHanzi),
                vi: db.exampleVi,
                source: `HSK ${db.hskLevel}`
              }
            : undefined
      });
      return true;
    };

    const maxLocal = aiResult ? 4 : 8;
    let addedLocal = 0;

    // Tier 1 (offline): Curated high-precision Vietnamese headwords ALWAYS appear at the very top!
    if (!aiResult) {
      for (const cand of localSearch.candidates) {
        if (addedLocal >= maxLocal) break;
        if (cand.matchType !== 'curated') continue;
        if (pushLocalCand(cand)) addedLocal += 1;
      }
    }

    // Tier 2 (offline): Live PostgreSQL Vocabulary exact hits (Admin-added/edited words surface right after curated!)
    if (!aiResult && dbViHits.length > 0) {
      for (const hit of dbViHits) {
        if (hit.matchType !== 'exact') continue;
        const v = hit.vocab;
        if (seenHanzi.has(v.hanzi)) continue;
        seenHanzi.add(v.hanzi);
        const bi = bilingualDict.getByHanzi(v.hanzi);
        rawEquivalents.push({
          hanzi: v.hanzi,
          traditional: bi?.traditional || resolveOfflineTraditional(v.hanzi, core) || v.hanzi,
          pinyin: v.pinyin || safePinyin(v.hanzi),
          hanViet: resolveOfflineHanViet(v.hanzi, core),
          pos: v.pos || 'Từ vựng',
          hskLevel: v.hskLevel,
          vocabId: v.id,
          userVocabStatus: 'new',
          register: 'HSK 3.0 · Kho từ vựng',
          meaningVi: v.meaning,
          nuanceVi: v.meaning,
          matchType: 'exact',
          example:
            v.exampleHanzi && v.exampleVi
              ? {
                  hanzi: v.exampleHanzi,
                  pinyin: v.examplePinyin || safePinyin(v.exampleHanzi),
                  vi: v.exampleVi,
                  source: `HSK ${v.hskLevel}`
                }
              : undefined
        });
      }
    }

    // Tier 3: Remaining local offline equivalents
    for (const cand of localSearch.candidates) {
      if (addedLocal >= maxLocal) break;
      if (seenHanzi.has(cand.entry.hanzi)) continue;
      if (aiResult && cand.score < 95) continue;
      if (pushLocalCand(cand)) addedLocal += 1;
    }

    // Hydrate user's SRS vocab status & real listening examples in parallel
    const vocabIds = rawEquivalents.map((e) => e.vocabId).filter((id): id is number => typeof id === 'number');
    const topHanziTerms = rawEquivalents
      .slice(0, 3)
      .map((e) => e.hanzi)
      .filter((h) => hasHanzi(h) && h.length <= 6);

    const [progressRows, allListeningRows] = await Promise.all([
      userId && vocabIds.length > 0
        ? prisma.userVocabProgress.findMany({
            where: { userId, vocabId: { in: vocabIds } },
            select: { vocabId: true, status: true }
          })
        : Promise.resolve([]),
      topHanziTerms.length > 0 ? ensureListeningCache() : Promise.resolve([])
    ]);
    const listeningRows = matchListeningFromCache(allListeningRows, topHanziTerms, 5);

    const statusByVocabId = new Map(progressRows.map((p) => [p.vocabId, p.status]));
    for (const eq of rawEquivalents) {
      if (eq.vocabId && statusByVocabId.has(eq.vocabId)) {
        eq.userVocabStatus = statusByVocabId.get(eq.vocabId) as 'new' | 'learning' | 'mastered';
      }
    }

    // Aggregate deduplicated bilingual example sentences
    const combinedExamples: Array<{ hanzi: string; pinyin: string; vi: string; source?: string }> = [];
    const seenEx = new Set<string>();
    const pushEx = (ex: { hanzi?: string; pinyin?: string; vi?: string; source?: string }) => {
      const h = (ex.hanzi || '').trim();
      const v = (ex.vi || '').trim();
      if (!h || !v || h.length > 140) return;
      const key = h.replace(/[\s，。？！.,?!]/g, '');
      if (seenEx.has(key)) return;
      seenEx.add(key);
      combinedExamples.push({
        hanzi: h,
        pinyin: (ex.pinyin || '').trim() || safePinyin(h),
        vi: v,
        source: ex.source
      });
    };

    for (const eq of rawEquivalents) {
      if (eq.example) pushEx(eq.example);
    }
    for (const lr of listeningRows) {
      if (combinedExamples.length >= 6) break;
      const firstLineH = lr.audioText.split(/\r?\n/)[0]?.replace(/^(男|女|A|B)\s*[:：]\s*/, '').trim();
      const firstLineP = lr.pinyin.split(/\r?\n/)[0]?.trim();
      const firstLineV = lr.translation.split(/\r?\n/)[0]?.trim();
      if (firstLineH && firstLineV && firstLineH.length <= 75) {
        pushEx({
          hanzi: firstLineH,
          pinyin: firstLineP,
          vi: firstLineV,
          source: `Bài nghe HSK ${lr.hskLevel}`
        });
      }
    }

    const relatedPhrases = localSearch.relatedPhrases.map((r) => ({
      vi: r.matchedVi,
      hanzi: r.entry.hanzi,
      pinyin: r.entry.pinyin,
      meaning: r.entry.meaningText,
      hskLevel: r.entry.hskLevel > 0 ? r.entry.hskLevel : null
    }));

    const inferredQueryType: ViToZhLookupResponse['queryType'] =
      aiResult?.queryType || (wordCount >= 5 ? 'sentence' : wordCount >= 3 ? 'phrase' : 'word');

    const defaultSummary =
      rawEquivalents.length > 0
        ? `Tìm thấy ${rawEquivalents.length} cách diễn đạt tiếng Trung tương ứng cho "${q}", xếp theo độ phổ biến HSK 3.0 & tần suất thực tế.`
        : `Chưa tìm thấy mục từ khớp trực tiếp cho "${q}" trong kho offline.`;

    return {
      query: q,
      queryType: inferredQueryType,
      summaryVi: aiResult?.summaryVi || defaultSummary,
      usageNote: aiResult?.usageNote || '',
      equivalents: rawEquivalents,
      relatedPhrases,
      examples: combinedExamples.slice(0, 6),
      source,
      fromCache,
      isAiEnriched: Boolean(aiResult),
      canEnrichAi: !aiResult,
      offlineDictSize: stats.bilingualEntriesCount
    };
  },

  async lookup(
    userId: string | null,
    rawQuery: string,
    opts?: { ai?: boolean }
  ): Promise<DictionaryLookupResponse> {
    loadDiskCacheOnce();
    const core = loadCoreDictOnce();

    const q = sanitizeDictionaryQuery(rawQuery).slice(0, 48);
    if (!q) {
      throw Object.assign(new Error('Vui lòng nhập từ cần tra cứu.'), { status: 400 });
    }

    telemetry.totalLookups += 1;
    const index = await ensureVocabIndex();
    const byHanzi = vocabByHanzi;

    const qIsHanzi = hasHanzi(q);
    // Seamlessly normalize Traditional Chinese queries (e.g. 學習 -> 学习, 電腦 -> 电脑) to Simplified for 0-token offline lookup!
    const simpQ = qIsHanzi ? bilingualDict.normalizeTraditionalToSimplified(q) : q;
    const isTraditionalQuery = qIsHanzi && simpQ !== q;
    const suggestions = await this.suggest(simpQ, 8, 'zh-vi');
    let exactVocab: IndexedVocab | undefined;
    if (qIsHanzi) {
      exactVocab = byHanzi.get(q) || byHanzi.get(simpQ);
    } else if (suggestions.length > 0) {
      exactVocab = byHanzi.get(suggestions[0].hanzi);
    }

    const initialTargetHanzi = qIsHanzi ? exactVocab?.hanzi || simpQ : exactVocab?.hanzi || suggestions[0]?.hanzi || '';
    const bilingualHit = initialTargetHanzi
      ? bilingualDict.getByHanzi(initialTargetHanzi) || (isTraditionalQuery ? bilingualDict.getByHanzi(q) : null)
      : null;
    const cacheKey = initialTargetHanzi || `vi:${stripAccents(q)}`;

    let enriched = aiCache.get(cacheKey) || null;
    let fromCache = false;
    const forceAi = Boolean(opts?.ai);

    if (enriched && !forceAi) {
      fromCache = true;
      telemetry.cacheHits += 1;
      telemetry.zeroTokenLookups += 1;
    } else if (exactVocab && !forceAi) {
      // ZERO-TOKEN OFFLINE HSK 1-5 PATH: 100% instant (<10ms) with verified Hán-Việt, Traditional, Radicals, Structure & Mnemonics!
      fromCache = true;
      telemetry.zeroTokenLookups += 1;
    } else if (bilingualHit && !forceAi) {
      // ZERO-TOKEN OFFLINE 94,386-WORD CVDICT/HSK 1-9 PATH!
      fromCache = true;
      telemetry.zeroTokenLookups += 1;
    } else if (!exactVocab && !forceAi && qIsHanzi && q.length === 1 && core?.chars[q]?.mv) {
      // Single non-HSK Hanzi that already exists with full Vietnamese meaning & breakdown in our 3,800-char core dict!
      fromCache = true;
      telemetry.zeroTokenLookups += 1;
    } else {
      // On-demand AI Deep Analysis OR brand-new word outside offline 94k DB (cached permanently after 1st lookup!)
      telemetry.aiLookups += 1;
      const aiRes = await lookupDictionaryWithAi({
        query: q,
        targetHanzi: initialTargetHanzi || undefined,
        knownPinyin:
          exactVocab?.pinyin || bilingualHit?.pinyin || (initialTargetHanzi ? safePinyin(initialTargetHanzi) : undefined),
        knownMeaning: exactVocab?.meaning || bilingualHit?.meaningText,
        knownPos: exactVocab?.pos,
        knownHskLevel: exactVocab?.hskLevel || (bilingualHit?.hskLevel || undefined)
      });
      if (aiRes) {
        enriched = aiRes;
        aiCache.set(cacheKey, aiRes);
        if (aiRes.word && aiRes.word !== cacheKey) {
          aiCache.set(aiRes.word, aiRes);
        }
        persistDiskCache();
      }
    }

    const finalWord = enriched?.word || initialTargetHanzi || q;
    const matchedVocab = exactVocab || byHanzi.get(finalWord);
    const matchedBi = bilingualHit || (hasHanzi(finalWord) ? bilingualDict.getByHanzi(finalWord) : null);
    const offlineSingle = finalWord.length === 1 ? core?.chars[finalWord] : undefined;

    const finalPinyin =
      enriched?.pinyin ||
      matchedVocab?.pinyin ||
      matchedBi?.pinyin ||
      offlineSingle?.p ||
      (hasHanzi(finalWord) ? safePinyin(finalWord) : '');
    const finalTraditional =
      (finalWord === '你' ? '你' : '') ||
      (isTraditionalQuery ? q : '') ||
      (hasHanzi(finalWord) ? resolveOfflineTraditional(finalWord, core, matchedBi) : '') ||
      sanitizeTraditionalVariant(enriched?.traditional, finalWord) ||
      finalWord;
    const finalHanViet = hasHanzi(finalWord)
      ? chooseReliableHanViet(finalWord, enriched?.hanViet, core)
      : enriched?.hanViet || '';

    // Fetch user's SRS vocab status, matching Grammar lessons, and real DB examples in parallel
    const hanziChars = extractUniqueHanzi(finalWord);
    const grammarTerms = Array.from(new Set([finalWord, ...hanziChars.slice(0, 2)])).filter(Boolean);

    const [userProgress, allGrammarRows, allListeningRows] = await Promise.all([
      userId && matchedVocab
        ? prisma.userVocabProgress.findUnique({
            where: { userId_vocabId: { userId, vocabId: matchedVocab.id } },
            select: { status: true }
          })
        : Promise.resolve(null),
      grammarTerms.length > 0 ? ensureGrammarCache() : Promise.resolve([]),
      hasHanzi(finalWord) ? ensureListeningCache() : Promise.resolve([])
    ]);
    const grammarRows = matchGrammarsFromCache(allGrammarRows, grammarTerms, 6);
    const listeningRows = hasHanzi(finalWord) ? matchListeningFromCache(allListeningRows, [finalWord], 4) : [];

    // Compound words from 3,654 HSK 3.0 DB containing the word (or its key characters)
    const compoundCandidates: IndexedVocab[] = [];
    if (hasHanzi(finalWord)) {
      const charSet = hanziChars.slice(0, 2);
      for (const v of index) {
        if (v.hanzi === finalWord) continue;
        if (v.hanzi.includes(finalWord) || charSet.some((ch) => v.hanzi.includes(ch))) {
          compoundCandidates.push(v);
        }
      }
      compoundCandidates.sort((a, b) => {
        const aExact = a.hanzi.includes(finalWord) ? 1 : 0;
        const bExact = b.hanzi.includes(finalWord) ? 1 : 0;
        if (aExact !== bExact) return bExact - aExact;
        const aStart = a.hanzi.startsWith(finalWord) ? 1 : 0;
        const bStart = b.hanzi.startsWith(finalWord) ? 1 : 0;
        if (aStart !== bStart) return bStart - aStart;
        return a.hskLevel - b.hskLevel || a.hanzi.length - b.hanzi.length;
      });
    }
    const compounds = compoundCandidates.slice(0, 14).map(toSuggestItem);

    // Combine real DB examples + AI examples, deduplicated
    const combinedExamples: Array<{ hanzi: string; pinyin: string; vi: string; source?: string }> = [];
    const seenEx = new Set<string>();
    const pushEx = (ex: { hanzi?: string; pinyin?: string; vi?: string; source?: string }) => {
      const h = (ex.hanzi || '').trim();
      const v = (ex.vi || '').trim();
      if (!h || !v || h.length > 140) return;
      const key = h.replace(/[\s，。？！.,?!]/g, '');
      if (seenEx.has(key)) return;
      seenEx.add(key);
      combinedExamples.push({
        hanzi: h,
        pinyin: (ex.pinyin || '').trim() || safePinyin(h),
        vi: v,
        source: ex.source
      });
    };

    if (matchedVocab?.exampleHanzi && matchedVocab?.exampleVi) {
      pushEx({
        hanzi: matchedVocab.exampleHanzi,
        pinyin: matchedVocab.examplePinyin,
        vi: matchedVocab.exampleVi,
        source: `HSK ${matchedVocab.hskLevel}`
      });
    }

    for (const ex of enriched?.examples || []) {
      pushEx({ ...ex, source: 'Ví dụ mở rộng' });
    }

    for (const c of compoundCandidates.slice(0, 10)) {
      if (combinedExamples.length >= 6) break;
      if (c.exampleHanzi && c.exampleHanzi.includes(finalWord) && c.exampleVi) {
        pushEx({
          hanzi: c.exampleHanzi,
          pinyin: c.examplePinyin,
          vi: c.exampleVi,
          source: `HSK ${c.hskLevel}`
        });
      }
    }

    for (const lr of listeningRows) {
      if (combinedExamples.length >= 8) break;
      const firstLineH = lr.audioText.split(/\r?\n/)[0]?.replace(/^(男|女|A|B)\s*[:：]\s*/, '').trim();
      const firstLineP = lr.pinyin.split(/\r?\n/)[0]?.trim();
      const firstLineV = lr.translation.split(/\r?\n/)[0]?.trim();
      if (firstLineH && firstLineH.includes(finalWord) && firstLineV && firstLineH.length <= 75) {
        pushEx({
          hanzi: firstLineH,
          pinyin: firstLineP,
          vi: firstLineV,
          source: `Bài nghe HSK ${lr.hskLevel}`
        });
      }
    }

    const senses: DictionarySenseGroup[] =
      enriched?.senses && enriched.senses.length > 0
        ? enriched.senses
        : matchedVocab
        ? buildOfflineSenses(matchedVocab)
        : matchedBi
        ? buildBilingualOfflineSenses(matchedBi)
        : offlineSingle?.mv
        ? [
            {
              pos: 'Chữ Hán đơn',
              definitions: [{ meaningVi: offlineSingle.mv.charAt(0).toUpperCase() + offlineSingle.mv.slice(1) }]
            }
          ]
        : [];

    const grammars: DictionaryGrammarMatch[] = grammarRows.map((g) => {
      const cleanTitle = g.title.replace(/^HSK\s*\d+\s*[·\-–—:]\s*/i, '').trim();
      const rawExamples = Array.isArray(g.examplesJson) ? (g.examplesJson as any[]) : [];
      return {
        id: g.id,
        hskLevel: g.hskLevel,
        title: cleanTitle,
        formula: g.formula,
        explanation: g.summary,
        examples: rawExamples.slice(0, 2).map((ex) => ({
          hanzi: ex?.hanzi || ex?.cn || '',
          pinyin: ex?.pinyin || '',
          vi: ex?.vi || ex?.meaning || ''
        })),
        deepLink: `/grammar?q=${encodeURIComponent(finalWord)}`
      };
    });

    const characters = buildCharacterBreakdowns(finalWord, enriched?.characters || [], byHanzi, core);
    // Only show relatedMatches when query is NOT exact Hanzi match (e.g., Pinyin/Vietnamese disambiguation),
    // and exclude words already shown in `compounds` so they never duplicate on screen!
    const compoundSet = new Set(compounds.map((c) => c.hanzi));
    const seenRelated = new Set<string>([finalWord]);
    const relatedMatches =
      qIsHanzi && (finalWord === q || finalWord === simpQ)
        ? []
        : suggestions
            .filter((s) => {
              if (compoundSet.has(s.hanzi) || seenRelated.has(s.hanzi)) return false;
              seenRelated.add(s.hanzi);
              return true;
            })
            .slice(0, 6);

    // Only keep distinct AI collocations not already displayed in `compounds` sidebar
    const distinctCollocations = (enriched?.collocations || []).filter(
      (c) => c.hanzi && c.hanzi !== finalWord && !compoundSet.has(c.hanzi)
    );

    const summaryVi =
      enriched?.summaryVi ||
      matchedVocab?.meaning ||
      matchedBi?.meaningText ||
      offlineSingle?.mv ||
      'Đang cập nhật nghĩa tiếng Việt.';

    const isAiEnriched = Boolean(enriched?.isAiEnriched);

    return {
      query: q,
      word: finalWord,
      traditional: finalTraditional,
      pinyin: finalPinyin,
      hanViet: finalHanViet,
      wordType: enriched?.wordType || matchedVocab?.pos || (matchedBi?.flags && matchedBi.flags & 1 ? 'Danh từ riêng' : 'Từ vựng'),
      popularity:
        enriched?.popularity ||
        (matchedVocab
          ? matchedVocab.hskLevel <= 2
            ? 'Rất phổ biến'
            : matchedVocab.hskLevel === 3
            ? 'Phổ biến'
            : 'Trung – Cao cấp'
          : matchedBi && matchedBi.freqTier >= 4
          ? 'Rất phổ biến'
          : 'Phổ biến'),
      summaryVi,
      hskLevel: matchedVocab?.hskLevel ?? (matchedBi && matchedBi.hskLevel > 0 ? matchedBi.hskLevel : null),
      topic: matchedVocab?.topic ?? (matchedBi && matchedBi.hskLevel > 0 ? `HSK 3.0 · Cấp ${matchedBi.hskLevel}` : null),
      vocabId: matchedVocab?.id ?? null,
      userVocabStatus: (userProgress?.status as 'new' | 'learning' | 'mastered' | undefined) ?? (matchedVocab ? 'new' : null),
      senses,
      synonyms: enriched?.synonyms || [],
      antonyms: enriched?.antonyms || [],
      collocations: distinctCollocations,
      usageNote: enriched?.usageNote || '',
      characters,
      examples: combinedExamples.slice(0, 8),
      compounds,
      grammars,
      relatedMatches,
      fromCache,
      isAiEnriched,
      canEnrichAi: !isAiEnriched
    };
  },

  async recognizeHandwriting(input: {
    strokes: Array<{ x: number[]; y: number[] }>;
    width?: number;
    height?: number;
    imageBase64?: string;
  }): Promise<{
    candidates: Array<{ char: string; pinyin: string; meaning?: string; hskLevel?: number }>;
    engine: 'google-ime' | 'vision-ai' | 'none';
  }> {
    telemetry.handwritingCalls += 1;
    const validStrokes = (input.strokes || [])
      .filter((s) => Array.isArray(s.x) && Array.isArray(s.y) && s.x.length > 0 && s.x.length === s.y.length)
      .slice(0, 60)
      .map((s) => [s.x.slice(0, 350).map((n) => Math.round(n)), s.y.slice(0, 350).map((n) => Math.round(n))]);

    let rawCandidates: string[] = [];
    let engine: 'google-ime' | 'vision-ai' | 'none' = 'none';

    if (validStrokes.length > 0) {
      try {
        const res = await fetch(
          'https://inputtools.google.com/request?ime=handwriting&app=mobilesearch&cs=1&oe=UTF-8',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: AbortSignal.timeout(3500),
            body: JSON.stringify({
              options: 'enable_pre_space',
              requests: [
                {
                  writing_guide: {
                    writing_area_width: Math.max(120, Math.min(800, Math.round(input.width || 280))),
                    writing_area_height: Math.max(120, Math.min(800, Math.round(input.height || 280)))
                  },
                  ink: validStrokes,
                  language: 'zh-Hans'
                }
              ]
            })
          }
        );
        if (res.ok) {
          const json = (await res.json()) as any[];
          const list = json?.[1]?.[0]?.[1];
          if (Array.isArray(list)) {
            rawCandidates = Array.from(
              new Set(
                list
                  .map((c: unknown) => String(c || '').trim())
                  .filter((c: string) => /^[\u4e00-\u9fff]{1,4}$/.test(c))
              )
            ).slice(0, 10);
            if (rawCandidates.length > 0) engine = 'google-ime';
          }
        }
      } catch (err) {
        console.warn('[Dictionary Handwrite] Google IME error, trying Vision fallback:', err);
      }
    }

    if (rawCandidates.length === 0 && input.imageBase64) {
      rawCandidates = await recognizeHandwritingWithVision(input.imageBase64);
      if (rawCandidates.length > 0) engine = 'vision-ai';
    }

    const index = await ensureVocabIndex();
    const byHanzi = vocabByHanzi;

    const candidates = rawCandidates.map((ch) => {
      const hit = byHanzi.get(ch);
      return {
        char: ch,
        pinyin: hit?.pinyin || safePinyin(ch),
        meaning: hit?.meaning,
        hskLevel: hit?.hskLevel
      };
    });

    return { candidates, engine };
  },

  invalidateVocabIndex(affected?: {
    hanzi?: string;
    meaning?: string;
    oldHanzi?: string;
    oldMeaning?: string;
    clearAllCaches?: boolean;
  }) {
    vocabIndex = [];
    vocabByHanzi = new Map<string, IndexedVocab>();
    vocabPinyinSet = new Set<string>();
    vocabIndexLoadedAt = 0;
    listeningCache = [];
    listeningLoadedAt = 0;
    grammarCache = [];
    grammarLoadedAt = 0;

    if (!affected) return;
    loadDiskCacheOnce();
    loadViZhCacheOnce();

    if (affected.clearAllCaches) {
      bilingualDict.reload();
      return;
    }

    let zhDirty = false;
    let viDirty = false;

    const hanziKeys = [affected.hanzi, affected.oldHanzi]
      .map((s) => (s || '').trim())
      .filter(Boolean);
    for (const h of hanziKeys) {
      if (aiCache.delete(h)) zhDirty = true;
    }

    const meaningStrings = [affected.meaning, affected.oldMeaning]
      .map((s) => (s || '').trim())
      .filter(Boolean);
    for (const ms of meaningStrings) {
      const glosses = splitCleanGlosses([ms]);
      for (const g of glosses) {
        if (viZhAiCache.delete(`ex:${g.lower}`)) viDirty = true;
        if (viZhAiCache.delete(`fl:${g.flat}`)) viDirty = true;
        if (aiCache.delete(`vi:${g.flat}`)) zhDirty = true;
      }
      const rawLower = ms.toLowerCase().replace(/\s+/g, ' ');
      const rawFlat = stripAccents(rawLower);
      if (viZhAiCache.delete(`ex:${rawLower}`)) viDirty = true;
      if (viZhAiCache.delete(`fl:${rawFlat}`)) viDirty = true;
    }

    if (zhDirty) persistDiskCache();
    if (viDirty) persistViZhCache();
  },

  getTelemetry() {
    loadDiskCacheOnce();
    loadViZhCacheOnce();
    const core = loadCoreDictOnce();
    const biStats = bilingualDict.getStats();
    return {
      ...telemetry,
      cachedWordsCount: aiCache.size,
      viZhCachedCount: viZhAiCache.size,
      offlineWordsCount: biStats.bilingualEntriesCount || core?.hskVocabCount || 3654,
      hskOfflineWordsCount: core?.hskVocabCount || 3654,
      curatedViCount: biStats.curatedViCount,
      indexedViGlossCount: biStats.indexedViGlossCount,
      offlineCharsCount: core?.totalCharCount || 0
    };
  }
};
