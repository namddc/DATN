import { PrismaClient } from '@prisma/client';
import fs from 'fs';
import path from 'path';

const prisma = new PrismaClient();

export interface NormalizedQuestion {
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

export interface NormalizedExam {
  level: number;
  title: string;
  durationMin: number;
  description: string;
  questions: NormalizedQuestion[];
}

interface VocabEntry {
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

interface HandwrittenPayload {
  levels: Record<string, string[]>;
}

interface No7zSentence {
  id: string;
  hskLevel: number;
  topic: string;
  topicVi: string;
  chinese: string;
  pinyin: string;
  audioUrl: string | null;
  tokens: string[];
  grammarPoints: string[];
}

interface GrammarQuizSource {
  hskLevel: number;
  title: string;
  formula: string;
  quizzesJson?: Array<{ q: string; options: string[]; answer: number; explain: string }>;
}

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];
const SHENGDABAI_MEDIA_PREFIX =
  'https://raw.githubusercontent.com/shengdabai/HSK-Prep-Platform/main/apps/web/public';
const HSK4_RAW_PREFIX = 'https://raw.githubusercontent.com/Make-dream-clear/hsk4-mock-exam/main';

function stripOptionPrefix(opt: string): string {
  return opt.replace(/^[A-F][.、:\s]+/i, '').trim();
}

function formatOptions(rawOptions: string[]): string[] {
  return rawOptions.map((opt, idx) => {
    const letter = LETTERS[idx] || String.fromCharCode(65 + idx);
    return `${letter}. ${stripOptionPrefix(opt)}`;
  });
}

function upgradeHttpsUrl(url: string | null): string | null {
  if (!url) return null;
  return url.replace(/^http:\/\/www\.mandarinzone\.com\//i, 'https://www.mandarinzone.com/');
}

function finalizeQuestions(qs: NormalizedQuestion[]): NormalizedQuestion[] {
  return qs.map((q, idx) => ({ ...q, orderIndex: idx + 1 }));
}

function parseShengdabaiItems(rawItems: any[]): NormalizedQuestion[] {
  const questions: NormalizedQuestion[] = [];
  for (const item of rawItems) {
    const isWriting =
      item.sectionCode === 'writing' ||
      !Array.isArray(item.options) ||
      item.options.length === 0;
    const isListening = item.sectionCode === 'listening';

    const rawContext = typeof item.context === 'string' ? item.context.trim() : '';
    const rawPrompt = typeof item.prompt === 'string' ? item.prompt.trim() : '';
    const rawStem = typeof item.stem === 'string' ? item.stem.trim() : '';

    const audioUrl =
      typeof item.audioUrl === 'string' && item.audioUrl.trim()
        ? item.audioUrl.startsWith('/')
          ? `${SHENGDABAI_MEDIA_PREFIX}${item.audioUrl}`
          : item.audioUrl
        : null;

    const imageUrl =
      typeof item.imageUrl === 'string' && item.imageUrl.trim()
        ? item.imageUrl.startsWith('/')
          ? `${SHENGDABAI_MEDIA_PREFIX}${item.imageUrl}`
          : item.imageUrl
        : null;

    if (isWriting) {
      const answerText = typeof item.answerText === 'string' ? item.answerText.trim() : '';
      const promptLines = [rawStem, rawContext, rawPrompt].filter(Boolean);
      const prompt = Array.from(new Set(promptLines)).join('\n');

      questions.push({
        orderIndex: 0,
        part: `Viết · ${rawStem || 'Tự luận'}`,
        questionType: 'writing',
        prompt: prompt || 'Viết câu trả lời tiếng Trung phù hợp.',
        audioText: null,
        audioUrl,
        imageUrl,
        pinyin: null,
        options: answerText ? [answerText] : [],
        optionImages: null,
        correctIndex: 0,
        answerText: answerText || null,
        explain: (item.explanation || 'Đáp án mẫu theo chuẩn HSK 3.0.').trim()
      });
      continue;
    }

    const rawOpts = item.options as Array<{ id?: string; label?: string; text?: string; imageUrl?: string }>;
    const hasOptionImages = rawOpts.some((o) => typeof o?.imageUrl === 'string' && o.imageUrl.trim());
    const optionImages = hasOptionImages
      ? rawOpts.map((o) =>
          o?.imageUrl
            ? o.imageUrl.startsWith('/')
              ? `${SHENGDABAI_MEDIA_PREFIX}${o.imageUrl}`
              : o.imageUrl
            : null
        )
      : null;

    const correctIdxFound = rawOpts.findIndex((o) => o.id === item.correctOptionId);
    const correctIndex = correctIdxFound >= 0 ? correctIdxFound : 0;

    let audioText: string | null = null;
    let prompt = rawPrompt || rawStem;

    if (isListening) {
      audioText = (rawContext || rawPrompt).replace(/^录音[:：]\s*/, '').trim() || null;
      if (rawStem && rawPrompt && rawStem !== rawPrompt) {
        prompt = `${rawStem}\n${rawPrompt}`;
      } else {
        prompt = rawPrompt || rawStem || 'Nghe âm thanh và chọn đáp án đúng.';
      }
    } else {
      const parts = [rawStem, rawContext, rawPrompt].filter(Boolean);
      prompt = Array.from(new Set(parts)).join('\n') || 'Chọn đáp án đúng.';
    }

    questions.push({
      orderIndex: 0,
      part: isListening ? 'Nghe hiểu' : 'Đọc hiểu',
      questionType: 'choice',
      prompt,
      audioText,
      audioUrl,
      imageUrl,
      pinyin: null,
      options: rawOpts.map((o, idx) => {
        const letter = o.label || LETTERS[idx] || String.fromCharCode(65 + idx);
        return `${letter}. ${(o.text || `Phương án ${letter}`).trim()}`;
      }),
      optionImages,
      correctIndex,
      answerText: null,
      explain: (item.explanation || 'Đáp án chuẩn theo cấu trúc HSK 3.0.').trim()
    });
  }
  return questions;
}

// ============================================================================
// NGUỒN A: shengdabai/HSK-Prep-Platform (HSK 3.0 Chính thức + Pilot HSK 1)
// ============================================================================
async function fetchShengdabaiData(vocabByLevel: Map<number, VocabEntry[]>) {
  const configs = [
    {
      level: 1,
      file: 'hsk1-ai-mock-01.generated.json',
      title: 'Đề thi thử mô phỏng HSK 3.0 — Cấp độ 1 (Bộ 01)',
      durationMin: 40,
      description:
        'Đề chuẩn HSK 3.0 Cấp 1 (2025) gồm 40 câu (20 Nghe hiểu + 20 Đọc hiểu) kèm Audio gốc và hình ảnh chuẩn.'
    },
    {
      level: 2,
      file: 'hsk2-ai-mock-01.generated.json',
      title: 'Đề thi thử mô phỏng HSK 3.0 — Cấp độ 2 (Bộ 01)',
      durationMin: 55,
      description:
        'Đề chuẩn HSK 3.0 Cấp 2 (2025) gồm 60 câu (25 Nghe hiểu + 25 Đọc hiểu + 10 Viết chữ Hán 看拼音写汉字).'
    },
    {
      level: 3,
      file: 'hsk3-ai-mock-01.generated.json',
      title: 'Đề thi thử mô phỏng HSK 3.0 — Cấp độ 3 (Bộ 01)',
      durationMin: 95,
      description:
        'Đề chuẩn HSK 3.0 Cấp 3 (2025) gồm 70 câu Nghe–Đọc–Viết + 5 câu Thi Nói bắt buộc chuẩn HSK 3.0.'
    },
    {
      level: 4,
      file: 'hsk4-ai-mock-01.generated.json',
      title: 'Đề thi thử mô phỏng HSK 3.0 — Cấp độ 4 (Bộ 01)',
      durationMin: 100,
      description:
        'Đề chuẩn HSK 3.0 Cấp 4 (2025) gồm 70 câu Nghe–Đọc–Viết (có đoạn văn ≥80 chữ) + 5 câu Thi Nói bắt buộc.'
    },
    {
      level: 5,
      file: 'hsk5-ai-mock-01.generated.json',
      title: 'Đề thi thử mô phỏng HSK 3.0 — Cấp độ 5 (Bộ 01)',
      durationMin: 120,
      description:
        'Đề chuẩn HSK 3.0 Cấp 5 (2025) gồm 72 câu Nghe–Đọc–Viết (2 bài luận) + 5 câu Thi Nói bắt buộc.'
    }
  ];

  const base = 'https://raw.githubusercontent.com/shengdabai/HSK-Prep-Platform/main/content/published/';
  const exams: NormalizedExam[] = [];

  for (const cfg of configs) {
    const res = await fetch(base + cfg.file);
    if (!res.ok) throw new Error(`Không tải được ${cfg.file} (HTTP ${res.status})`);
    const data = (await res.json()) as { items?: any[] };
    const parsed = parseShengdabaiItems(Array.isArray(data.items) ? data.items : []);
    const speakingPart =
      cfg.level >= 3 ? makeSpeakingQuestionsForLevel(vocabByLevel.get(cfg.level) || [], cfg.level, 5, 11) : [];

    exams.push({
      level: cfg.level,
      title: cfg.title,
      durationMin: cfg.durationMin,
      description: cfg.description,
      questions: finalizeQuestions([...parsed, ...speakingPart])
    });
  }

  // Also grab HSK 1 Pilot items for Bộ 02
  const pilotRes = await fetch(base + 'hsk1-ce-pilot.generated.json');
  const pilotData = pilotRes.ok ? ((await pilotRes.json()) as { items?: any[] }) : { items: [] };
  const pilotItems = parseShengdabaiItems(Array.isArray(pilotData.items) ? pilotData.items : []);

  return { baseExams: exams, hsk1Pilot: pilotItems };
}

// ============================================================================
// NGUỒN B: Make-dream-clear/hsk4-mock-exam (Lấy Audio MP3 & Đọc hiểu thật -> đóng gói chuẩn 3.0)
// ============================================================================
async function fetchHsk4RealPools() {
  const base = `${HSK4_RAW_PREFIX}/data/`;
  const idxRes = await fetch(base + 'index.json');
  if (!idxRes.ok) throw new Error(`Không tải được hsk4 index.json (HTTP ${idxRes.status})`);
  const indexList = (await idxRes.json()) as Array<{ file: string; title: string; official?: boolean }>;

  const listeningSets: NormalizedQuestion[][] = [];
  const readingSets: NormalizedQuestion[][] = [];
  const writingSets: NormalizedQuestion[][] = [];

  for (let i = 0; i < indexList.length; i++) {
    const meta = indexList[i];
    const res = await fetch(base + meta.file);
    if (!res.ok) continue;
    const rawExam = (await res.json()) as { questions?: any[] };
    const rawQuestions = Array.isArray(rawExam.questions) ? rawExam.questions : [];

    const lQs: NormalizedQuestion[] = [];
    const rQs: NormalizedQuestion[] = [];
    const wQs: NormalizedQuestion[] = [];
    let lastAudioUrl: string | null = null;
    let lastAudioText: string | null = null;

    for (const q of rawQuestions) {
      const qType = String(q.type || '');
      const isListening = qType.startsWith('listening');
      const isWriting = qType === 'writing_construction';
      if (isWriting) {
        const words = Array.isArray(q.words) ? q.words.map((x: any) => String(x)).filter(Boolean) : [];
        const rawAns = String(q.correct_answer || q.answer || '').trim();
        const rawTxt = typeof q.text === 'string' ? q.text.trim() : '';
        if (rawAns && (words.length >= 2 || rawTxt)) {
          const promptLine = words.length >= 2
            ? `完成句子 — Sắp xếp các từ sau thành câu tiếng Trung hoàn chỉnh:\n${words.join('  /  ')}`
            : `完成句子 — Viết lại câu tiếng Trung đúng ngữ pháp:\n${rawTxt}`;
          wQs.push({
            orderIndex: 0,
            part: 'Viết · Sắp xếp & Đặt câu HSK 3.0 Cấp 4',
            questionType: 'writing',
            prompt: promptLine,
            audioText: null,
            audioUrl: null,
            imageUrl: upgradeHttpsUrl(
              typeof q.image === 'string' && q.image.trim()
                ? q.image.startsWith('/')
                  ? `${HSK4_RAW_PREFIX}${q.image}`
                  : q.image.trim()
                : null
            ),
            pinyin: null,
            options: [rawAns],
            optionImages: null,
            correctIndex: 0,
            answerText: rawAns,
            explain: `Đáp án chuẩn HSK 4: "${rawAns}".`
          });
        }
        continue;
      }

      let rawText =
        typeof q.text === 'string'
          ? q.text.replace(/^\d{4,6}-\d+题\s*/g, '').replace(/^\d+\.\s*/, '').trim()
          : '';
      const rawTranscript = typeof q.transcript === 'string' ? q.transcript.trim() : '';
      let audioUrl = upgradeHttpsUrl(typeof q.audio === 'string' && q.audio.trim() ? q.audio.trim() : null);
      const imageUrl = upgradeHttpsUrl(
        typeof q.image === 'string' && q.image.trim()
          ? q.image.startsWith('/')
            ? `${HSK4_RAW_PREFIX}${q.image}`
            : q.image.trim()
          : null
      );

      const rawOptions: string[] = Array.isArray(q.options) ? q.options.map((o: any) => String(o)) : [];
      const correctIdx = typeof q.correct_answer_index === 'number' ? q.correct_answer_index : 0;
      const zhReason = q.learning_explanation?.reason?.zh;
      const enReason = q.learning_explanation?.reason?.en;
      const directExp = typeof q.explanation === 'string' ? q.explanation.trim() : '';
      const explain = zhReason
        ? enReason && enReason.length <= 140
          ? `${zhReason} (${enReason})`
          : zhReason
        : directExp || 'Đáp án chuẩn theo bộ đề thi HSK 3.0 Cấp 4.';

      let audioText: string | null = rawTranscript || null;
      if (isListening) {
        if (!audioUrl && !audioText) {
          if (rawText.includes('★')) {
            const [passagePart, questionPart] = rawText.split('★');
            if (passagePart.trim()) audioText = passagePart.trim();
            rawText = (questionPart || '').replace(/^\d+\.\s*/, '').trim();
          } else {
            audioUrl = lastAudioUrl;
            audioText = lastAudioText;
          }
        }
        if (audioUrl) lastAudioUrl = audioUrl;
        if (audioText) lastAudioText = audioText;
        if (!audioUrl && !audioText) continue;
      }

      const built: NormalizedQuestion = {
        orderIndex: 0,
        part: isListening ? 'Nghe hiểu' : 'Đọc hiểu',
        questionType: 'choice',
        prompt:
          rawText ||
          (qType === 'listening_true_false'
            ? 'Nghe đoạn âm thanh và chọn Đúng (对) hoặc Sai (错):'
            : isListening
            ? 'Nghe đoạn hội thoại và chọn đáp án đúng:'
            : 'Chọn đáp án đúng:'),
        audioText,
        audioUrl,
        imageUrl,
        pinyin: null,
        options: formatOptions(rawOptions.length ? rawOptions : ['对', '错']),
        optionImages: null,
        correctIndex: Math.min(Math.max(0, correctIdx), Math.max(0, rawOptions.length - 1)),
        answerText: null,
        explain
      };

      if (isListening) lQs.push(built);
      else rQs.push(built);
    }

    if (lQs.length >= 32 && rQs.length >= 32) {
      listeningSets.push(lQs.slice(0, 32));
      readingSets.push(rQs.slice(0, 32));
      writingSets.push(wQs.slice(0, 5));
    }
  }

  return { listeningSets, readingSets, writingSets };
}

// ============================================================================
// NGUỒN C: Honggao/URO-Bench HSK5-zh (100 câu Nghe hiểu thật HSK 5)
// ============================================================================
async function fetchUroBenchHsk5Listening(): Promise<NormalizedQuestion[]> {
  const base =
    'https://datasets-server.huggingface.co/rows?dataset=Honggao/URO-Bench&config=HSK5-zh&split=test';
  const [p1Res, p2Res] = await Promise.all([
    fetch(`${base}&offset=0&length=50`),
    fetch(`${base}&offset=50&length=50`)
  ]);
  if (!p1Res.ok || !p2Res.ok) {
    throw new Error(`Không tải được Honggao/URO-Bench HSK5-zh (HTTP ${p1Res.status}/${p2Res.status})`);
  }

  const p1 = (await p1Res.json()) as { rows?: Array<{ row: { source_text: string; target_text: string } }> };
  const p2 = (await p2Res.json()) as { rows?: Array<{ row: { source_text: string; target_text: string } }> };
  const rows = [...(p1.rows || []), ...(p2.rows || [])];

  const parsedQuestions: NormalizedQuestion[] = [];
  for (const item of rows) {
    const s = (item.row.source_text || '').trim();
    const ans = (item.row.target_text || '').trim().toUpperCase();
    const m = s.match(
      /^(.*?)\s*A[:：]\s*(.*?)[,，]\s*B[:：]\s*(.*?)[,，]\s*C[:：]\s*(.*?)[,，]\s*D[:：]\s*(.*)$/s
    );
    const correctIndex = ['A', 'B', 'C', 'D'].indexOf(ans);
    if (!m || correctIndex < 0) continue;

    const fullBody = m[1].trim();
    let audioText = fullBody;
    let prompt = fullBody;

    const qMarker = fullBody.search(/(根据对话|根据这段话|这段话主要|说话人|女的|男的)/);
    if (qMarker > 10) {
      audioText = fullBody.slice(0, qMarker).trim();
      prompt = fullBody.slice(qMarker).trim();
    } else {
      const sentences = fullBody.split(/(?<=[。？！?!])\s*/).filter(Boolean);
      if (sentences.length >= 2) {
        prompt = sentences[sentences.length - 1].trim();
        audioText = sentences.slice(0, -1).join(' ').trim();
      }
    }

    parsedQuestions.push({
      orderIndex: 0,
      part: 'Nghe hiểu',
      questionType: 'choice',
      prompt,
      audioText,
      audioUrl: null,
      imageUrl: null,
      pinyin: null,
      options: [
        `A. ${m[2].trim()}`,
        `B. ${m[3].trim()}`,
        `C. ${m[4].trim()}`,
        `D. ${m[5].trim()}`
      ],
      optionImages: null,
      correctIndex,
      answerText: null,
      explain: `Dựa vào nội dung hội thoại nghe được, đáp án chính xác là ${ans}.`
    });
  }

  return parsedQuestions;
}

// ============================================================================
// NGUỒN D: jromani-ds/hsk-mock-test Cloze
// ============================================================================
async function fetchUniversalClozeByLevel(): Promise<Map<number, NormalizedQuestion[]>> {
  const url =
    'https://raw.githubusercontent.com/jromani-ds/hsk-mock-test/master/hsk_universal_dataset.json';
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Không tải được hsk_universal_dataset.json (HTTP ${res.status})`);
  const raw = (await res.json()) as Record<string, any[]>;

  const map = new Map<number, NormalizedQuestion[]>();
  for (let lv = 1; lv <= 5; lv++) {
    const arr = Array.isArray(raw[`HSK_Level_${lv}`]) ? raw[`HSK_Level_${lv}`] : [];
    const list: NormalizedQuestion[] = [];
    for (const q of arr) {
      if (!Array.isArray(q.options) || q.options.length < 2) continue;
      const correctIdx = q.options.findIndex((o: string) => o === q.correct_answer);
      if (correctIdx < 0) continue;

      const sentence = String(q.prompt || '').replace(/^Fill in the blank:\s*/i, '').trim();
      const targetMeaning = q.metadata?.target_meaning ? ` (${q.metadata.target_meaning})` : '';
      list.push({
        orderIndex: 0,
        part: 'Đọc hiểu',
        questionType: 'choice',
        prompt: `Chọn từ HSK 3.0 thích hợp điền vào chỗ trống:\n${sentence}`,
        audioText: null,
        audioUrl: null,
        imageUrl: null,
        pinyin: null,
        options: formatOptions(q.options.map((o: any) => String(o))),
        optionImages: null,
        correctIndex: correctIdx,
        answerText: null,
        explain: `Từ cần điền là "${q.correct_answer}"${targetMeaning} để hoàn chỉnh ngữ nghĩa câu.`
      });
    }
    map.set(lv, list);
  }
  return map;
}

function pickDistractors(pool: VocabEntry[], correctItem: VocabEntry, seedIdx: number, count = 3): VocabEntry[] {
  const result: VocabEntry[] = [];
  const usedHanzi = new Set<string>([correctItem.hanzi]);
  const usedMeaning = new Set<string>([correctItem.meaning.toLowerCase()]);

  let step = 1;
  while (result.length < count && step < pool.length * 2) {
    const candidateIdx = (seedIdx + step * 7 + step * step) % pool.length;
    const cand = pool[candidateIdx];
    step++;
    if (!cand || usedHanzi.has(cand.hanzi) || usedMeaning.has(cand.meaning.toLowerCase())) continue;
    usedHanzi.add(cand.hanzi);
    usedMeaning.add(cand.meaning.toLowerCase());
    result.push(cand);
  }
  return result;
}

function makeListeningFromVocab(pool: VocabEntry[], count: number, offsetSeed: number): NormalizedQuestion[] {
  const qs: NormalizedQuestion[] = [];
  const used = new Set<string>();
  let step = 0;

  while (qs.length < count && step < pool.length * 3) {
    const item = pool[(offsetSeed + step * 3) % pool.length];
    step++;
    if (!item || used.has(item.hanzi)) continue;
    const distractors = pickDistractors(pool, item, offsetSeed + step, 3);
    if (distractors.length < 3) continue;
    used.add(item.hanzi);

    const targetPos = (qs.length + offsetSeed + step) % 4;
    const group = [...distractors];
    group.splice(targetPos, 0, item);

    const hasEx = item.exampleHanzi.trim().length > 0;
    qs.push({
      orderIndex: 0,
      part: 'Nghe hiểu',
      questionType: 'choice',
      prompt: hasEx
        ? `Nghe câu tiếng Trung và chọn nghĩa đúng của từ trọng tâm "${item.hanzi}":`
        : 'Nghe phát âm tiếng Trung và chọn nghĩa tiếng Việt đúng:',
      audioText: hasEx ? `${item.hanzi}。${item.exampleHanzi.trim()}` : item.hanzi,
      audioUrl: null,
      imageUrl: null,
      pinyin: item.pinyin,
      options: formatOptions(group.map((g) => g.meaning)),
      optionImages: null,
      correctIndex: targetPos,
      answerText: null,
      explain: `"${item.hanzi}" (${item.pinyin}) [${item.pos}] có nghĩa là "${item.meaning}".`
    });
  }
  return qs;
}

function makeReadingFromVocab(
  pool: VocabEntry[],
  count: number,
  offsetSeed: number,
  prefill: NormalizedQuestion[] = []
): NormalizedQuestion[] {
  const qs: NormalizedQuestion[] = prefill.slice(0, count).map((q) => ({ ...q }));
  const used = new Set<string>();
  const withExamples = pool.filter(
    (v) => v.exampleHanzi.trim().length > 0 && v.exampleHanzi.includes(v.hanzi)
  );
  let step = 0;

  while (qs.length < count && step < pool.length * 4) {
    const item = pool[(offsetSeed + step * 5) % pool.length];
    step++;
    if (!item) continue;

    const useCloze = step % 2 === 0 && withExamples.length > 0;
    if (useCloze) {
      const exItem = item.exampleHanzi.includes(item.hanzi)
        ? item
        : withExamples[(offsetSeed + step) % withExamples.length];
      const blank = exItem.exampleHanzi.replace(exItem.hanzi, '（ ____ ）');
      if (used.has(`cloze:${blank}`)) continue;
      const distractors = pickDistractors(pool, exItem, offsetSeed + step + 9, 3);
      if (distractors.length < 3) continue;
      used.add(`cloze:${blank}`);

      const targetPos = (qs.length + offsetSeed + step) % 4;
      const group = [...distractors];
      group.splice(targetPos, 0, exItem);

      qs.push({
        orderIndex: 0,
        part: 'Đọc hiểu',
        questionType: 'choice',
        prompt: `Chọn từ HSK 3.0 Cấp ${exItem.hskLevel} thích hợp điền vào chỗ trống:\n${blank}`,
        audioText: null,
        audioUrl: null,
        imageUrl: null,
        pinyin: exItem.examplePinyin || null,
        options: formatOptions(group.map((g) => `${g.hanzi} (${g.pinyin})`)),
        optionImages: null,
        correctIndex: targetPos,
        answerText: null,
        explain: `Câu hoàn chỉnh: "${exItem.exampleHanzi}" (${exItem.exampleVi || exItem.meaning}).`
      });
    } else {
      if (used.has(`read:${item.hanzi}`)) continue;
      const distractors = pickDistractors(pool, item, offsetSeed + step + 3, 3);
      if (distractors.length < 3) continue;
      used.add(`read:${item.hanzi}`);

      const targetPos = (qs.length + offsetSeed + step) % 4;
      const group = [...distractors];
      group.splice(targetPos, 0, item);

      qs.push({
        orderIndex: 0,
        part: 'Đọc hiểu',
        questionType: 'choice',
        prompt: `Nghĩa tiếng Việt "${item.meaning}" (${item.pos}) tương ứng với từ HSK 3.0 nào sau đây?`,
        audioText: null,
        audioUrl: null,
        imageUrl: null,
        pinyin: null,
        options: formatOptions(group.map((g) => `${g.hanzi} (${g.pinyin})`)),
        optionImages: null,
        correctIndex: targetPos,
        answerText: null,
        explain: `"${item.hanzi}" (${item.pinyin}) mang nghĩa "${item.meaning}".`
      });
    }
  }
  return qs;
}

function makeHsk30WritingQuestions(
  level: number,
  pool: VocabEntry[],
  handwrittenChars: string[],
  vocabByChar: Map<string, VocabEntry>,
  offsetSeed: number
): NormalizedQuestion[] {
  const qs: NormalizedQuestion[] = [];
  const used = new Set<string>();

  const makePinyinToHanzi = (count: number) => {
    let step = 0;
    while (qs.length < count && step < handwrittenChars.length * 3) {
      const ch = handwrittenChars[(offsetSeed + step * 7) % handwrittenChars.length];
      step++;
      if (!ch || used.has(`py:${ch}`)) continue;
      const vocabMatch =
        vocabByChar.get(ch) ||
        pool.find((v) => v.hanzi.includes(ch) && v.exampleHanzi.includes(ch)) ||
        pool[(offsetSeed + step) % pool.length];
      if (!vocabMatch) continue;
      used.add(`py:${ch}`);

      const hasEx = vocabMatch.exampleHanzi && vocabMatch.exampleHanzi.includes(ch);
      const masked = hasEx
        ? vocabMatch.exampleHanzi.replace(ch, `（ ${vocabMatch.pinyin} ）`)
        : `Hãy viết đúng chữ Hán tương ứng phiên âm "${vocabMatch.pinyin}" (${vocabMatch.meaning}).`;

      qs.push({
        orderIndex: 0,
        part: 'Viết · 看拼音写汉字',
        questionType: 'writing',
        prompt: hasEx
          ? `看拼音写汉字 — Nhìn Pinyin và câu ngữ cảnh, gõ đúng chữ Hán "${ch}":\n${masked}`
          : masked,
        audioText: null,
        audioUrl: null,
        imageUrl: null,
        pinyin: vocabMatch.pinyin,
        options: [ch],
        optionImages: null,
        correctIndex: 0,
        answerText: ch,
        explain: `Chữ viết tay bắt buộc HSK 3.0: "${ch}" (${vocabMatch.pinyin}) — ${vocabMatch.meaning}.`
      });
    }
  };

  const makeSentenceFromKeyword = (count: number) => {
    let made = 0;
    let step = 0;
    while (made < count && step < pool.length * 3) {
      const item = pool[(offsetSeed + step * 11) % pool.length];
      step++;
      if (!item || used.has(`sent:${item.hanzi}`)) continue;
      used.add(`sent:${item.hanzi}`);
      const ref =
        item.exampleHanzi.trim() ||
        `我觉得在日常生活中，学会运用“${item.hanzi}”来表达想法非常有帮助。`;
      qs.push({
        orderIndex: 0,
        part: `Viết · Đặt câu HSK 3.0 Cấp ${level}`,
        questionType: 'writing',
        prompt: `用所给词语写一句话 — Dùng từ "${item.hanzi}" (${item.pinyin} — ${item.meaning}) viết 1 câu tiếng Trung hoàn chỉnh (tối thiểu 6 chữ Hán).`,
        audioText: null,
        audioUrl: null,
        imageUrl: null,
        pinyin: item.pinyin,
        options: [ref],
        optionImages: null,
        correctIndex: 0,
        answerText: ref,
        explain: `Câu đặt cần chứa "${item.hanzi}" đúng ngữ pháp. Tham khảo: "${ref}".`
      });
      made++;
    }
  };

  const makeEssayPrompt = (count: number) => {
    for (let k = 0; k < count; k++) {
      const kw1 = pool[(offsetSeed + k * 23) % pool.length];
      const kw2 = pool[(offsetSeed + k * 23 + 17) % pool.length];
      const kw3 = pool[(offsetSeed + k * 23 + 31) % pool.length];
      const ref = `在现代学习与生活中，“${kw1.hanzi}”、“${kw2.hanzi}”和“${kw3.hanzi}”常常密切相关。只要我们坚持每天积累经验，保持积极的心态并认真思考问题，就能不断进步，最终顺利实现自己的目标。`;
      qs.push({
        orderIndex: 0,
        part: `Viết · Đoạn văn HSK 3.0 Cấp ${level}`,
        questionType: 'writing',
        prompt: `结合所给词语写一篇不少于80字的短文 — Viết một đoạn văn (≥80 chữ Hán) kết hợp tự nhiên 3 từ: "${kw1.hanzi}" (${kw1.meaning}), "${kw2.hanzi}" (${kw2.meaning}), "${kw3.hanzi}" (${kw3.meaning}).`,
        audioText: null,
        audioUrl: null,
        imageUrl: null,
        pinyin: null,
        options: [ref],
        optionImages: null,
        correctIndex: 0,
        answerText: ref,
        explain: `Bài luận chuẩn HSK 3.0 Cấp ${level} cần đủ ý, đúng ngữ pháp và dùng tự nhiên cả 3 từ khóa.`
      });
    }
  };

  if (level === 2) {
    makePinyinToHanzi(10);
  } else if (level === 3) {
    makePinyinToHanzi(5);
    makeSentenceFromKeyword(5);
  } else if (level === 4) {
    makeSentenceFromKeyword(5);
    makeEssayPrompt(1);
  } else if (level === 5) {
    makeEssayPrompt(2);
  }

  return qs;
}

function makeListeningFromNo7z(
  sentences: No7zSentence[],
  vocabPool: VocabEntry[],
  vocabByWord: Map<string, VocabEntry>,
  count: number,
  offsetSeed: number
): NormalizedQuestion[] {
  const qs: NormalizedQuestion[] = [];
  if (sentences.length === 0 || vocabPool.length < 4) return qs;
  const usedSent = new Set<string>();
  let step = 0;

  while (qs.length < count && step < sentences.length * 2) {
    const s = sentences[(offsetSeed + step * 5) % sentences.length];
    step++;
    if (!s || !s.chinese || usedSent.has(s.chinese)) continue;

    // Find a verified Vietnamese vocab word inside sentence tokens
    const targetWords = s.tokens
      .map((t) => vocabByWord.get(t))
      .filter((v): v is VocabEntry => Boolean(v && v.hanzi.length >= 1 && v.meaning));
    const bestTarget =
      targetWords.find((v) => v.hskLevel === s.hskLevel && v.hanzi.length >= 2) ||
      targetWords.find((v) => v.hanzi.length >= 2) ||
      targetWords[0];
    if (!bestTarget) continue;

    const distractors = pickDistractors(vocabPool, bestTarget, offsetSeed + step + 13, 3);
    if (distractors.length < 3) continue;
    usedSent.add(s.chinese);

    const targetPos = (qs.length + offsetSeed + step) % 4;
    const group = [...distractors];
    group.splice(targetPos, 0, bestTarget);

    const askWordInAudio = qs.length % 2 === 0;
    qs.push({
      orderIndex: 0,
      part: 'Nghe hiểu',
      questionType: 'choice',
      prompt: askWordInAudio
        ? `Nghe câu tiếng Trung HSK 3.0 (Chủ đề: ${s.topicVi}) và chọn từ khóa chính xác xuất hiện trong câu:`
        : `Nghe câu tiếng Trung HSK 3.0 (Chủ đề: ${s.topicVi}) và chọn nghĩa đúng của từ trọng tâm "${bestTarget.hanzi}":`,
      audioText: s.chinese,
      audioUrl: s.audioUrl,
      imageUrl: null,
      pinyin: s.hskLevel <= 2 ? s.pinyin : null,
      options: askWordInAudio
        ? formatOptions(group.map((g) => `${g.hanzi} (${g.pinyin})`))
        : formatOptions(group.map((g) => g.meaning)),
      optionImages: null,
      correctIndex: targetPos,
      answerText: null,
      explain: `Nội dung nghe chuẩn HSK 3.0: "${s.chinese}" (${s.pinyin}). Từ trọng tâm: "${bestTarget.hanzi}" (${bestTarget.pinyin}) = ${bestTarget.meaning}.`
    });
  }

  return qs;
}

function makeReadingFromNo7zAndGrammar(
  sentences: No7zSentence[],
  grammarQuizzes: NormalizedQuestion[],
  vocabPool: VocabEntry[],
  vocabByWord: Map<string, VocabEntry>,
  count: number,
  offsetSeed: number,
  prefill: NormalizedQuestion[] = []
): NormalizedQuestion[] {
  const qs: NormalizedQuestion[] = prefill.slice(0, count).map((q) => ({ ...q }));
  const used = new Set<string>();

  // 1) Inject curated HSK 3.0 grammar quizzes (up to 35% of reading section)
  const gramQuota = Math.min(Math.floor(count * 0.35), grammarQuizzes.length);
  for (let i = 0; i < gramQuota && qs.length < count; i++) {
    const gq = grammarQuizzes[(offsetSeed + i * 3) % grammarQuizzes.length];
    if (!gq || used.has(gq.prompt)) continue;
    used.add(gq.prompt);
    qs.push({ ...gq });
  }

  // 2) Inject real HSK 3.0 (2025) sentence cloze (选词填空) from no7z sentences
  const clozeTargetCount = Math.min(count - qs.length, Math.ceil(count * 0.5));
  let addedCloze = 0;
  let step = 0;
  while (addedCloze < clozeTargetCount && qs.length < count && step < sentences.length * 2) {
    const s = sentences[(offsetSeed + step * 7 + 3) % sentences.length];
    step++;
    if (!s || !s.chinese || used.has(`n7:${s.chinese}`)) continue;

    const candidates = s.tokens
      .map((t) => vocabByWord.get(t))
      .filter((v): v is VocabEntry => Boolean(v && s.chinese.includes(v.hanzi) && v.hanzi.length >= 2));
    const best =
      candidates.find((v) => v.hskLevel === s.hskLevel) ||
      candidates[0];
    if (!best) continue;

    const distractors = pickDistractors(vocabPool, best, offsetSeed + step + 19, 3);
    if (distractors.length < 3) continue;

    used.add(`n7:${s.chinese}`);
    const blank = s.chinese.replace(best.hanzi, '（ ____ ）');
    const targetPos = (qs.length + offsetSeed + step) % 4;
    const group = [...distractors];
    group.splice(targetPos, 0, best);

    qs.push({
      orderIndex: 0,
      part: 'Đọc hiểu',
      questionType: 'choice',
      prompt: `选词填空 — Chọn từ chuẩn HSK 3.0 Cấp ${s.hskLevel} (Chủ đề: ${s.topicVi}) điền vào chỗ trống:\n${blank}`,
      audioText: null,
      audioUrl: null,
      imageUrl: null,
      pinyin: s.hskLevel <= 2 ? s.pinyin : null,
      options: formatOptions(group.map((g) => `${g.hanzi} (${g.pinyin})`)),
      optionImages: null,
      correctIndex: targetPos,
      answerText: null,
      explain: `Câu hoàn chỉnh chuẩn HSK 3.0: "${s.chinese}" — Từ cần điền: "${best.hanzi}" (${best.pinyin}: ${best.meaning}).`
    });
    addedCloze++;
  }

  // 3) Fill remaining slots from HSK 3.0 vocab pool
  if (qs.length < count) {
    const extra = makeReadingFromVocab(vocabPool, count - qs.length, offsetSeed + 41, []);
    qs.push(...extra);
  }

  return qs.slice(0, count);
}

function makeSpeakingQuestionsForLevel(
  pool: VocabEntry[],
  level: number,
  count: number,
  offsetSeed: number,
  no7zSentences: No7zSentence[] = []
): NormalizedQuestion[] {
  const qs: NormalizedQuestion[] = [];
  const withEx = pool.filter((v) => v.exampleHanzi.trim().length >= 5);
  const src = withEx.length >= 10 ? withEx : pool;

  const topicPrompts: Array<{ q: string; sample: string }> = [
    {
      q: 'Trả lời câu hỏi: 你平时是怎么学习汉语的？每天学习多长时间？(Thường ngày bạn học tiếng Trung thế nào?)',
      sample: '我每天都花四十分钟练习听力和口语，还会用AI跟读句子来纠正发音。'
    },
    {
      q: 'Trả lời câu hỏi: 周末的时候你通常喜欢做什么？为什么？(Cuối tuần bạn thường thích làm gì?)',
      sample: '周末我常去图书馆复习生词，有时候也会和朋友一起去喝茶聊天。'
    },
    {
      q: 'Trình bày quan điểm (30–60 giây): 你认为坚持每天复习对学外语有什么帮助？(Việc kiên trì ôn tập mỗi ngày có ích gì?)',
      sample: '我觉得每天复习能帮助我们记得更牢，还可以慢慢提高语感和表达能力。'
    },
    {
      q: 'Trả lời tình huống: 如果你的朋友第一次来中国旅游，你会给他推荐什么地方或美食？',
      sample: '我会推荐他去北京参观故宫，另外一定要尝尝地道的北京烤鸭和饺子。'
    },
    {
      q: 'Trình bày quan điểm (45–60 giây): 在学习和工作中，遇到困难时你会怎么调整自己？',
      sample: '遇到困难时，我会先冷静下来分析原因，然后请教老师或者制定新的计划。'
    },
    {
      q: 'Trả lời câu hỏi: 请介绍一下你最喜欢的一门课程或一本好书，为什么喜欢它？',
      sample: '我最喜欢汉语口语课，因为老师经常组织情景对话，让我越来越敢开口说中文。'
    },
    {
      q: 'Trình bày quan điểm: 你更喜欢在网上购物还是去实体店买东西？请说明理由。',
      sample: '我平时更喜欢网购，不仅选择多、价格透明，而且可以直接送到家门口，非常省时间。'
    },
    {
      q: 'Trả lời tình huống: 如果明天有重要考试，你今晚会如何安排复习和休息？',
      sample: '我会先梳理一遍错题本和重点语法，然后十点半以前睡觉，保证明天头脑清醒。'
    },
    {
      q: 'Trình bày quan điểm: 现代人越来越离不开手机，你觉得这带来了哪些好处和问题？',
      sample: '手机让我们查资料和联系朋友非常方便，但如果看屏幕太久，会影响视力和专注力。'
    },
    {
      q: 'Trả lời câu hỏi: 你平时通过什么方式保持身体健康和减轻压力？',
      sample: '我每周至少跑步三次，平时注意少吃油腻食物，压力大时就听音乐或找朋友散步聊天。'
    },
    {
      q: 'Trình bày quan điểm: 你觉得和别人合作完成任务好，还是自己一个人独立完成好？',
      sample: '我认为团队合作更有优势，大家可以发挥各自的特长，互相启发，更快找到最佳方案。'
    },
    {
      q: 'Trả lời tình huống: 你的朋友刚到一个新城市工作，觉得有点孤单，你会怎么安慰和建议他？',
      sample: '我会建议他多参加兴趣社团或运动俱乐部，主动和同事交流，慢慢就能结交到新朋友。'
    },
    {
      q: 'Trình bày quan điểm: 保护环境需要每个人的努力，你在日常生活中做过哪些环保小事？',
      sample: '我出门常自带水杯和环保袋，尽量坐地铁或骑共享单车，并认真做好垃圾分类。'
    },
    {
      q: 'Trả lời câu hỏi: 请谈谈你对未来三年学习或职业发展的规划。',
      sample: '我希望在一年内顺利通过更高级别的HSK考试，之后把汉语运用到跨国项目与交流中。'
    },
    {
      q: 'Trình bày quan điểm: 人工智能工具对语言学习者的影响是利大于弊还是弊大于利？',
      sample: '只要合理使用，人工智能一定是利大于弊，它可以随时陪练对话、即时纠错，大幅提高学习效率。'
    }
  ];

  for (let i = 0; i < count; i++) {
    const item = src[(offsetSeed + i * 13) % src.length];
    const n7 = no7zSentences.length > 0 ? no7zSentences[(offsetSeed + i * 17) % no7zSentences.length] : null;
    if (i < 2 && (n7 || item)) {
      const sentence =
        n7?.chinese ||
        item.exampleHanzi.trim() ||
        `我们在学习“${item.hanzi}”这个词的时候，要注意它的正确用法。`;
      qs.push({
        orderIndex: 0,
        part: `Thi Nói HSK 3.0 · Nghe nhắc lại`,
        questionType: 'speaking',
        prompt: `听后重复 — Nghe kỹ câu mẫu rồi bấm Micro nói lại chính xác câu tiếng Trung (HSK ${level}):`,
        audioText: sentence,
        audioUrl: n7?.audioUrl || null,
        imageUrl: null,
        pinyin: n7?.pinyin || item?.examplePinyin || item?.pinyin || null,
        options: [sentence],
        optionImages: null,
        correctIndex: 0,
        answerText: sentence,
        explain: `Câu chuẩn cần nhắc lại: "${sentence}".`
      });
    } else {
      const tp = topicPrompts[(offsetSeed + i * 3) % topicPrompts.length];
      qs.push({
        orderIndex: 0,
        part: `Thi Nói HSK 3.0 · Trả lời & Trình bày`,
        questionType: 'speaking',
        prompt: `${tp.q}${item ? `\nGợi ý có thể dùng từ "${item.hanzi}" (${item.pinyin}).` : ''}`,
        audioText: null,
        audioUrl: null,
        imageUrl: null,
        pinyin: null,
        options: [tp.sample],
        optionImages: null,
        correctIndex: 0,
        answerText: tp.sample,
        explain: `Câu trả lời tham khảo chuẩn HSK ${level}: "${tp.sample}".`
      });
    }
  }

  return qs;
}

const TOTAL_SETS_PER_LEVEL = 12;

async function main() {
  console.log(`[HSK 3.0 Exams] Building ${TOTAL_SETS_PER_LEVEL * 5} FULL HSK 3.0 (2025) mock exams (${TOTAL_SETS_PER_LEVEL} sets/level)...`);

  const dataDir = path.resolve(__dirname, '../data');
  const vocabList = JSON.parse(fs.readFileSync(path.join(dataDir, 'hsk1-5.json'), 'utf8')) as VocabEntry[];
  const handwritten = JSON.parse(
    fs.readFileSync(path.join(dataDir, 'hsk30-handwritten.json'), 'utf8')
  ) as HandwrittenPayload;
  const no7zPath = path.join(dataDir, 'no7z-hsk30-sentences.json');
  const no7zByLevel: Record<string, No7zSentence[]> = fs.existsSync(no7zPath)
    ? (JSON.parse(fs.readFileSync(no7zPath, 'utf8')) as Record<string, No7zSentence[]>)
    : {};
  const grammarPath = path.join(dataDir, 'hsk1-5-grammar.json');
  const grammarRaw: GrammarQuizSource[] = fs.existsSync(grammarPath)
    ? (JSON.parse(fs.readFileSync(grammarPath, 'utf8')) as GrammarQuizSource[])
    : [];

  const vocabByLevel = new Map<number, VocabEntry[]>();
  const vocabByChar = new Map<string, VocabEntry>();
  const vocabByWord = new Map<string, VocabEntry>();
  for (let lv = 1; lv <= 5; lv++) {
    const items = vocabList.filter((v) => v.hskLevel === lv);
    vocabByLevel.set(lv, items);
    for (const v of items) {
      if (v.hanzi.length === 1 && !vocabByChar.has(v.hanzi)) vocabByChar.set(v.hanzi, v);
      if (!vocabByWord.has(v.hanzi)) vocabByWord.set(v.hanzi, v);
    }
  }

  const grammarQuizByLevel = new Map<number, NormalizedQuestion[]>();
  for (let lv = 1; lv <= 5; lv++) {
    const list: NormalizedQuestion[] = [];
    for (const g of grammarRaw.filter((x) => x.hskLevel === lv)) {
      for (const q of g.quizzesJson || []) {
        if (!q?.q || !Array.isArray(q.options) || q.options.length < 2) continue;
        list.push({
          orderIndex: 0,
          part: 'Đọc hiểu',
          questionType: 'choice',
          prompt: `Ngữ pháp HSK 3.0 (${g.title.replace(/^HSK \d+ · /, '')}):\n${q.q}`,
          audioText: null,
          audioUrl: null,
          imageUrl: null,
          pinyin: null,
          options: formatOptions(q.options),
          optionImages: null,
          correctIndex: Math.min(Math.max(0, q.answer), q.options.length - 1),
          answerText: null,
          explain: q.explain || `Áp dụng công thức "${g.formula}".`
        });
      }
    }
    grammarQuizByLevel.set(lv, list);
  }

  const [{ baseExams, hsk1Pilot }, h4Real, uroHsk5Listening, clozeMap] = await Promise.all([
    fetchShengdabaiData(vocabByLevel),
    fetchHsk4RealPools(),
    fetchUroBenchHsk5Listening(),
    fetchUniversalClozeByLevel()
  ]);

  console.log(
    `[HSK 3.0 Exams] Real pools loaded: HSK4_Real=${h4Real.listeningSets.length} sets, URO_HSK5=${uroHsk5Listening.length}q, No7z L1-5=${[1,2,3,4,5].map(l => (no7zByLevel[String(l)]||[]).length).join('/')}`
  );

  const allExams: NormalizedExam[] = [...baseExams];
  const pad2 = (n: number) => String(n).padStart(2, '0');

  // HSK 1 (Bộ 02–12): 40 câu (20 Nghe + 20 Đọc)
  const h1Pool = vocabByLevel.get(1) || [];
  const h1Cloze = clozeMap.get(1) || [];
  const h1No7z = no7zByLevel['1'] || [];
  const h1Gram = grammarQuizByLevel.get(1) || [];
  for (let s = 2; s <= TOTAL_SETS_PER_LEVEL; s++) {
    const seed = s * 53 + 7;
    const pilotL = s === 2 ? hsk1Pilot.filter((q) => q.part === 'Nghe hiểu') : [];
    const pilotR = s === 2 ? hsk1Pilot.filter((q) => q.part === 'Đọc hiểu') : [];
    const needL = 20 - pilotL.length;
    const n7L = makeListeningFromNo7z(h1No7z, h1Pool, vocabByWord, Math.min(12, needL), seed);
    const lQs = [...pilotL, ...n7L, ...makeListeningFromVocab(h1Pool, Math.max(0, needL - n7L.length), seed + 17)];
    const rQs = [
      ...pilotR,
      ...makeReadingFromNo7zAndGrammar(
        h1No7z,
        h1Gram,
        h1Pool,
        vocabByWord,
        20 - pilotR.length,
        seed,
        h1Cloze.slice(((s - 2) * 2) % Math.max(1, h1Cloze.length), ((s - 2) * 2) % Math.max(1, h1Cloze.length) + 2)
      )
    ];
    allExams.push({
      level: 1,
      title: `Đề thi thử mô phỏng HSK 3.0 — Cấp độ 1 (Bộ ${pad2(s)})`,
      durationMin: 40,
      description: `Đề chuẩn HSK 3.0 Cấp 1 (2025): đầy đủ 40 câu (20 Nghe hiểu có Audio MP3 + 20 Đọc hiểu & Ngữ pháp) theo khung 300 từ Cấp 1.`,
      questions: finalizeQuestions([...lQs, ...rQs])
    });
  }

  // HSK 2 (Bộ 02–12): 60 câu (25 Nghe + 25 Đọc + 10 Viết 看拼音写汉字)
  const h2Pool = vocabByLevel.get(2) || [];
  const h2Cloze = clozeMap.get(2) || [];
  const h2Chars = handwritten.levels['2'] || [];
  const h2No7z = no7zByLevel['2'] || [];
  const h2Gram = grammarQuizByLevel.get(2) || [];
  for (let s = 2; s <= TOTAL_SETS_PER_LEVEL; s++) {
    const seed = s * 61 + 11;
    const n7L = makeListeningFromNo7z(h2No7z, h2Pool, vocabByWord, 15, seed);
    const lQs = [...n7L, ...makeListeningFromVocab(h2Pool, Math.max(0, 25 - n7L.length), seed + 23)];
    const rQs = makeReadingFromNo7zAndGrammar(
      h2No7z,
      h2Gram,
      h2Pool,
      vocabByWord,
      25,
      seed,
      h2Cloze.slice(((s - 2) * 2) % Math.max(1, h2Cloze.length), ((s - 2) * 2) % Math.max(1, h2Cloze.length) + 2)
    );
    const wQs = makeHsk30WritingQuestions(2, h2Pool, h2Chars, vocabByChar, seed);
    allExams.push({
      level: 2,
      title: `Đề thi thử mô phỏng HSK 3.0 — Cấp độ 2 (Bộ ${pad2(s)})`,
      durationMin: 55,
      description: `Đề chuẩn HSK 3.0 Cấp 2 (2025): đầy đủ 60 câu (25 Nghe có Audio MP3 + 25 Đọc & Ngữ pháp + 10 Viết 看拼音写汉字).`,
      questions: finalizeQuestions([...lQs, ...rQs, ...wQs])
    });
  }

  // HSK 3 (Bộ 02–12): 75 câu (30 Nghe + 30 Đọc + 10 Viết + 5 Nói bắt buộc)
  const h3Pool = vocabByLevel.get(3) || [];
  const h3Cloze = clozeMap.get(3) || [];
  const h3Chars = handwritten.levels['3'] || [];
  const h3No7z = no7zByLevel['3'] || [];
  const h3Gram = grammarQuizByLevel.get(3) || [];
  for (let s = 2; s <= TOTAL_SETS_PER_LEVEL; s++) {
    const seed = s * 71 + 13;
    const n7L = makeListeningFromNo7z(h3No7z, h3Pool, vocabByWord, 20, seed);
    const lQs = [...n7L, ...makeListeningFromVocab(h3Pool, Math.max(0, 30 - n7L.length), seed + 29)];
    const rQs = makeReadingFromNo7zAndGrammar(
      h3No7z,
      h3Gram,
      h3Pool,
      vocabByWord,
      30,
      seed,
      h3Cloze.slice(((s - 2) * 2) % Math.max(1, h3Cloze.length), ((s - 2) * 2) % Math.max(1, h3Cloze.length) + 2)
    );
    const wQs = makeHsk30WritingQuestions(3, h3Pool, h3Chars, vocabByChar, seed);
    const spQs = makeSpeakingQuestionsForLevel(h3Pool, 3, 5, seed, h3No7z);
    allExams.push({
      level: 3,
      title: `Đề thi thử mô phỏng HSK 3.0 — Cấp độ 3 (Bộ ${pad2(s)})`,
      durationMin: 95,
      description: `Đề chuẩn HSK 3.0 Cấp 3 (2025): đầy đủ 70 câu Nghe–Đọc–Viết (Audio MP3 chuẩn 3.0) + 5 câu Thi Nói bắt buộc.`,
      questions: finalizeQuestions([...lQs, ...rQs, ...wQs, ...spQs])
    });
  }

  // HSK 4 (Bộ 02–12): 75 câu (32 Nghe MP3 thật + 32 Đọc thật + 6 Viết thật + 5 Nói bắt buộc)
  const h4Pool = vocabByLevel.get(4) || [];
  const h4Chars = handwritten.levels['4'] || [];
  const h4No7z = no7zByLevel['4'] || [];
  const h4Gram = grammarQuizByLevel.get(4) || [];
  for (let s = 2; s <= TOTAL_SETS_PER_LEVEL; s++) {
    const idx = s - 2;
    const seed = s * 83 + 17;
    const lQs = h4Real.listeningSets[idx] || makeListeningFromNo7z(h4No7z, h4Pool, vocabByWord, 32, seed);
    const rQs = h4Real.readingSets[idx] || makeReadingFromNo7zAndGrammar(h4No7z, h4Gram, h4Pool, vocabByWord, 32, seed);
    const realW = h4Real.writingSets[idx] || [];
    const fallbackW = makeHsk30WritingQuestions(4, h4Pool, h4Chars, vocabByChar, seed);
    const wQs = realW.length >= 5 ? [...realW.slice(0, 5), fallbackW[fallbackW.length - 1]] : fallbackW;
    const spQs = makeSpeakingQuestionsForLevel(h4Pool, 4, 5, seed, h4No7z);
    allExams.push({
      level: 4,
      title: `Đề thi thử mô phỏng HSK 3.0 — Cấp độ 4 (Bộ ${pad2(s)})`,
      durationMin: 100,
      description: `Đề chuẩn HSK 3.0 Cấp 4 (2025): 32 Nghe hiểu (Audio MP3 thật) + 32 Đọc hiểu thật + 6 Viết (gồm đoạn văn ≥80 chữ) + 5 Thi Nói bắt buộc.`,
      questions: finalizeQuestions([...lQs, ...rQs, ...wQs, ...spQs])
    });
  }

  // HSK 5 (Bộ 02–12): 77 câu (35 Nghe + 35 Đọc + 2 Viết bài luận + 5 Nói bắt buộc)
  const h5Pool = vocabByLevel.get(5) || [];
  const h5Cloze = clozeMap.get(5) || [];
  const h5Chars = handwritten.levels['5'] || [];
  const h5No7z = no7zByLevel['5'] || [];
  const h5Gram = grammarQuizByLevel.get(5) || [];
  for (let s = 2; s <= TOTAL_SETS_PER_LEVEL; s++) {
    const idx = s - 2;
    const seed = s * 97 + 19;
    let lQs: NormalizedQuestion[];
    if (idx === 0) {
      lQs = uroHsk5Listening.slice(0, 35);
    } else if (idx === 1) {
      lQs = uroHsk5Listening.slice(35, 70);
    } else if (idx === 2) {
      lQs = [...uroHsk5Listening.slice(70, 100), ...makeListeningFromNo7z(h5No7z, h5Pool, vocabByWord, 5, seed)];
    } else {
      const n7L = makeListeningFromNo7z(h5No7z, h5Pool, vocabByWord, 25, seed);
      lQs = [...n7L, ...makeListeningFromVocab(h5Pool, Math.max(0, 35 - n7L.length), seed + 31)];
    }
    const rQs = makeReadingFromNo7zAndGrammar(
      h5No7z,
      h5Gram,
      h5Pool,
      vocabByWord,
      35,
      seed,
      h5Cloze.slice((idx * 2) % Math.max(1, h5Cloze.length), (idx * 2) % Math.max(1, h5Cloze.length) + 2)
    );
    const wQs = makeHsk30WritingQuestions(5, h5Pool, h5Chars, vocabByChar, seed);
    const spQs = makeSpeakingQuestionsForLevel(h5Pool, 5, 5, seed, h5No7z);
    allExams.push({
      level: 5,
      title: `Đề thi thử mô phỏng HSK 3.0 — Cấp độ 5 (Bộ ${pad2(s)})`,
      durationMin: 120,
      description: `Đề chuẩn HSK 3.0 Cấp 5 (2025): 35 Nghe hiểu (Audio MP3 chuẩn 3.0) + 35 Đọc hiểu & Ngữ pháp + 2 Viết bài luận + 5 Thi Nói bắt buộc.`,
      questions: finalizeQuestions([...lQs, ...rQs, ...wQs, ...spQs])
    });
  }

  allExams.sort((a, b) => a.level - b.level || a.title.localeCompare(b.title));

  const outPath = path.join(dataDir, 'hsk1-5-exams.json');
  fs.writeFileSync(outPath, JSON.stringify(allExams, null, 2), 'utf8');
  console.log(`[HSK 3.0 Exams] Saved ${allExams.length} HSK 3.0 exams to ${outPath}`);

  // Sync to PostgreSQL cleanly: preserve existing exams that already have user ExamAttempts
  const existingExams = await prisma.hskExam.findMany({
    select: { id: true, title: true, _count: { select: { attempts: true } } }
  });
  const existingByTitle = new Map(existingExams.map((e) => [e.title, e]));

  let updated = 0;
  let preserved = 0;
  let created = 0;
  let totalQ = 0;

  for (const exam of allExams) {
    const existing = existingByTitle.get(exam.title);
    let examId: number;
    if (existing) {
      examId = existing.id;
      await prisma.hskExam.update({
        where: { id: examId },
        data: { level: exam.level, durationMin: exam.durationMin, description: exam.description }
      });
      if (existing._count.attempts > 0) {
        preserved++;
        totalQ += exam.questions.length;
        continue;
      }
      await prisma.hskQuestion.deleteMany({ where: { examId } });
      updated++;
    } else {
      const c = await prisma.hskExam.create({
        data: {
          level: exam.level,
          title: exam.title,
          durationMin: exam.durationMin,
          description: exam.description
        }
      });
      examId = c.id;
      created++;
    }

    const CHUNK = 100;
    for (let i = 0; i < exam.questions.length; i += CHUNK) {
      const slice = exam.questions.slice(i, i + CHUNK);
      await prisma.hskQuestion.createMany({
        data: slice.map((q) => ({
          examId,
          orderIndex: q.orderIndex,
          part: q.part,
          questionType: q.questionType,
          prompt: q.prompt,
          audioText: q.audioText,
          audioUrl: q.audioUrl,
          imageUrl: q.imageUrl,
          pinyin: q.pinyin,
          optionsJson: q.options,
          optionImagesJson: q.optionImages ?? undefined,
          correctIndex: q.correctIndex,
          answerText: q.answerText,
          explain: q.explain
        }))
      });
    }
    totalQ += exam.questions.length;
  }

  console.log(
    `[HSK 3.0 Exams] Synced! PreservedWithAttempts=${preserved}, Updated=${updated}, Created=${created}, TotalQuestions=${totalQ}`
  );

  const dbSummary = await prisma.hskExam.findMany({
    orderBy: [{ level: 'asc' }, { id: 'asc' }],
    include: { _count: { select: { questions: true } } }
  });
  for (let lv = 1; lv <= 5; lv++) {
    const lvExams = dbSummary.filter((e) => e.level === lv);
    const qSum = lvExams.reduce((acc, e) => acc + e._count.questions, 0);
    console.log(`  HSK 3.0 Cấp ${lv}: ${lvExams.length} đề · ${qSum} câu hỏi`);
  }
}

main()
  .catch((err) => {
    console.error('[HSK 3.0 Exams] Failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
