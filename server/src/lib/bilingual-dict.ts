import fs from 'fs';
import path from 'path';
import zlib from 'zlib';

export type DictDirection = 'zh-vi' | 'vi-zh';
export type DictDirectionParam = 'auto' | DictDirection;

export interface BilingualEntry {
  hanzi: string;
  traditional: string;
  pinyin: string;
  pinyinCompact: string;
  defs: string[];
  meaningText: string;
  hskLevel: number; // 0 = general, 1..6 = HSK 3.0 1-6, 7 = HSK 3.0 7-9
  freqTier: number; // 0..5 (5 = top 1,500 spoken)
  flags: number; // bit 1 = proper noun, bit 2 = regional/dialect/archaic
}

export interface CuratedViTarget {
  h: string;
  n: string;
  p?: string;
  t?: string;
  d?: string[];
  hsk?: number;
}

// High-frequency everyday Vietnamese headwords & phrases merged into the offline curated index (0 tokens, <5ms)
const EXTRA_CURATED_VI: Record<string, CuratedViTarget[]> = {
  'ăn cơm': [
    { h: '吃饭', n: 'Ăn cơm, dùng bữa (cách nói thông dụng nhất hằng ngày)' },
    { h: '用餐', n: 'Dùng bữa (trang trọng, nhà hàng/khách sạn)' }
  ],
  'đồng hương': [
    { h: '老乡', n: 'Đồng hương (thân mật, rất phổ biến ở Trung Quốc)' },
    { h: '同乡', n: 'Đồng hương (trung tính / văn viết)' }
  ],
  'đừng để bụng': [
    {
      h: '别介意',
      t: '別介意',
      p: 'bié jièyì',
      d: ['đừng để bụng', 'đừng ngại', 'đừng để ý'],
      hsk: 4,
      n: 'Đừng để bụng, đừng ngại (khẩu ngữ phổ biến nhất)'
    },
    {
      h: '别往心里去',
      t: '別往心裡去',
      p: 'bié wǎng xīnli qù',
      d: ['đừng để trong lòng', 'đừng để bụng'],
      hsk: 5,
      n: 'Đừng để trong lòng, đừng suy nghĩ nhiều (an ủi thân mật)'
    },
    {
      h: '别放在心上',
      t: '別放在心上',
      p: 'bié fàng zài xīnshang',
      d: ['đừng để tâm', 'đừng để bụng'],
      hsk: 5,
      n: 'Đừng để tâm, đừng bận lòng'
    }
  ],
  'tính tiền': [
    { h: '买单', n: 'Tính tiền (khẩu ngữ tự nhiên ở nhà hàng, quán ăn)' },
    { h: '结账', n: 'Thanh toán, tính tiền (lịch sự, chuẩn mực)' }
  ],
  'thanh toán': [
    { h: '结账', n: 'Thanh toán hóa đơn (nhà hàng, khách sạn)' },
    { h: '付款', n: 'Trả tiền, thanh toán (mua hàng / trực tuyến)' },
    { h: '买单', n: 'Tính tiền (quán ăn, thân mật)' }
  ],
  'uống nước': [
    { h: '喝水', t: '喝水', p: 'hē shuǐ', d: ['uống nước'], hsk: 1, n: 'Uống nước (phổ biến nhất hằng ngày)' }
  ],
  'đi ngủ': [
    { h: '睡觉', n: 'Đi ngủ, ngủ' }
  ],
  'đi học': [
    { h: '上学', n: 'Đi học (đến trường học)' },
    { h: '上课', n: 'Lên lớp, vào tiết học' }
  ],
  'đi làm': [
    { h: '上班', n: 'Đi làm (đến công ty / cơ quan)' },
    { h: '工作', n: 'Làm việc, công tác' }
  ],
  'ngon quá': [
    { h: '真好吃', t: '真好吃', p: 'zhēn hǎochī', d: ['ngon quá', 'thật ngon'], hsk: 1, n: 'Ngon quá! (đồ ăn, tự nhiên)' },
    { h: '太好吃了', t: '太好吃了', p: 'tài hǎochī le', d: ['quá ngon luôn', 'ngon quá'], hsk: 1, n: 'Quá ngon luôn! (nhấn mạnh)' }
  ],
  'không có gì': [
    { h: '不客气', n: 'Không có gì, đừng khách sáo (đáp lại lời cảm ơn)' },
    { h: '没关系', n: 'Không sao đâu (đáp lại lời xin lỗi)' }
  ],
  'cố lên': [
    { h: '加油', n: 'Cố lên! (động viên, cổ vũ)' }
  ],
  'sườn xào chua ngọt': [
    {
      h: '糖醋排骨',
      t: '糖醋排骨',
      p: 'táng cù páigǔ',
      d: ['sườn xào chua ngọt'],
      hsk: 0,
      n: 'Sườn xào chua ngọt (món ăn nổi tiếng)'
    }
  ],
  'quả trứng': [
    { h: '鸡蛋', n: 'Trứng gà (thông dụng nhất hằng ngày)' },
    { h: '蛋', n: 'Trứng (nói chung)' }
  ]
};

// Normalize quirky traditional variants in upstream dataset (e.g. 你 -> 妳 is feminine-only Taiwan variant)
const TRADITIONAL_OVERRIDES: Record<string, string> = {
  '你': '你'
};

export interface ViToZhCandidate {
  entry: BilingualEntry;
  score: number;
  matchType: 'curated' | 'exact-accented' | 'exact-flat' | 'phrase' | 'token';
  matchedVi: string;
  nuanceVi?: string;
}

interface RawBilingualFile {
  version: number;
  entryCount: number;
  curatedViCount: number;
  // [simp, tradOrEmpty, pinyinMarked, defs[], hskLevel, freqTier, flags]
  entries: Array<[string, string, string, string[], number, number, number]>;
  curatedVi: Record<string, CuratedViTarget[]>;
}

const BILINGUAL_FILE = (() => {
  const candidates = [
    path.resolve(__dirname, '../../data/bilingual-dict.json.gz'),
    path.join(process.cwd(), 'server/data/bilingual-dict.json.gz'),
    path.join(process.cwd(), 'data/bilingual-dict.json.gz')
  ];
  return candidates.find((p) => fs.existsSync(p)) || candidates[0];
})();

// Complete set of standard Mandarin Pinyin syllables (without tone marks, ü normalized to v or u)
const PINYIN_SYLLABLES = new Set([
  'a', 'ai', 'an', 'ang', 'ao', 'ba', 'bai', 'ban', 'bang', 'bao', 'bei', 'ben', 'beng', 'bi', 'bian', 'biao', 'bie', 'bin', 'bing', 'bo', 'bu',
  'ca', 'cai', 'can', 'cang', 'cao', 'ce', 'cen', 'ceng', 'cha', 'chai', 'chan', 'chang', 'chao', 'che', 'chen', 'cheng', 'chi', 'chong', 'chou', 'chu', 'chua', 'chuai', 'chuan', 'chuang', 'chui', 'chun', 'chuo', 'ci', 'cong', 'cou', 'cu', 'cuan', 'cui', 'cun', 'cuo',
  'da', 'dai', 'dan', 'dang', 'dao', 'de', 'dei', 'den', 'deng', 'di', 'dia', 'dian', 'diao', 'die', 'ding', 'diu', 'dong', 'dou', 'du', 'duan', 'dui', 'dun', 'duo',
  'e', 'ei', 'en', 'eng', 'er',
  'fa', 'fan', 'fang', 'fei', 'fen', 'feng', 'fo', 'fou', 'fu',
  'ga', 'gai', 'gan', 'gang', 'gao', 'ge', 'gei', 'gen', 'geng', 'gong', 'gou', 'gu', 'gua', 'guai', 'guan', 'guang', 'gui', 'gun', 'guo',
  'ha', 'hai', 'han', 'hang', 'hao', 'he', 'hei', 'hen', 'heng', 'hong', 'hou', 'hu', 'hua', 'huai', 'huan', 'huang', 'hui', 'hun', 'huo',
  'ji', 'jia', 'jian', 'jiang', 'jiao', 'jie', 'jin', 'jing', 'jiong', 'jiu', 'ju', 'juan', 'jue', 'jun',
  'ka', 'kai', 'kan', 'kang', 'kao', 'ke', 'kei', 'ken', 'keng', 'kong', 'kou', 'ku', 'kua', 'kuai', 'kuan', 'kuang', 'kui', 'kun', 'kuo',
  'la', 'lai', 'lan', 'lang', 'lao', 'le', 'lei', 'leng', 'li', 'lia', 'lian', 'liang', 'liao', 'lie', 'lin', 'ling', 'liu', 'lo', 'long', 'lou', 'lu', 'luan', 'lue', 'lun', 'luo', 'lv', 'lve',
  'ma', 'mai', 'man', 'mang', 'mao', 'me', 'mei', 'men', 'meng', 'mi', 'mian', 'miao', 'mie', 'min', 'ming', 'miu', 'mo', 'mou', 'mu',
  'na', 'nai', 'nan', 'nang', 'nao', 'ne', 'nei', 'nen', 'neng', 'ni', 'nian', 'niang', 'niao', 'nie', 'nin', 'ning', 'niu', 'nong', 'nou', 'nu', 'nuan', 'nue', 'nun', 'nuo', 'nv', 'nve',
  'o', 'ou',
  'pa', 'pai', 'pan', 'pang', 'pao', 'pei', 'pen', 'peng', 'pi', 'pian', 'piao', 'pie', 'pin', 'ping', 'po', 'pou', 'pu',
  'qi', 'qia', 'qian', 'qiang', 'qiao', 'qie', 'qin', 'qing', 'qiong', 'qiu', 'qu', 'quan', 'que', 'qun',
  'ran', 'rang', 'rao', 're', 'ren', 'reng', 'ri', 'rong', 'rou', 'ru', 'rua', 'ruan', 'rui', 'run', 'ruo',
  'sa', 'sai', 'san', 'sang', 'sao', 'se', 'sen', 'seng', 'sha', 'shai', 'shan', 'shang', 'shao', 'she', 'shei', 'shen', 'sheng', 'shi', 'shou', 'shu', 'shua', 'shuai', 'shuan', 'shuang', 'shui', 'shun', 'shuo', 'si', 'song', 'sou', 'su', 'suan', 'sui', 'sun', 'suo',
  'ta', 'tai', 'tan', 'tang', 'tao', 'te', 'tei', 'teng', 'ti', 'tian', 'tiao', 'tie', 'ting', 'tong', 'tou', 'tu', 'tuan', 'tui', 'tun', 'tuo',
  'wa', 'wai', 'wan', 'wang', 'wei', 'wen', 'weng', 'wo', 'wu',
  'xi', 'xia', 'xian', 'xiang', 'xiao', 'xie', 'xin', 'xing', 'xiong', 'xiu', 'xu', 'xuan', 'xue', 'xun',
  'ya', 'yan', 'yang', 'yao', 'ye', 'yi', 'yin', 'ying', 'yo', 'yong', 'you', 'yu', 'yuan', 'yue', 'yun',
  'za', 'zai', 'zan', 'zang', 'zao', 'ze', 'zei', 'zen', 'zeng', 'zha', 'zhai', 'zhan', 'zhang', 'zhao', 'zhe', 'zhei', 'zhen', 'zheng', 'zhi', 'zhong', 'zhou', 'zhu', 'zhua', 'zhuai', 'zhuan', 'zhuang', 'zhui', 'zhun', 'zhuo', 'zi', 'zong', 'zou', 'zu', 'zuan', 'zui', 'zun', 'zuo'
]);

const VI_STOPWORDS = new Set([
  'cua', 'va', 'hoac', 'mot', 'cac', 'nhung', 'nguoi', 'cai', 'su', 'viec', 'bi', 'duoc', 'la', 'de', 'cho', 'trong', 'tai', 'voi'
]);

// Vietnamese noun classifiers that users freely add or omit (e.g. "quả nho" <-> "nho", "trái cam" <-> "quả cam", "con cá" <-> "cá", "chiếc xe" <-> "xe")
const VI_CLASSIFIER_PREFIXES: Array<{ accented: string; flat: string; alts: string[] }> = [
  { accented: 'quả', flat: 'qua', alts: ['trái'] },
  { accented: 'trái', flat: 'trai', alts: ['quả'] },
  { accented: 'con', flat: 'con', alts: [] },
  { accented: 'cái', flat: 'cai', alts: ['chiếc'] },
  { accented: 'chiếc', flat: 'chiec', alts: ['cái'] },
  { accented: 'quyển', flat: 'quyen', alts: ['cuốn'] },
  { accented: 'cuốn', flat: 'cuon', alts: ['quyển'] },
  { accented: 'bông', flat: 'bong', alts: ['đóa'] },
  { accented: 'đóa', flat: 'doa', alts: ['bông'] },
  { accented: 'cây', flat: 'cay', alts: [] },
  { accented: 'củ', flat: 'cu', alts: [] },
  { accented: 'hạt', flat: 'hat', alts: [] },
  { accented: 'màu', flat: 'mau', alts: [] }
];

export function stripViAccents(input: string): string {
  return (input || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/ü/gi, 'v')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeCompactPinyin(py: string): string {
  return stripViAccents(py).replace(/[^a-z0-9]/g, '');
}

export function hasHanziChars(s: string): boolean {
  return /[\u4e00-\u9fff]/.test(s);
}

// Characters that ONLY appear in Vietnamese (never in Chinese Pinyin tone marks)
const VI_ONLY_DIACRITIC_RE =
  /[ăâđêôơưĂÂĐÊÔƠƯảãạằắẳẵặầấẩẫậẻẽẹềếểễệỉĩịỏõọồốổỗộờớởỡợủũụừứửữựỳýỷỹỵ]/;

// Characters that ONLY appear in Chinese Pinyin tone marks (never in Vietnamese)
const PINYIN_ONLY_DIACRITIC_RE = /[āǎēěīǐōǒūǔǖǘǚǜĀǍĒĚĪǏŌǑŪǓǕǗǙǛ]/;

function canSplitAsPinyinToken(tok: string): boolean {
  const clean = tok.replace(/[1-5]$/g, '');
  if (!clean) return false;
  if (PINYIN_SYLLABLES.has(clean)) return true;
  // Greedy DP split for joined pinyin like "nihao", "xuexi", "tushuguan"
  const n = clean.length;
  if (n > 24) return false;
  const dp = new Array<boolean>(n + 1).fill(false);
  dp[0] = true;
  for (let i = 0; i < n; i++) {
    if (!dp[i]) continue;
    for (let len = 1; len <= 6 && i + len <= n; len++) {
      const sub = clean.slice(i, i + len);
      if (PINYIN_SYLLABLES.has(sub)) dp[i + len] = true;
    }
  }
  return dp[n];
}

export function isPlausiblePinyin(raw: string): boolean {
  const s = stripViAccents(raw).replace(/['’-]/g, ' ').trim();
  if (!s || /[^a-z0-9\s]/.test(s)) return false;
  const tokens = s.split(/\s+/).filter(Boolean);
  if (tokens.length === 0 || tokens.length > 6) return false;
  return tokens.every((t) => canSplitAsPinyinToken(t));
}

function cleanGlossString(rawDef: string): string {
  // Remove parenthetical annotations like "(Đài Loan)", "(máy tính)", "(từ mượn)", "(ví dụ: ...)"
  let s = rawDef.replace(/\([^)]*\)/g, ' ').replace(/（[^）]*）/g, ' ');
  // Remove leading grammatical labels like "ngh." / "v." / "n."
  s = s.replace(/^(?:ngh\.|xem|ví dụ:?)\s+/i, '');
  return s.replace(/\s+/g, ' ').trim();
}

export function splitCleanGlosses(defs: string[]): Array<{ display: string; lower: string; flat: string; tokens: string[] }> {
  const out: Array<{ display: string; lower: string; flat: string; tokens: string[] }> = [];
  const seen = new Set<string>();

  for (const def of defs) {
    const cleaned = cleanGlossString(def);
    if (!cleaned) continue;
    const parts = cleaned
      .split(/\s*[;,/]\s*|\s+hoặc\s+/i)
      .map((p) => p.replace(/^[\s\-–—:•"“”']+/, '').replace(/[\s\-–—:•"“”'.!?]+$/, '').trim())
      .filter((p) => p.length > 0 && p.length <= 70);

    for (const p of parts) {
      const lower = p.toLowerCase();
      if (seen.has(lower)) continue;
      seen.add(lower);
      const flat = stripViAccents(p);
      if (!flat) continue;
      const tokens = flat.split(/[^a-z0-9]+/).filter(Boolean);
      if (tokens.length === 0) continue;
      out.push({ display: p, lower, flat, tokens });
    }
  }
  return out;
}

class BilingualDictEngine {
  private loaded = false;
  private loadedMtimeMs = 0;
  private lastStatCheckAt = 0;
  private entries: BilingualEntry[] = [];
  private byHanzi = new Map<string, number>();
  private byTraditional = new Map<string, number>();
  private tradCharToSimp = new Map<string, string>();
  private byPinyinCompact = new Map<string, number[]>();
  private curatedAccented = new Map<string, { displayVi: string; items: CuratedViTarget[] }>();
  private curatedFlat = new Map<string, Array<{ displayVi: string; items: CuratedViTarget[] }>>();
  private viExactAccented = new Map<string, number[]>();
  private viExactFlat = new Map<string, number[]>();
  private viTokenIndex = new Map<string, number[]>();

  reload(): void {
    this.loaded = false;
    this.loadedMtimeMs = 0;
    this.lastStatCheckAt = 0;
    this.entries = [];
    this.byHanzi.clear();
    this.byTraditional.clear();
    this.tradCharToSimp.clear();
    this.byPinyinCompact.clear();
    this.curatedAccented.clear();
    this.curatedFlat.clear();
    this.viExactAccented.clear();
    this.viExactFlat.clear();
    this.viTokenIndex.clear();
    this.ensureLoaded();
  }

  ensureLoaded(): void {
    const now = Date.now();
    if (this.loaded) {
      // Throttled mtime check (every 30s) so rebuilt bilingual-dict.json.gz auto-reloads with zero restart
      if (now - this.lastStatCheckAt < 30_000) return;
      this.lastStatCheckAt = now;
      try {
        if (fs.existsSync(BILINGUAL_FILE)) {
          const mtime = fs.statSync(BILINGUAL_FILE).mtimeMs;
          if (mtime && mtime !== this.loadedMtimeMs) {
            this.reload();
          }
        }
      } catch {
        // ignore transient stat errors
      }
      return;
    }
    this.loaded = true;
    this.lastStatCheckAt = now;
    try {
      if (!fs.existsSync(BILINGUAL_FILE)) {
        console.warn('[BilingualDict] Data file not found:', BILINGUAL_FILE);
        return;
      }
      this.loadedMtimeMs = fs.statSync(BILINGUAL_FILE).mtimeMs;
      const gz = fs.readFileSync(BILINGUAL_FILE);
      const raw = JSON.parse(zlib.gunzipSync(gz).toString('utf8')) as RawBilingualFile;

      this.entries = new Array(raw.entries.length);
      for (let idx = 0; idx < raw.entries.length; idx++) {
        const [simp, tradOrEmpty, py, defs, hskLevel, freqTier, flags] = raw.entries[idx];
        const resolvedTrad = TRADITIONAL_OVERRIDES[simp] || tradOrEmpty || simp;
        const entry: BilingualEntry = {
          hanzi: simp,
          traditional: resolvedTrad,
          pinyin: py,
          pinyinCompact: normalizeCompactPinyin(py),
          defs,
          meaningText: defs.slice(0, 3).join('; '),
          hskLevel,
          freqTier,
          flags
        };
        this.entries[idx] = entry;
        if (!this.byHanzi.has(simp)) {
          this.byHanzi.set(simp, idx);
        }
        // Index Traditional Chinese -> Simplified entry for seamless 0-token Traditional lookup (e.g. 學習 -> 学习, 電腦 -> 电脑)
        if (resolvedTrad && resolvedTrad !== simp) {
          if (!this.byTraditional.has(resolvedTrad)) {
            this.byTraditional.set(resolvedTrad, idx);
          }
          // Build char-level Traditional -> Simplified map from aligned pairs (entries are sorted by HSK & freq!)
          const sChars = [...simp];
          const tChars = [...resolvedTrad];
          if (sChars.length === tChars.length) {
            for (let ci = 0; ci < sChars.length; ci++) {
              if (tChars[ci] !== sChars[ci] && !this.tradCharToSimp.has(tChars[ci])) {
                this.tradCharToSimp.set(tChars[ci], sChars[ci]);
              }
            }
          }
        }

        // Index compact pinyin for HSK / frequent words (fast Zh<-Pinyin suggest)
        if (entry.pinyinCompact && (hskLevel > 0 || freqTier >= 2)) {
          const pArr = this.byPinyinCompact.get(entry.pinyinCompact);
          if (pArr) {
            if (pArr.length < 16) pArr.push(idx);
          } else {
            this.byPinyinCompact.set(entry.pinyinCompact, [idx]);
          }
        }

        // Build inverted Vietnamese indexes transiently (don't retain cleanGlosses on all 94k entries -> saves ~220 MB RAM!)
        const cleanGlosses = splitCleanGlosses(defs);
        const addedTokens = new Set<string>();
        for (const g of cleanGlosses) {
          // Exact accented gloss
          let accList = this.viExactAccented.get(g.lower);
          if (!accList) {
            accList = [];
            this.viExactAccented.set(g.lower, accList);
          }
          if (accList.length < 24 && accList[accList.length - 1] !== idx) {
            accList.push(idx);
          }

          // Exact accent-stripped gloss
          let flatList = this.viExactFlat.get(g.flat);
          if (!flatList) {
            flatList = [];
            this.viExactFlat.set(g.flat, flatList);
          }
          if (flatList.length < 30 && flatList[flatList.length - 1] !== idx) {
            flatList.push(idx);
          }

          // Token inverted index (only short/clean glosses <= 7 words to keep noise ultra-low!)
          if (g.tokens.length <= 7) {
            for (const tok of g.tokens) {
              if (tok.length < 2 || addedTokens.has(tok)) continue;
              addedTokens.add(tok);
              let tList = this.viTokenIndex.get(tok);
              if (!tList) {
                tList = [];
                this.viTokenIndex.set(tok, tList);
              }
              if (tList.length < 320) {
                tList.push(idx);
              }
            }
          }
        }
      }

      // Index curated Vietnamese entries (base file + runtime EXTRA_CURATED_VI overrides)
      const mergedCurated: Record<string, CuratedViTarget[]> = {
        ...(raw.curatedVi || {}),
        ...EXTRA_CURATED_VI
      };
      for (const [k, items] of Object.entries(mergedCurated)) {
        // Synthesize missing offline entries for high-frequency multi-word curated phrases (e.g. 别介意, 喝水, 糖醋排骨)
        for (const item of items) {
          if (!this.byHanzi.has(item.h) && item.p) {
            const synthIdx = this.entries.length;
            const synthDefs = item.d && item.d.length ? item.d : [item.n];
            const synthEntry: BilingualEntry = {
              hanzi: item.h,
              traditional: item.t || item.h,
              pinyin: item.p,
              pinyinCompact: normalizeCompactPinyin(item.p),
              defs: synthDefs,
              meaningText: synthDefs.slice(0, 3).join('; '),
              hskLevel: item.hsk ?? 0,
              freqTier: 4,
              flags: 0
            };
            this.entries.push(synthEntry);
            this.byHanzi.set(item.h, synthIdx);
            if (synthEntry.traditional !== item.h && !this.byTraditional.has(synthEntry.traditional)) {
              this.byTraditional.set(synthEntry.traditional, synthIdx);
            }
            if (synthEntry.pinyinCompact) {
              const pArr = this.byPinyinCompact.get(synthEntry.pinyinCompact);
              if (pArr) pArr.push(synthIdx);
              else this.byPinyinCompact.set(synthEntry.pinyinCompact, [synthIdx]);
            }
          }
        }
        const lower = k.toLowerCase().trim();
        const flat = stripViAccents(lower);
        const rec = { displayVi: lower, items };
        this.curatedAccented.set(lower, rec);
        const fl = this.curatedFlat.get(flat);
        if (fl) fl.push(rec);
        else this.curatedFlat.set(flat, [rec]);
      }

      console.log(
        `[BilingualDict] Loaded ${this.entries.length.toLocaleString()} Zh-Vi entries, ${this.curatedAccented.size} curated Vi->Zh headwords, ${this.viExactFlat.size.toLocaleString()} exact Vi gloss keys.`
      );
    } catch (err) {
      console.warn('[BilingualDict] Failed to load bilingual-dict.json.gz:', err);
    }
  }

  getStats() {
    this.ensureLoaded();
    return {
      bilingualEntriesCount: this.entries.length,
      curatedViCount: this.curatedAccented.size,
      indexedViGlossCount: this.viExactFlat.size
    };
  }

  normalizeTraditionalToSimplified(text: string): string {
    this.ensureLoaded();
    const t = (text || '').trim();
    if (!t || !hasHanziChars(t)) return t;
    if (this.byHanzi.has(t)) return t;
    const exactTradIdx = this.byTraditional.get(t);
    if (exactTradIdx !== undefined) return this.entries[exactTradIdx].hanzi;
    return [...t].map((ch) => this.tradCharToSimp.get(ch) || ch).join('');
  }

  getByHanzi(hanzi: string): BilingualEntry | null {
    this.ensureLoaded();
    const idx = this.byHanzi.get(hanzi);
    if (idx !== undefined) return this.entries[idx];
    const tradIdx = this.byTraditional.get(hanzi);
    if (tradIdx !== undefined) return this.entries[tradIdx];
    const simp = this.normalizeTraditionalToSimplified(hanzi);
    if (simp !== hanzi) {
      const simpIdx = this.byHanzi.get(simp);
      if (simpIdx !== undefined) return this.entries[simpIdx];
    }
    return null;
  }

  searchHanziOrPinyin(rawQ: string, limit = 10): BilingualEntry[] {
    this.ensureLoaded();
    const rawTrimmed = rawQ.trim();
    if (!rawTrimmed) return [];
    const q = hasHanziChars(rawTrimmed) ? this.normalizeTraditionalToSimplified(rawTrimmed) : rawTrimmed;
    const results: BilingualEntry[] = [];
    const seen = new Set<string>();

    if (hasHanziChars(q)) {
      const exactIdx = this.byHanzi.get(q);
      if (exactIdx !== undefined) {
        const e = this.entries[exactIdx];
        results.push(e);
        seen.add(e.hanzi);
      }
      // Entries are already sorted by HSK + freq, so a single linear scan finds top prefix/contains quickly
      const starts: BilingualEntry[] = [];
      const contains: BilingualEntry[] = [];
      for (const e of this.entries) {
        if (seen.has(e.hanzi)) continue;
        if (e.hanzi.startsWith(q)) {
          starts.push(e);
          if (starts.length >= limit) break;
        } else if (contains.length < limit && e.hanzi.includes(q)) {
          contains.push(e);
        }
      }
      return [...results, ...starts, ...contains].slice(0, limit);
    }

    const compact = normalizeCompactPinyin(q);
    if (!compact) return [];
    const exactList = this.byPinyinCompact.get(compact) || [];
    for (const idx of exactList) {
      const e = this.entries[idx];
      if (!seen.has(e.hanzi)) {
        seen.add(e.hanzi);
        results.push(e);
      }
      if (results.length >= limit) return results;
    }
    if (compact.length >= 2) {
      for (const e of this.entries) {
        if (e.hskLevel === 0 && e.freqTier < 2) continue;
        if (seen.has(e.hanzi)) continue;
        if (e.pinyinCompact.startsWith(compact)) {
          seen.add(e.hanzi);
          results.push(e);
          if (results.length >= limit) break;
        }
      }
    }
    return results.slice(0, limit);
  }

  /**
   * Smart direction detector for 'auto' mode:
   * - Hanzi -> 'zh-vi'
   * - Vietnamese-only diacritics -> 'vi-zh'
   * - Pinyin-only tone marks -> 'zh-vi'
   * - Non-Pinyin Latin syllables (e.g. "benh vien", "tra sua", "cam on") -> 'vi-zh'
   * - Ambiguous ASCII (valid Pinyin AND valid Vietnamese) -> disambiguate using exact curated/HSK hits
   */
  detectDirection(rawQuery: string, forcedDir: DictDirectionParam = 'auto', hskPinyinSet?: Set<string>): DictDirection {
    const q = (rawQuery || '').trim();
    if (!q) return forcedDir === 'vi-zh' ? 'vi-zh' : 'zh-vi';
    // Pure Chinese characters can only be looked up Trung -> Việt
    if (hasHanziChars(q)) return 'zh-vi';
    if (forcedDir === 'zh-vi' || forcedDir === 'vi-zh') return forcedDir;
    this.ensureLoaded();

    if (VI_ONLY_DIACRITIC_RE.test(q)) return 'vi-zh';
    if (PINYIN_ONLY_DIACRITIC_RE.test(q)) return 'zh-vi';

    const qLower = q.toLowerCase();
    const qFlat = stripViAccents(q);
    const qCompact = normalizeCompactPinyin(q);
    const wordCount = qFlat.split(/\s+/).filter(Boolean).length;

    // 1. If not valid Mandarin Pinyin syllables at all -> definitely Vietnamese!
    if (!isPlausiblePinyin(q)) return 'vi-zh';

    // 2. If it has Vietnamese-accented acute/grave marks (á à é è í ì ó ò ú ù), check exact Vietnamese match first!
    if (qLower !== qFlat) {
      if (this.curatedAccented.has(qLower) || this.viExactAccented.has(qLower)) {
        return 'vi-zh';
      }
    }

    // 3. Multi-word & curated Vietnamese disambiguation
    const biPinyinHits = this.byPinyinCompact.get(qCompact) || [];
    // When input has spaces (e.g. "di an", "ba me"), only count Pinyin hits whose Hanzi length >= wordCount
    // so 2-word Vietnamese phrases like "di an" ("đi ăn") never collide with 1-char Pinyin like "点" (diǎn)!
    const matchedBiPinyinHits =
      wordCount >= 2
        ? biPinyinHits.filter((idx) => this.entries[idx].hanzi.length >= wordCount)
        : biPinyinHits;
    const hasExactHsk15Pinyin = wordCount === 1 && Boolean(hskPinyinSet?.has(qCompact));
    const hasCoreHskPinyin =
      hasExactHsk15Pinyin ||
      matchedBiPinyinHits.some((idx) => this.entries[idx].hskLevel >= 1 && this.entries[idx].hskLevel <= 4);
    const hasAnyPinyin = hasCoreHskPinyin || matchedBiPinyinHits.length > 0;
    const hasCuratedVi = this.curatedAccented.has(qLower) || this.curatedFlat.has(qFlat);
    const hasExactVi = this.viExactAccented.has(qLower) || this.viExactFlat.has(qFlat);

    // Multi-word space-separated queries without Pinyin tone marks: Vietnamese phrases win unless exact HSK 1-4 multi-char Pinyin (e.g. "ni hao", "xie xie")
    if (hasCuratedVi && wordCount >= 2 && !hasCoreHskPinyin) return 'vi-zh';
    if (hasCuratedVi && !hasAnyPinyin) return 'vi-zh';
    if (wordCount >= 2 && hasExactVi && !hasCoreHskPinyin) return 'vi-zh';
    if (wordCount >= 2 && !hasCoreHskPinyin) return 'vi-zh';
    if (hasAnyPinyin) return 'zh-vi';
    if (hasExactVi || wordCount >= 3) return 'vi-zh';

    return 'zh-vi';
  }

  private entryQualityBonus(e: BilingualEntry): number {
    let bonus = 0;
    if (e.hskLevel === 1) bonus += 34;
    else if (e.hskLevel === 2) bonus += 30;
    else if (e.hskLevel === 3) bonus += 26;
    else if (e.hskLevel === 4) bonus += 22;
    else if (e.hskLevel === 5) bonus += 18;
    else if (e.hskLevel === 6) bonus += 13;
    else if (e.hskLevel >= 7) bonus += 8;

    bonus += e.freqTier * 5; // 0..25
    if (e.hanzi.length <= 2) bonus += 6;
    else if (e.hanzi.length === 3) bonus += 3;
    else if (e.hanzi.length >= 5) bonus -= 4;

    if (e.flags & 1) bonus -= 22; // proper noun penalty (unless curated)
    if (e.flags & 2) bonus -= 18; // Taiwan/dialect/archaic penalty
    return bonus;
  }

  /**
   * Core 0-token Vietnamese -> Chinese ranked search engine.
   */
  searchViToZh(
    rawQuery: string,
    limit = 12
  ): {
    candidates: ViToZhCandidate[];
    relatedPhrases: ViToZhCandidate[];
    hasCuratedHit: boolean;
    hasExactGlossHit: boolean;
    topScore: number;
  } {
    this.ensureLoaded();
    const qClean = (rawQuery || '').trim();
    if (!qClean) {
      return { candidates: [], relatedPhrases: [], hasCuratedHit: false, hasExactGlossHit: false, topScore: 0 };
    }

    const qLower = qClean.toLowerCase().replace(/\s+/g, ' ');
    const qFlat = stripViAccents(qLower);
    const hasAccents = qLower !== qFlat;
    const qTokens = qFlat.split(/[^a-z0-9]+/).filter(Boolean);

    const bestByHanzi = new Map<string, ViToZhCandidate>();
    let hasCuratedHit = false;
    let hasExactGlossHit = false;

    const offer = (
      entry: BilingualEntry,
      score: number,
      matchType: ViToZhCandidate['matchType'],
      matchedVi: string,
      nuanceVi?: string
    ) => {
      const prev = bestByHanzi.get(entry.hanzi);
      if (!prev || score > prev.score) {
        bestByHanzi.set(entry.hanzi, {
          entry,
          score,
          matchType,
          matchedVi,
          nuanceVi: nuanceVi || prev?.nuanceVi
        });
      } else if (nuanceVi && !prev.nuanceVi) {
        prev.nuanceVi = nuanceVi;
      }
    };

    // 1. Curated high-precision Vietnamese headwords (Tier 1)
    const exactCurated = this.curatedAccented.get(qLower);
    if (exactCurated) {
      hasCuratedHit = true;
      exactCurated.items.forEach((item, rank) => {
        const idx = this.byHanzi.get(item.h);
        if (idx !== undefined) {
          offer(this.entries[idx], 220 - rank * 5, 'curated', exactCurated.displayVi, item.n);
        }
      });
    } else if (!hasAccents) {
      const flatCurated = this.curatedFlat.get(qFlat);
      if (flatCurated && flatCurated.length > 0) {
        hasCuratedHit = true;
        flatCurated.forEach((group, gIdx) => {
          group.items.forEach((item, rank) => {
            const idx = this.byHanzi.get(item.h);
            if (idx !== undefined) {
              offer(this.entries[idx], 205 - gIdx * 10 - rank * 5, 'curated', group.displayVi, item.n);
            }
          });
        });
      }
    }

    // 2. Exact accented gloss match across 94,386 entries
    const exactAccList = this.viExactAccented.get(qLower);
    if (exactAccList && exactAccList.length > 0) {
      hasExactGlossHit = true;
      for (const idx of exactAccList) {
        const e = this.entries[idx];
        const glosses = splitCleanGlosses(e.defs);
        const glossPos = glosses.findIndex((g) => g.lower === qLower);
        const primaryBoost = glossPos === 0 ? 12 : glossPos === 1 ? 6 : 0;
        const score = 112 + primaryBoost + this.entryQualityBonus(e);
        offer(e, score, 'exact-accented', qLower);
      }
    }

    // 3. Exact accent-stripped gloss match (full score if user typed without accents; skip mismatched accents if accented)
    const exactFlatList = this.viExactFlat.get(qFlat);
    if (exactFlatList && exactFlatList.length > 0) {
      if (!hasAccents) hasExactGlossHit = true;
      for (const idx of exactFlatList) {
        const e = this.entries[idx];
        const glosses = splitCleanGlosses(e.defs);
        const matchedGloss = glosses.find((g) => g.flat === qFlat);
        if (!matchedGloss) continue;
        if (hasAccents && matchedGloss.lower !== qLower) continue;
        const glossPos = glosses.indexOf(matchedGloss);
        const primaryBoost = glossPos === 0 ? 10 : glossPos === 1 ? 5 : 0;
        const score = 104 + primaryBoost + this.entryQualityBonus(e);
        offer(e, score, 'exact-flat', matchedGloss.display);
      }
    }

    // 3b. Vietnamese classifier normalization (instant 0-token match for "quả nho"->"nho", "trái cam"->"quả cam",
    // "con cá"->"cá", "chiếc xe"->"xe", "xoài"->"quả xoài", "lê"->"quả lê", "voi"->"con voi"!)
    const tryExactVariant = (variantAcc: string, scoreDelta: number) => {
      const vLower = variantAcc.toLowerCase().trim();
      const vFlat = stripViAccents(vLower);
      if (!vFlat) return false;
      let matched = false;

      const curAcc = this.curatedAccented.get(vLower);
      if (curAcc) {
        hasCuratedHit = true;
        matched = true;
        curAcc.items.forEach((item, rank) => {
          const idx = this.byHanzi.get(item.h);
          if (idx !== undefined) {
            offer(this.entries[idx], 215 + scoreDelta - rank * 5, 'curated', curAcc.displayVi, item.n);
          }
        });
      } else if (!hasAccents) {
        const curFl = this.curatedFlat.get(vFlat);
        if (curFl && curFl.length > 0) {
          hasCuratedHit = true;
          matched = true;
          curFl.forEach((group, gIdx) => {
            group.items.forEach((item, rank) => {
              const idx = this.byHanzi.get(item.h);
              if (idx !== undefined) {
                offer(this.entries[idx], 200 + scoreDelta - gIdx * 10 - rank * 5, 'curated', group.displayVi, item.n);
              }
            });
          });
        }
      }

      const accList = this.viExactAccented.get(vLower);
      if (accList && accList.length > 0) {
        hasExactGlossHit = true;
        matched = true;
        for (const idx of accList) {
          const e = this.entries[idx];
          const glosses = splitCleanGlosses(e.defs);
          const glossPos = glosses.findIndex((g) => g.lower === vLower);
          const primaryBoost = glossPos === 0 ? 12 : glossPos === 1 ? 6 : 0;
          offer(e, 110 + scoreDelta + primaryBoost + this.entryQualityBonus(e), 'exact-accented', vLower);
        }
      } else if (!hasAccents) {
        const flList = this.viExactFlat.get(vFlat);
        if (flList && flList.length > 0) {
          hasExactGlossHit = true;
          matched = true;
          for (const idx of flList) {
            const e = this.entries[idx];
            const glosses = splitCleanGlosses(e.defs);
            const mg = glosses.find((g) => g.flat === vFlat);
            if (!mg) continue;
            const glossPos = glosses.indexOf(mg);
            const primaryBoost = glossPos === 0 ? 10 : glossPos === 1 ? 5 : 0;
            offer(e, 102 + scoreDelta + primaryBoost + this.entryQualityBonus(e), 'exact-flat', mg.display);
          }
        }
      }
      return matched;
    };

    if (!hasCuratedHit && !hasExactGlossHit && qTokens.length >= 2) {
      // Case A: Query starts with a Vietnamese classifier (e.g. "quả nho", "trái cam", "con cá", "chiếc xe")
      const rawWords = qLower.split(/\s+/);
      const firstWord = rawWords[0];
      const firstFlat = stripViAccents(firstWord);
      const cls = VI_CLASSIFIER_PREFIXES.find((c) => (hasAccents ? c.accented === firstWord : c.flat === firstFlat));
      if (cls) {
        const bare = rawWords.slice(1).join(' ');
        if (bare.length >= 2) {
          // 1) Try synonym classifier first (e.g. "trái cam" -> "quả cam")
          let hitAlt = false;
          for (const alt of cls.alts) {
            if (tryExactVariant(`${alt} ${bare}`, -2)) hitAlt = true;
          }
          // 2) Try bare noun without classifier (e.g. "quả nho" -> "nho", "quả dưa hấu" -> "dưa hấu", "con cá" -> "cá")
          if (!hitAlt) {
            tryExactVariant(bare, -4);
          }
        }
      }
    } else if (!hasCuratedHit && qTokens.length === 1 && qFlat.length >= 2) {
      // Case B: Bare single noun that DB stores with a classifier (e.g. "xoài" -> "quả xoài", "lê" -> "quả lê", "voi" -> "con voi")
      const hasDirectAccentedExact = this.viExactAccented.has(qLower);
      if (!hasDirectAccentedExact) {
        // Check exact accented classifier forms first ("quả " + qLower, "con " + qLower) so e.g. "voi" beats flat match "với"!
        const fruitHits = this.viExactAccented.get(`quả ${qLower}`);
        const animalHits = this.viExactAccented.get(`con ${qLower}`);
        if (fruitHits && fruitHits.length > 0) {
          hasExactGlossHit = true;
          for (const idx of fruitHits) {
            const e = this.entries[idx];
            offer(e, 175 + this.entryQualityBonus(e), 'exact-accented', `quả ${qLower}`);
          }
        }
        if (animalHits && animalHits.length > 0) {
          hasExactGlossHit = true;
          for (const idx of animalHits) {
            const e = this.entries[idx];
            offer(e, 175 + this.entryQualityBonus(e), 'exact-accented', `con ${qLower}`);
          }
        }
      }
    }

    // 4. Token-indexed phrase & prefix search (for multi-word queries, related phrases, and partial matches)
    const contentTokens = qTokens.filter((t) => t.length >= 2 && !VI_STOPWORDS.has(t));
    const lookupTokens = contentTokens.length > 0 ? contentTokens : qTokens.filter((t) => t.length >= 2);

    const candidateIndices = new Set<number>();
    if (lookupTokens.length > 0) {
      // Gather posting lists sorted by smallest first to intersect efficiently
      const lists = lookupTokens
        .map((t) => this.viTokenIndex.get(t) || [])
        .filter((l) => l.length > 0)
        .sort((a, b) => a.length - b.length);

      if (lists.length > 0) {
        if (lists.length === 1) {
          for (const idx of lists[0].slice(0, 320)) candidateIndices.add(idx);
        } else {
          // Intersect first 2 smallest lists for precision, plus top items from smallest list
          const secondSet = new Set(lists[1]);
          for (const idx of lists[0]) {
            if (secondSet.has(idx)) candidateIndices.add(idx);
          }
          if (candidateIndices.size < 40) {
            for (const idx of lists[0].slice(0, 140)) candidateIndices.add(idx);
          }
        }
      }
    }

    const relatedByHanzi = new Map<string, ViToZhCandidate>();
    const escapedLower = qLower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const escapedFlat = qFlat.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const phraseBoundaryLowerRe = new RegExp(`(?:^|\\s)${escapedLower}(?:$|\\s)`);
    const phraseBoundaryFlatRe = new RegExp(`(?:^|\\s)${escapedFlat}(?:$|\\s)`);

    for (const idx of candidateIndices) {
      const e = this.entries[idx];
      const qualityBonus = this.entryQualityBonus(e);
      const glosses = splitCleanGlosses(e.defs);

      for (let gIdx = 0; gIdx < glosses.length; gIdx++) {
        const g = glosses[gIdx];
        const lenDiff = Math.max(0, g.tokens.length - qTokens.length);
        const primaryBoost = gIdx === 0 ? 6 : 0;

        let base = 0;
        let mType: ViToZhCandidate['matchType'] = 'token';

        if (hasAccents) {
          if (g.lower === qLower) {
            base = 112;
            mType = 'exact-accented';
          } else if (g.lower.startsWith(`${qLower} `) && lenDiff <= 3) {
            base = 86 - lenDiff * 5;
            mType = 'phrase';
          } else if (phraseBoundaryLowerRe.test(g.lower) && lenDiff <= 4) {
            base = 76 - lenDiff * 5;
            mType = 'phrase';
          }
        } else {
          if (g.flat === qFlat) {
            base = 104;
            mType = 'exact-flat';
          } else if (g.flat.startsWith(`${qFlat} `) && lenDiff <= 3) {
            base = 82 - lenDiff * 5;
            mType = 'phrase';
          } else if (phraseBoundaryFlatRe.test(g.flat) && lenDiff <= 4) {
            base = 72 - lenDiff * 5;
            mType = 'phrase';
          }
        }

        // Token overlap score when multi-word query didn't match contiguous phrase
        if (base === 0 && qTokens.length >= 2) {
          const gTokSet = new Set(g.tokens);
          let matched = 0;
          for (const qt of qTokens) {
            if (gTokSet.has(qt)) matched += 1;
          }
          const ratio = matched / qTokens.length;
          if (ratio === 1 && lenDiff <= 3) {
            if (!hasAccents || qLower.split(/\s+/).every((wt) => g.lower.includes(wt))) {
              base = 68 - lenDiff * 4;
              mType = 'token';
            }
          } else if (ratio >= 0.65 && qTokens.length >= 3 && lenDiff <= 3) {
            base = Math.round(44 * ratio);
            mType = 'token';
          }
        }

        if (base > 0) {
          const totalScore = base + primaryBoost + qualityBonus;
          // When we already have curated or exact gloss hits, route longer phrases/token matches to relatedPhrases (no noise in main cards!)
          if (hasCuratedHit || hasExactGlossHit) {
            if (mType === 'phrase' && lenDiff >= 1) {
              const prevRel = relatedByHanzi.get(e.hanzi);
              if (!prevRel || totalScore > prevRel.score) {
                relatedByHanzi.set(e.hanzi, {
                  entry: e,
                  score: totalScore,
                  matchType: mType,
                  matchedVi: g.display
                });
              }
            }
          } else {
            offer(e, totalScore, mType, g.display);
          }
        }
      }
    }

    const candidates = Array.from(bestByHanzi.values())
      .sort((a, b) => b.score - a.score || (a.entry.hskLevel || 99) - (b.entry.hskLevel || 99))
      .slice(0, limit);

    const mainHanziSet = new Set(candidates.map((c) => c.entry.hanzi));
    const relatedPhrases = Array.from(relatedByHanzi.values())
      .filter((r) => !mainHanziSet.has(r.entry.hanzi))
      .sort((a, b) => b.score - a.score || (a.entry.hskLevel || 99) - (b.entry.hskLevel || 99))
      .slice(0, 8);

    // Also find related curated phrases containing qFlat (e.g. "trà sữa" -> "trà sữa trân châu")
    if (relatedPhrases.length < 8 && qFlat.length >= 2) {
      for (const [k, rec] of this.curatedAccented.entries()) {
        if (relatedPhrases.length >= 8) break;
        if (k === qLower) continue;
        const kFlat = stripViAccents(k);
        if (kFlat.includes(qFlat) && (!hasAccents || k.includes(qLower))) {
          const first = rec.items[0];
          if (!first || mainHanziSet.has(first.h)) continue;
          const idx = this.byHanzi.get(first.h);
          if (idx !== undefined && !relatedPhrases.some((r) => r.entry.hanzi === first.h)) {
            relatedPhrases.push({
              entry: this.entries[idx],
              score: 120,
              matchType: 'curated',
              matchedVi: rec.displayVi,
              nuanceVi: first.n
            });
          }
        }
      }
    }

    return {
      candidates,
      relatedPhrases: relatedPhrases.slice(0, 8),
      hasCuratedHit,
      hasExactGlossHit,
      topScore: candidates[0]?.score || 0
    };
  }

  /**
   * Fast Vietnamese autocomplete for DictionarySearchBar (0 tokens, <3ms).
   */
  suggestViToZh(rawQuery: string, limit = 8): ViToZhCandidate[] {
    this.ensureLoaded();
    const qClean = (rawQuery || '').trim();
    if (!qClean) return [];
    const qLower = qClean.toLowerCase().replace(/\s+/g, ' ');
    const qFlat = stripViAccents(qLower);
    const hasAccents = qLower !== qFlat;

    const results: ViToZhCandidate[] = [];
    const seenHanzi = new Set<string>();

    // 1. Prefix matches in curated Vietnamese headwords first (instant, super clean!)
    for (const [k, rec] of this.curatedAccented.entries()) {
      const kFlat = stripViAccents(k);
      const match = hasAccents ? k.startsWith(qLower) : kFlat.startsWith(qFlat);
      if (!match) continue;
      for (let i = 0; i < Math.min(2, rec.items.length); i++) {
        const item = rec.items[i];
        if (seenHanzi.has(item.h)) continue;
        const idx = this.byHanzi.get(item.h);
        if (idx === undefined) continue;
        seenHanzi.add(item.h);
        const exactBoost = k === qLower || kFlat === qFlat ? 40 : 0;
        results.push({
          entry: this.entries[idx],
          score: 200 + exactBoost - i * 5 - Math.min(20, k.length),
          matchType: 'curated',
          matchedVi: rec.displayVi,
          nuanceVi: item.n
        });
      }
    }

    // 2. Full search matches
    const { candidates } = this.searchViToZh(qClean, limit + 4);
    for (const c of candidates) {
      if (seenHanzi.has(c.entry.hanzi)) continue;
      seenHanzi.add(c.entry.hanzi);
      results.push(c);
    }

    // 3. Prefix scan over exact glosses if still sparse (e.g. user typing "bệnh v...")
    if (results.length < limit && qFlat.length >= 2) {
      const mapToScan = hasAccents ? this.viExactAccented : this.viExactFlat;
      const needle = hasAccents ? qLower : qFlat;
      let checked = 0;
      for (const [key, idxList] of mapToScan.entries()) {
        if (key.startsWith(needle)) {
          const topIdx = idxList[0];
          const e = this.entries[topIdx];
          if (!seenHanzi.has(e.hanzi)) {
            seenHanzi.add(e.hanzi);
            const glosses = splitCleanGlosses(e.defs);
            const gDisp = glosses.find((g) => (hasAccents ? g.lower : g.flat) === key)?.display || key;
            results.push({
              entry: e,
              score: 90 + this.entryQualityBonus(e) - Math.min(15, key.length - needle.length),
              matchType: 'phrase',
              matchedVi: gDisp
            });
          }
          checked += 1;
          if (checked >= 40) break;
        }
      }
    }

    return results
      .sort((a, b) => b.score - a.score || (a.entry.hskLevel || 99) - (b.entry.hskLevel || 99))
      .slice(0, limit);
  }
}

export const bilingualDict = new BilingualDictEngine();
