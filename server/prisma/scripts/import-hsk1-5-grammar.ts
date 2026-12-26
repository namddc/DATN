import { PrismaClient } from '@prisma/client';
import fs from 'fs';
import path from 'path';
import { pinyin as toPinyin } from 'pinyin-pro';

const prisma = new PrismaClient();

const NEW_HSK_2025_GRAMMAR_BASE =
  'https://raw.githubusercontent.com/krmanik/HSK-3.0/main/New%20HSK%20(2025)/HSK%20Grammar/json/HSK%20';
const CHINESE_GRAMMAR_CSV_BASE =
  'https://raw.githubusercontent.com/krmanik/Chinese-Grammar/master/CSV%20Files%20HSK1%20-%20HSK6/hsk';
const HSK4_PATTERNS_URL =
  'https://raw.githubusercontent.com/Make-dream-clear/hsk4-mock-exam/main/data/grammar-patterns.json';

interface RawHsk2025Grammar {
  类别?: string;
  类别名称?: string;
  细目?: string;
  语法内容?: string;
}

interface CsvSentenceRow {
  level: number;
  hanzi: string;
  pinyin: string;
  en: string;
  formula: string;
  title: string;
}

interface Hsk4PatternEntry {
  slug: string;
  pattern_cn: string;
  type_cn?: string;
  summary?: string;
  structure?: string;
  compare_note?: string;
  examples?: Array<{ cn: string; py: string; en: string }>;
}

interface VocabEntry {
  hanzi: string;
  pinyin: string;
  meaning: string;
  pos: string;
  hskLevel: number;
  exampleHanzi: string;
  examplePinyin: string;
  exampleVi: string;
}

interface ExamQuestionLite {
  level: number;
  prompt: string;
  audioText: string | null;
  explain: string;
}

export interface NormalizedGrammarLesson {
  slug: string;
  title: string;
  hskLevel: number;
  summary: string;
  formula: string;
  notesJson: string[];
  examplesJson: Array<{ hanzi: string; pinyin: string; vi: string }>;
  quizzesJson: Array<{ q: string; options: string[]; answer: number; explain: string }>;
}

// ============================================================================
// Từ điển Việt hóa 100% thuật ngữ Ngữ pháp HSK 3.0 (Bản 2025)
// ============================================================================
const CAT_VI: Record<string, string> = {
  语素: 'Hình vị',
  词类: 'Từ loại',
  短语: 'Cụm từ',
  句子成分: 'Thành phần câu',
  句子的类型: 'Loại câu & Kiểu câu',
  动作的态: 'Thể của hành động',
  特殊表达法: 'Cách diễn đạt đặc biệt',
  固定格式: 'Cấu trúc cố định'
};

const SUBCAT_VI: Record<string, string> = {
  前缀: 'Tiền tố',
  后缀: 'Hậu tố',
  名词: 'Danh từ',
  动词: 'Động từ',
  代词: 'Đại từ',
  数词: 'Số từ',
  量词: 'Lượng từ',
  副词: 'Phó từ',
  介词: 'Giới từ',
  连词: 'Liên từ',
  助词: 'Trợ từ',
  叹词: 'Thán từ',
  形容词: 'Tính từ',
  结构类型: 'Loại kết cấu cụm từ',
  主语: 'Chủ ngữ',
  谓语: 'Vị ngữ',
  宾语: 'Tân ngữ',
  定语: 'Định ngữ',
  状语: 'Trạng ngữ',
  补语: 'Bổ ngữ',
  句型: 'Mẫu câu cơ bản',
  句类: 'Kiểu câu theo mục đích',
  特殊句型: 'Mẫu câu đặc biệt',
  特殊句式: 'Cấu trúc câu đặc biệt',
  复句: 'Câu phức',
  数的表达法: 'Cách diễn đạt số lượng',
  数的表示法: 'Cách biểu đạt số đếm',
  时间表示法: 'Cách biểu đạt thời gian',
  功能类型: 'Loại chức năng cụm từ',
  固定短语: 'Cụm từ cố định'
};

const DETAIL_VI: Record<string, string> = {
  方位名词: 'Danh từ phương vị',
  能愿动词: 'Động từ năng nguyện',
  离合词: 'Động từ ly hợp',
  疑问代词: 'Đại từ nghi vấn',
  人称代词: 'Đại từ nhân xưng',
  指示代词: 'Đại từ chỉ thị',
  名量词: 'Danh lượng từ',
  时量词: 'Lượng từ thời gian',
  动量词: 'Động lượng từ',
  程度副词: 'Phó từ mức độ',
  范围副词: 'Phó từ phạm vi',
  时间副词: 'Phó từ thời gian',
  频率副词: 'Phó từ tần suất',
  关联副词: 'Phó từ liên kết',
  否定副词: 'Phó từ phủ định',
  语气副词: 'Phó từ ngữ khí',
  情态副词: 'Phó từ tình thái',
  方式副词: 'Phó từ phương thức',
  '引出时间、处所': 'Giới từ chỉ thời gian, nơi chốn',
  引出对象: 'Giới từ chỉ đối tượng',
  '引出方向、路径': 'Giới từ chỉ phương hướng, lộ trình',
  引出原因: 'Giới từ chỉ nguyên nhân',
  '引出目的、原因': 'Giới từ chỉ mục đích, nguyên nhân',
  '引出施事、受事': 'Giới từ chỉ chủ thể, đối tượng chịu tác động',
  '引出凭借、依据': 'Giới từ chỉ căn cứ, phương tiện',
  连接词语或短语: 'Liên từ nối từ ngữ / cụm từ',
  连接词或短语: 'Liên từ nối từ / cụm từ',
  连接词或者短语: 'Liên từ nối từ hoặc cụm từ',
  连接词或词组: 'Liên từ nối từ hoặc tổ hợp từ',
  连接分句或者句子: 'Liên từ nối vế câu / câu',
  连接分句或句子: 'Liên từ nối phân câu hoặc câu',
  结构助词: 'Trợ từ kết cấu',
  动态助词: 'Trợ từ động thái',
  语气助词: 'Trợ từ ngữ khí',
  其他助词: 'Trợ từ khác',
  基本结构类型: 'Kết cấu cụm từ cơ bản',
  其他结构类型: 'Kết cấu cụm từ mở rộng',
  名词性短语: 'Cụm danh từ',
  动词性短语: 'Cụm động từ',
  形容词性短语: 'Cụm tính từ',
  四字格: 'Thành ngữ 4 chữ',
  其他: 'Khác',
  '其 他': 'Khác',
  数量补语1: 'Bổ ngữ số lượng (Phần 1)',
  数量补语2: 'Bổ ngữ số lượng (Phần 2)',
  数量补语3: 'Bổ ngữ số lượng (Phần 3)',
  结果补语1: 'Bổ ngữ kết quả (Phần 1)',
  结果补语2: 'Bổ ngữ kết quả (Phần 2)',
  趋向补语1: 'Bổ ngữ xu hướng (Phần 1)',
  趋向补语2: 'Bổ ngữ xu hướng (Phần 2)',
  趋向补语3: 'Bổ ngữ xu hướng (Phần 3)',
  状态补语1: 'Bổ ngữ trạng thái (Phần 1)',
  状态补语2: 'Bổ ngữ trạng thái (Phần 2)',
  可能补语1: 'Bổ ngữ khả năng (Phần 1)',
  可能补语2: 'Bổ ngữ khả năng (Phần 2)',
  程度补语1: 'Bổ ngữ trình độ (Phần 1)',
  程度补语2: 'Bổ ngữ trình độ (Phần 2)',
  单句: 'Câu đơn',
  陈述句: 'Câu trần thuật',
  疑问句: 'Câu nghi vấn',
  祈使句: 'Câu cầu khiến',
  感叹句: 'Câu cảm thán',
  反问句1: 'Câu hỏi tu từ (Phần 1)',
  反问句2: 'Câu hỏi tu từ (Phần 2)',
  '“是”字句1': 'Câu chữ 是 (Phần 1)',
  '“是”字句2': 'Câu chữ 是 (Phần 2)',
  '“有”字句1': 'Câu chữ 有 (Phần 1)',
  '“有”字句2': 'Câu chữ 有 (Phần 2)',
  '“有”字句3': 'Câu chữ 有 (Phần 3)',
  存现句1: 'Câu tồn hiện (Phần 1)',
  存现句2: 'Câu tồn hiện (Phần 2)',
  存现句3: 'Câu tồn hiện (Phần 3)',
  连动句1: 'Câu liên động (Phần 1)',
  连动句2: 'Câu liên động (Phần 2)',
  连动句3: 'Câu liên động (Phần 3)',
  双宾语句1: 'Câu hai tân ngữ (Phần 1)',
  双宾语句2: 'Câu hai tân ngữ (Phần 2)',
  比较句1: 'Câu so sánh (Phần 1)',
  比较句2: 'Câu so sánh (Phần 2)',
  比较句3: 'Câu so sánh (Phần 3)',
  比较句4: 'Câu so sánh (Phần 4)',
  '“是……的”句1': 'Câu nhấn mạnh 是……的 (Phần 1)',
  '“是……的”句2': 'Câu nhấn mạnh 是……的 (Phần 2)',
  兼语句1: 'Câu kiêm ngữ (Phần 1)',
  兼语句2: 'Câu kiêm ngữ (Phần 2)',
  '“把”字句1': 'Câu chữ 把 (Phần 1)',
  '“把”字句2': 'Câu chữ 把 (Phần 2)',
  '“把”字句3': 'Câu chữ 把 (Phần 3)',
  被动句1: 'Câu bị động (Phần 1)',
  被动句2: 'Câu bị động (Phần 2)',
  被动句3: 'Câu bị động (Phần 3)',
  重动句: 'Câu lặp động từ',
  双重否定句: 'Câu phủ định kép',
  不用关联词语的复句: 'Câu phức không dùng liên từ',
  并列复句: 'Câu phức đẳng lập',
  选择复句: 'Câu phức lựa chọn',
  转折复句: 'Câu phức chuyển ngoặt',
  因果复句: 'Câu phức nhân quả',
  紧缩复句: 'Câu phức rút gọn',
  承接复句: 'Câu phức tiếp nối',
  递进复句: 'Câu phức tăng tiến',
  假设复句: 'Câu phức giả thiết',
  条件复句: 'Câu phức điều kiện',
  目的复句: 'Câu phức mục đích',
  让步复句: 'Câu phức nhượng bộ',
  完成态: 'Thể hoàn thành (了)',
  变化态: 'Thể biến hóa (了)',
  进行态: 'Thể đang diễn ra (在 / 正在 / 呢)',
  持续态: 'Thể tiếp diễn (着)',
  经历态: 'Thể từng trải (过)',
  动词重叠: 'Lặp lại động từ',
  形容词重叠: 'Lặp lại tính từ',
  量词重叠: 'Lặp lại lượng từ'
};

function translateTerm(
  rawCat: string,
  rawSub: string,
  rawDetail: string
): { catVi: string; subVi: string; detailVi: string; displayLabel: string } {
  const catVi = CAT_VI[rawCat] || rawCat || 'Ngữ pháp';
  const subVi = SUBCAT_VI[rawSub] || rawSub || catVi;
  const detailTrim = rawDetail.trim();
  const detailVi = detailTrim ? DETAIL_VI[detailTrim] || detailTrim : '';
  const displayLabel = detailVi || subVi || catVi;
  return { catVi, subVi, detailVi, displayLabel };
}

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQ && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQ = !inQ;
      }
    } else if (ch === ',' && !inQ) {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

function makePinyin(hanzi: string): string {
  const cleaned = hanzi.trim();
  if (!cleaned) return '';
  return toPinyin(cleaned, { toneType: 'symbol', type: 'string' })
    .replace(/\s+([,.;!?，。？！；：])/g, '$1')
    .trim();
}

function extractKeywords(content: string): string[] {
  // Bỏ nhãn phân mục dạng （1）...： hoặc 1. và tách các mục
  const cleaned = content
    .replace(/（\d+）[^：:]*[：:]/g, '、')
    .replace(/\(\d+\)[^：:]*[：:]/g, '、')
    .replace(/[（(]一[）)]/g, '一')
    .replace(/\d+$/g, '');

  const parts = cleaned
    .split(/[、，,;；\s/]+/)
    .map((p) =>
      p
        .replace(/[0-9]+$/g, '')
        .replace(/^[—\-]+|[—\-]+$/g, '')
        .trim()
    )
    .filter((p) => /[\u4e00-\u9fff]/.test(p) && p.length <= 14);

  const tokens: string[] = [];
  for (const part of parts) {
    // Tách mẫu cặp như "尽管……但是……" -> lấy mảnh Hán tự
    if (part.includes('…') || part.includes('...')) {
      const subParts = part
        .split(/[….]+/)
        .map((s) => s.trim())
        .filter((s) => /[\u4e00-\u9fff]/.test(s));
      tokens.push(...subParts);
    }
    if (!tokens.includes(part)) tokens.push(part);
  }
  return tokens;
}

function buildFormulaFromGrammar(
  rawCat: string,
  rawSub: string,
  rawDetail: string,
  content: string,
  matchedCsvFormula?: string,
  matchedPatternFormula?: string
): string {
  if (matchedPatternFormula?.trim()) return matchedPatternFormula.trim();
  if (matchedCsvFormula?.trim()) return matchedCsvFormula.trim();

  const shortContent =
    content.length > 52 ? `${content.slice(0, 50).trim()}...` : content.trim();

  if (rawCat === '语素') {
    return rawSub === '前缀'
      ? `Tiền tố (${shortContent}) + Danh từ / Số từ`
      : `Danh từ / Đại từ + Hậu tố (${shortContent})`;
  }
  if (rawCat === '词类') {
    if (rawSub === '副词') return `Chủ ngữ + [${shortContent}] + Vị ngữ (Động từ / Tính từ)`;
    if (rawSub === '介词') return `Chủ ngữ + [${shortContent}] + Tân ngữ + Động từ`;
    if (rawSub === '连词') return `Vế 1 / Thành phần A + [${shortContent}] + Vế 2 / Thành phần B`;
    if (rawSub === '助词') return `Thành phần chính + [${shortContent}]`;
    if (rawSub === '量词') return `Số từ / Đại từ chỉ thị + [${shortContent}] + Danh từ`;
    if (rawSub === '能愿动词' || rawDetail === '能愿动词')
      return `Chủ ngữ + [${shortContent}] + Động từ (+ Tân ngữ)`;
    if (rawSub === '代词') return `[${shortContent}] (thay thế người / vật / nơi chốn / hỏi)`;
    return `Mẫu sử dụng ${SUBCAT_VI[rawSub] || rawSub}: ${shortContent}`;
  }
  if (rawCat === '动作的态') {
    if (rawDetail.includes('重叠')) return `V + V / V + 一 + V (hoặc AA / AABB với tính từ)`;
    if (rawDetail === '完成态') return `Chủ ngữ + Động từ + 了 (+ Tân ngữ)`;
    if (rawDetail === '进行态') return `Chủ ngữ + 在 / 正在 + Động từ (+ 呢)`;
    if (rawDetail === '持续态') return `Chủ ngữ + Động từ + 着 (+ Tân ngữ)`;
    if (rawDetail === '经历态') return `Chủ ngữ + Động từ + 过 (+ Tân ngữ)`;
    return `${DETAIL_VI[rawDetail] || rawDetail}: ${shortContent}`;
  }
  if (rawDetail.includes('“把”字句')) return 'Chủ ngữ + 把 + Tân ngữ (xác định) + Động từ + Thành phần khác';
  if (rawDetail.includes('被动句')) return 'Đối tượng + 被 / 叫 / 让 + Chủ thể (+ Động từ + Thành phần khác)';
  if (rawDetail.includes('比较句')) return 'A + 比 / 没有 / 跟……一样 + B + Tính từ / Động từ';
  if (rawDetail.includes('“是……的”')) return 'Chủ ngữ + 是 + [Thời gian / Nơi chốn / Phương thức] + Động từ + 的';
  if (rawDetail.includes('存现句')) return 'Từ chỉ nơi chốn + Động từ + 着 / 了 + Danh từ (không xác định)';
  if (rawDetail.includes('复句')) return `Liên từ / Cấu trúc (${shortContent}) nối 2 vế câu`;
  return `${shortContent}`;
}

function formatViHint(enText: string, keywords: string[], vocabMap: Map<string, VocabEntry>): string {
  const glosses = keywords
    .map((k) => {
      const v = vocabMap.get(k);
      return v ? `${k}: ${v.meaning}` : '';
    })
    .filter(Boolean)
    .slice(0, 3);
  const glossStr = glosses.length ? ` [Từ khóa: ${glosses.join(' · ')}]` : '';
  return enText ? `${enText}${glossStr}` : `Ví dụ thực tế chuẩn HSK.${glossStr}`;
}

async function main() {
  console.log('[HSK Grammar Import] Fetching New HSK (2025) official grammar + AllSet examples...');

  const [hsk2025RawArr, csvRawArr, hsk4PatternsRes] = await Promise.all([
    Promise.all(
      [1, 2, 3, 4, 5].map(async (lv) => {
        const r = await fetch(`${NEW_HSK_2025_GRAMMAR_BASE}${lv}.json`);
        if (!r.ok) throw new Error(`Không tải được HSK ${lv}.json (HTTP ${r.status})`);
        return { level: lv, items: (await r.json()) as RawHsk2025Grammar[] };
      })
    ),
    Promise.all(
      [1, 2, 3, 4, 5].map(async (lv) => {
        const r = await fetch(`${CHINESE_GRAMMAR_CSV_BASE}${lv}.csv`);
        if (!r.ok) throw new Error(`Không tải được CSV hsk${lv}.csv (HTTP ${r.status})`);
        return { level: lv, text: await r.text() };
      })
    ),
    fetch(HSK4_PATTERNS_URL)
  ]);

  const hsk4Patterns: Hsk4PatternEntry[] = hsk4PatternsRes.ok
    ? ((await hsk4PatternsRes.json()) as Hsk4PatternEntry[])
    : [];

  // Parse CSV sentences (4,726 rows)
  const csvRowsByLevel = new Map<number, CsvSentenceRow[]>();
  const allCsvRows: CsvSentenceRow[] = [];
  for (const { level, text } of csvRawArr) {
    const rows: CsvSentenceRow[] = [];
    for (const line of text.split(/\r?\n/)) {
      if (!line.trim()) continue;
      const cols = parseCsvLine(line);
      const hanzi = (cols[1] || '').trim();
      const pinyin = (cols[2] || '').trim();
      const en = (cols[3] || '').trim();
      const formula = (cols[5] || '').replace(/::/g, '').trim();
      const title = (cols[7] || '').trim();
      if (!hanzi || hanzi.length < 3) continue;
      const row = { level, hanzi, pinyin, en, formula, title };
      rows.push(row);
      allCsvRows.push(row);
    }
    csvRowsByLevel.set(level, rows);
  }

  // Load local vocab (4,039 words) & exams (3,612 questions)
  const vocabPath = path.resolve(__dirname, '../data/hsk1-5.json');
  const vocabList: VocabEntry[] = fs.existsSync(vocabPath)
    ? (JSON.parse(fs.readFileSync(vocabPath, 'utf8')) as VocabEntry[])
    : [];
  const vocabMap = new Map<string, VocabEntry>();
  const vocabWithExample: VocabEntry[] = [];
  for (const v of vocabList) {
    if (!vocabMap.has(v.hanzi)) vocabMap.set(v.hanzi, v);
    if (v.exampleHanzi.trim().length >= 4) vocabWithExample.push(v);
  }

  const examsPath = path.resolve(__dirname, '../data/hsk1-5-exams.json');
  const examQuestions: ExamQuestionLite[] = [];
  if (fs.existsSync(examsPath)) {
    const rawExams = JSON.parse(fs.readFileSync(examsPath, 'utf8')) as Array<{
      level: number;
      questions: Array<{ prompt: string; audioText: string | null; explain: string }>;
    }>;
    for (const ex of rawExams) {
      for (const q of ex.questions || []) {
        const sent = (q.audioText || q.prompt || '').trim();
        if (sent && /[\u4e00-\u9fff]{4,}/.test(sent) && !sent.includes('____')) {
          examQuestions.push({
            level: ex.level,
            prompt: q.prompt,
            audioText: q.audioText,
            explain: q.explain
          });
        }
      }
    }
  }

  const lessons: NormalizedGrammarLesson[] = [];

  for (const { level, items } of hsk2025RawArr) {
    const levelCsv = csvRowsByLevel.get(level) || [];
    const levelVocabs = vocabList.filter((v) => v.hskLevel === level);

    for (let idx = 0; idx < items.length; idx++) {
      const raw = items[idx];
      const rawCat = (raw['类别'] || '').trim();
      const rawSub = (raw['类别名称'] || '').trim();
      const rawDetail = (raw['细目'] || '').trim();
      const content = (raw['语法内容'] || '').trim();

      const { catVi, subVi, detailVi, displayLabel } = translateTerm(rawCat, rawSub, rawDetail);
      const keywords = extractKeywords(content);
      const shortContent =
        content.length > 38 ? `${content.slice(0, 36).trim()}...` : content;
      const numCode = String(idx + 1).padStart(3, '0');
      const slug = `hsk${level}-2025-${numCode}`;
      const title = `HSK ${level} · ${displayLabel}: ${shortContent}`;

      // Match HSK 4 curated grammar patterns if any keyword overlaps
      const matchedPattern = hsk4Patterns.find((p) =>
        keywords.some((kw) => kw.length >= 1 && p.pattern_cn.includes(kw))
      );

      // Collect examples prioritizing: (1) local vocab with VI examples, (2) matched HSK4 patterns, (3) AllSet CSV same level -> all levels, (4) exam sentences
      const examples: Array<{ hanzi: string; pinyin: string; vi: string }> = [];
      const seenHanzi = new Set<string>();
      let matchedCsvFormula = '';

      const addExample = (hanzi: string, pinyin: string, vi: string) => {
        const cleanHz = hanzi.replace(/\s+/g, '').trim();
        if (!cleanHz || seenHanzi.has(cleanHz) || cleanHz.length < 3 || cleanHz.length > 85) return;
        seenHanzi.add(cleanHz);
        examples.push({
          hanzi: hanzi.trim(),
          pinyin: (pinyin || makePinyin(hanzi)).trim(),
          vi: vi.trim()
        });
      };

      // Priority 1: Local vocab examples containing keyword
      for (const kw of keywords) {
        if (examples.length >= 2) break;
        const hitVocab = vocabWithExample.find(
          (v) => v.exampleHanzi.includes(kw) && !seenHanzi.has(v.exampleHanzi.replace(/\s+/g, ''))
        );
        if (hitVocab) {
          addExample(
            hitVocab.exampleHanzi,
            hitVocab.examplePinyin || makePinyin(hitVocab.exampleHanzi),
            hitVocab.exampleVi || `${hitVocab.hanzi}: ${hitVocab.meaning}`
          );
        }
      }

      // Priority 2: HSK 4 curated pattern examples
      if (matchedPattern && examples.length < 3) {
        for (const ex of matchedPattern.examples || []) {
          if (examples.length >= 3) break;
          addExample(ex.cn, ex.py, formatViHint(ex.en, keywords, vocabMap));
        }
      }

      // Priority 3: AllSet CSV sentences matching keyword (same level first, then all levels)
      const cleanKws = keywords.filter((k) => k.length >= 1 && !/^[一二三四五六七八九十零]+$/.test(k) || keywords.length <= 2);
      for (const pool of [levelCsv, allCsvRows]) {
        if (examples.length >= 3) break;
        for (const row of pool) {
          if (examples.length >= 3) break;
          const matchKw = cleanKws.find(
            (kw) =>
              (kw.length >= 1 && !kw.includes('…') && row.hanzi.includes(kw)) ||
              (kw.length >= 1 && row.formula.includes(kw))
          );
          if (matchKw) {
            if (!matchedCsvFormula && row.formula) matchedCsvFormula = row.formula;
            addExample(row.hanzi, row.pinyin, formatViHint(row.en, keywords, vocabMap));
          }
        }
      }

      // Priority 4: Exam authentic Chinese sentences containing keyword
      if (examples.length < 2) {
        for (const eq of examQuestions) {
          if (examples.length >= 3) break;
          const text = (eq.audioText || eq.prompt).split('\n')[0].trim();
          if (keywords.some((kw) => !kw.includes('…') && text.includes(kw))) {
            addExample(text, makePinyin(text), `Ngữ cảnh đề thi HSK ${eq.level}: ${eq.explain}`);
          }
        }
      }

      // Priority 5: Deterministic fallback using same-level CSV or clean structured sentence
      if (examples.length === 0) {
        const kw = keywords.find((k) => !k.includes('…')) || '汉语';
        const fallbackRow = levelCsv[(idx * 7) % Math.max(1, levelCsv.length)];
        if (fallbackRow) {
          if (!matchedCsvFormula && fallbackRow.formula) matchedCsvFormula = fallbackRow.formula;
          addExample(
            fallbackRow.hanzi,
            fallbackRow.pinyin,
            formatViHint(fallbackRow.en, keywords, vocabMap)
          );
        } else {
          const synth = `在Hàn ngữ hiện đại, chúng ta dùng "${kw}" trong giao tiếp.`;
          addExample(`这个句子使用了“${kw}”这个语法点。`, makePinyin(`这个句子使用了“${kw}”这个语法点。`), synth);
        }
      }
      if (examples.length === 1) {
        const secondRow = levelCsv[(idx * 13 + 5) % Math.max(1, levelCsv.length)];
        if (secondRow) {
          addExample(secondRow.hanzi, secondRow.pinyin, formatViHint(secondRow.en, keywords, vocabMap));
        }
      }

      const formula = buildFormulaFromGrammar(
        rawCat,
        rawSub,
        rawDetail,
        content,
        matchedCsvFormula,
        matchedPattern?.structure
      );

      const summary = `Thuộc nhóm "${catVi} → ${subVi}${
        detailVi ? ` → ${detailVi}` : ''
      }" theo Đề cương Ngữ pháp HSK 3.0 (Bản 2025) cấp độ HSK ${level}. Trọng tâm nắm vững: ${content}.`;

      const notesJson = [
        `Phân loại đề cương HSK 3.0 (2025): ${catVi} — ${subVi}${detailVi ? ` (${detailVi})` : ''}.`,
        matchedPattern?.compare_note
          ? `Lưu ý phân biệt: ${matchedPattern.compare_note}`
          : `Nội dung trọng tâm cần ghi nhớ: ${content}.`,
        `Nên luyện nói to các câu ví dụ kết hợp đặt 2–3 câu mới để ghi nhớ trật tự thành phần trong câu.`
      ];

      // Build 2 Mini-Quizzes (4 options A-D, deterministic index, Vietnamese explain)
      const quizzesJson: Array<{ q: string; options: string[]; answer: number; explain: string }> =
        [];

      // Quiz 1: Identify structure / keyword belonging to this grammar point
      const mainTargetKw = keywords[0] || content.slice(0, 12);
      const distractorPool = items
        .filter((_, j) => j !== idx)
        .map((it) => extractKeywords(it['语法内容'] || '')[0] || (it['语法内容'] || '').slice(0, 10))
        .filter((k) => k && k !== mainTargetKw);
      const uniqueDistractors = Array.from(new Set(distractorPool));
      const d1 = uniqueDistractors[(idx * 3) % Math.max(1, uniqueDistractors.length)] || '虽然……但是……';
      const d2 = uniqueDistractors[(idx * 3 + 7) % Math.max(1, uniqueDistractors.length)] || '不仅……而且……';
      const d3 = uniqueDistractors[(idx * 3 + 13) % Math.max(1, uniqueDistractors.length)] || '除了……以外';

      const ans1 = idx % 4;
      const q1Opts = [d1, d2, d3];
      q1Opts.splice(ans1, 0, mainTargetKw);
      quizzesJson.push({
        q: `Thành phần nào sau đây thuộc chủ điểm "${displayLabel}" (HSK ${level})?`,
        options: q1Opts.map((o, i) => `${String.fromCharCode(65 + i)}. ${o}`),
        answer: ans1,
        explain: `"${mainTargetKw}" thuộc nhóm ${displayLabel} (${content}) ở cấp độ HSK ${level}.`
      });

      // Quiz 2: Cloze on example sentence OR choose valid sentence
      const exWithKw = examples.find((e) =>
        keywords.some((kw) => kw.length >= 1 && !kw.includes('…') && e.hanzi.includes(kw))
      );
      const matchedKwForCloze = exWithKw
        ? keywords.find((kw) => kw.length >= 1 && !kw.includes('…') && exWithKw.hanzi.includes(kw))
        : undefined;

      if (exWithKw && matchedKwForCloze) {
        const blankSent = exWithKw.hanzi.replace(matchedKwForCloze, '_____');
        const ans2 = (idx + 1) % 4;
        const cDistractors = levelVocabs
          .filter((v) => v.hanzi !== matchedKwForCloze && v.hanzi.length <= 3)
          .slice(idx % 20, (idx % 20) + 3)
          .map((v) => v.hanzi);
        while (cDistractors.length < 3) {
          cDistractors.push(['很', '都', '了'][cDistractors.length]);
        }
        const q2Opts = [...cDistractors];
        q2Opts.splice(ans2, 0, matchedKwForCloze);
        quizzesJson.push({
          q: `Chọn từ/cấu trúc thích hợp điền vào chỗ trống: "${blankSent}"`,
          options: q2Opts.map((o, i) => `${String.fromCharCode(65 + i)}. ${o}`),
          answer: ans2,
          explain: `Câu hoàn chỉnh là "${exWithKw.hanzi}" (${exWithKw.vi}).`
        });
      } else {
        const ans2 = (idx + 2) % 4;
        const sampleEx = examples[0];
        const fake1 = `我每天${sampleEx.hanzi.slice(0, 2)}很喜欢了昨天。`;
        const fake2 = `把东西在桌子放了没。`;
        const fake3 = `因为太忙，所以但是我去不了。`;
        const q2Opts = [fake1, fake2, fake3];
        q2Opts.splice(ans2, 0, sampleEx.hanzi);
        quizzesJson.push({
          q: `Chọn câu sử dụng ĐÚNG ngữ pháp "${displayLabel}" (HSK ${level}):`,
          options: q2Opts.map((o, i) => `${String.fromCharCode(65 + i)}. ${o}`),
          answer: ans2,
          explain: `"${sampleEx.hanzi}" (${sampleEx.pinyin}) là câu đúng ngữ pháp: ${sampleEx.vi}.`
        });
      }

      lessons.push({
        slug,
        title,
        hskLevel: level,
        summary,
        formula,
        notesJson,
        examplesJson: examples,
        quizzesJson
      });
    }
  }

  const outDir = path.resolve(__dirname, '../data');
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, 'hsk1-5-grammar.json');
  fs.writeFileSync(outPath, JSON.stringify(lessons, null, 2), 'utf8');
  console.log(`[HSK Grammar Import] Saved ${lessons.length} normalized grammar lessons to ${outPath}`);

  let upserted = 0;
  for (const lesson of lessons) {
    await prisma.grammarLesson.upsert({
      where: { slug: lesson.slug },
      update: {
        title: lesson.title,
        hskLevel: lesson.hskLevel,
        summary: lesson.summary,
        formula: lesson.formula,
        notesJson: lesson.notesJson,
        examplesJson: lesson.examplesJson,
        quizzesJson: lesson.quizzesJson
      },
      create: {
        slug: lesson.slug,
        title: lesson.title,
        hskLevel: lesson.hskLevel,
        summary: lesson.summary,
        formula: lesson.formula,
        notesJson: lesson.notesJson,
        examplesJson: lesson.examplesJson,
        quizzesJson: lesson.quizzesJson
      }
    });
    upserted++;
  }

  const counts = await prisma.grammarLesson.groupBy({
    by: ['hskLevel'],
    _count: { _all: true },
    orderBy: { hskLevel: 'asc' }
  });
  const total = await prisma.grammarLesson.count();
  console.log(`[HSK Grammar Import] Done! Upserted=${upserted}, Total GrammarLessons in DB=${total}:`);
  for (const c of counts) {
    console.log(`  HSK ${c.hskLevel}: ${c._count._all} chủ điểm`);
  }
}

main()
  .catch((err) => {
    console.error('[HSK Grammar Import] Failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
