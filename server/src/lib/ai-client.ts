import OpenAI from 'openai';
import {
  AI_LIMITS,
  COPILOT_PROMPT_CONFIG,
  DAILY_CHECKIN_CONFIG,
  DICTIONARY_LOOKUP_CONFIG,
  LEARNER_PROFILER_CONFIG,
  PERSONALIZED_PROMPT_CONFIG,
  SPEAKING_GRADER_CONFIG,
  TUTOR_ROLE_CONFIGS,
  TutorMode,
  VI_ZH_DICTIONARY_CONFIG,
  VOICE_TUTOR_CONFIG,
  WRITING_GRADER_CONFIG,
  clampText,
  normalizeTargetScreen,
  roundHalf,
  trimTutorHistory
} from '../config/ai-prompts';
import { env } from '../config/env';

function getOpenAIClient(): OpenAI | null {
  if (!env.aiApiKey.trim()) return null;
  return new OpenAI({
    apiKey: env.aiApiKey.trim(),
    baseURL: env.aiBaseUrl,
    timeout: 24000,
    maxRetries: 1
  });
}

const NO_THINKING_JSON_EXTRA = {
  enable_thinking: false,
  chat_template_kwargs: { enable_thinking: false }
} as Record<string, unknown>;

function ensureVietnameseField(raw: unknown, fallback: string): string {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (!s) return fallback;
  // Reject raw Chinese-only labels (no Vietnamese/Latin words of >=3 letters) on Vietnamese UI cards
  if (!/[A-Za-zÀ-ỹà-ỹĐđ]{3,}/.test(s)) {
    return fallback;
  }
  return s;
}

export interface CopilotReply {
  hanzi: string;
  pinyin: string;
  reply: string;
  isFallback: boolean;
}

export interface WritingGradeResult {
  scoreOverall: number;
  scoreGrammar: number;
  scoreVocab: number;
  scoreCoherence: number;
  errors: Array<{ original: string; corrected: string; explain: string }>;
  improvedVersion: string;
  recognizedText?: string;
  isFallback: boolean;
}

export interface DailyCheckinEvaluation {
  score: number;
  issue: string;
  correction: string;
  actionTaken: string;
  newStage: {
    weekLabel: string;
    title: string;
    aiReason: string;
    lessons: string[];
    targetScreen: string;
    ctaLabel: string;
  };
  isFallback: boolean;
}

function stripThinkBlocks(raw: string): string {
  return raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
}

function safeJsonParse<T>(raw: string): T | null {
  const withoutThink = stripThinkBlocks(raw);
  const cleaned = withoutThink.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1)) as T;
      } catch {
        return null;
      }
    }
    return null;
  }
}

export async function streamTutorReply(
  messages: Array<{ role: 'user' | 'assistant'; content: string }>,
  mode: string,
  userLevel: string,
  onDelta: (chunk: string) => void,
  memoryContext?: string,
  imageBase64?: string
): Promise<{ fullText: string; hanzi: string | null; pinyin: string | null; isFallback: boolean }> {
  const client = getOpenAIClient();
  const roleKey: TutorMode =
    mode === 'roleplay' || mode === 'translate' || mode === 'correct' ? mode : 'qa';
  const roleCfg = TUTOR_ROLE_CONFIGS[roleKey];
  const trimmedHistory = trimTutorHistory(messages);
  const useVision = Boolean(imageBase64);

  const apiMessages: any[] = [
    {
      role: 'system',
      content: useVision
        ? `${roleCfg.buildSystemPrompt(userLevel, memoryContext)}\nKhi người học gửi kèm ảnh (sách giáo khoa, đề HSK, biển hiệu, màn hình hoặc chữ viết tay): hãy đọc rõ nội dung chữ Hán trong ảnh trước, ghi kèm Pinyin và giải thích/dịch/sửa lỗi trực tiếp bằng tiếng Việt dễ hiểu (tối đa 180 từ, không dùng Markdown ** hay ###).`
        : roleCfg.buildSystemPrompt(userLevel, memoryContext)
    },
    ...trimmedHistory
  ];

  if (useVision && apiMessages.length > 1) {
    const lastIdx = apiMessages.length - 1;
    const lastMsg = apiMessages[lastIdx];
    apiMessages[lastIdx] = {
      role: 'user',
      content: [
        { type: 'text', text: String(lastMsg.content || 'Hãy đọc và giải thích ảnh tiếng Trung này.') },
        { type: 'image_url', image_url: { url: imageBase64 } }
      ]
    };
  }

  if (client) {
    try {
      const stream = await client.chat.completions.create({
        model: useVision ? env.aiVisionModel : env.aiModel,
        stream: true,
        max_tokens: useVision ? Math.max(roleCfg.maxTokens, 560) : roleCfg.maxTokens,
        temperature: roleCfg.temperature,
        ...({ enable_thinking: false, chat_template_kwargs: { enable_thinking: false } } as Record<string, unknown>),
        messages: apiMessages
      });

      let fullText = '';
      let rawStreamAcc = '';
      let emittedLen = 0;

      for await (const part of stream) {
        const delta = part.choices[0]?.delta?.content || '';
        if (!delta) continue;
        rawStreamAcc += delta;
        if (rawStreamAcc.includes('<think>') && !rawStreamAcc.includes('</think>')) {
          continue;
        }
        const cleaned = stripThinkBlocks(rawStreamAcc);
        if (cleaned.length > emittedLen) {
          const nextChunk = cleaned.slice(emittedLen);
          emittedLen = cleaned.length;
          fullText = cleaned;
          onDelta(nextChunk);
        }
      }
      const hanziMatch = fullText.match(/[\u4e00-\u9fff][^\n。！？]{1,28}[。！？]?/);
      return {
        fullText,
        hanzi: hanziMatch ? hanziMatch[0] : null,
        pinyin: null,
        isFallback: false
      };
    } catch (err) {
      console.warn('[AI Tutor] Qwen API call failed, using fallback:', err);
    }
  }

  // Honest error message when live AI service is temporarily unreachable (never pretend with canned answers)
  const busyMsg =
    'Gia sư AI đang bận hoặc kết nối tạm gián đoạn. Bạn vui lòng bấm gửi lại sau vài giây nhé!';
  onDelta(busyMsg);
  return { fullText: busyMsg, hanzi: null, pinyin: null, isFallback: true };
}

export async function quickCopilotReply(
  prompt: string,
  userLevel: string,
  memoryContext?: string
): Promise<CopilotReply> {
  const client = getOpenAIClient();
  const safePrompt = clampText(prompt, AI_LIMITS.maxChatInputChars);
  if (client) {
    try {
      const resp = await client.chat.completions.create({
        model: env.aiModel,
        max_tokens: COPILOT_PROMPT_CONFIG.maxTokens,
        temperature: COPILOT_PROMPT_CONFIG.temperature,
        response_format: { type: 'json_object' },
        ...NO_THINKING_JSON_EXTRA,
        messages: [
          {
            role: 'system',
            content: COPILOT_PROMPT_CONFIG.buildSystemPrompt(userLevel, memoryContext)
          },
          { role: 'user', content: safePrompt }
        ]
      });
      const content = resp.choices[0]?.message?.content || '';
      const parsed = safeJsonParse<{ hanzi?: string; pinyin?: string; reply?: string }>(content);
      if (parsed?.reply) {
        return {
          hanzi: parsed.hanzi || '加油！',
          pinyin: parsed.pinyin || 'Jiāyóu!',
          reply: parsed.reply,
          isFallback: false
        };
      }
      return { hanzi: '汉语智学', pinyin: 'Hànyǔ zhìxué', reply: stripThinkBlocks(content), isFallback: false };
    } catch (err) {
      console.warn('[AI Copilot] Qwen error, falling back:', err);
    }
  }

  return {
    hanzi: '请稍后再试',
    pinyin: 'Qǐng shāohòu zài shì',
    reply: 'Trợ lý AI đang bận tạm thời, bạn vui lòng bấm gửi lại sau vài giây nhé.',
    isFallback: true
  };
}

export async function gradeWriting(params: {
  content: string;
  imageBase64?: string;
  promptInstruction: string;
  userLevel: string;
}): Promise<WritingGradeResult> {
  const client = getOpenAIClient();

  if (client) {
    try {
      const useVision = Boolean(params.imageBase64);
      const safeEssay = clampText(params.content, AI_LIMITS.maxWritingInputChars);
      const safePrompt = clampText(params.promptInstruction, 300);
      const userContent: any = useVision
        ? [
            {
              type: 'text',
              text: `Đề bài (${params.userLevel}): ${safePrompt}. Chữ đính kèm (nếu có): "${safeEssay}". Đọc ảnh viết tay và chấm điểm theo JSON.`
            },
            { type: 'image_url', image_url: { url: params.imageBase64 } }
          ]
        : `Đề bài (${params.userLevel}): ${safePrompt}. Bài viết học viên: "${safeEssay}".`;

      const resp = await client.chat.completions.create({
        model: useVision ? env.aiVisionModel : env.aiModel,
        max_tokens: WRITING_GRADER_CONFIG.maxTokens,
        temperature: WRITING_GRADER_CONFIG.temperature,
        ...(!useVision ? { response_format: { type: 'json_object' as const } } : {}),
        ...NO_THINKING_JSON_EXTRA,
        messages: [
          {
            role: 'system',
            content: WRITING_GRADER_CONFIG.buildSystemPrompt(params.userLevel)
          },
          { role: 'user', content: userContent }
        ]
      });

      const raw = resp.choices[0]?.message?.content || '';
      const parsed = safeJsonParse<WritingGradeResult>(raw);
      if (parsed && typeof parsed.scoreOverall === 'number') {
        const overall = roundHalf(parsed.scoreOverall);
        return {
          scoreOverall: overall,
          scoreGrammar: roundHalf(parsed.scoreGrammar ?? overall),
          scoreVocab: roundHalf(parsed.scoreVocab ?? overall),
          scoreCoherence: roundHalf(parsed.scoreCoherence ?? overall),
          errors: Array.isArray(parsed.errors) ? parsed.errors.slice(0, 3) : [],
          improvedVersion: parsed.improvedVersion || safeEssay,
          recognizedText: parsed.recognizedText,
          isFallback: false
        };
      }
    } catch (err) {
      console.warn('[AI Writing Grader] Qwen error, falling back:', err);
    }
  }

  // Smart Fallback Grader
  const text = params.content.trim() || '这个周末我去图书馆学习汉语。';
  const errors: Array<{ original: string; corrected: string; explain: string }> = [];

  if (/把.*没/.test(text)) {
    errors.push({
      original: '把...没...',
      corrected: '没把...',
      explain: 'Phó từ phủ định 没 phải đặt TRƯỚC giới từ 把 trong tiếng Trung.'
    });
  }
  if (text.includes('做完') && !text.includes('做完了')) {
    errors.push({
      original: '我把今天的作业做完',
      corrected: '我把今天的作业做完了',
      explain: 'Hành động đã hoàn thành nên sau bổ ngữ kết quả 完 cần thêm trợ từ 了.'
    });
  }
  if (errors.length === 0) {
    errors.push({
      original: text.slice(0, Math.min(text.length, 18)),
      corrected: text.includes('了') ? text : `${text.replace(/。$/, '')}了。`,
      explain: 'Cấu trúc câu rõ ràng; có thể thêm liên từ 因为...所以... hoặc 虽然...但是... để câu tự nhiên hơn.'
    });
  }

  const scoreOverall = errors.length > 1 ? 7.5 : 8.5;
  return {
    scoreOverall,
    scoreGrammar: errors.length > 1 ? 7.0 : 8.0,
    scoreVocab: 9.0,
    scoreCoherence: 8.5,
    errors,
    recognizedText: params.imageBase64 ? text : undefined,
    improvedVersion:
      '这个周末我去图书馆学习汉语。我先把今天的作业做完了，然后继续练习听力和阅读。虽然汉语的语法有点儿难，但是我觉得很有意思。',
    isFallback: true
  };
}

export async function evaluateDailyCheckin(params: {
  userLevel: string;
  aiPromptHanzi: string;
  userResponse: string;
  memoryContext?: string;
}): Promise<DailyCheckinEvaluation> {
  const client = getOpenAIClient();

  if (client) {
    try {
      const safeResponse = clampText(params.userResponse, AI_LIMITS.maxChatInputChars);
      const resp = await client.chat.completions.create({
        model: env.aiModel,
        max_tokens: DAILY_CHECKIN_CONFIG.maxTokens,
        temperature: DAILY_CHECKIN_CONFIG.temperature,
        response_format: { type: 'json_object' },
        ...NO_THINKING_JSON_EXTRA,
        messages: [
          {
            role: 'system',
            content: DAILY_CHECKIN_CONFIG.buildSystemPrompt(params.userLevel, params.memoryContext)
          },
          {
            role: 'user',
            content: `Câu hỏi AI: "${params.aiPromptHanzi}". Trả lời của học viên: "${safeResponse}".`
          }
        ]
      });
      const parsed = safeJsonParse<DailyCheckinEvaluation>(resp.choices[0]?.message?.content || '');
      if (parsed?.newStage?.title) {
        const rawTitle = String(parsed.newStage.title || '').trim();
        const safeTitle = ensureVietnameseField(
          rawTitle,
          rawTitle ? `Luyện phản xạ: ${clampText(rawTitle, 36)}` : 'Củng cố phản xạ giao tiếp hôm nay'
        );
        const safeLessons = Array.isArray(parsed.newStage.lessons)
          ? parsed.newStage.lessons
              .slice(0, 3)
              .map((l, idx) => ensureVietnameseField(l, `Bài tập thực hành #${idx + 1}`))
          : ['Ôn tập trọng tâm theo góp ý AI'];
        return {
          ...parsed,
          score: roundHalf(parsed.score),
          issue: ensureVietnameseField(parsed.issue, 'Đã ghi nhận bài luyện hằng ngày và phát hiện điểm cần củng cố.'),
          actionTaken: ensureVietnameseField(parsed.actionTaken, 'AI đã cập nhật chặng luyện tập mới vào lộ trình.'),
          newStage: {
            ...parsed.newStage,
            weekLabel: ensureVietnameseField(parsed.newStage.weekLabel, 'AI Cập nhật hôm nay'),
            title: safeTitle,
            aiReason: ensureVietnameseField(
              parsed.newStage.aiReason,
              'Đề xuất dựa trên câu trả lời check-in thực tế hôm nay của bạn.'
            ),
            lessons: safeLessons,
            targetScreen: normalizeTargetScreen(parsed.newStage.targetScreen),
            ctaLabel: ensureVietnameseField(parsed.newStage.ctaLabel, 'Học ngay')
          },
          isFallback: false
        };
      }
    } catch (err) {
      console.warn('[AI Daily Checkin] Qwen error, falling back:', err);
    }
  }

  const res = params.userResponse;
  if (/把.*没/.test(res) || res.includes('名字是') || res.includes('中文学习')) {
    return {
      score: 7.4,
      issue: 'Phát hiện lỗi trật tự từ (đặt 没 sau 把 hoặc ảnh hưởng trật tự tiếng Việt).',
      correction: 'Kiểm tra lại vị trí phó từ phủ định trước 把 và Động từ + Tân ngữ chuẩn tiếng Trung.',
      actionTaken: 'AI vừa chèn bài luyện sửa lỗi trật tự câu vào đầu lộ trình',
      newStage: {
        weekLabel: 'AI Cập nhật hôm nay',
        title: 'Khắc phục lỗi trật tự câu từ buổi giao tiếp hôm nay',
        aiReason: `AI phát hiện điểm cần sửa trong câu "${res}" bạn vừa gửi.`,
        lessons: ['Ôn lại cấu trúc câu chuẩn', 'Làm 2 câu Mini-Quiz thực hành ngay'],
        targetScreen: '/grammar',
        ctaLabel: 'Sửa ngay ở Ngữ pháp'
      },
      isFallback: true
    };
  }

  return {
    score: 9.3,
    issue: 'Phản xạ giao tiếp tự nhiên, đúng cấu trúc ngữ pháp theo cấp độ!',
    correction: 'Tuyệt vời! AI mở rộng thêm nhiệm vụ nâng cấp vốn từ & luyện viết đoạn văn.',
    actionTaken: 'AI nâng độ khó chặng luyện tập tiếp theo',
    newStage: {
      weekLabel: 'AI Cập nhật hôm nay',
      title: 'Thử thách mở rộng diễn đạt sau buổi giao tiếp đạt 9.3/10',
      aiReason: `Bạn trả lời tốt câu "${res}", AI gợi ý chuyển sang thực hành viết & thi thử.`,
      lessons: ['Viết đoạn 3–5 câu theo chủ đề vừa nói', 'Luyện phản xạ tiếp với AI Gia sư'],
      targetScreen: '/skills',
      ctaLabel: 'Mở Luyện kỹ năng'
    },
    isFallback: true
  };
}

export interface SpeakingGradeResult {
  scoreOverall: number;
  scorePronunciation: number;
  scoreFluency: number;
  scoreGrammar: number;
  matchedPct: number;
  feedback: string;
  improvedAnswer: string;
  improvedPinyin: string;
  isFallback: boolean;
}

export async function evaluateSpeaking(params: {
  hskLevel: number;
  taskType: string;
  promptHanzi: string;
  sampleAnswer: string;
  samplePinyin?: string;
  transcript: string;
}): Promise<SpeakingGradeResult> {
  const client = getOpenAIClient();
  const cleanUser = params.transcript.replace(/[\s，。？！、；：“”‘’（）().,?!;:"']/g, '').trim();
  const cleanSample = params.sampleAnswer.replace(/[\s，。？！、；：“”‘’（）().,?!;:"']/g, '').trim();

  const overlapCount = cleanSample
    ? [...cleanUser].filter((ch) => cleanSample.includes(ch)).length
    : 0;
  const matchedPct = cleanSample
    ? Math.min(100, Math.round((overlapCount / Math.max(1, cleanSample.length)) * 100))
    : Math.min(100, cleanUser.length * 10);

  if (client) {
    try {
      const safeTranscript = clampText(params.transcript, AI_LIMITS.maxChatInputChars);
      const resp = await client.chat.completions.create({
        model: env.aiModel,
        max_tokens: SPEAKING_GRADER_CONFIG.maxTokens,
        temperature: SPEAKING_GRADER_CONFIG.temperature,
        response_format: { type: 'json_object' },
        ...NO_THINKING_JSON_EXTRA,
        messages: [
          {
            role: 'system',
            content: SPEAKING_GRADER_CONFIG.buildSystemPrompt(params.hskLevel)
          },
          {
            role: 'user',
            content: `Dạng bài: ${params.taskType}. Đề bài: "${params.promptHanzi}". Câu mẫu: "${params.sampleAnswer}". Học viên nói: "${safeTranscript}".`
          }
        ]
      });
      const parsed = safeJsonParse<Partial<SpeakingGradeResult>>(resp.choices[0]?.message?.content || '');
      if (parsed && typeof parsed.scoreOverall === 'number') {
        const overall = roundHalf(parsed.scoreOverall);
        return {
          scoreOverall: overall,
          scorePronunciation: roundHalf(parsed.scorePronunciation ?? overall),
          scoreFluency: roundHalf(parsed.scoreFluency ?? overall),
          scoreGrammar: roundHalf(parsed.scoreGrammar ?? overall),
          matchedPct,
          feedback: parsed.feedback || 'Phát âm và diễn đạt đạt chuẩn HSK 3.0.',
          improvedAnswer: parsed.improvedAnswer || params.sampleAnswer,
          improvedPinyin: parsed.improvedPinyin || params.samplePinyin || '',
          isFallback: false
        };
      }
    } catch (err) {
      console.warn('[AI Speaking Grader] Qwen error, falling back:', err);
    }
  }

  const isOpenQuestion = /Trả lời|Trình bày|cấu trúc/.test(params.taskType);
  const hanziLen = (params.transcript.match(/[\u4e00-\u9fff]/g) || []).length;

  let scoreOverall = 7.5;
  let scorePronunciation = 7.8;
  let scoreFluency = 7.5;
  let scoreGrammar = 7.8;
  let feedback = '';

  if (hanziLen < 3) {
    scoreOverall = 4.5;
    scorePronunciation = 4.5;
    scoreFluency = 4.0;
    scoreGrammar = 5.0;
    feedback = 'Nội dung ghi nhận còn quá ngắn. Hãy bật Micro nói rõ ràng tròn âm hoặc kiểm tra lại câu tiếng Trung trước khi nộp.';
  } else if (!isOpenQuestion) {
    const pct = matchedPct;
    scorePronunciation = Number((5.0 + (pct / 100) * 5.0).toFixed(1));
    scoreFluency = Number(Math.min(10, 5.5 + (hanziLen / Math.max(4, cleanSample.length)) * 4.2).toFixed(1));
    scoreGrammar = Number((pct >= 80 ? 9.2 : pct >= 55 ? 8.0 : 6.8).toFixed(1));
    scoreOverall = Number(((scorePronunciation + scoreFluency + scoreGrammar) / 3).toFixed(1));
    feedback =
      pct >= 80
        ? `Rất tốt! Độ khớp phát âm nhận diện đạt ${pct}%, thanh điệu rõ ràng chuẩn HSK ${params.hskLevel}.`
        : `Độ khớp đạt ${pct}%. Bạn chú ý nghe lại câu mẫu và đọc rõ hơn các âm bật hơi/thanh 2–3 để tăng độ chuẩn nhận diện.`;
  } else {
    const lengthBonus = Math.min(2.5, hanziLen / 8);
    scoreFluency = Number(Math.min(9.6, 6.8 + lengthBonus).toFixed(1));
    scorePronunciation = Number(Math.min(9.5, 7.2 + lengthBonus * 0.85).toFixed(1));
    scoreGrammar = Number((hanziLen >= 10 ? 8.8 : 7.6).toFixed(1));
    scoreOverall = Number(((scorePronunciation + scoreFluency + scoreGrammar) / 3).toFixed(1));
    feedback =
      hanziLen >= 12
        ? `Phản xạ nói tự nhiên (${hanziLen} chữ Hán), đủ ý theo tiêu chí Thi Nói HSK 3.0 Cấp ${params.hskLevel}. Xem thêm câu mẫu bên dưới để nâng cấp từ vựng!`
        : `Câu trả lời đúng hướng (${hanziLen} chữ Hán). Để đạt điểm cao trong HSK 3.0 Cấp ${params.hskLevel}, hãy mở rộng thêm 1 mệnh đề giải thích lý do với 因为/所以 hoặc 虽然/但是.`;
  }

  return {
    scoreOverall,
    scorePronunciation,
    scoreFluency,
    scoreGrammar,
    matchedPct,
    feedback,
    improvedAnswer: params.sampleAnswer,
    improvedPinyin: params.samplePinyin || '',
    isFallback: true
  };
}

export interface DetectedProfileError {
  code: string;
  topic: string;
  category: 'grammar' | 'vocab' | 'word_order' | 'usage' | 'tone';
  example: string;
  correction: string;
  grammarKeyword: string;
}

export interface LearnerUtteranceAnalysis {
  estimatedHsk: number;
  vocabScore: number;
  grammarScore: number;
  fluencyScore: number;
  naturalnessScore: number;
  detectedErrors: DetectedProfileError[];
  strengths: string[];
  memorySummary: string;
  isFallback: boolean;
}

export interface PersonalizedPromptResult {
  topic: string;
  targetWeakness: string;
  aiPromptHanzi: string;
  aiPromptPinyin: string;
  aiPromptVi: string;
  sampleWeak: string;
  sampleGood: string;
  isAiGenerated: boolean;
}

function clampInt(val: unknown, fallback: number, min = 20, max = 98): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function clampHsk(val: unknown, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.round(Math.max(1.0, Math.min(5.5, n)) * 10) / 10;
}

export function detectDeterministicChineseErrors(text: string): DetectedProfileError[] {
  const found: DetectedProfileError[] = [];
  if (/把[^，。！？]{1,12}[没不]/.test(text)) {
    found.push({
      code: 'ba_negation',
      topic: 'Vị trí phủ định trong câu chữ 把',
      category: 'grammar',
      example: text.match(/把[^，。！？]{1,14}/)?.[0] || '把...没...',
      correction: 'Đặt 没 / 不 đứng TRƯỚC 把 (VD: 没把作业做完)',
      grammarKeyword: '把'
    });
  }
  if (/比[^，。！？]{1,8}很/.test(text)) {
    found.push({
      code: 'bi_comparison',
      topic: 'Không dùng 很 trong câu so sánh 比',
      category: 'grammar',
      example: text.match(/[^，。！？]{0,4}比[^，。！？]{1,10}/)?.[0] || 'A比B很...',
      correction: 'Bỏ 很 hoặc thay bằng 更 / 多了 (VD: A比B高得多)',
      grammarKeyword: '比'
    });
  }
  if (/我名字是/.test(text)) {
    found.push({
      code: 'intro_jiao',
      topic: 'Cách giới thiệu tên bằng 叫 thay vì 名字是',
      category: 'usage',
      example: '我名字是...',
      correction: '我叫... / 我的名字是...',
      grammarKeyword: '叫'
    });
  }
  if (/(中文学习|汉语学习|英语学习)/.test(text) && /喜欢|要|想/.test(text)) {
    found.push({
      code: 'vo_word_order',
      topic: 'Trật tự Động từ + Tân ngữ trong tiếng Trung',
      category: 'word_order',
      example: text.match(/(?:喜欢|想|要)[^，。！？]{1,8}学习/)?.[0] || '喜欢中文学习',
      correction: 'Đặt động từ trước tân ngữ: 喜欢学习中文',
      grammarKeyword: '主谓'
    });
  }
  if (/每天|昨天|已经/.test(text) && /做完|看完|买|吃/.test(text) && !/[了过没]/.test(text)) {
    found.push({
      code: 'le_completion',
      topic: 'Thiếu trợ từ hoàn thành 了 sau động từ đã xảy ra',
      category: 'grammar',
      example: text.slice(0, 22),
      correction: 'Thêm 了 sau động từ/bổ ngữ kết quả (VD: 做完了, 买了)',
      grammarKeyword: '了'
    });
  }
  if (/虽然[^，。！？]{2,20}但是/.test(text) === false && /虽然/.test(text) && !/但是|可是|却/.test(text)) {
    found.push({
      code: 'suiran_danshi',
      topic: 'Cặp liên từ nhượng bộ 虽然……但是……',
      category: 'grammar',
      example: text.slice(0, 24),
      correction: 'Kết hợp đầy đủ cặp 虽然……，但是……',
      grammarKeyword: '虽然'
    });
  }
  return found.slice(0, 2);
}

export async function analyzeLearnerUtterances(params: {
  userLevel: string;
  utterances: string[];
  existingErrorsSummary: string;
  lexicalSummary: string;
  fallbackHsk: number;
}): Promise<LearnerUtteranceAnalysis> {
  const client = getOpenAIClient();
  const joined = clampText(params.utterances.join('\n- '), 900);
  const detErrors = detectDeterministicChineseErrors(params.utterances.join(' '));

  if (client) {
    try {
      const resp = await client.chat.completions.create({
        model: env.aiModel,
        max_tokens: LEARNER_PROFILER_CONFIG.maxTokens,
        temperature: LEARNER_PROFILER_CONFIG.temperature,
        response_format: { type: 'json_object' },
        ...NO_THINKING_JSON_EXTRA,
        messages: [
          {
            role: 'system',
            content: LEARNER_PROFILER_CONFIG.buildSystemPrompt(params.userLevel)
          },
          {
            role: 'user',
            content:
              `Câu học viên vừa giao tiếp:\n- ${joined}\n` +
              `Thống kê từ vựng HSK thực dùng: ${params.lexicalSummary}\n` +
              `Lỗi cũ trong hồ sơ (nếu lặp lại thì giữ nguyên mã code tương ứng): ${params.existingErrorsSummary || 'Chưa có'}`
          }
        ]
      });
      const parsed = safeJsonParse<Partial<LearnerUtteranceAnalysis>>(resp.choices[0]?.message?.content || '');
      if (parsed && typeof parsed.vocabScore === 'number') {
        const llmErrors: DetectedProfileError[] = Array.isArray(parsed.detectedErrors)
          ? parsed.detectedErrors
              .filter((e) => e && typeof e.topic === 'string' && e.topic.trim())
              .slice(0, 2)
              .map((e) => ({
                code: String(e.code || 'general_grammar')
                  .toLowerCase()
                  .replace(/[^a-z0-9_]/g, '_')
                  .slice(0, 32),
                topic: clampText(String(e.topic), 64),
                category: (['grammar', 'vocab', 'word_order', 'usage', 'tone'].includes(String(e.category))
                  ? e.category
                  : 'grammar') as DetectedProfileError['category'],
                example: clampText(String(e.example || ''), 60),
                correction: clampText(String(e.correction || ''), 80),
                grammarKeyword: clampText(String(e.grammarKeyword || ''), 16)
              }))
          : [];

        // Merge deterministic rule hits if LLM missed an obvious one
        const mergedErrors = [...llmErrors];
        for (const de of detErrors) {
          if (!mergedErrors.some((e) => e.code === de.code || (e.grammarKeyword && e.grammarKeyword === de.grammarKeyword))) {
            mergedErrors.push(de);
          }
        }

        return {
          estimatedHsk: clampHsk(parsed.estimatedHsk, params.fallbackHsk),
          vocabScore: clampInt(parsed.vocabScore, 70),
          grammarScore: clampInt(parsed.grammarScore, mergedErrors.length ? 62 : 76),
          fluencyScore: clampInt(parsed.fluencyScore, 72),
          naturalnessScore: clampInt(parsed.naturalnessScore, 70),
          detectedErrors: mergedErrors.slice(0, 2),
          strengths: Array.isArray(parsed.strengths)
            ? parsed.strengths.filter((s) => typeof s === 'string' && s.trim()).slice(0, 3)
            : ['Chủ động giao tiếp tiếng Trung cùng Gia sư AI'],
          memorySummary: clampText(
            String(parsed.memorySummary || 'Học viên đang tiến bộ đều qua các buổi giao tiếp.'),
            360
          ),
          isFallback: false
        };
      }
    } catch (err) {
      console.warn('[AI Learner Profiler] Qwen error, using deterministic analyzer:', err);
    }
  }

  // Deterministic linguistic fallback when live AI is temporarily unavailable
  const hanziCount = (params.utterances.join('').match(/[\u4e00-\u9fff]/g) || []).length;
  const hasErr = detErrors.length > 0;
  return {
    estimatedHsk: params.fallbackHsk,
    vocabScore: Math.min(88, 56 + Math.round(hanziCount * 0.8)),
    grammarScore: hasErr ? 60 : Math.min(86, 68 + Math.round(hanziCount * 0.4)),
    fluencyScore: Math.min(88, 60 + Math.round(hanziCount * 0.7)),
    naturalnessScore: hasErr ? 64 : 74,
    detectedErrors: detErrors,
    strengths: [
      hanziCount >= 14
        ? 'Diễn đạt câu tiếng Trung khá đầy đủ ý'
        : 'Chủ động luyện phản xạ câu ngắn hằng ngày',
      'Kiên trì tương tác thực tế bằng chữ Hán'
    ],
    memorySummary: hasErr
      ? `Ước lượng HSK ${params.fallbackHsk}. Cần chú ý khắc phục: ${detErrors.map((e) => e.topic).join('; ')}.`
      : `Ước lượng HSK ${params.fallbackHsk}. Diễn đạt mạch lạc, nên mở rộng thêm câu phức và từ vựng HSK cao hơn.`,
    isFallback: true
  };
}

export async function generatePersonalizedCheckinPrompt(params: {
  userLevel: string;
  estimatedHsk: number;
  targetWeakness: string;
  grammarKeyword?: string;
  previousTopic?: string;
}): Promise<PersonalizedPromptResult> {
  const client = getOpenAIClient();
  if (client) {
    try {
      const resp = await client.chat.completions.create({
        model: env.aiModel,
        max_tokens: PERSONALIZED_PROMPT_CONFIG.maxTokens,
        temperature: PERSONALIZED_PROMPT_CONFIG.temperature,
        response_format: { type: 'json_object' },
        ...NO_THINKING_JSON_EXTRA,
        messages: [
          {
            role: 'system',
            content: PERSONALIZED_PROMPT_CONFIG.buildSystemPrompt(params.userLevel)
          },
          {
            role: 'user',
            content:
              `Trình độ ước lượng thực tế: HSK ${params.estimatedHsk}. ` +
              `Điểm yếu ưu tiên cần luyện: "${params.targetWeakness}" (từ khóa: ${params.grammarKeyword || 'giao tiếp chung'}). ` +
              `Tránh lặp lại chủ đề cũ: "${params.previousTopic || 'không có'}".`
          }
        ]
      });
      const parsed = safeJsonParse<Partial<PersonalizedPromptResult>>(resp.choices[0]?.message?.content || '');
      if (parsed?.aiPromptHanzi && parsed?.aiPromptVi) {
        return {
          topic: clampText(parsed.topic || 'Luyện tập theo điểm yếu', 48),
          targetWeakness: clampText(parsed.targetWeakness || params.targetWeakness, 64),
          aiPromptHanzi: clampText(parsed.aiPromptHanzi, 140),
          aiPromptPinyin: clampText(parsed.aiPromptPinyin || '', 220),
          aiPromptVi: clampText(parsed.aiPromptVi, 180),
          sampleWeak: clampText(parsed.sampleWeak || '我今天学习汉语。', 120),
          sampleGood: clampText(parsed.sampleGood || '我今天认真复习了汉语语法。', 140),
          isAiGenerated: true
        };
      }
    } catch (err) {
      console.warn('[AI Personalized Prompt] Qwen error, using targeted fallback:', err);
    }
  }

  // Targeted fallback matched to weakness keyword
  if (params.grammarKeyword === '把' || params.targetWeakness.includes('把')) {
    return {
      topic: 'Vận dụng câu chữ 把 trong đời sống',
      targetWeakness: params.targetWeakness,
      aiPromptHanzi: '你今天把作业或者工作都完成了吗？如果有没完成的，打算什么时候做完？',
      aiPromptPinyin: 'Nǐ jīntiān bǎ zuòyè huòzhě gōngzuò dōu wánchéng le ma? Rúguǒ yǒu méi wánchéng de, dǎsuàn shénme shíhou zuòwán?',
      aiPromptVi: 'Hôm nay bạn đã hoàn thành hết bài tập hay công việc chưa? Nếu còn việc chưa xong, bạn định khi nào làm xong?',
      sampleWeak: '我今天把作业没做完，晚上继续做。',
      sampleGood: '我今天还没把作业做完，打算晚上八点以前把它全部完成。',
      isAiGenerated: true
    };
  }
  if (params.grammarKeyword === '比' || params.targetWeakness.includes('比')) {
    return {
      topic: 'So sánh thói quen học tập',
      targetWeakness: params.targetWeakness,
      aiPromptHanzi: '你觉得现在学习汉语比以前容易还是更难？为什么？',
      aiPromptPinyin: 'Nǐ juéde xiànzài xuéxí Hànyǔ bǐ yǐqián róngyì háishi gèng nán? Wèishénme?',
      aiPromptVi: 'Bạn thấy học tiếng Trung bây giờ dễ hơn hay khó hơn trước đây? Vì sao?',
      sampleWeak: '我觉得现在比以前很容易，因为有AI。',
      sampleGood: '我觉得现在比以前容易多了，因为每天都可以和AI练习对话。',
      isAiGenerated: true
    };
  }
  return {
    topic: 'Phản xạ giao tiếp nâng cao',
    targetWeakness: params.targetWeakness || 'Mở rộng diễn đạt tự nhiên',
    aiPromptHanzi: '最近你在学习汉语的过程中遇到过什么有意思的事情？可以简单说说吗？',
    aiPromptPinyin: 'Zuìjìn nǐ zài xuéxí Hànyǔ de guòchéng zhōng yùdào guò shénme yǒuyìsi de shìqing? Kěyǐ jiǎndān shuōshuo ma?',
    aiPromptVi: 'Gần đây trong quá trình học tiếng Trung bạn có gặp chuyện gì thú vị không? Kể ngắn gọn nhé!',
    sampleWeak: '最近我学汉语，觉得挺好，每天练习。',
    sampleGood: '最近我每天都用AI练习汉语对话，虽然有时还会说错，但是进步比以前快多了。',
    isAiGenerated: true
  };
}

export interface DictionarySenseDef {
  meaningVi: string;
  exampleHanzi?: string;
  examplePinyin?: string;
  exampleVi?: string;
}

export interface DictionarySenseGroup {
  pos: string;
  definitions: DictionarySenseDef[];
}

export interface DictionaryCharacterBreakdown {
  char: string;
  traditional: string;
  pinyin: string;
  hanViet: string;
  radical: string;
  radicalMeaning: string;
  structure: string;
  components: string[];
  meaningVi: string;
  mnemonic: string;
  strokeHint?: string;
}

export interface AiDictionaryEnrichment {
  word: string;
  traditional: string;
  pinyin: string;
  hanViet: string;
  wordType: string;
  popularity: string;
  summaryVi: string;
  senses: DictionarySenseGroup[];
  synonyms: string[];
  antonyms: string[];
  collocations: Array<{ hanzi: string; pinyin: string; meaningVi: string }>;
  usageNote: string;
  characters: DictionaryCharacterBreakdown[];
  examples: Array<{ hanzi: string; pinyin: string; vi: string }>;
  isAiEnriched: boolean;
}

export async function lookupDictionaryWithAi(params: {
  query: string;
  targetHanzi?: string;
  knownPinyin?: string;
  knownMeaning?: string;
  knownPos?: string;
  knownHskLevel?: number;
}): Promise<AiDictionaryEnrichment | null> {
  const client = getOpenAIClient();
  if (!client) return null;

  const hints: string[] = [];
  if (params.targetHanzi) hints.push(`Từ chữ Hán đích: ${params.targetHanzi}`);
  if (params.knownPinyin) hints.push(`Pinyin chuẩn: ${params.knownPinyin}`);
  if (params.knownMeaning) hints.push(`Nghĩa HSK tham khảo: ${params.knownMeaning}`);
  if (params.knownPos) hints.push(`Từ loại tham khảo: ${params.knownPos}`);
  if (params.knownHskLevel) hints.push(`Cấp HSK 3.0: HSK ${params.knownHskLevel}`);

  const userPrompt =
    `Từ khóa người dùng tra cứu: "${clampText(params.query, 40)}"\n` +
    (hints.length ? `${hints.join('\n')}\n` : '') +
    `Hãy trả về JSON từ điển Hanzii đầy đủ (âm Hán-Việt, phồn thể, phân nghĩa theo từ loại, chiết tự từng chữ Hán, ví dụ song ngữ).`;

  try {
    const resp = await client.chat.completions.create({
      model: env.aiModel,
      max_tokens: DICTIONARY_LOOKUP_CONFIG.maxTokens,
      temperature: DICTIONARY_LOOKUP_CONFIG.temperature,
      response_format: { type: 'json_object' },
      ...({ enable_thinking: false, chat_template_kwargs: { enable_thinking: false } } as Record<string, unknown>),
      messages: [
        { role: 'system', content: DICTIONARY_LOOKUP_CONFIG.buildSystemPrompt() },
        { role: 'user', content: userPrompt }
      ]
    });

    const parsed = safeJsonParse<Partial<AiDictionaryEnrichment>>(resp.choices[0]?.message?.content || '');
    if (!parsed || !parsed.word) return null;

    const cleanWord = String(parsed.word).trim();
    const senses: DictionarySenseGroup[] = Array.isArray(parsed.senses)
      ? parsed.senses
          .filter((s) => s && Array.isArray(s.definitions) && s.definitions.length > 0)
          .slice(0, 4)
          .map((s) => ({
            pos: clampText(String(s.pos || parsed.wordType || 'Từ vựng'), 36),
            definitions: s.definitions.slice(0, 4).map((d) => ({
              meaningVi: clampText(String(d.meaningVi || ''), 160),
              exampleHanzi: d.exampleHanzi ? clampText(String(d.exampleHanzi), 120) : undefined,
              examplePinyin: d.examplePinyin ? clampText(String(d.examplePinyin), 180) : undefined,
              exampleVi: d.exampleVi ? clampText(String(d.exampleVi), 180) : undefined
            }))
          }))
      : [];

    const characters: DictionaryCharacterBreakdown[] = Array.isArray(parsed.characters)
      ? parsed.characters
          .filter((c) => c && typeof c.char === 'string' && /[\u4e00-\u9fff]/.test(c.char))
          .slice(0, 5)
          .map((c) => ({
            char: c.char.trim().slice(0, 1),
            traditional: String(c.traditional || c.char).trim().slice(0, 1),
            pinyin: String(c.pinyin || '').trim(),
            hanViet: String(c.hanViet || '').trim().toUpperCase(),
            radical: String(c.radical || '').trim(),
            radicalMeaning: clampText(String(c.radicalMeaning || ''), 64),
            structure: clampText(String(c.structure || ''), 48),
            components: Array.isArray(c.components) ? c.components.map((x) => clampText(String(x), 48)).slice(0, 5) : [],
            meaningVi: clampText(String(c.meaningVi || ''), 120),
            mnemonic: clampText(String(c.mnemonic || ''), 200)
          }))
      : [];

    const examples = Array.isArray(parsed.examples)
      ? parsed.examples
          .filter((e) => e && e.hanzi && e.vi)
          .slice(0, 5)
          .map((e) => ({
            hanzi: clampText(String(e.hanzi), 140),
            pinyin: clampText(String(e.pinyin || ''), 200),
            vi: clampText(String(e.vi), 200)
          }))
      : [];

    const collocations = Array.isArray(parsed.collocations)
      ? parsed.collocations
          .filter((c) => c && c.hanzi)
          .slice(0, 8)
          .map((c) => ({
            hanzi: clampText(String(c.hanzi), 24),
            pinyin: clampText(String(c.pinyin || ''), 48),
            meaningVi: clampText(String(c.meaningVi || ''), 80)
          }))
      : [];

    return {
      word: cleanWord,
      traditional: String(parsed.traditional || cleanWord).trim(),
      pinyin: String(parsed.pinyin || params.knownPinyin || '').trim(),
      hanViet: String(parsed.hanViet || '').trim().toUpperCase(),
      wordType: clampText(String(parsed.wordType || params.knownPos || 'Từ vựng'), 40),
      popularity: clampText(String(parsed.popularity || 'Phổ biến'), 32),
      summaryVi: clampText(String(parsed.summaryVi || params.knownMeaning || ''), 180),
      senses,
      synonyms: Array.isArray(parsed.synonyms) ? parsed.synonyms.map((s) => String(s).trim()).filter(Boolean).slice(0, 6) : [],
      antonyms: Array.isArray(parsed.antonyms) ? parsed.antonyms.map((s) => String(s).trim()).filter(Boolean).slice(0, 6) : [],
      collocations,
      usageNote: clampText(String(parsed.usageNote || ''), 260),
      characters,
      examples,
      isAiEnriched: true
    };
  } catch (err) {
    console.warn('[AI Dictionary] Qwen lookup error:', err);
    return null;
  }
}

export interface AiViToZhEquivalent {
  hanzi: string;
  traditional: string;
  pinyin: string;
  hanViet: string;
  pos: string;
  register: string;
  nuanceVi: string;
  exampleHanzi?: string;
  examplePinyin?: string;
  exampleVi?: string;
}

export interface AiViToZhResult {
  query: string;
  queryType: 'word' | 'phrase' | 'idiom' | 'sentence';
  summaryVi: string;
  usageNote: string;
  equivalents: AiViToZhEquivalent[];
  isAiEnriched: boolean;
}

export async function lookupViToZhWithAi(params: {
  query: string;
  localHints?: Array<{ hanzi: string; pinyin: string; meaning: string }>;
}): Promise<AiViToZhResult | null> {
  const client = getOpenAIClient();
  if (!client) return null;

  const hintText =
    params.localHints && params.localHints.length > 0
      ? `\nGợi ý từ kho offline (tham khảo, giữ lại nếu chuẩn và bổ sung phân biệt ngữ cảnh): ${params.localHints
          .slice(0, 4)
          .map((h) => `${h.hanzi} (${h.pinyin}: ${clampText(h.meaning, 40)})`)
          .join('; ')}`
      : '';

  const userPrompt =
    `Từ / cụm từ tiếng Việt cần tra sang tiếng Trung: "${clampText(params.query, 80)}"${hintText}\n` +
    `Hãy trả về JSON các cách dịch tiếng Trung tự nhiên, chuẩn xác nhất kèm phân biệt ngữ cảnh và ví dụ song ngữ.`;

  try {
    const resp = await client.chat.completions.create({
      model: env.aiModel,
      max_tokens: VI_ZH_DICTIONARY_CONFIG.maxTokens,
      temperature: VI_ZH_DICTIONARY_CONFIG.temperature,
      response_format: { type: 'json_object' },
      ...({ enable_thinking: false, chat_template_kwargs: { enable_thinking: false } } as Record<string, unknown>),
      messages: [
        { role: 'system', content: VI_ZH_DICTIONARY_CONFIG.buildSystemPrompt() },
        { role: 'user', content: userPrompt }
      ]
    });

    const parsed = safeJsonParse<Partial<AiViToZhResult>>(resp.choices[0]?.message?.content || '');
    if (!parsed || !Array.isArray(parsed.equivalents) || parsed.equivalents.length === 0) {
      return null;
    }

    const equivalents: AiViToZhEquivalent[] = parsed.equivalents
      .filter((e) => e && typeof e.hanzi === 'string' && /[\u4e00-\u9fff]/.test(e.hanzi))
      .slice(0, 5)
      .map((e) => ({
        hanzi: clampText(String(e.hanzi), 36),
        traditional: clampText(String(e.traditional || e.hanzi), 36),
        pinyin: clampText(String(e.pinyin || ''), 90),
        hanViet: clampText(String(e.hanViet || ''), 64).toUpperCase(),
        pos: clampText(String(e.pos || 'Từ vựng'), 32),
        register: clampText(String(e.register || 'Phổ thông'), 28),
        nuanceVi: clampText(String(e.nuanceVi || ''), 160),
        exampleHanzi: e.exampleHanzi ? clampText(String(e.exampleHanzi), 120) : undefined,
        examplePinyin: e.examplePinyin ? clampText(String(e.examplePinyin), 180) : undefined,
        exampleVi: e.exampleVi ? clampText(String(e.exampleVi), 180) : undefined
      }));

    if (equivalents.length === 0) return null;

    const rawType = String(parsed.queryType || 'word');
    const queryType: AiViToZhResult['queryType'] =
      rawType === 'phrase' || rawType === 'idiom' || rawType === 'sentence' ? rawType : 'word';

    return {
      query: params.query.trim(),
      queryType,
      summaryVi: clampText(String(parsed.summaryVi || ''), 180),
      usageNote: clampText(String(parsed.usageNote || ''), 280),
      equivalents,
      isAiEnriched: true
    };
  } catch (err) {
    console.warn('[AI Dictionary Vi->Zh] Qwen lookup error:', err);
    return null;
  }
}

export interface VoiceDetectedError {
  code: string;
  topic: string;
  category: 'grammar' | 'vocab' | 'word_order' | 'usage' | 'tone';
  spoken: string;
  correction: string;
  correctionPinyin?: string;
  explainVi: string;
  grammarKeyword: string;
}

export interface VoiceTutorTurnResult {
  replyKind: 'answer' | 'example' | 'chat';
  replyHanzi: string;
  replyPinyin: string;
  replyVi: string;
  followUpVi: string;
  speakText: string;
  isChinesePractice: boolean;
  turnScore: number;
  strengthNote: string;
  errors: VoiceDetectedError[];
  isFallback: boolean;
}

function unwrapPlainField(raw: unknown, preferredKeys: string[]): string {
  if (raw === null || raw === undefined) return '';

  const pickFromObj = (obj: any): string => {
    if (!obj || typeof obj !== 'object') return '';
    if (Array.isArray(obj)) {
      return obj.map((item) => pickFromObj(item)).filter(Boolean).join(' ');
    }
    for (const k of preferredKeys) {
      if (typeof obj[k] === 'string' && obj[k].trim()) return obj[k].trim();
    }
    const firstStr = Object.values(obj).find((v) => typeof v === 'string' && v.trim());
    return typeof firstStr === 'string' ? firstStr.trim() : '';
  };

  if (typeof raw === 'object') {
    return pickFromObj(raw);
  }

  let s = String(raw).trim();
  if (!s) return '';

  // Defensively unwrap if LLM accidentally put stringified JSON inside a string field
  // e.g. '[{"text":"我想去上学。 ","pinyin":"Wǒ xiǎng qù shàngxué.","vi":"Tôi muốn đi học."}]'
  if (/^[\[{]/.test(s) && /[\]}]$/.test(s)) {
    try {
      const nested = JSON.parse(s);
      const extracted = pickFromObj(nested);
      if (extracted) s = extracted;
    } catch {
      // Strip raw JSON structural syntax if malformed
      s = s.replace(/[\[\]{}"]/g, ' ').replace(/\b(text|hanzi|pinyin|vi|reply|speakText)\s*:/gi, ' ');
    }
  }

  return s.replace(/[*_`#~]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function extractPureChineseSpeech(raw: string): string {
  const unwrapped = unwrapPlainField(raw, ['replyHanzi', 'hanzi', 'text', 'chinese']);
  const noPinyin = unwrapped
    .replace(/([\u4e00-\u9fff][，。？！]?)\s*[（(][A-Za-zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜü0-9\s'·,.\-?!]{1,80}[）)]/g, '$1')
    .replace(/[\[\]{}"*_`#~]+/g, ' ');
  const zhSpans = noPinyin.match(/[\u4e00-\u9fff]+(?:[，。？！、；：“”‘’\s]*[\u4e00-\u9fff]+)*[，。？！]?/g) || [];
  return zhSpans.join(' ').replace(/\s+/g, ' ').trim();
}

export async function generateVoiceTutorTurn(params: {
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  transcript: string;
  userLevel: string;
  memoryContext?: string;
  speechLang?: 'vi-VN' | 'zh-CN';
}): Promise<VoiceTutorTurnResult> {
  const client = getOpenAIClient();
  const safeTranscript = clampText(params.transcript, AI_LIMITS.maxChatInputChars);
  const hasChineseInInput = /[\u4e00-\u9fff]/.test(safeTranscript);
  const detErrors = hasChineseInInput ? detectDeterministicChineseErrors(safeTranscript) : [];

  if (client) {
    try {
      const trimmedHistory = trimTutorHistory([
        ...params.history,
        { role: 'user', content: safeTranscript }
      ]);

      const resp = await client.chat.completions.create({
        model: env.aiModel,
        max_tokens: VOICE_TUTOR_CONFIG.maxTokens,
        temperature: VOICE_TUTOR_CONFIG.temperature,
        response_format: { type: 'json_object' },
        ...({ enable_thinking: false, chat_template_kwargs: { enable_thinking: false } } as Record<string, unknown>),
        messages: [
          {
            role: 'system',
            content: VOICE_TUTOR_CONFIG.buildSystemPrompt(params.userLevel, params.memoryContext)
          },
          ...trimmedHistory
        ]
      });

      const raw = resp.choices[0]?.message?.content || '';
      const parsed = safeJsonParse<Record<string, any>>(raw);

      if (parsed && (parsed.replyHanzi || parsed.replyVi || parsed.followUpVi || parsed.speakText || parsed.text)) {
        const aiErrors: VoiceDetectedError[] = hasChineseInInput && Array.isArray(parsed.errors)
          ? parsed.errors
              .filter((e: any) => e && typeof e.topic === 'string' && typeof e.correction === 'string')
              .slice(0, 2)
              .map((e: any) => {
                const rawCat = String(e.category || 'grammar');
                const category: VoiceDetectedError['category'] =
                  rawCat === 'vocab' || rawCat === 'word_order' || rawCat === 'usage' || rawCat === 'tone'
                    ? rawCat
                    : 'grammar';
                return {
                  code: clampText(String(e.code || 'voice_grammar'), 40).replace(/[^a-z0-9_]/gi, '_').toLowerCase() || 'voice_grammar',
                  topic: clampText(unwrapPlainField(e.topic, ['topic', 'text']), 70),
                  category,
                  spoken: clampText(unwrapPlainField(e.spoken || safeTranscript, ['spoken', 'text']), 80),
                  correction: clampText(extractPureChineseSpeech(String(e.correction || '')), 90) || clampText(String(e.correction), 90),
                  correctionPinyin: e.correctionPinyin ? clampText(unwrapPlainField(e.correctionPinyin, ['pinyin']), 120) : undefined,
                  explainVi: clampText(unwrapPlainField(e.explainVi, ['explainVi', 'vi', 'text']) || 'Chú ý diễn đạt tự nhiên và đúng trật tự câu tiếng Trung.', 140),
                  grammarKeyword: clampText(String(e.grammarKeyword || ''), 12)
                };
              })
          : [];

        const mergedErrors: VoiceDetectedError[] = [...aiErrors];
        for (const d of detErrors) {
          if (mergedErrors.length >= 2) break;
          if (!mergedErrors.some((x) => x.code === d.code || (d.grammarKeyword && x.grammarKeyword === d.grammarKeyword))) {
            mergedErrors.push({
              code: d.code,
              topic: d.topic,
              category: d.category,
              spoken: d.example,
              correction: d.correction,
              explainVi: `Lưu ý lỗi ${d.topic.toLowerCase()}.`,
              grammarKeyword: d.grammarKeyword
            });
          }
        }

        const rawKind = String(parsed.replyKind || '').trim().toLowerCase();
        const replyKind: 'answer' | 'example' | 'chat' =
          rawKind === 'example' || rawKind === 'chat' ? rawKind : 'answer';

        const isChinesePractice =
          typeof parsed.isChinesePractice === 'boolean'
            ? parsed.isChinesePractice && hasChineseInInput
            : hasChineseInInput;

        // Strictly extract pure Chinese for speech (empty allowed for 'chat' turns like declining an example)
        const rawHanzi = unwrapPlainField(parsed.replyHanzi ?? parsed.text ?? '', ['replyHanzi', 'hanzi', 'text']);
        const pureChinese = extractPureChineseSpeech(rawHanzi);
        const replyHanzi = replyKind === 'chat' ? clampText(pureChinese, 120) : clampText(pureChinese, 140);

        const replyPinyin = replyHanzi
          ? clampText(unwrapPlainField(parsed.replyPinyin ?? parsed.pinyin, ['replyPinyin', 'pinyin']), 200)
          : '';

        let replyVi = clampText(
          unwrapPlainField(parsed.replyVi ?? parsed.vi, ['replyVi', 'vi', 'meaning', 'reply']),
          200
        );
        if (/^\s*[\[{]/.test(replyVi) || /"(text|pinyin|vi)"\s*:/.test(replyVi)) {
          replyVi = '';
        }

        let followUpVi = clampText(
          unwrapPlainField(parsed.followUpVi, ['followUpVi', 'followUp', 'prompt']),
          140
        );
        if (/^\s*[\[{]/.test(followUpVi) || /"(text|pinyin|vi)"\s*:/.test(followUpVi)) {
          followUpVi = '';
        }
        if (!followUpVi) {
          const fallbackPool =
            replyKind === 'example'
              ? [
                  'Bạn còn thắc mắc gì hay muốn chuyển sang từ khác không?',
                  'Bạn có muốn thử thêm câu khác hay hỏi từ mới không?'
                ]
              : replyKind === 'chat'
              ? [
                  'Bạn có câu hỏi nào khác về tiếng Trung cứ nói mình nhé!',
                  'Tiếp theo bạn muốn hỏi từ hay câu tiếng Trung nào?'
                ]
              : [
                  'Bạn còn câu hỏi nào khác cứ thoải mái hỏi nhé!',
                  'Bạn muốn thử đặt câu với từ này hay hỏi tiếp từ khác?'
                ];
          followUpVi = fallbackPool[params.history.length % fallbackPool.length];
        }

        const baseScore =
          typeof parsed.turnScore === 'number' && Number.isFinite(parsed.turnScore)
            ? parsed.turnScore
            : mergedErrors.length > 0
            ? 6.5
            : 8.5;
        const turnScore = roundHalf(mergedErrors.length > 0 ? Math.min(baseScore, 7.5) : baseScore);

        // Build clean full spoken dialogue (Vietnamese guidance + Chinese word/example, ZERO JSON or parenthetical pinyin)
        let rawSpeak = unwrapPlainField(parsed.speakText, ['speakText', 'reply', 'text']);
        if (/^\s*[\[{]/.test(rawSpeak) || /"(text|pinyin|vi)"\s*:/.test(rawSpeak)) {
          rawSpeak = '';
        }
        rawSpeak = rawSpeak
          .replace(/([\u4e00-\u9fff][，。？！]?)\s*[（(][A-Za-zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜü0-9\s'·,.\-?!]{1,80}[）)]/g, '$1')
          // Strip redundant ", đọc là <pinyin>" right after Hanzi so TTS never repeats the syllable twice
          .replace(/([\u4e00-\u9fff])\s*[,，]?\s*(?:đọc là|phát âm là)\s+[A-Za-zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜü\s'·-]{1,40}(?=[.,?!。？！\s]|$)/gi, '$1')
          .replace(/[\[\]{}"*_`#~]+/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();

        const composedFallbackSpeak =
          replyKind === 'example' && replyHanzi
            ? `Ví dụ nhé: ${replyHanzi}${replyVi ? ` Nghĩa là ${replyVi}` : ''} ${followUpVi}`.trim()
            : [replyVi || replyHanzi, followUpVi].filter(Boolean).join(' ').trim();

        const speakText = clampText(rawSpeak || composedFallbackSpeak || 'Bạn muốn hỏi tiếp từ nào?', 300);
        const finalFollowUpVi =
          replyKind === 'chat' && !replyVi && speakText.length > followUpVi.length
            ? speakText
            : followUpVi;

        return {
          replyKind,
          replyHanzi,
          replyPinyin,
          replyVi,
          followUpVi: finalFollowUpVi,
          speakText,
          isChinesePractice,
          turnScore,
          strengthNote:
            isChinesePractice && mergedErrors.length === 0
              ? clampText(unwrapPlainField(parsed.strengthNote, ['strengthNote', 'text']), 90)
              : '',
          errors: mergedErrors,
          isFallback: false
        };
      }

      // Resilience: extract pure Chinese & concise text if JSON was malformed
      const cleanedRaw = stripThinkBlocks(raw).trim();
      const zhOnly = extractPureChineseSpeech(cleanedRaw);
      if (zhOnly) {
        return {
          replyKind: 'answer',
          replyHanzi: clampText(zhOnly, 120),
          replyPinyin: '',
          replyVi: '',
          followUpVi: 'Bạn có muốn mình lấy một câu ví dụ không?',
          speakText: clampText(zhOnly, 120),
          isChinesePractice: hasChineseInInput,
          turnScore: detErrors.length > 0 ? 6.5 : 8.5,
          strengthNote: '',
          errors: detErrors.slice(0, 2).map((d) => ({
            code: d.code,
            topic: d.topic,
            category: d.category,
            spoken: d.example,
            correction: d.correction,
            explainVi: `Lưu ý lỗi ${d.topic.toLowerCase()}.`,
            grammarKeyword: d.grammarKeyword
          })),
          isFallback: false
        };
      }
    } catch (err) {
      console.warn('[AI Voice Tutor] Turn failed, using fallback:', err);
    }
  }

  const fallbackErrors: VoiceDetectedError[] = detErrors.slice(0, 2).map((d) => ({
    code: d.code,
    topic: d.topic,
    category: d.category,
    spoken: d.example,
    correction: d.correction,
    explainVi: `Lưu ý lỗi ${d.topic.toLowerCase()}.`,
    grammarKeyword: d.grammarKeyword
  }));

  return {
    replyKind: 'chat',
    replyHanzi: '',
    replyPinyin: '',
    replyVi: 'Kết nối AI tạm gián đoạn nhẹ.',
    followUpVi: 'Bạn nói lại câu vừa rồi giúp mình nhé!',
    speakText: '',
    isChinesePractice: hasChineseInInput,
    turnScore: fallbackErrors.length > 0 ? 6.0 : 7.5,
    strengthNote: '',
    errors: fallbackErrors,
    isFallback: true
  };
}

export async function recognizeHandwritingWithVision(imageBase64: string): Promise<string[]> {
  const client = getOpenAIClient();
  if (!client || !imageBase64) return [];
  try {
    const resp = await client.chat.completions.create({
      model: env.aiVisionModel,
      max_tokens: 80,
      temperature: 0.1,
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: 'Nhận diện chữ Hán viết tay trong ảnh. CHỈ trả về JSON thuần gồm tối đa 8 chữ Hán ứng viên giống nhất theo thứ tự giảm dần độ chính xác: {"candidates":["你","他","好"]}'
            },
            { type: 'image_url', image_url: { url: imageBase64 } }
          ]
        }
      ]
    });
    const parsed = safeJsonParse<{ candidates?: string[] }>(resp.choices[0]?.message?.content || '');
    if (Array.isArray(parsed?.candidates)) {
      return parsed.candidates
        .map((c) => String(c).trim())
        .filter((c) => /^[\u4e00-\u9fff]{1,4}$/.test(c))
        .slice(0, 10);
    }
  } catch (err) {
    console.warn('[AI Vision Handwrite] Fallback OCR error:', err);
  }
  return [];
}
