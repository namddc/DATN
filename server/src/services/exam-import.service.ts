import OpenAI from 'openai';
import mammoth from 'mammoth';
import { pinyin as generatePinyin } from 'pinyin-pro';
import * as XLSX from 'xlsx';
import { env } from '../config/env';

// pdf-parse v1.1.1 ships CommonJS export
// eslint-disable-next-line @typescript-eslint/no-var-requires
const pdfParse: (buf: Buffer) => Promise<{ text: string; numpages?: number }> = require('pdf-parse');

export interface CanonicalExamQuestion {
  orderIndex: number;
  part: string;
  questionType: 'choice' | 'writing' | 'speaking';
  prompt: string;
  audioText: string | null;
  audioUrl: string | null;
  imageUrl: string | null;
  pinyin: string | null;
  options: string[];
  optionImages: Array<string | null> | null;
  correctIndex: number;
  answerText: string | null;
  explain: string;
}

export interface NormalizedExamPreview {
  title: string;
  level: number;
  durationMin: number;
  description: string;
  questions: CanonicalExamQuestion[];
  availableExams?: Array<{ index: number; title: string; level: number; questionCount: number }>;
  selectedExamIndex?: number;
  report: {
    sourceFormat: string;
    parserUsed: 'structured' | 'text-rules' | 'ai-assisted';
    totalQuestions: number;
    byPart: Record<string, number>;
    appliedFixes: string[];
    warnings: string[];
  };
}

interface RawQuestionInput {
  part?: unknown;
  questionType?: unknown;
  type?: unknown;
  prompt?: unknown;
  question?: unknown;
  audioText?: unknown;
  audio?: unknown;
  audioUrl?: unknown;
  imageUrl?: unknown;
  pinyin?: unknown;
  options?: unknown;
  optionsJson?: unknown;
  optionImages?: unknown;
  optionImagesJson?: unknown;
  correctIndex?: unknown;
  answer?: unknown;
  answerText?: unknown;
  explain?: unknown;
  explanation?: unknown;
}

interface RawExamInput {
  title?: string;
  level?: number;
  durationMin?: number;
  description?: string;
  questions: RawQuestionInput[];
}

export const HSK_STANDARD_DURATION: Record<number, number> = {
  1: 40,
  2: 55,
  3: 95,
  4: 105,
  5: 120,
  6: 135
};

const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'] as const;

function sanitizeMediaUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^https?:\/\/[^\s]+$/i.test(trimmed) || /^\/[^\s]+$/.test(trimmed)) {
    return trimmed.slice(0, 600);
  }
  return null;
}

function detectHskLevelFromText(text: string): number | null {
  const m = text.match(/HSK\s*3\.0[^0-9]{0,16}(?:Cấp(?:\s*độ)?\s*)?([1-6])(?![0-9])/i) ||
    text.match(/HSK\s*[-–—:_]?\s*([1-6])(?![0-9])/i) ||
    text.match(/Cấp(?:\s*độ)?\s*([1-6])(?![0-9])/i) ||
    text.match(/([一二三四五六])级/);
  if (!m) return null;
  const zhMap: Record<string, number> = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6 };
  const n = zhMap[m[1]] ?? Number(m[1]);
  return Number.isInteger(n) && n >= 1 && n <= 6 ? n : null;
}

function detectDurationFromText(text: string): number | null {
  const m = text.match(/(?:thời\s*(?:lượng|gian)|时间)\s*[:：]?\s*(\d{2,3})\s*(?:phút|分钟|min)/i) ||
    text.match(/\b(\d{2,3})\s*(?:phút|分钟)\b/i);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isInteger(n) && n >= 10 && n <= 180 ? n : null;
}

function canonicalizePartAndType(
  rawPart: string,
  rawType: string,
  prompt: string,
  optionsCount: number,
  hasAudio: boolean
): { part: string; questionType: 'choice' | 'writing' | 'speaking'; rank: number } {
  const pLower = `${rawPart}`.trim().toLowerCase();
  const tLower = `${rawType}`.trim().toLowerCase();
  const promptLower = `${prompt}`.toLowerCase();

  const isSpeaking =
    tLower === 'speaking' ||
    tLower === 'noi' ||
    tLower === 'nói' ||
    /(?:thi\s*nói|luyện\s*nói|speaking|口语|口试|hskk|听后重复|nhắc\s*lại)/i.test(pLower) ||
    /(?:听后重复|bấm\s*micro\s*nói|trình\s*bày\s*quan\s*điểm)/i.test(promptLower);

  if (isSpeaking) {
    const cleanPart = rawPart.trim().startsWith('Thi Nói HSK 3.0')
      ? rawPart.trim()
      : /(?:重复|nhắc\s*lại|repeat)/i.test(`${rawPart} ${prompt}`)
      ? 'Thi Nói HSK 3.0 · Nghe nhắc lại'
      : 'Thi Nói HSK 3.0 · Trả lời & Trình bày';
    return { part: cleanPart, questionType: 'speaking', rank: 4 };
  }

  const isWriting =
    tLower === 'writing' ||
    tLower === 'viet' ||
    tLower === 'viết' ||
    /(?:^|\b)(?:viết|writing|书写|写作|看拼音写汉字|完成句子|写短文|组句)(?:\b|$)/i.test(pLower) ||
    (optionsCount < 2 && /(?:看拼音写汉字|sắp\s*xếp|viết\s*(?:câu|đoạn|bài)|写一句话|写一篇短文)/i.test(promptLower));

  if (isWriting) {
    let cleanPart = 'Viết';
    if (rawPart.trim().startsWith('Viết ·')) {
      cleanPart = rawPart.trim();
    } else if (/(?:看拼音写汉字|pinyin)/i.test(`${rawPart} ${prompt}`)) {
      cleanPart = 'Viết · 看拼音写汉字';
    } else if (/(?:短文|đoạn\s*văn|bài\s*luận|100字|200字|80字)/i.test(`${rawPart} ${prompt}`)) {
      cleanPart = 'Viết · 写短文';
    } else if (/(?:看图|造句|组句|完成句子|sắp\s*xếp)/i.test(`${rawPart} ${prompt}`)) {
      cleanPart = 'Viết · Hoàn thành câu';
    }
    return { part: cleanPart, questionType: 'writing', rank: 3 };
  }

  const isListening =
    /(?:nghe|listening|听力|录音|听句子|听对话)/i.test(pLower) ||
    (hasAudio && !/(?:đọc|reading|阅读)/i.test(pLower)) ||
    /(?:听录音|听句子|听对话|nghe\s*đoạn|nghe\s*hội\s*thoại)/i.test(promptLower);

  if (isListening) {
    return { part: 'Nghe hiểu', questionType: 'choice', rank: 1 };
  }

  return { part: 'Đọc hiểu', questionType: 'choice', rank: 2 };
}

function stripOptionPrefix(opt: string): string {
  return opt
    .trim()
    .replace(/^[（(]?\s*[A-Fa-f1-6]\s*[)）.、:：\-]\s*/, '')
    .trim();
}

function formatCanonicalOption(opt: string, idx: number): string {
  const letter = OPTION_LETTERS[idx] || String(idx + 1);
  const body = stripOptionPrefix(opt);
  return `${letter}. ${body || opt.trim()}`;
}

function normalizeChoiceCorrectIndex(raw: unknown, options: string[]): { index: number; inferredDefault: boolean } {
  if (options.length === 0) return { index: 0, inferredDefault: false };

  if (typeof raw === 'number' && Number.isInteger(raw)) {
    if (raw >= 0 && raw < options.length) return { index: raw, inferredDefault: false };
    if (raw >= 1 && raw <= options.length) return { index: raw - 1, inferredDefault: false };
    return { index: 0, inferredDefault: true };
  }

  const s = String(raw ?? '').trim();
  if (!s) return { index: 0, inferredDefault: true };

  // Check True/False symbols
  if (/^(?:✓|✔|√|对|正确|一致|đúng|true|t)$/i.test(s)) {
    const idx = options.findIndex((o) => /(?:一致|正确|对|đúng|true)/i.test(o));
    return { index: idx >= 0 ? idx : 0, inferredDefault: false };
  }
  if (/^(?:✗|✘|×|错|错误|不一致|sai|false|f)$/i.test(s)) {
    const idx = options.findIndex((o) => /(?:不一致|错误|错|sai|false)/i.test(o));
    return { index: idx >= 0 ? idx : Math.min(1, options.length - 1), inferredDefault: false };
  }

  // Single letter A-F or "A." / "(B)"
  const letterMatch = s.match(/^[（(]?\s*([A-Fa-f])\s*[)）.、:：]?$/);
  if (letterMatch) {
    const idx = letterMatch[1].toUpperCase().charCodeAt(0) - 65;
    if (idx >= 0 && idx < options.length) return { index: idx, inferredDefault: false };
  }

  // Numeric string
  if (/^\d+$/.test(s)) {
    const n = Number(s);
    if (n >= 0 && n < options.length) return { index: n, inferredDefault: false };
    if (n >= 1 && n <= options.length) return { index: n - 1, inferredDefault: false };
  }

  // Match option text directly
  const cleanTarget = stripOptionPrefix(s).toLowerCase();
  const textIdx = options.findIndex((o) => stripOptionPrefix(o).toLowerCase() === cleanTarget);
  if (textIdx >= 0) return { index: textIdx, inferredDefault: false };

  return { index: 0, inferredDefault: true };
}

function extractChineseScript(text: string): string | null {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  // Skip instruction-only first line if there are Chinese content lines below it
  const zhLines = lines.filter((l) => {
    const zhCount = (l.match(/[\u4e00-\u9fff]/g) || []).length;
    if (zhCount < 2) return false;
    if (/^(?:听录音|听句子|听对话|听短文|nghe\s|chọn\s|đọc\s)/i.test(l) && lines.length > 1) {
      return false;
    }
    return true;
  });

  const picked = (zhLines.length > 0 ? zhLines : lines).join(' ').trim();
  const totalZh = (picked.match(/[\u4e00-\u9fff]/g) || []).length;
  return totalZh >= 2 ? picked.slice(0, 600) : null;
}

function buildSafePinyin(chineseSource: string): string | null {
  const zhChars = (chineseSource.match(/[\u4e00-\u9fff]/g) || []).length;
  if (zhChars < 2 || chineseSource.length > 360) return null;
  try {
    // Only generate pinyin from clean Chinese lines (avoid turning Vietnamese instructions into messy tokens)
    const chineseSegments = chineseSource.match(/[\u4e00-\u9fff0-9，。？！、；：“”‘’（）\sA-Za-z:：]+/g);
    const target = (chineseSegments || [])
      .map((s) => s.trim())
      .filter((s) => (s.match(/[\u4e00-\u9fff]/g) || []).length >= 2)
      .join(' ');
    if (!target) return null;
    const py = generatePinyin(target, { toneType: 'symbol', type: 'string', v: true }).trim();
    return py ? py.slice(0, 800) : null;
  } catch {
    return null;
  }
}

export function normalizeExamToHsk30(
  raw: RawExamInput,
  meta: {
    fileName: string;
    sourceFormat: string;
    parserUsed: 'structured' | 'text-rules' | 'ai-assisted';
    overrideLevel?: number;
    availableExams?: Array<{ index: number; title: string; level: number; questionCount: number }>;
    selectedExamIndex?: number;
  }
): NormalizedExamPreview {
  const appliedFixes = new Set<string>();
  const warnings: string[] = [];

  const combinedMetaText = `${meta.fileName} ${raw.title || ''} ${raw.description || ''}`;
  const detectedLevel =
    meta.overrideLevel ??
    (raw.level && raw.level >= 1 && raw.level <= 6 ? raw.level : null) ??
    detectHskLevelFromText(combinedMetaText) ??
    2;

  const durationMin =
    raw.durationMin && raw.durationMin >= 5 && raw.durationMin <= 180
      ? raw.durationMin
      : detectDurationFromText(combinedMetaText) ?? HSK_STANDARD_DURATION[detectedLevel] ?? 55;

  let optionFormattedCount = 0;
  let audioExtractedCount = 0;
  let pinyinGeneratedCount = 0;
  let explainFilledCount = 0;
  let defaultAnswerCount = 0;
  let skippedInvalidCount = 0;

  interface RankedQuestion {
    rank: number;
    originalPos: number;
    q: CanonicalExamQuestion;
  }

  const ranked: RankedQuestion[] = [];

  raw.questions.slice(0, 200).forEach((item, idx) => {
    const prompt = String(item.prompt ?? item.question ?? '').trim();
    if (!prompt) {
      skippedInvalidCount++;
      return;
    }

    const rawOptsArr: string[] = Array.isArray(item.options)
      ? item.options.map((o) => String(o ?? '').trim()).filter(Boolean)
      : Array.isArray(item.optionsJson)
      ? item.optionsJson.map((o) => String(o ?? '').trim()).filter(Boolean)
      : typeof item.options === 'string'
      ? item.options
          .split(/\s*\|\s*|\r?\n+/)
          .map((s) => s.trim())
          .filter(Boolean)
      : [];

    const rawAudioText = String(item.audioText ?? item.audio ?? '').trim() || null;
    const audioUrl = sanitizeMediaUrl(item.audioUrl);
    const imageUrl = sanitizeMediaUrl(item.imageUrl);
    const rawOptImages = Array.isArray(item.optionImages)
      ? item.optionImages
      : Array.isArray(item.optionImagesJson)
      ? item.optionImagesJson
      : null;
    const optionImages = rawOptImages
      ? rawOptImages.map((u) => sanitizeMediaUrl(u))
      : null;

    const { part, questionType, rank } = canonicalizePartAndType(
      String(item.part ?? ''),
      String(item.questionType ?? item.type ?? ''),
      prompt,
      rawOptsArr.length,
      Boolean(rawAudioText || audioUrl)
    );

    let finalOptions: string[] = [];
    let finalCorrectIndex = 0;
    let finalAnswerText: string | null = item.answerText ? String(item.answerText).trim() || null : null;

    if (questionType === 'choice') {
      let choicePool = rawOptsArr.slice(0, 6);
      // Support True/False questions without explicit options list
      if (choicePool.length < 2) {
        if (/(?:判断|一致|对错|đúng\s*\/?\s*sai|true\s*\/?\s*false)/i.test(prompt)) {
          choicePool = ['一致', '不一致'];
          appliedFixes.add('Tự bổ sung cặp đáp án Đúng/Sai chuẩn cho câu dạng phán đoán');
        } else {
          // Convert optionless question to writing instead of dropping learner data!
          const fallbackAns = finalAnswerText || choicePool[0] || String(item.answer ?? '').trim() || null;
          ranked.push({
            rank: 3,
            originalPos: idx,
            q: {
              orderIndex: idx + 1,
              part: 'Viết',
              questionType: 'writing',
              prompt,
              audioText: rawAudioText,
              audioUrl,
              imageUrl,
              pinyin: String(item.pinyin ?? '').trim() || null,
              options: fallbackAns ? [fallbackAns] : [],
              optionImages: null,
              correctIndex: 0,
              answerText: fallbackAns,
              explain:
                String(item.explain ?? item.explanation ?? '').trim() ||
                (fallbackAns ? `Đáp án tham khảo: ${fallbackAns}` : 'Đáp án tham khảo theo khung HSK 3.0.')
            }
          });
          appliedFixes.add('Tự chuyển câu hỏi tự luận không có phương án lựa chọn sang dạng Viết');
          return;
        }
      }

      const formatted = choicePool.map((opt, i) => {
        const canonical = formatCanonicalOption(opt, i);
        if (canonical !== opt.trim()) optionFormattedCount++;
        return canonical;
      });
      finalOptions = formatted;

      const corr = normalizeChoiceCorrectIndex(item.correctIndex ?? item.answer, formatted);
      finalCorrectIndex = corr.index;
      if (corr.inferredDefault && item.correctIndex === undefined && item.answer === undefined) {
        defaultAnswerCount++;
      }
    } else {
      // Writing or Speaking: align strictly with existing DB convention
      if (!finalAnswerText) {
        const fromAns = String(item.answer ?? '').trim();
        finalAnswerText = fromAns || rawOptsArr[0] || null;
      }
      finalOptions = finalAnswerText ? [finalAnswerText] : [];
      finalCorrectIndex = 0;
    }

    // Ensure Listening & Speaking Repeat questions have audioText for Studio Neural TTS
    let finalAudioText = rawAudioText;
    if (!finalAudioText && !audioUrl && (part === 'Nghe hiểu' || part.includes('Nghe nhắc lại'))) {
      const extracted = extractChineseScript(questionType === 'speaking' && finalAnswerText ? finalAnswerText : prompt);
      if (extracted) {
        finalAudioText = extracted;
        audioExtractedCount++;
      }
    }

    // Auto-fill tone-marked Pinyin for HSK 1-2 or Speaking when missing
    let finalPinyin = String(item.pinyin ?? '').trim() || null;
    if (!finalPinyin && (detectedLevel <= 2 || questionType === 'speaking')) {
      const srcForPinyin = finalAudioText || (questionType === 'speaking' && finalAnswerText ? finalAnswerText : prompt);
      const generated = buildSafePinyin(srcForPinyin);
      if (generated) {
        finalPinyin = generated;
        pinyinGeneratedCount++;
      }
    }

    // Ensure non-empty explanation
    let finalExplain = String(item.explain ?? item.explanation ?? '').trim();
    if (!finalExplain) {
      if (questionType === 'choice' && finalOptions[finalCorrectIndex]) {
        finalExplain = `Đáp án đúng là ${finalOptions[finalCorrectIndex]}.`;
      } else if (finalAnswerText) {
        finalExplain = `Đáp án tham khảo: ${finalAnswerText}`;
      } else {
        finalExplain = 'Đáp án tham khảo theo cấu trúc đề mô phỏng HSK 3.0.';
      }
      explainFilledCount++;
    }

    ranked.push({
      rank,
      originalPos: idx,
      q: {
        orderIndex: idx + 1,
        part,
        questionType,
        prompt,
        audioText: finalAudioText,
        audioUrl,
        imageUrl,
        pinyin: finalPinyin,
        options: finalOptions,
        optionImages: optionImages && optionImages.some(Boolean) ? optionImages : null,
        correctIndex: finalCorrectIndex,
        answerText: finalAnswerText,
        explain: finalExplain
      }
    });
  });

  if (ranked.length === 0) {
    throw new Error('Không trích xuất được câu hỏi hợp lệ nào từ file này.');
  }

  // Sort strictly into canonical HSK 3.0 section order: Nghe hiểu -> Đọc hiểu -> Viết -> Thi Nói HSK 3.0
  let reordered = false;
  for (let i = 1; i < ranked.length; i++) {
    if (ranked[i].rank < ranked[i - 1].rank) {
      reordered = true;
      break;
    }
  }
  ranked.sort((a, b) => (a.rank !== b.rank ? a.rank - b.rank : a.originalPos - b.originalPos));

  const questions: CanonicalExamQuestion[] = ranked.map((entry, idx) => ({
    ...entry.q,
    orderIndex: idx + 1
  }));

  const byPart: Record<string, number> = {};
  for (const q of questions) {
    byPart[q.part] = (byPart[q.part] || 0) + 1;
  }

  if (reordered) {
    appliedFixes.add('Đã sắp xếp lại thứ tự câu hỏi chuẩn HSK 3.0: Nghe hiểu → Đọc hiểu → Viết → Thi Nói');
  }
  if (optionFormattedCount > 0) {
    appliedFixes.add(`Đã ép chuẩn định dạng đáp án A. / B. / C. / D. cho ${optionFormattedCount} lựa chọn`);
  }
  if (audioExtractedCount > 0) {
    appliedFixes.add(`Đã tự trích nội dung nghe (audioText) cho ${audioExtractedCount} câu để phát giọng đọc Studio TTS`);
  }
  if (pinyinGeneratedCount > 0) {
    appliedFixes.add(`Đã tự bổ sung Pinyin có dấu thanh cho ${pinyinGeneratedCount} câu hỏi`);
  }
  if (explainFilledCount > 0) {
    appliedFixes.add(`Đã tự hoàn thiện phần giải thích đáp án cho ${explainFilledCount} câu còn trống`);
  }
  if (appliedFixes.size === 0) {
    appliedFixes.add('File đã khớp chuẩn cấu trúc HSK 3.0 của hệ thống (đã xác thực toàn bộ trường dữ liệu)');
  }

  if (defaultAnswerCount > 0) {
    warnings.push(
      `Có ${defaultAnswerCount} câu trắc nghiệm chưa ghi rõ đáp án đúng trong file (đang tạm đặt là A — bạn có thể chỉnh lại trong Split Editor sau khi lưu).`
    );
  }
  if (skippedInvalidCount > 0) {
    warnings.push(`Đã bỏ qua ${skippedInvalidCount} dòng trống hoặc không có nội dung câu hỏi.`);
  }

  const baseName = meta.fileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
  const finalTitle =
    raw.title?.trim() ||
    (baseName.length >= 3
      ? `Đề thi thử HSK ${detectedLevel} — ${baseName}`
      : `Đề thi thử mô phỏng HSK 3.0 — Cấp độ ${detectedLevel}`);

  const partSummaryText = Object.entries(byPart)
    .map(([p, c]) => `${c} ${p}`)
    .join(' + ');
  const finalDescription =
    raw.description?.trim() ||
    `Đề thi thử mô phỏng theo cấu trúc HSK 3.0 Cấp ${detectedLevel} gồm ${questions.length} câu (${partSummaryText}).`;

  return {
    title: finalTitle.slice(0, 160),
    level: detectedLevel,
    durationMin,
    description: finalDescription.slice(0, 600),
    questions,
    availableExams: meta.availableExams,
    selectedExamIndex: meta.selectedExamIndex,
    report: {
      sourceFormat: meta.sourceFormat,
      parserUsed: meta.parserUsed,
      totalQuestions: questions.length,
      byPart,
      appliedFixes: Array.from(appliedFixes),
      warnings
    }
  };
}

// ============================================================================
// CSV / EXCEL TABULAR PARSER
// ============================================================================
function parseCsvRows(raw: string): string[][] {
  const text = raw.replace(/^\uFEFF/, '');
  // Auto-detect delimiter (; vs ,) from first line
  const firstLine = text.split(/\r?\n/)[0] || '';
  const delim =
    (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ';' : ',';

  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delim) {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(field.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      field = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(field.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  row.push(field.trim());
  if (row.some((c) => c.length > 0)) rows.push(row);
  return rows;
}

function parseTabularRows(rows: string[][]): RawExamInput | null {
  if (rows.length < 2) return null;

  // Locate header row within first 5 rows
  let headerRowIdx = -1;
  let headers: string[] = [];
  for (let i = 0; i < Math.min(5, rows.length); i++) {
    const candidate = rows[i].map((c) => c.trim().toLowerCase());
    const hasPromptCol = candidate.some((h) =>
      ['prompt', 'question', 'cauhoi', 'câu hỏi', 'đề bài', 'nội dung', '题目', '问题', '题干'].includes(h)
    );
    if (hasPromptCol) {
      headerRowIdx = i;
      headers = candidate;
      break;
    }
  }

  if (headerRowIdx < 0) return null;

  const col = (aliases: string[]) => {
    for (const key of aliases) {
      const idx = headers.indexOf(key.toLowerCase());
      if (idx >= 0) return idx;
    }
    return -1;
  };

  const idxPart = col(['part', 'section', 'phan', 'phần', 'kỹ năng', 'ky nang', '题型', '部分']);
  const idxType = col(['questiontype', 'type', 'loai', 'loại', 'dạng câu', '类型']);
  const idxPrompt = col(['prompt', 'question', 'cauhoi', 'câu hỏi', 'đề bài', 'nội dung', '题目', '问题', '题干']);
  const idxPinyin = col(['pinyin', 'phiên âm', 'phien am', '拼音']);
  const idxAudio = col(['audiotext', 'audio', 'script', 'nghe', 'bài nghe', '录音', '听力文本']);
  const idxAudioUrl = col(['audiourl', 'link audio', 'file audio']);
  const idxImageUrl = col(['imageurl', 'image', 'hình ảnh', '图片']);
  const idxOptionsAll = col(['options', 'choices', 'lựa chọn', '选项']);
  const idxOptA = col(['optiona', 'option a', 'a', 'opt1', 'đáp án a', '选项a', 'a.']);
  const idxOptB = col(['optionb', 'option b', 'b', 'opt2', 'đáp án b', '选项b', 'b.']);
  const idxOptC = col(['optionc', 'option c', 'c', 'opt3', 'đáp án c', '选项c', 'c.']);
  const idxOptD = col(['optiond', 'option d', 'd', 'opt4', 'đáp án d', '选项d', 'd.']);
  const idxCorrect = col(['correctindex', 'correct', 'answer', 'dapan', 'đáp án', 'đáp án đúng', '答案', '正确答案']);
  const idxAnsText = col(['answertext', 'sampleanswer', 'dapanmau', 'đáp án mẫu', '参考答案']);
  const idxExplain = col(['explain', 'explanation', 'giaithich', 'giải thích', '解析']);

  const questions: RawQuestionInput[] = [];
  for (let r = headerRowIdx + 1; r < rows.length; r++) {
    const row = rows[r];
    const get = (idx: number) => (idx >= 0 && idx < row.length ? String(row[idx] ?? '').trim() : '');
    const prompt = get(idxPrompt);
    if (!prompt) continue;

    let options: string[] = [get(idxOptA), get(idxOptB), get(idxOptC), get(idxOptD)].filter(Boolean);
    if (options.length === 0 && idxOptionsAll >= 0) {
      const rawAll = get(idxOptionsAll);
      if (rawAll) {
        options = rawAll
          .split(/\s*\|\s*|\r?\n+|(?=\b[A-D][.、)])/i)
          .map((s) => s.trim())
          .filter(Boolean);
      }
    }

    questions.push({
      part: get(idxPart) || undefined,
      questionType: get(idxType) || undefined,
      prompt,
      pinyin: get(idxPinyin) || undefined,
      audioText: get(idxAudio) || undefined,
      audioUrl: get(idxAudioUrl) || undefined,
      imageUrl: get(idxImageUrl) || undefined,
      options,
      correctIndex: get(idxCorrect) || undefined,
      answerText: get(idxAnsText) || undefined,
      explain: get(idxExplain) || undefined
    });
  }

  return questions.length > 0 ? { questions } : null;
}

// ============================================================================
// DETERMINISTIC TEXT EXAM PARSER (WORD / PDF / TXT / MD)
// ============================================================================
function parseAnswerKeyMap(text: string): Map<number, string> {
  const map = new Map<number, string>();
  const keySectionMatch = text.match(
    /(?:^|\n)\s*(?:参考答案|标准答案|Đáp\s*án\s*(?:tham\s*khảo|chi\s*tiết|cuối\s*đề)?|Answer\s*Key)\s*[:：]?\s*((?:\n|\s)*\d{1,3}\s*[.、:：)\-–—][\s\S]*)$/i
  );
  if (!keySectionMatch) return map;
  const block = keySectionMatch[1];

  const pairRe = /(?:^|[\s,;，；|])(\d{1,3})\s*[.、:：)\-–—]\s*([A-Fa-f]|✓|✔|√|✗|✘|×|对|错|正确|错误|一致|不一致|Đúng|Sai)(?=$|[\s,;，；|])/gi;
  let m: RegExpExecArray | null;
  while ((m = pairRe.exec(block)) !== null) {
    const qNum = Number(m[1]);
    if (qNum >= 1 && qNum <= 200) {
      map.set(qNum, m[2].trim());
    }
  }
  return map;
}

function parseStructuredTextExam(rawText: string): RawExamInput {
  const normalizedText = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const footerAnswers = parseAnswerKeyMap(normalizedText);

  // Strip footer answer key block so it doesn't pollute last question
  const bodyText = normalizedText.replace(
    /\n\s*(?:参考答案|标准答案|Đáp\s*án\s*(?:tham\s*khảo|chi\s*tiết|cuối\s*đề)?|Answer\s*Key)\s*[:：]?\s*(?:\n|\s)*(?=\d{1,3}\s*[.、:：)\-–—])[\s\S]*$/i,
    ''
  );

  const lines = bodyText.split('\n').map((l) => l.trim());
  let currentPart = 'Đọc hiểu';
  let detectedTitle: string | undefined;

  for (const l of lines.slice(0, 6)) {
    if (l && l.length >= 4 && l.length <= 120 && /(?:HSK|đề\s*thi|模拟|试卷)/i.test(l)) {
      detectedTitle = l.replace(/^#+\s*/, '').trim();
      break;
    }
  }

  interface DraftQ {
    num: number;
    part: string;
    lines: string[];
    options: string[];
    audioText?: string;
    pinyin?: string;
    answer?: string;
    explain?: string;
  }

  const drafts: DraftQ[] = [];
  let active: DraftQ | null = null;

  const sectionRe = /^(?:(?:#{1,4}\s*)?(?:Phần\s*\d+|Part\s*\d+|[一二三四五六]\s*[、.．])\s*[:：\-–—]?\s*)?(Nghe\s*hiểu|Listening|听力|Đọc\s*hiểu|Reading|阅读|Viết|Writing|书写|写作|Thi\s*Nói(?:\s*HSK\s*3\.0)?|Luyện\s*Nói|Speaking|口语|口试)\b(.*)$/i;
  const qStartRe = /^(?:Câu\s*|Question\s*|第\s*)?(\d{1,3})\s*(?:题\s*)?[.、:：)\]]\s*(.+)$/i;
  const optStartRe = /^[（(]?([A-Fa-f])[)）.、:：]\s*(.+)$/;
  const multiOptRe = /(?:^|\s)[（(]?([A-D])[)）.、:：]\s*([^A-D\n]+?)(?=(?:\s+[（(]?[A-D][)）.、:：])|$)/g;

  const flushActive = () => {
    if (active) {
      drafts.push(active);
      active = null;
    }
  };

  for (const line of lines) {
    if (!line) continue;

    // Section heading detection
    const secMatch = line.match(sectionRe);
    if (secMatch && line.length < 90 && !optStartRe.test(line)) {
      flushActive();
      const head = secMatch[1].trim();
      if (/nghe|listening|听力/i.test(head)) currentPart = 'Nghe hiểu';
      else if (/đọc|reading|阅读/i.test(head)) currentPart = 'Đọc hiểu';
      else if (/viết|writing|书写|写作/i.test(head)) currentPart = 'Viết';
      else if (/nói|speaking|口语|口试/i.test(head)) currentPart = 'Thi Nói HSK 3.0';
      continue;
    }

    // Inline metadata lines inside a question
    if (active) {
      const audioM = line.match(/^(?:Audio|Nghe|Script|Lời\s*thoại|录音|听力文本)\s*[:：]\s*(.+)$/i);
      if (audioM) {
        active.audioText = active.audioText ? `${active.audioText}\n${audioM[1].trim()}` : audioM[1].trim();
        continue;
      }
      const pyM = line.match(/^(?:Pinyin|Phiên\s*âm|拼音)\s*[:：]\s*(.+)$/i);
      if (pyM) {
        active.pinyin = pyM[1].trim();
        continue;
      }
      const ansM = line.match(/^(?:Đáp\s*án(?:\s*đúng|\s*mẫu)?|Answer|Key|答案|正确答案|参考答案)\s*[:：]\s*(.+)$/i);
      if (ansM) {
        active.answer = ansM[1].trim();
        continue;
      }
      const expM = line.match(/^(?:Giải\s*thích|Explain|Explanation|解析|Gợi\s*ý)\s*[:：]\s*(.+)$/i);
      if (expM) {
        active.explain = expM[1].trim();
        continue;
      }
    }

    // New numbered question
    const qMatch = line.match(qStartRe);
    if (qMatch) {
      const qNum = Number(qMatch[1]);
      if (qNum >= 1 && qNum <= 200) {
        flushActive();
        active = {
          num: qNum,
          part: currentPart,
          lines: [qMatch[2].trim()],
          options: []
        };
        continue;
      }
    }

    if (!active) continue;

    // Single-line multiple options: "A. 医院   B. 图书馆   C. 商店   D. 学校"
    const inlineMatches = Array.from(line.matchAll(multiOptRe));
    if (inlineMatches.length >= 2) {
      for (const m of inlineMatches) {
        active.options.push(`${m[1].toUpperCase()}. ${m[2].trim()}`);
      }
      continue;
    }

    // Single option per line: "A. 图书馆"
    const optM = line.match(optStartRe);
    if (optM) {
      active.options.push(`${optM[1].toUpperCase()}. ${optM[2].trim()}`);
      continue;
    }

    // Continuation of prompt
    if (active.options.length === 0) {
      active.lines.push(line);
    } else {
      // Append to last option if multi-line option
      active.options[active.options.length - 1] += ` ${line}`;
    }
  }
  flushActive();

  const questions: RawQuestionInput[] = drafts.map((d) => {
    const answerVal = d.answer ?? footerAnswers.get(d.num);
    const isChoice = d.options.length >= 2;
    return {
      part: d.part,
      questionType:
        d.part.startsWith('Thi Nói')
          ? 'speaking'
          : d.part.startsWith('Viết')
          ? 'writing'
          : isChoice
          ? 'choice'
          : undefined,
      prompt: d.lines.join('\n').trim(),
      audioText: d.audioText,
      pinyin: d.pinyin,
      options: d.options,
      correctIndex: isChoice ? answerVal : undefined,
      answerText: !isChoice ? answerVal : undefined,
      explain: d.explain
    };
  });

  return {
    title: detectedTitle,
    level: detectHskLevelFromText(normalizedText) ?? undefined,
    durationMin: detectDurationFromText(normalizedText) ?? undefined,
    questions
  };
}

// ============================================================================
// AI-ASSISTED FALLBACK EXTRACTOR FOR FREE-FORM WORD / PDF / TXT EXAMS
// ============================================================================
async function extractExamWithAi(rawText: string, fileName: string): Promise<RawExamInput> {
  if (!env.aiApiKey.trim()) {
    throw new Error(
      'Không nhận diện được cấu trúc câu hỏi tự động từ file văn bản này và chưa cấu hình khóa AI để phân tích tự do.'
    );
  }

  const client = new OpenAI({
    apiKey: env.aiApiKey,
    baseURL: env.aiBaseUrl,
    timeout: 45_000
  });

  const cleanText = rawText.replace(/\r\n/g, '\n').trim();
  const chunkSize = 7500;
  const chunks: string[] = [];
  for (let i = 0; i < cleanText.length && chunks.length < 3; i += chunkSize) {
    chunks.push(cleanText.slice(i, i + chunkSize));
  }

  let detectedTitle: string | undefined;
  let detectedLevel: number | undefined;
  const allQuestions: RawQuestionInput[] = [];

  for (const chunk of chunks) {
    const completion = await client.chat.completions.create({
      model: env.aiModel,
      temperature: 0.1,
      max_tokens: 4000,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content: `Bạn là chuyên gia số hóa đề thi tiếng Trung chuẩn HSK 3.0.
Hãy trích xuất TẤT CẢ câu hỏi có trong đoạn đề thi sau và trả về DUY NHẤT JSON hợp lệ theo schema:
{
  "title": "Tên bộ đề (nếu thấy)",
  "level": 1..6,
  "questions": [
    {
      "part": "Nghe hiểu" | "Đọc hiểu" | "Viết" | "Thi Nói HSK 3.0",
      "questionType": "choice" | "writing" | "speaking",
      "prompt": "Nội dung câu hỏi đầy đủ",
      "audioText": "Nội dung lời thoại tiếng Trung nếu là câu Nghe hiểu (hoặc null)",
      "pinyin": "Pinyin nếu có (hoặc null)",
      "options": ["A. ...", "B. ...", "C. ...", "D. ..."],
      "correctIndex": 0,
      "answerText": "Đáp án mẫu nếu là câu Viết/Nói (hoặc null)",
      "explain": "Giải thích ngắn gọn bằng tiếng Việt"
    }
  ]
}
Quy tắc bắt buộc:
- Giữ nguyên chữ Hán gốc, không bịa thêm câu hỏi không có trong đề.
- Nếu câu là trắc nghiệm, bắt buộc tách đủ options ["A. ...", "B. ...", ...] và xác định correctIndex chính xác (0=A, 1=B, 2=C, 3=D).
- Nếu đề có phần Đáp án cuối trang, hãy ghép đúng vào từng câu.`
        },
        {
          role: 'user',
          content: `Tên file: ${fileName}\n\nNội dung đề thi:\n${chunk}`
        }
      ]
    });

    const content = completion.choices[0]?.message?.content || '';
    const jsonMatch = content.match(/\{[\s\S]*\}/);
    if (!jsonMatch) continue;
    const parsed = JSON.parse(jsonMatch[0]);
    if (!detectedTitle && typeof parsed.title === 'string' && parsed.title.trim()) {
      detectedTitle = parsed.title.trim();
    }
    if (!detectedLevel && Number.isInteger(Number(parsed.level))) {
      const lv = Number(parsed.level);
      if (lv >= 1 && lv <= 6) detectedLevel = lv;
    }
    if (Array.isArray(parsed.questions)) {
      allQuestions.push(...parsed.questions);
    }
  }

  return {
    title: detectedTitle,
    level: detectedLevel,
    questions: allQuestions
  };
}

// ============================================================================
// MAIN ENTRYPOINT: PARSE & NORMALIZE ANY UPLOADED EXAM FILE
// ============================================================================
export const examImportService = {
  async parseAndNormalizeFile(input: {
    fileName: string;
    fileBase64: string;
    examIndex?: number;
    overrideLevel?: number;
  }): Promise<NormalizedExamPreview> {
    const cleanName = input.fileName.trim();
    const ext = cleanName.split('.').pop()?.toLowerCase() || '';
    const allowedExts = new Set(['json', 'csv', 'xlsx', 'xls', 'docx', 'pdf', 'txt', 'md']);
    if (!allowedExts.has(ext)) {
      throw Object.assign(
        new Error(
          `Định dạng ".${ext || '?'}" chưa được hỗ trợ. Vui lòng chọn file Word (.docx), PDF (.pdf), Excel (.xlsx/.xls), CSV (.csv), JSON (.json) hoặc văn bản (.txt/.md).`
        ),
        { status: 400 }
      );
    }

    const base64Body = input.fileBase64.includes(',')
      ? input.fileBase64.slice(input.fileBase64.indexOf(',') + 1)
      : input.fileBase64;
    const buffer = Buffer.from(base64Body, 'base64');
    if (buffer.length === 0) {
      throw Object.assign(new Error('File tải lên đang trống.'), { status: 400 });
    }
    if (buffer.length > 10 * 1024 * 1024) {
      throw Object.assign(new Error('File vượt quá giới hạn 10 MB.'), { status: 400 });
    }

    // 1. JSON (supports single exam object, multi-exam array like hsk1-5-exams.json, or raw questions array)
    if (ext === 'json') {
      let parsed: any;
      try {
        parsed = JSON.parse(buffer.toString('utf8').replace(/^\uFEFF/, ''));
      } catch {
        throw Object.assign(new Error('File JSON bị lỗi cú pháp, không thể đọc.'), { status: 400 });
      }

      if (Array.isArray(parsed) && parsed.length > 0 && Array.isArray(parsed[0]?.questions)) {
        const availableExams = parsed.map((ex: any, i: number) => ({
          index: i,
          title: String(ex.title || `Bộ đề #${i + 1}`),
          level: Number(ex.level) || 2,
          questionCount: Array.isArray(ex.questions) ? ex.questions.length : 0
        }));
        const chosenIdx = Math.max(0, Math.min(parsed.length - 1, input.examIndex ?? 0));
        const chosen = parsed[chosenIdx];
        return normalizeExamToHsk30(
          {
            title: chosen.title,
            level: Number(chosen.level) || undefined,
            durationMin: Number(chosen.durationMin) || undefined,
            description: chosen.description,
            questions: chosen.questions || []
          },
          {
            fileName: cleanName,
            sourceFormat: 'JSON (.json)',
            parserUsed: 'structured',
            overrideLevel: input.overrideLevel,
            availableExams: availableExams.length > 1 ? availableExams : undefined,
            selectedExamIndex: chosenIdx
          }
        );
      }

      const rawList = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.questions)
        ? parsed.questions
        : [];
      if (rawList.length === 0) {
        throw Object.assign(
          new Error('File JSON không chứa danh sách câu hỏi ("questions").'),
          { status: 400 }
        );
      }
      return normalizeExamToHsk30(
        {
          title: typeof parsed?.title === 'string' ? parsed.title : undefined,
          level: Number(parsed?.level) || undefined,
          durationMin: Number(parsed?.durationMin) || undefined,
          description: typeof parsed?.description === 'string' ? parsed.description : undefined,
          questions: rawList
        },
        {
          fileName: cleanName,
          sourceFormat: 'JSON (.json)',
          parserUsed: 'structured',
          overrideLevel: input.overrideLevel
        }
      );
    }

    // 2. CSV
    if (ext === 'csv') {
      const text = buffer.toString('utf8');
      const rows = parseCsvRows(text);
      const tabular = parseTabularRows(rows);
      if (tabular) {
        return normalizeExamToHsk30(tabular, {
          fileName: cleanName,
          sourceFormat: 'CSV (.csv)',
          parserUsed: 'structured',
          overrideLevel: input.overrideLevel
        });
      }
      throw Object.assign(
        new Error('File CSV cần có dòng tiêu đề gồm cột "prompt" (hoặc "Câu hỏi" / "题目") và ít nhất 1 câu hỏi.'),
        { status: 400 }
      );
    }

    // 3. EXCEL (.xlsx / .xls)
    if (ext === 'xlsx' || ext === 'xls') {
      const workbook = XLSX.read(buffer, { type: 'buffer' });
      let bestRows: string[][] = [];
      for (const name of workbook.SheetNames) {
        const sheet = workbook.Sheets[name];
        const rows = XLSX.utils.sheet_to_json<any[]>(sheet, { header: 1, defval: '' }) as any[][];
        const cleanRows = rows
          .map((r) => (Array.isArray(r) ? r.map((cell) => String(cell ?? '').trim()) : []))
          .filter((r) => r.some((c) => c.length > 0));
        if (cleanRows.length > bestRows.length) {
          bestRows = cleanRows;
        }
      }

      const tabular = parseTabularRows(bestRows);
      if (tabular) {
        return normalizeExamToHsk30(tabular, {
          fileName: cleanName,
          sourceFormat: `Excel (.${ext})`,
          parserUsed: 'structured',
          overrideLevel: input.overrideLevel
        });
      }

      // Fallback: flatten Excel rows as text and parse via text/AI pipeline
      const flattened = bestRows.map((r) => r.filter(Boolean).join(' ')).join('\n');
      const ruleParsed = parseStructuredTextExam(flattened);
      if (ruleParsed.questions.length >= 2) {
        return normalizeExamToHsk30(ruleParsed, {
          fileName: cleanName,
          sourceFormat: `Excel (.${ext})`,
          parserUsed: 'text-rules',
          overrideLevel: input.overrideLevel
        });
      }
      const aiParsed = await extractExamWithAi(flattened, cleanName);
      return normalizeExamToHsk30(aiParsed, {
        fileName: cleanName,
        sourceFormat: `Excel (.${ext})`,
        parserUsed: 'ai-assisted',
        overrideLevel: input.overrideLevel
      });
    }

    // 4. WORD (.docx), PDF (.pdf), TXT / MD
    let extractedText = '';
    let sourceFormat = 'Văn bản (.txt)';

    if (ext === 'docx') {
      sourceFormat = 'Word (.docx)';
      const doc = await mammoth.extractRawText({ buffer });
      extractedText = doc.value || '';
    } else if (ext === 'pdf') {
      sourceFormat = 'PDF (.pdf)';
      const pdf = await pdfParse(buffer);
      extractedText = pdf.text || '';
      if (extractedText.replace(/\s+/g, '').length < 40) {
        throw Object.assign(
          new Error(
            'File PDF này là dạng ảnh scan (không có lớp văn bản để đọc). Vui lòng dùng PDF có chữ, Word (.docx), Excel (.xlsx) hoặc JSON/CSV.'
          ),
          { status: 400 }
        );
      }
    } else {
      sourceFormat = ext === 'md' ? 'Markdown (.md)' : 'Văn bản (.txt)';
      extractedText = buffer.toString('utf8');
    }

    if (extractedText.trim().length < 15) {
      throw Object.assign(new Error('Không tìm thấy nội dung câu hỏi trong file tải lên.'), { status: 400 });
    }

    const ruleParsed = parseStructuredTextExam(extractedText);
    if (ruleParsed.questions.length >= 2) {
      return normalizeExamToHsk30(ruleParsed, {
        fileName: cleanName,
        sourceFormat,
        parserUsed: 'text-rules',
        overrideLevel: input.overrideLevel
      });
    }

    // Free-form document fallback via live Qwen AI Structuring Engine -> Canonical HSK 3.0 Normalizer
    const aiParsed = await extractExamWithAi(extractedText, cleanName);
    if (aiParsed.questions.length === 0) {
      throw Object.assign(
        new Error('Không thể nhận diện câu hỏi HSK từ file này. Hãy kiểm tra lại nội dung hoặc dùng file mẫu chuẩn.'),
        { status: 400 }
      );
    }

    return normalizeExamToHsk30(aiParsed, {
      fileName: cleanName,
      sourceFormat,
      parserUsed: 'ai-assisted',
      overrideLevel: input.overrideLevel
    });
  }
};
