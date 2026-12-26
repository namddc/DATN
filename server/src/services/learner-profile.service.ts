import {
  DailyCheckinEvaluation,
  DetectedProfileError,
  SpeakingGradeResult,
  VoiceDetectedError,
  WritingGradeResult,
  analyzeLearnerUtterances,
  detectDeterministicChineseErrors,
  generatePersonalizedCheckinPrompt
} from '../lib/ai-client';
import { prisma } from '../lib/prisma';
import { aiRepository } from '../repositories/ai.repository';
import {
  FocusTopicItem,
  LearnerAiProfileRecord,
  LexicalStats,
  PersonalizedCheckinPrompt,
  RecurringErrorItem,
  ScoreHistoryPoint,
  learnerProfileRepository
} from '../repositories/learner-profile.repository';
import { userRepository } from '../repositories/user.repository';

// In-memory cached HSK 3.0 dictionary (3,654 words) for fast objective lexical profiling
let cachedVocabMap: Map<string, number> | null = null;
let vocabMaxLen = 4;

async function getVocabLevelMap(): Promise<Map<string, number>> {
  if (cachedVocabMap) return cachedVocabMap;
  const rows = await prisma.vocabulary.findMany({
    select: { hanzi: true, hskLevel: true },
    orderBy: { hskLevel: 'asc' }
  });
  const map = new Map<string, number>();
  let maxL = 2;
  for (const r of rows) {
    const clean = r.hanzi.trim();
    if (!clean) continue;
    if (!map.has(clean)) map.set(clean, r.hskLevel);
    if (clean.length > maxL && clean.length <= 6) maxL = clean.length;
  }
  vocabMaxLen = maxL;
  cachedVocabMap = map;
  return map;
}

function parseBaseHsk(levelStr?: string | null): number {
  const s = (levelStr || '').toLowerCase();
  if (s.includes('0') || s.includes('mới') || s.includes('beginner')) return 1.0;
  const m = s.match(/([1-5])/);
  return m ? Number(m[1]) : 1.5;
}

function formatLevelLabel(hsk: number): string {
  if (hsk < 1.5) return `HSK ${hsk.toFixed(1)} · Khởi đầu`;
  if (hsk < 2.5) return `HSK ${hsk.toFixed(1)} · Sơ cấp`;
  if (hsk < 3.5) return `HSK ${hsk.toFixed(1)} · Sơ trung cấp`;
  if (hsk < 4.5) return `HSK ${hsk.toFixed(1)} · Trung cấp`;
  return `HSK ${hsk.toFixed(1)} · Trung cao cấp`;
}

function formatVnShortDate(d = new Date()): string {
  const vn = new Date(d.getTime() + 7 * 60 * 60 * 1000);
  const dd = String(vn.getUTCDate()).padStart(2, '0');
  const mm = String(vn.getUTCMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}`;
}

function emaInt(prev: number, next: number, turns: number): number {
  const alpha = turns <= 1 ? 0.65 : turns <= 4 ? 0.42 : 0.28;
  return Math.max(20, Math.min(98, Math.round(prev * (1 - alpha) + next * alpha)));
}

function emaHsk(prev: number, next: number, turns: number): number {
  const alpha = turns <= 1 ? 0.6 : turns <= 4 ? 0.35 : 0.22;
  const raw = prev * (1 - alpha) + next * alpha;
  return Math.round(Math.max(1.0, Math.min(5.5, raw)) * 10) / 10;
}

async function analyzeLexicalProduction(texts: string[], prev?: LexicalStats): Promise<{ stats: LexicalStats; lexicalHsk: number; summary: string }> {
  const map = await getVocabLevelMap();
  const joined = texts.join(' ');
  const hanziMatches = joined.match(/[\u4e00-\u9fff]/g) || [];
  const totalNewHanzi = hanziMatches.length;

  const foundByLevel: Record<number, Set<string>> = { 1: new Set(), 2: new Set(), 3: new Set(), 4: new Set(), 5: new Set() };
  const wordFreq = new Map<string, number>();

  // Greedy longest-match tokenizer across all Chinese spans
  const spans = joined.match(/[\u4e00-\u9fff]+/g) || [];
  for (const span of spans) {
    let i = 0;
    while (i < span.length) {
      let matched = false;
      for (let len = Math.min(vocabMaxLen, span.length - i); len >= 1; len--) {
        const sub = span.slice(i, i + len);
        const lv = map.get(sub);
        if (lv) {
          if (foundByLevel[lv]) foundByLevel[lv].add(sub);
          wordFreq.set(sub, (wordFreq.get(sub) || 0) + 1);
          i += len;
          matched = true;
          break;
        }
      }
      if (!matched) i += 1;
    }
  }

  const prevByHsk = prev?.uniqueWordsByHsk || { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 };
  const uniqueWordsByHsk: Record<string, number> = {
    '1': Math.max(Number(prevByHsk['1'] || 0), foundByLevel[1].size) + (prev ? Math.min(3, foundByLevel[1].size) : 0),
    '2': Math.max(Number(prevByHsk['2'] || 0), foundByLevel[2].size) + (prev ? Math.min(3, foundByLevel[2].size) : 0),
    '3': Math.max(Number(prevByHsk['3'] || 0), foundByLevel[3].size) + (prev ? Math.min(3, foundByLevel[3].size) : 0),
    '4': Math.max(Number(prevByHsk['4'] || 0), foundByLevel[4].size) + (prev ? Math.min(2, foundByLevel[4].size) : 0),
    '5': Math.max(Number(prevByHsk['5'] || 0), foundByLevel[5].size) + (prev ? Math.min(2, foundByLevel[5].size) : 0)
  };

  let highestHskUsed = prev?.highestHskUsed || 1;
  for (const lv of [5, 4, 3, 2, 1]) {
    if (foundByLevel[lv].size > 0 || uniqueWordsByHsk[String(lv)] > 0) {
      highestHskUsed = Math.max(highestHskUsed, lv);
      break;
    }
  }

  // Weighted lexical HSK estimation from real vocabulary produced
  let weightSum = 0;
  let countSum = 0;
  for (const lv of [1, 2, 3, 4, 5]) {
    const c = foundByLevel[lv].size;
    weightSum += c * lv;
    countSum += c;
  }
  const lexicalHsk =
    countSum === 0
      ? 1.5
      : Math.round(Math.max(1.0, Math.min(5.0, (weightSum / countSum) * 1.15)) * 10) / 10;

  const newTop = [...wordFreq.entries()]
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    .map(([w]) => w)
    .filter((w) => w.length >= 2)
    .slice(0, 6);
  const topUsedWords = Array.from(new Set([...newTop, ...(prev?.topUsedWords || [])])).slice(0, 10);

  const stats: LexicalStats = {
    totalHanziProduced: (prev?.totalHanziProduced || 0) + totalNewHanzi,
    uniqueWordsByHsk,
    highestHskUsed,
    topUsedWords
  };

  const summary = `Vừa viết ${totalNewHanzi} chữ Hán (HSK1: ${foundByLevel[1].size}, HSK2: ${foundByLevel[2].size}, HSK3: ${foundByLevel[3].size}, HSK4+: ${foundByLevel[4].size + foundByLevel[5].size} từ thực dùng)`;
  return { stats, lexicalHsk, summary };
}

async function resolveGrammarLink(keyword: string, topic: string): Promise<{ id?: number; title?: string; deepLink: string }> {
  const kw = (keyword || '').trim();
  const candidates = [kw, ...(topic.match(/[\u4e00-\u9fff]{1,4}/g) || [])].filter(Boolean);

  for (const q of candidates) {
    const hit = await prisma.grammarLesson.findFirst({
      where: {
        OR: [
          { title: { contains: q, mode: 'insensitive' } },
          { formula: { contains: q, mode: 'insensitive' } }
        ]
      },
      orderBy: { hskLevel: 'asc' },
      select: { id: true, title: true }
    });
    if (hit) {
      return {
        id: hit.id,
        title: hit.title.replace(/^HSK\s*\d+\s*[·\-–—:]\s*/i, ''),
        deepLink: `/grammar?q=${encodeURIComponent(q)}`
      };
    }
  }
  return { deepLink: kw ? `/grammar?q=${encodeURIComponent(kw)}` : '/grammar' };
}

interface IncomingProfileError {
  code: string;
  topic: string;
  category?: RecurringErrorItem['category'];
  example: string;
  correction: string;
  grammarKeyword: string;
  grammarLessonId?: number;
  grammarTitle?: string;
  deepLink?: string;
}

export interface ExamReviewItemInput {
  questionType: string;
  part?: string;
  prompt: string;
  picked: string | number | null;
  isCorrect: boolean;
  explain: string;
}

function classifyExamSkill(questionType: string, part = ''): 'listening' | 'reading' | 'writing' | 'speaking' {
  const qt = (questionType || '').toLowerCase();
  if (qt === 'writing') return 'writing';
  if (qt === 'speaking') return 'speaking';
  const p = (part || '').toLowerCase();
  if (p.includes('nghe') || p.includes('听') || p.includes('listen')) return 'listening';
  if (p.includes('viết') || p.includes('写') || p.includes('writ')) return 'writing';
  if (p.includes('nói') || p.includes('口') || p.includes('speak')) return 'speaking';
  return 'reading';
}

function cleanLessonTitle(raw: string): string {
  return (raw || '').replace(/^HSK\s*\d+\s*[·\-–—:]\s*/i, '').trim();
}

function extractPrimaryGrammarKeyword(title: string, formula = ''): string {
  const clean = cleanLessonTitle(title);
  const fromTitle = clean.match(/[\u4e00-\u9fff]{1,4}/);
  if (fromTitle) return fromTitle[0];
  const fromFormula = (formula || '').match(/[\u4e00-\u9fff]{1,4}/);
  return fromFormula ? fromFormula[0] : '';
}

function mergeStrengths(existing: string[], additions: string[]): string[] {
  const filteredExisting = (existing || []).filter(
    (s) => s && !s.startsWith('Sẵn sàng bắt đầu xây dựng hồ sơ')
  );
  const out: string[] = [];
  const seen = new Set<string>();
  for (const s of [...additions, ...filteredExisting]) {
    const clean = (s || '').trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= 3) break;
  }
  return out.length ? out : existing;
}

async function mergeRecurringErrors(
  existing: RecurringErrorItem[],
  incoming: Array<DetectedProfileError | IncomingProfileError>
): Promise<RecurringErrorItem[]> {
  const list = existing.map((e) => ({ ...e }));
  const nowIso = new Date().toISOString();

  for (const err of incoming) {
    const normCode = (err.code || 'general').toLowerCase().trim();
    const normKw = (err.grammarKeyword || '').trim();
    const errCat: RecurringErrorItem['category'] = err.category || 'grammar';
    const explicitLessonId = 'grammarLessonId' in err ? err.grammarLessonId : undefined;
    const explicitTitle = 'grammarTitle' in err ? err.grammarTitle : undefined;
    const explicitLink = 'deepLink' in err ? err.deepLink : undefined;

    const matchIdx = list.findIndex(
      (item) =>
        item.code === normCode ||
        (explicitLessonId && item.grammarLessonId === explicitLessonId) ||
        (normKw && item.grammarKeyword === normKw && item.category === 'grammar' && errCat === 'grammar') ||
        item.topic.toLowerCase() === err.topic.toLowerCase()
    );

    if (matchIdx >= 0) {
      const cur = list[matchIdx];
      cur.count += 1;
      cur.lastExample = err.example || cur.lastExample;
      cur.correction = err.correction || cur.correction;
      cur.lastSeenAt = nowIso;
      if (explicitLink) cur.deepLink = explicitLink;
      if (explicitLessonId) cur.grammarLessonId = explicitLessonId;
      if (explicitTitle) cur.grammarTitle = explicitTitle;
      if (!cur.grammarLessonId && errCat === 'grammar' && (normKw || err.topic)) {
        const resolved = await resolveGrammarLink(normKw || cur.grammarKeyword, err.topic);
        cur.grammarLessonId = resolved.id;
        cur.grammarTitle = resolved.title;
        cur.deepLink = resolved.deepLink;
      }
    } else {
      let lessonId = explicitLessonId;
      let lessonTitle = explicitTitle;
      let deepLink = explicitLink || '';

      if (!deepLink) {
        if (errCat === 'listening' || errCat === 'reading' || errCat === 'exam') {
          deepLink = errCat === 'exam' ? '/exam' : `/skills?tab=${errCat}`;
        } else {
          const resolved = await resolveGrammarLink(normKw, err.topic);
          lessonId = lessonId ?? resolved.id;
          lessonTitle = lessonTitle ?? resolved.title;
          deepLink = resolved.deepLink;
        }
      }

      list.push({
        code: normCode,
        topic: err.topic,
        category: errCat,
        count: 1,
        lastExample: err.example || '',
        correction: err.correction || '',
        grammarKeyword: normKw,
        grammarLessonId: lessonId,
        grammarTitle: lessonTitle,
        deepLink,
        lastSeenAt: nowIso
      });
    }
  }

  return list
    .sort((a, b) => b.count - a.count || new Date(b.lastSeenAt).getTime() - new Date(a.lastSeenAt).getTime())
    .slice(0, 6);
}

function buildFocusTopics(errors: RecurringErrorItem[], estimatedHsk: number): FocusTopicItem[] {
  const topics: FocusTopicItem[] = errors.slice(0, 2).map((e) => {
    const isSkill = (e.deepLink || '').startsWith('/skills');
    const isExam = (e.deepLink || '').startsWith('/exam');
    return {
      label: isSkill
        ? `Củng cố kỹ năng: ${e.topic}`
        : isExam
        ? `Luyện đề HSK: ${e.topic}`
        : e.grammarTitle
        ? `Ôn ngữ pháp: ${e.grammarTitle}`
        : `Khắc phục: ${e.topic}`,
      reason: `Ghi nhận ${e.count} lần qua luyện tập & giao tiếp (${e.lastExample ? `"${e.lastExample}"` : e.topic}).`,
      targetScreen: isSkill ? '/skills' : isExam ? '/exam' : '/grammar',
      deepLink: e.deepLink || '/grammar'
    };
  });

  const targetHsk = Math.min(5, Math.max(1, Math.round(estimatedHsk + 0.4)));
  topics.push({
    label: `Mở rộng từ vựng & phản xạ HSK ${targetHsk}`,
    reason: `Năng lực tổng hợp ước lượng HSK ${estimatedHsk.toFixed(1)} — phù hợp củng cố vốn từ Cấp ${targetHsk}.`,
    targetScreen: '/vocab',
    deepLink: '/vocab'
  });
  return topics.slice(0, 3);
}

function buildCompactMemoryString(profile: LearnerAiProfileRecord): string {
  const topErrs = profile.recurringErrorsJson
    .slice(0, 3)
    .map((e) => `${e.topic} (${e.count} lần${e.lastExample ? `, VD: "${e.lastExample}"${e.correction ? ` → "${e.correction}"` : ''}` : ''})`)
    .join('; ');
  const strengths = profile.strengthsJson.slice(0, 2).join(', ');
  const recentExam = [...profile.scoreHistoryJson].reverse().find((h) => h.source === 'exam');
  return (
    `[BỘ NHỚ NĂNG LỰC HỌC VIÊN (tổng hợp tự động từ ${profile.totalAnalyzedTurns} hoạt động luyện tập, thi thử HSK & hỏi đáp AI): ` +
    `Trình độ ước lượng thực tế HSK ${profile.estimatedHsk.toFixed(1)} (Từ vựng ${profile.vocabScore}/100, Ngữ pháp ${profile.grammarScore}/100, Lưu loát ${profile.fluencyScore}/100). ` +
    (recentExam ? `Kết quả thi thử gần nhất: ${recentExam.note} (${recentExam.score}%). ` : '') +
    (topErrs ? `Điểm yếu & lỗi lặp lại cần ưu tiên kèm cặp: ${topErrs}. ` : 'Chưa phát hiện lỗi ngữ pháp lặp lại nghiêm trọng. ') +
    (strengths ? `Điểm mạnh: ${strengths}.` : '') +
    `]`
  );
}

export const learnerProfileService = {
  invalidateVocabCache() {
    cachedVocabMap = null;
  },

  async getOrCreateProfile(userId: string): Promise<LearnerAiProfileRecord> {
    const existing = await learnerProfileRepository.findByUserId(userId);
    if (existing) return existing;

    const user = await userRepository.findSafeById(userId);
    const baseHsk = parseBaseHsk(user?.currentLevel);

    // Bootstrap intelligently from existing Check-ins, Writings, Chats, HSK Exams & Grammar Quizzes
    const [checkins, writings, userChats, examAttempts, grammarProgress] = await Promise.all([
      prisma.dailyCheckinLog.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 5 }),
      prisma.writingSubmission.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 5 }),
      prisma.chatMessage.findMany({
        where: { role: 'user', session: { userId } },
        orderBy: { createdAt: 'desc' },
        take: 8
      }),
      prisma.examAttempt.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 5,
        include: { exam: { select: { title: true, level: true } } }
      }),
      prisma.userGrammarProgress.findMany({
        where: { userId },
        orderBy: { updatedAt: 'desc' },
        take: 5,
        include: { lesson: { select: { id: true, title: true, formula: true, hskLevel: true } } }
      })
    ]);

    const chineseTexts = [
      ...checkins.map((c) => c.userResponse),
      ...writings.map((w) => w.content),
      ...userChats.map((m) => m.content)
    ].filter((t) => /[\u4e00-\u9fff]{2,}/.test(t));

    const { stats: lexStats } = await analyzeLexicalProduction(chineseTexts);
    const detErrors: Array<DetectedProfileError | IncomingProfileError> = detectDeterministicChineseErrors(chineseTexts.join(' '));
    for (const gp of grammarProgress) {
      if (!gp.completed && gp.lesson) {
        const cleanTitle = cleanLessonTitle(gp.lesson.title);
        const kw = extractPrimaryGrammarKeyword(cleanTitle, gp.lesson.formula);
        detErrors.push({
          code: `grammar_lesson_${gp.lesson.id}`,
          topic: cleanTitle,
          category: 'grammar',
          example: `Chưa vượt qua mini-quiz "${cleanTitle}"`,
          correction: gp.lesson.formula,
          grammarKeyword: kw,
          grammarLessonId: gp.lesson.id,
          grammarTitle: cleanTitle,
          deepLink: `/grammar?q=${encodeURIComponent(kw || cleanTitle.slice(0, 20))}`
        });
      }
    }
    const mergedErrors = await mergeRecurringErrors([], detErrors);

    const scoreSamples10: number[] = [
      ...checkins.map((c) => c.score),
      ...writings.map((w) => w.scoreOverall),
      ...examAttempts.map((a) => (a.score / Math.max(1, a.totalQuestions)) * 10)
    ];
    const avgScore10 =
      scoreSamples10.length > 0
        ? scoreSamples10.reduce((a, b) => a + b, 0) / scoreSamples10.length
        : 7.0;

    const baseScore = Math.max(48, Math.min(88, Math.round(avgScore10 * 9.2)));
    const turns =
      checkins.length +
      writings.length +
      examAttempts.length +
      grammarProgress.length +
      userChats.filter((m) => /[\u4e00-\u9fff]{2,}/.test(m.content)).length;

    const history: ScoreHistoryPoint[] = [
      ...checkins
        .slice()
        .reverse()
        .map((c) => ({
          date: formatVnShortDate(c.createdAt),
          hsk: baseHsk,
          score: Math.round(c.score * 10),
          source: 'checkin' as const,
          note: c.topic
        })),
      ...writings
        .slice()
        .reverse()
        .map((w) => ({
          date: formatVnShortDate(w.createdAt),
          hsk: baseHsk,
          score: Math.round(w.scoreOverall * 10),
          source: 'writing' as const,
          note: 'Bài viết AI chấm'
        })),
      ...examAttempts
        .slice()
        .reverse()
        .map((a) => ({
          date: formatVnShortDate(a.createdAt),
          hsk: a.exam?.level || baseHsk,
          score: Math.round((a.score / Math.max(1, a.totalQuestions)) * 100),
          source: 'exam' as const,
          note: `Thi HSK ${a.exam?.level || Math.round(baseHsk)} (${a.score}/${a.totalQuestions})`
        }))
    ].slice(-12);

    const strengths =
      turns > 0
        ? ['Duy trì thói quen luyện tập & tương tác đều đặn', `Nền tảng hiện phù hợp khung HSK ${Math.round(baseHsk)}`]
        : ['Sẵn sàng bắt đầu xây dựng hồ sơ năng lực qua buổi học đầu tiên'];

    const memorySummary =
      mergedErrors.length > 0
        ? `Trình độ ước lượng ban đầu HSK ${baseHsk.toFixed(1)}. Cần lưu ý khắc phục: ${mergedErrors
            .map((e) => e.topic)
            .join(', ')}.`
        : `Trình độ ước lượng ban đầu HSK ${baseHsk.toFixed(1)}. Hệ thống sẽ tự động cập nhật năng lực khi bạn luyện tập, làm bài thi HSK và hỏi đáp cùng Gia sư AI.`;

    return learnerProfileRepository.upsert(userId, {
      estimatedHsk: baseHsk,
      levelLabel: formatLevelLabel(baseHsk),
      totalAnalyzedTurns: turns,
      vocabScore: baseScore,
      grammarScore: mergedErrors.length > 0 ? Math.max(45, baseScore - 8) : baseScore,
      fluencyScore: baseScore,
      naturalnessScore: Math.max(48, baseScore - 3),
      lexicalStatsJson: lexStats,
      recurringErrorsJson: mergedErrors,
      strengthsJson: strengths,
      focusTopicsJson: buildFocusTopics(mergedErrors, baseHsk),
      memorySummary,
      nextCheckinPromptJson: null,
      scoreHistoryJson: history,
      lastAnalyzedAt: turns > 0 ? new Date() : null
    });
  },

  async getPromptMemoryContext(userId: string): Promise<string> {
    try {
      const [profile, recentRatings] = await Promise.all([
        this.getOrCreateProfile(userId),
        aiRepository.getRecentFeedback(userId, 4).catch(() => [])
      ]);
      const baseMemory =
        profile.totalAnalyzedTurns > 0 || profile.recurringErrorsJson.length > 0
          ? buildCompactMemoryString(profile)
          : '';

      const lowRatings = recentRatings.filter((r) => typeof r.rating === 'number' && r.rating <= 3);
      const feedbackNotes = Array.from(
        new Set(lowRatings.map((r) => (r.feedbackNote || '').trim()).filter(Boolean))
      ).slice(0, 3);

      let ratingHint = '';
      if (lowRatings.length > 0) {
        const avgLow = (
          lowRatings.reduce((sum, r) => sum + (r.rating || 0), 0) / lowRatings.length
        ).toFixed(1);
        ratingHint =
          feedbackNotes.length > 0
            ? `Phản hồi đánh giá gần đây của học viên (${avgLow}/5 sao): học viên mong muốn "${feedbackNotes.join(', ')}". Hãy chủ động điều chỉnh cách giải thích để cải thiện đúng điểm này.`
            : `Phản hồi đánh giá gần đây của học viên (${avgLow}/5 sao): hãy giải thích rõ ràng, trực quan hơn và kèm ví dụ tiếng Trung sát thực tế.`;
      }

      return [baseMemory, ratingHint].filter(Boolean).join('\n');
    } catch {
      return '';
    }
  },

  async analyzeChineseUtterances(
    userId: string,
    utterances: string[],
    source: 'chat' | 'checkin' | 'writing' | 'speaking',
    noteLabel: string,
    refreshPromptAfter = false,
    overrideScore100?: number
  ): Promise<{ profile: LearnerAiProfileRecord; newlyDetectedErrors: DetectedProfileError[]; analysisScore: number }> {
    const cleanUtterances = utterances
      .map((u) => u.trim())
      .filter((u) => (u.match(/[\u4e00-\u9fff]/g) || []).length >= 2);

    const current = await this.getOrCreateProfile(userId);
    if (cleanUtterances.length === 0) {
      return {
        profile: current,
        newlyDetectedErrors: [],
        analysisScore: Math.round((current.vocabScore + current.grammarScore + current.fluencyScore + current.naturalnessScore) / 4)
      };
    }

    const user = await userRepository.findSafeById(userId);
    const userLevel = user?.currentLevel || `HSK ${Math.round(current.estimatedHsk)}`;
    const { stats: lexStats, lexicalHsk, summary: lexicalSummary } = await analyzeLexicalProduction(
      cleanUtterances,
      current.lexicalStatsJson
    );

    const existingErrSummary = current.recurringErrorsJson
      .slice(0, 4)
      .map((e) => `${e.code}: ${e.topic} (${e.count} lần)`)
      .join('; ');

    const analysis = await analyzeLearnerUtterances({
      userLevel,
      utterances: cleanUtterances,
      existingErrorsSummary: existingErrSummary,
      lexicalSummary,
      fallbackHsk: Math.round(((current.estimatedHsk * 0.7 + lexicalHsk * 0.3) * 10)) / 10
    });

    const nextTurns = current.totalAnalyzedTurns + 1;
    const blendedHskTarget = Math.round((analysis.estimatedHsk * 0.75 + lexicalHsk * 0.25) * 10) / 10;
    const fluencyTarget =
      overrideScore100 !== undefined
        ? Math.round(analysis.fluencyScore * 0.55 + overrideScore100 * 0.45)
        : analysis.fluencyScore;
    const naturalTarget =
      overrideScore100 !== undefined
        ? Math.round(analysis.naturalnessScore * 0.55 + overrideScore100 * 0.45)
        : analysis.naturalnessScore;

    const nextHsk = emaHsk(current.estimatedHsk, blendedHskTarget, nextTurns);
    const nextVocab = emaInt(current.vocabScore, analysis.vocabScore, nextTurns);
    const nextGrammar = emaInt(current.grammarScore, analysis.grammarScore, nextTurns);
    const nextFluency = emaInt(current.fluencyScore, fluencyTarget, nextTurns);
    const nextNatural = emaInt(current.naturalnessScore, naturalTarget, nextTurns);

    const mergedErrors = await mergeRecurringErrors(current.recurringErrorsJson, analysis.detectedErrors);
    const avgRoundScore = Math.round((analysis.vocabScore + analysis.grammarScore + fluencyTarget + naturalTarget) / 4);
    const historyScore =
      overrideScore100 !== undefined
        ? Math.max(0, Math.min(100, Math.round(overrideScore100)))
        : avgRoundScore;

    const nextHistory: ScoreHistoryPoint[] = [
      ...current.scoreHistoryJson,
      {
        date: formatVnShortDate(),
        hsk: nextHsk,
        score: historyScore,
        source,
        note: noteLabel
      }
    ].slice(-12);

    const nextPrompt: PersonalizedCheckinPrompt | null = current.nextCheckinPromptJson;
    // Automatically refresh personalized check-in prompt whenever new errors are detected or none exists yet
    const shouldRefreshPromptAsync =
      refreshPromptAfter || analysis.detectedErrors.length > 0 || (!nextPrompt && mergedErrors.length > 0);

    const updated = await learnerProfileRepository.upsert(userId, {
      estimatedHsk: nextHsk,
      levelLabel: formatLevelLabel(nextHsk),
      totalAnalyzedTurns: nextTurns,
      vocabScore: nextVocab,
      grammarScore: nextGrammar,
      fluencyScore: nextFluency,
      naturalnessScore: nextNatural,
      lexicalStatsJson: lexStats,
      recurringErrorsJson: mergedErrors,
      strengthsJson: analysis.strengths.length ? analysis.strengths : current.strengthsJson,
      focusTopicsJson: buildFocusTopics(mergedErrors, nextHsk),
      memorySummary: analysis.memorySummary || current.memorySummary,
      nextCheckinPromptJson: nextPrompt,
      scoreHistoryJson: nextHistory,
      lastAnalyzedAt: new Date()
    });

    // Generate next adaptive daily check-in prompt in background so UX stays fast
    if (shouldRefreshPromptAsync) {
      void this.refreshPersonalizedPrompt(userId).catch((err) => {
        console.warn('[LearnerProfile] Async prompt refresh error:', err);
      });
    }

    return { profile: updated, newlyDetectedErrors: analysis.detectedErrors, analysisScore: avgRoundScore };
  },

  /** Silent automatic background profiling after every meaningful Chinese AI Tutor turn (>= 4 Hanzi) */
  analyzeChatMessageInBackground(userId: string, userMessage: string, mode: string) {
    const hanziCount = (userMessage.match(/[\u4e00-\u9fff]/g) || []).length;
    if (hanziCount < 4) return;
    const modeLabel =
      mode === 'roleplay'
        ? 'Hội thoại AI'
        : mode === 'correct'
        ? 'Sửa câu AI'
        : mode === 'translate'
        ? 'Dịch cùng AI'
        : 'Hỏi đáp AI';
    void this.analyzeChineseUtterances(userId, [userMessage], 'chat', modeLabel, false).catch((err) => {
      console.warn('[LearnerProfile] Background chat profiling error:', err);
    });
  },

  /** Explicit on-demand analysis of a full chat session (great for live demo & instant feedback!) */
  async analyzeChatSessionNow(userId: string, sessionId?: string) {
    const targetMessages = sessionId
      ? await prisma.chatMessage.findMany({
          where: { sessionId, role: 'user', session: { userId } },
          orderBy: { createdAt: 'desc' },
          take: 6
        })
      : await prisma.chatMessage.findMany({
          where: { role: 'user', session: { userId } },
          orderBy: { createdAt: 'desc' },
          take: 6
        });

    const chineseMsgs = targetMessages
      .map((m) => m.content)
      .filter((c) => (c.match(/[\u4e00-\u9fff]/g) || []).length >= 2)
      .reverse();

    if (chineseMsgs.length === 0) {
      const profile = await this.getOrCreateProfile(userId);
      return {
        profile,
        analyzedCount: 0,
        newlyDetectedErrors: [],
        message: 'Phiên trò chuyện chưa có câu tiếng Trung nào để phân tích. Hãy thử nhắn 1–2 câu bằng chữ Hán nhé!'
      };
    }

    const res = await this.analyzeChineseUtterances(
      userId,
      chineseMsgs,
      'chat',
      `Phân tích phiên chat (${chineseMsgs.length} câu)`,
      true
    );
    return {
      profile: res.profile,
      analyzedCount: chineseMsgs.length,
      newlyDetectedErrors: res.newlyDetectedErrors,
      analysisScore: res.analysisScore,
      message:
        res.newlyDetectedErrors.length > 0
          ? `AI đã phân tích ${chineseMsgs.length} câu tiếng Trung và cập nhật ${res.newlyDetectedErrors.length} điểm ngữ pháp cần chú ý vào bộ nhớ dài hạn!`
          : `AI đã phân tích ${chineseMsgs.length} câu tiếng Trung và cập nhật Hồ sơ năng lực (HSK ${res.profile.estimatedHsk.toFixed(1)})!`
    };
  },

  /** Wire Daily Check-in directly into long-term profile + refresh next prompt */
  async ingestCheckin(userId: string, userResponse: string, evaluation: DailyCheckinEvaluation) {
    const score100 = Math.round(Math.max(0, Math.min(10, Number(evaluation.score) || 0)) * 10);
    return this.analyzeChineseUtterances(
      userId,
      [userResponse],
      'checkin',
      `Check-in (${evaluation.score}/10)`,
      true,
      score100
    );
  },

  /** Reuse Writing Grader structured output (ZERO extra AI API call!) */
  async ingestWritingGrade(userId: string, content: string, graded: WritingGradeResult) {
    const current = await this.getOrCreateProfile(userId);
    const { stats: lexStats, lexicalHsk } = await analyzeLexicalProduction([content], current.lexicalStatsJson);

    const mappedErrors: DetectedProfileError[] = (graded.errors || []).slice(0, 2).map((e) => {
      const kwMatch = `${e.original} ${e.corrected} ${e.explain}`.match(/把|比|了|过|着|被|虽然|但是|因为|所以|没|不|的|得|地/);
      const kw = kwMatch ? kwMatch[0] : '';
      const code = kw ? `writing_${kw}` : 'writing_grammar';
      return {
        code,
        topic: e.explain.slice(0, 58),
        category: 'grammar',
        example: e.original.slice(0, 48),
        correction: e.corrected.slice(0, 60),
        grammarKeyword: kw
      };
    });

    const detErrors = detectDeterministicChineseErrors(content);
    for (const de of detErrors) {
      if (!mappedErrors.some((e) => e.grammarKeyword && e.grammarKeyword === de.grammarKeyword)) {
        mappedErrors.push(de);
      }
    }

    const nextTurns = current.totalAnalyzedTurns + 1;
    const nextHsk = emaHsk(current.estimatedHsk, lexicalHsk, nextTurns);
    const nextVocab = emaInt(current.vocabScore, Math.round(graded.scoreVocab * 10), nextTurns);
    const nextGrammar = emaInt(current.grammarScore, Math.round(graded.scoreGrammar * 10), nextTurns);
    const nextFluency = emaInt(current.fluencyScore, Math.round(graded.scoreCoherence * 10), nextTurns);
    const nextNatural = emaInt(current.naturalnessScore, Math.round(graded.scoreOverall * 10), nextTurns);
    const mergedErrors = await mergeRecurringErrors(current.recurringErrorsJson, mappedErrors.slice(0, 2));

    const nextHistory: ScoreHistoryPoint[] = [
      ...current.scoreHistoryJson,
      {
        date: formatVnShortDate(),
        hsk: nextHsk,
        score: Math.round(graded.scoreOverall * 10),
        source: 'writing' as const,
        note: `Viết AI (${graded.scoreOverall}/10)`
      }
    ].slice(-12);

    return learnerProfileRepository.upsert(userId, {
      estimatedHsk: nextHsk,
      levelLabel: formatLevelLabel(nextHsk),
      totalAnalyzedTurns: nextTurns,
      vocabScore: nextVocab,
      grammarScore: nextGrammar,
      fluencyScore: nextFluency,
      naturalnessScore: nextNatural,
      lexicalStatsJson: lexStats,
      recurringErrorsJson: mergedErrors,
      strengthsJson: current.strengthsJson,
      focusTopicsJson: buildFocusTopics(mergedErrors, nextHsk),
      memorySummary:
        mergedErrors.length > 0
          ? `Ước lượng HSK ${nextHsk.toFixed(1)}. Qua bài viết & giao tiếp, cần ưu tiên khắc phục: ${mergedErrors
              .slice(0, 2)
              .map((e) => e.topic)
              .join('; ')}.`
          : current.memorySummary,
      nextCheckinPromptJson: current.nextCheckinPromptJson,
      scoreHistoryJson: nextHistory,
      lastAnalyzedAt: new Date()
    });
  },

  /** Reuse Speaking Grader output (ZERO extra AI API call!) */
  async ingestSpeakingGrade(userId: string, transcript: string, graded: SpeakingGradeResult) {
    const current = await this.getOrCreateProfile(userId);
    const { stats: lexStats, lexicalHsk } = await analyzeLexicalProduction([transcript], current.lexicalStatsJson);
    const detErrors = detectDeterministicChineseErrors(transcript);
    const mergedErrors = await mergeRecurringErrors(current.recurringErrorsJson, detErrors);

    const nextTurns = current.totalAnalyzedTurns + 1;
    const nextHsk = emaHsk(current.estimatedHsk, lexicalHsk, nextTurns);
    const nextGrammar = emaInt(current.grammarScore, Math.round(graded.scoreGrammar * 10), nextTurns);
    const nextFluency = emaInt(current.fluencyScore, Math.round(graded.scoreFluency * 10), nextTurns);
    const nextNatural = emaInt(current.naturalnessScore, Math.round(graded.scorePronunciation * 10), nextTurns);

    const nextHistory: ScoreHistoryPoint[] = [
      ...current.scoreHistoryJson,
      {
        date: formatVnShortDate(),
        hsk: nextHsk,
        score: Math.round(graded.scoreOverall * 10),
        source: 'speaking' as const,
        note: `Luyện Nói (${graded.scoreOverall}/10)`
      }
    ].slice(-12);

    return learnerProfileRepository.upsert(userId, {
      estimatedHsk: nextHsk,
      levelLabel: formatLevelLabel(nextHsk),
      totalAnalyzedTurns: nextTurns,
      vocabScore: current.vocabScore,
      grammarScore: nextGrammar,
      fluencyScore: nextFluency,
      naturalnessScore: nextNatural,
      lexicalStatsJson: lexStats,
      recurringErrorsJson: mergedErrors,
      strengthsJson: current.strengthsJson,
      focusTopicsJson: buildFocusTopics(mergedErrors, nextHsk),
      memorySummary: current.memorySummary,
      nextCheckinPromptJson: current.nextCheckinPromptJson,
      scoreHistoryJson: nextHistory,
      lastAnalyzedAt: new Date()
    });
  },

  /**
   * Channel 5: Ingest HSK Mock Exam submission directly from PostgreSQL review (ZERO extra AI API calls!)
   * Evaluates per-skill breakdown, calibrates estimatedHsk, analyzes open-ended Hanzi answers,
   * detects weak skills & recurring grammar errors, and auto-clears mastered skills.
   */
  async ingestExamAttempt(
    userId: string,
    input: {
      examId: number;
      examTitle: string;
      hskLevel: number;
      score: number;
      totalQuestions: number;
      review: ExamReviewItemInput[];
    }
  ): Promise<LearnerAiProfileRecord> {
    const current = await this.getOrCreateProfile(userId);
    const total = Math.max(1, input.totalQuestions);
    const pct = Math.round((input.score / total) * 100);
    const lv = Math.max(1, Math.min(5, input.hskLevel || 1));

    // Per-section accuracy (listening, reading, writing, speaking)
    const sectionMap: Record<string, { correct: number; total: number }> = {};
    const openChineseAnswers: string[] = [];
    const wrongGrammarHits = new Map<string, { count: number; sample: string }>();

    for (const item of input.review) {
      const sec = classifyExamSkill(item.questionType, item.part);
      if (!sectionMap[sec]) sectionMap[sec] = { correct: 0, total: 0 };
      sectionMap[sec].total += 1;
      if (item.isCorrect) sectionMap[sec].correct += 1;

      if ((sec === 'writing' || sec === 'speaking') && typeof item.picked === 'string') {
        if ((item.picked.match(/[\u4e00-\u9fff]/g) || []).length >= 2) {
          openChineseAnswers.push(item.picked);
        }
      }

      if (!item.isCorrect && (sec === 'reading' || sec === 'writing')) {
        const textBlob = `${item.prompt || ''} ${item.explain || ''}`;
        const matches = textBlob.match(/把|被|比|虽然|但是|因为|所以|不但|只要|除了|越|了|过|着|得|地/g);
        if (matches) {
          const uniq = new Set(matches);
          for (const kw of uniq) {
            const prev = wrongGrammarHits.get(kw);
            const sample = (item.prompt || '').replace(/\s+/g, ' ').slice(0, 46);
            if (prev) {
              prev.count += 1;
            } else {
              wrongGrammarHits.set(kw, { count: 1, sample });
            }
          }
        }
      }
    }

    // Lexical profiling from open-ended writing/speaking answers in the exam
    let lexStats = current.lexicalStatsJson;
    const incomingErrors: Array<DetectedProfileError | IncomingProfileError> = [];
    if (openChineseAnswers.length > 0) {
      const lexRes = await analyzeLexicalProduction(openChineseAnswers, current.lexicalStatsJson);
      lexStats = lexRes.stats;
      incomingErrors.push(...detectDeterministicChineseErrors(openChineseAnswers.join(' ')));
    }

    // Calibrate target HSK from real exam accuracy
    const examHskTarget =
      pct >= 85
        ? Math.min(5.5, lv + 0.4)
        : pct >= 70
        ? Math.min(5.5, lv + 0.1)
        : pct >= 55
        ? Math.max(1.0, lv - 0.3)
        : Math.max(1.0, lv - 0.7);

    const secLabelMap: Record<string, string> = {
      listening: 'Nghe hiểu',
      reading: 'Đọc hiểu',
      writing: 'Viết',
      speaking: 'Nói HSK 3.0'
    };

    // Auto-clear prior weak-skill items if learner scored >= 80% on that section
    let workingErrors = current.recurringErrorsJson.map((e) => ({ ...e }));
    const weakestSections: Array<{ sec: string; pct: number; correct: number; total: number }> = [];

    for (const [sec, st] of Object.entries(sectionMap)) {
      if (st.total < 2) continue;
      const sPct = Math.round((st.correct / st.total) * 100);
      if (sPct >= 80) {
        workingErrors = workingErrors.filter(
          (e) => e.code !== `exam_${sec}_hsk${lv}` && e.code !== `skill_${sec}_hsk${lv}`
        );
      } else if (sPct < 65) {
        weakestSections.push({ sec, pct: sPct, correct: st.correct, total: st.total });
      }
    }

    weakestSections.sort((a, b) => a.pct - b.pct);
    if (weakestSections.length > 0) {
      const w = weakestSections[0];
      const secName = secLabelMap[w.sec] || w.sec;
      const validTab = ['listening', 'reading', 'writing', 'speaking'].includes(w.sec) ? w.sec : 'listening';
      incomingErrors.push({
        code: `exam_${w.sec}_hsk${lv}`,
        topic: `Kỹ năng ${secName} HSK ${lv} cần củng cố`,
        category: w.sec === 'listening' ? 'listening' : w.sec === 'reading' ? 'reading' : 'exam',
        example: `Đạt ${w.correct}/${w.total} câu (${w.pct}%) phần ${secName} trong ${input.examTitle.slice(0, 32)}`,
        correction: `Luyện thêm bài tập ${secName} cấp HSK ${lv} để nâng độ chính xác lên ≥ 80%`,
        grammarKeyword: '',
        deepLink: `/skills?hsk=${lv}&tab=${validTab}`
      });
    }

    // Pick top recurring grammar pattern from wrong exam questions (>= 2 hits)
    const topWrongGram = [...wrongGrammarHits.entries()]
      .filter(([, v]) => v.count >= 2)
      .sort((a, b) => b[1].count - a[1].count)[0];
    if (topWrongGram) {
      const [kw, info] = topWrongGram;
      incomingErrors.push({
        code: `exam_gram_${kw}`,
        topic: `Nhầm cấu trúc "${kw}" trong đề thi HSK ${lv}`,
        category: 'grammar',
        example: `Sai ${info.count} câu liên quan "${kw}" (${info.sample})`,
        correction: `Ôn lại cấu trúc ngữ pháp "${kw}" và làm mini-quiz củng cố`,
        grammarKeyword: kw
      });
    }

    const mergedErrors = await mergeRecurringErrors(workingErrors, incomingErrors.slice(0, 2));

    const listeningPct = sectionMap.listening ? Math.round((sectionMap.listening.correct / sectionMap.listening.total) * 100) : pct;
    const readingPct = sectionMap.reading ? Math.round((sectionMap.reading.correct / sectionMap.reading.total) * 100) : pct;
    const writingPct = sectionMap.writing ? Math.round((sectionMap.writing.correct / sectionMap.writing.total) * 100) : readingPct;

    const nextTurns = current.totalAnalyzedTurns + 1;
    const nextHsk = emaHsk(current.estimatedHsk, examHskTarget, nextTurns);
    const nextVocab = emaInt(current.vocabScore, Math.round(readingPct * 0.65 + pct * 0.35), nextTurns);
    const nextGrammar = emaInt(current.grammarScore, Math.round(writingPct * 0.55 + readingPct * 0.45), nextTurns);
    const nextFluency = emaInt(current.fluencyScore, Math.round(listeningPct * 0.65 + pct * 0.35), nextTurns);
    const nextNatural = emaInt(current.naturalnessScore, pct, nextTurns);

    const newStrengths: string[] = [];
    if (pct >= 75) {
      newStrengths.push(`Đạt ${pct}% đề thi thử HSK ${lv}`);
    } else {
      const bestSec = Object.entries(sectionMap)
        .filter(([, st]) => st.total >= 2 && (st.correct / st.total) * 100 >= 75)
        .sort((a, b) => b[1].correct / b[1].total - a[1].correct / a[1].total)[0];
      if (bestSec) {
        newStrengths.push(`Làm tốt phần ${secLabelMap[bestSec[0]] || bestSec[0]} HSK ${lv}`);
      }
    }

    const weakText =
      weakestSections.length > 0
        ? `Cần củng cố phần ${secLabelMap[weakestSections[0].sec] || weakestSections[0].sec} (${weakestSections[0].pct}%).`
        : 'Các phần kỹ năng trong đề thi khá đồng đều.';
    const nextSummary = `Ước lượng HSK ${nextHsk.toFixed(1)}. Vừa hoàn thành thi thử HSK ${lv} đạt ${input.score}/${total} câu (${pct}%). ${weakText}`;

    const nextHistory: ScoreHistoryPoint[] = [
      ...current.scoreHistoryJson,
      {
        date: formatVnShortDate(),
        hsk: nextHsk,
        score: pct,
        source: 'exam' as const,
        note: `Thi HSK ${lv} (${input.score}/${total})`
      }
    ].slice(-12);

    const updated = await learnerProfileRepository.upsert(userId, {
      estimatedHsk: nextHsk,
      levelLabel: formatLevelLabel(nextHsk),
      totalAnalyzedTurns: nextTurns,
      vocabScore: nextVocab,
      grammarScore: nextGrammar,
      fluencyScore: nextFluency,
      naturalnessScore: nextNatural,
      lexicalStatsJson: lexStats,
      recurringErrorsJson: mergedErrors,
      strengthsJson: mergeStrengths(current.strengthsJson, newStrengths),
      focusTopicsJson: buildFocusTopics(mergedErrors, nextHsk),
      memorySummary: nextSummary,
      nextCheckinPromptJson: current.nextCheckinPromptJson,
      scoreHistoryJson: nextHistory,
      lastAnalyzedAt: new Date()
    });

    if (incomingErrors.length > 0) {
      void this.refreshPersonalizedPrompt(userId).catch((err) => {
        console.warn('[LearnerProfile] Post-exam prompt refresh error:', err);
      });
    }

    return updated;
  },

  /**
   * Channel 6: Ingest Grammar Mini-Quiz submission (ZERO extra AI API calls!)
   * - Wrong answers → records exact PostgreSQL GrammarLesson into recurring errors & AI Memory.
   * - 100% pass → Auto-Mastery Closure clears matching recurring errors and boosts grammarScore!
   */
  async ingestGrammarQuiz(
    userId: string,
    input: {
      lessonId: number;
      hskLevel: number;
      title: string;
      formula: string;
      score: number;
      total: number;
    }
  ): Promise<LearnerAiProfileRecord> {
    const current = await this.getOrCreateProfile(userId);
    const total = Math.max(1, input.total);
    const pct = Math.round((input.score / total) * 100);
    const cleanTitle = cleanLessonTitle(input.title);
    const keyword = extractPrimaryGrammarKeyword(cleanTitle, input.formula);
    const lessonCode = `grammar_lesson_${input.lessonId}`;
    const deepLink = `/grammar?q=${encodeURIComponent(keyword || cleanTitle.slice(0, 20))}`;

    const nextTurns = current.totalAnalyzedTurns + 1;
    let mergedErrors = current.recurringErrorsJson;
    let newStrengths: string[] = [];
    let nextHsk = current.estimatedHsk;
    let nextGrammar = current.grammarScore;
    let nextSummary = current.memorySummary;

    if (input.score < total) {
      mergedErrors = await mergeRecurringErrors(current.recurringErrorsJson, [
        {
          code: lessonCode,
          topic: cleanTitle,
          category: 'grammar',
          example: `Làm sai ${total - input.score}/${total} câu quiz bài "${cleanTitle}"`,
          correction: input.formula || `Ôn lại cấu trúc ${cleanTitle}`,
          grammarKeyword: keyword,
          grammarLessonId: input.lessonId,
          grammarTitle: cleanTitle,
          deepLink
        }
      ]);
      nextGrammar = emaInt(current.grammarScore, Math.max(32, pct), nextTurns);
      nextSummary = `Ước lượng HSK ${nextHsk.toFixed(1)}. Vừa làm bài tập ngữ pháp "${cleanTitle}" (${input.score}/${total} đúng) — AI đã ghi nhớ để lồng ghép ôn tập cho bạn.`;
    } else {
      // Auto-Mastery Closure: clear any tracked error for this grammar point!
      const hadError = current.recurringErrorsJson.some(
        (e) =>
          e.code === lessonCode ||
          e.grammarLessonId === input.lessonId ||
          (keyword && e.grammarKeyword === keyword && e.category === 'grammar')
      );
      mergedErrors = current.recurringErrorsJson.filter(
        (e) =>
          !(
            e.code === lessonCode ||
            e.grammarLessonId === input.lessonId ||
            (keyword && e.grammarKeyword === keyword && e.category === 'grammar')
          )
      );
      nextGrammar = emaInt(current.grammarScore, Math.min(96, 82 + input.hskLevel * 3), nextTurns);
      if (input.hskLevel > current.estimatedHsk) {
        nextHsk = emaHsk(current.estimatedHsk, Math.min(5.5, input.hskLevel + 0.1), nextTurns);
      }
      newStrengths = [`Nắm vững ngữ pháp "${cleanTitle.slice(0, 30)}"`];
      nextSummary = hadError
        ? `Ước lượng HSK ${nextHsk.toFixed(1)}. Chúc mừng bạn đã vượt qua 100% bài ngữ pháp "${cleanTitle}" và khắc phục điểm yếu trước đó!`
        : `Ước lượng HSK ${nextHsk.toFixed(1)}. Hoàn thành xuất sắc mini-quiz ngữ pháp "${cleanTitle}" (${input.score}/${total}).`;
    }

    const nextHistory: ScoreHistoryPoint[] = [
      ...current.scoreHistoryJson,
      {
        date: formatVnShortDate(),
        hsk: nextHsk,
        score: pct,
        source: 'grammar' as const,
        note: `Ngữ pháp: ${cleanTitle.slice(0, 24)} (${input.score}/${total})`
      }
    ].slice(-12);

    const updated = await learnerProfileRepository.upsert(userId, {
      estimatedHsk: nextHsk,
      levelLabel: formatLevelLabel(nextHsk),
      totalAnalyzedTurns: nextTurns,
      vocabScore: current.vocabScore,
      grammarScore: nextGrammar,
      fluencyScore: current.fluencyScore,
      naturalnessScore: current.naturalnessScore,
      lexicalStatsJson: current.lexicalStatsJson,
      recurringErrorsJson: mergedErrors,
      strengthsJson: mergeStrengths(current.strengthsJson, newStrengths),
      focusTopicsJson: buildFocusTopics(mergedErrors, nextHsk),
      memorySummary: nextSummary,
      nextCheckinPromptJson: current.nextCheckinPromptJson,
      scoreHistoryJson: nextHistory,
      lastAnalyzedAt: new Date()
    });

    if (input.score < total) {
      void this.refreshPersonalizedPrompt(userId).catch((err) => {
        console.warn('[LearnerProfile] Post-grammar prompt refresh error:', err);
      });
    }

    return updated;
  },

  /**
   * Channel 7: Ingest Listening / Reading practice completion (ZERO extra AI API calls!)
   */
  async ingestSkillPractice(
    userId: string,
    input: { kind: 'listening' | 'reading'; title: string; hskLevel: number; score: number; total: number }
  ): Promise<LearnerAiProfileRecord> {
    const current = await this.getOrCreateProfile(userId);
    const total = Math.max(1, input.total);
    const pct = Math.round((input.score / total) * 100);
    const lv = Math.max(1, Math.min(5, input.hskLevel || 1));
    const kindLabel = input.kind === 'listening' ? 'Nghe hiểu' : 'Đọc hiểu';
    const skillCode = `skill_${input.kind}_hsk${lv}`;

    const hskTarget =
      pct >= 80
        ? Math.min(5.5, lv + 0.2)
        : pct < 60
        ? Math.max(1.0, lv - 0.5)
        : lv;

    const nextTurns = current.totalAnalyzedTurns + 1;
    const nextHsk = emaHsk(current.estimatedHsk, hskTarget, nextTurns);
    const nextVocab = input.kind === 'reading' ? emaInt(current.vocabScore, pct, nextTurns) : current.vocabScore;
    const nextGrammar = input.kind === 'reading' ? emaInt(current.grammarScore, pct, nextTurns) : current.grammarScore;
    const nextFluency = input.kind === 'listening' ? emaInt(current.fluencyScore, pct, nextTurns) : current.fluencyScore;

    let mergedErrors = current.recurringErrorsJson;
    let newStrengths: string[] = [];

    if (pct < 60) {
      mergedErrors = await mergeRecurringErrors(current.recurringErrorsJson, [
        {
          code: skillCode,
          topic: `Kỹ năng ${kindLabel} HSK ${lv} cần luyện thêm`,
          category: input.kind,
          example: `Bài "${input.title.slice(0, 36)}": đạt ${input.score}/${total} câu (${pct}%)`,
          correction: `Luyện nghe/đọc chậm theo từng câu ở cấp HSK ${lv} để nắm ý chính`,
          grammarKeyword: '',
          deepLink: `/skills?hsk=${lv}&tab=${input.kind}`
        }
      ]);
    } else if (pct >= 85) {
      mergedErrors = current.recurringErrorsJson.filter(
        (e) => e.code !== skillCode && e.code !== `exam_${input.kind}_hsk${lv}`
      );
      newStrengths = [`${kindLabel} HSK ${lv} tốt (${pct}%)`];
    }

    const nextSummary =
      pct < 60
        ? `Ước lượng HSK ${nextHsk.toFixed(1)}. Kết quả bài ${kindLabel} HSK ${lv} (${input.score}/${total}) cho thấy nên luyện thêm tốc độ & từ khóa ở kỹ năng này.`
        : `Ước lượng HSK ${nextHsk.toFixed(1)}. Hoàn thành tốt bài ${kindLabel} HSK ${lv} (${input.score}/${total} đúng).`;

    const nextHistory: ScoreHistoryPoint[] = [
      ...current.scoreHistoryJson,
      {
        date: formatVnShortDate(),
        hsk: nextHsk,
        score: pct,
        source: input.kind,
        note: `${input.kind === 'listening' ? 'Nghe' : 'Đọc'} HSK ${lv} (${input.score}/${total})`
      }
    ].slice(-12);

    return learnerProfileRepository.upsert(userId, {
      estimatedHsk: nextHsk,
      levelLabel: formatLevelLabel(nextHsk),
      totalAnalyzedTurns: nextTurns,
      vocabScore: nextVocab,
      grammarScore: nextGrammar,
      fluencyScore: nextFluency,
      naturalnessScore: current.naturalnessScore,
      lexicalStatsJson: current.lexicalStatsJson,
      recurringErrorsJson: mergedErrors,
      strengthsJson: mergeStrengths(current.strengthsJson, newStrengths),
      focusTopicsJson: buildFocusTopics(mergedErrors, nextHsk),
      memorySummary: nextSummary,
      nextCheckinPromptJson: current.nextCheckinPromptJson,
      scoreHistoryJson: nextHistory,
      lastAnalyzedAt: new Date()
    });
  },

  /**
   * Channel 8: Ingest Vocabulary Flashcard SRS progress cleanly (ZERO extra AI API calls!)
   * Deduplicates same-day vocab history entries so rapid flashcard clicking never spams the trend chart.
   */
  async ingestVocabReview(
    userId: string,
    input: { vocabId: number; status: 'new' | 'learning' | 'mastered' }
  ): Promise<LearnerAiProfileRecord> {
    const [current, vocab, masteredByLevel] = await Promise.all([
      this.getOrCreateProfile(userId),
      prisma.vocabulary.findUnique({ where: { id: input.vocabId }, select: { hanzi: true, hskLevel: true } }),
      prisma.userVocabProgress.findMany({
        where: { userId, status: 'mastered' },
        select: { vocab: { select: { hskLevel: true } } }
      })
    ]);

    if (!vocab) return current;

    const masteredCounts: Record<string, number> = { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 };
    for (const row of masteredByLevel) {
      const key = String(Math.max(1, Math.min(5, row.vocab.hskLevel)));
      masteredCounts[key] = (masteredCounts[key] || 0) + 1;
    }

    const prevLex = current.lexicalStatsJson;
    const uniqueWordsByHsk: Record<string, number> = {
      '1': Math.max(Number(prevLex.uniqueWordsByHsk?.['1'] || 0), masteredCounts['1']),
      '2': Math.max(Number(prevLex.uniqueWordsByHsk?.['2'] || 0), masteredCounts['2']),
      '3': Math.max(Number(prevLex.uniqueWordsByHsk?.['3'] || 0), masteredCounts['3']),
      '4': Math.max(Number(prevLex.uniqueWordsByHsk?.['4'] || 0), masteredCounts['4']),
      '5': Math.max(Number(prevLex.uniqueWordsByHsk?.['5'] || 0), masteredCounts['5'])
    };

    const highestHskUsed = Math.max(
      prevLex.highestHskUsed || 1,
      input.status === 'mastered' ? Math.min(5, vocab.hskLevel) : 1
    );
    const topUsedWords =
      input.status === 'mastered' && vocab.hanzi.length >= 2
        ? Array.from(new Set([vocab.hanzi, ...(prevLex.topUsedWords || [])])).slice(0, 10)
        : prevLex.topUsedWords || [];

    const totalMastered = masteredByLevel.length;
    const nextVocab =
      input.status === 'mastered'
        ? Math.min(96, Math.max(current.vocabScore, Math.min(96, current.vocabScore + 1)))
        : current.vocabScore;

    const todayStr = formatVnShortDate();
    const nextHistory = [...current.scoreHistoryJson];
    const lastIdx = nextHistory.length - 1;
    let nextTurns = current.totalAnalyzedTurns;
    const vocabNote = `Ôn Flashcard (${totalMastered} từ đã thuộc)`;

    if (lastIdx >= 0 && nextHistory[lastIdx].source === 'vocab' && nextHistory[lastIdx].date === todayStr) {
      nextHistory[lastIdx] = {
        date: todayStr,
        hsk: current.estimatedHsk,
        score: nextVocab,
        source: 'vocab',
        note: vocabNote
      };
    } else {
      nextTurns += 1;
      nextHistory.push({
        date: todayStr,
        hsk: current.estimatedHsk,
        score: nextVocab,
        source: 'vocab',
        note: vocabNote
      });
    }

    return learnerProfileRepository.upsert(userId, {
      estimatedHsk: current.estimatedHsk,
      levelLabel: current.levelLabel,
      totalAnalyzedTurns: nextTurns,
      vocabScore: nextVocab,
      grammarScore: current.grammarScore,
      fluencyScore: current.fluencyScore,
      naturalnessScore: current.naturalnessScore,
      lexicalStatsJson: {
        totalHanziProduced: prevLex.totalHanziProduced || 0,
        uniqueWordsByHsk,
        highestHskUsed,
        topUsedWords
      },
      recurringErrorsJson: current.recurringErrorsJson,
      strengthsJson: current.strengthsJson,
      focusTopicsJson: current.focusTopicsJson,
      memorySummary: current.memorySummary,
      nextCheckinPromptJson: current.nextCheckinPromptJson,
      scoreHistoryJson: nextHistory.slice(-12),
      lastAnalyzedAt: new Date()
    });
  },

  async ingestPlacementTest(
    userId: string,
    input: {
      score: number;
      total: number;
      detectedLevel: string;
      estimatedHsk: number;
      breakdown: { vocabPct: number; grammarPct: number; readingPct: number };
      missedTopics: Array<{
        code: string;
        topic: string;
        category: RecurringErrorItem['category'];
        example: string;
        correction: string;
        grammarKeyword: string;
        deepLink: string;
      }>;
    }
  ): Promise<LearnerAiProfileRecord> {
    const current = await this.getOrCreateProfile(userId);
    const total = Math.max(1, input.total);
    const pct = Math.round((input.score / total) * 100);
    const clampedHsk = Math.round(Math.max(1.0, Math.min(5.5, input.estimatedHsk)) * 10) / 10;

    const mergedErrors = await mergeRecurringErrors(
      current.recurringErrorsJson,
      input.missedTopics.slice(0, 3)
    );

    const clampScore = (v: number) => Math.max(30, Math.min(96, Math.round(v)));
    const nextVocab = clampScore(input.breakdown.vocabPct * 0.8 + pct * 0.2);
    const nextGrammar = clampScore(input.breakdown.grammarPct * 0.8 + pct * 0.2);
    const nextFluency = clampScore(input.breakdown.readingPct * 0.75 + pct * 0.25);
    const nextNatural = clampScore((nextVocab + nextGrammar + nextFluency) / 3);

    const newStrengths: string[] = [];
    if (input.breakdown.vocabPct >= 75) newStrengths.push(`Nền tảng từ vựng tốt (${input.breakdown.vocabPct}% bài đánh giá đầu vào)`);
    if (input.breakdown.grammarPct >= 75) newStrengths.push(`Nắm chắc trật tự câu & ngữ pháp cơ bản (${input.breakdown.grammarPct}%)`);
    if (input.breakdown.readingPct >= 75) newStrengths.push(`Đọc hiểu ý chính nhanh (${input.breakdown.readingPct}%)`);
    if (newStrengths.length === 0) {
      newStrengths.push(`Đã hoàn thành đánh giá trình độ đầu vào (${input.detectedLevel})`);
    }

    const nextSummary =
      input.missedTopics.length > 0
        ? `Đánh giá đầu vào đạt ${input.score}/${total} câu → xác định trình độ ${input.detectedLevel} (HSK ${clampedHsk.toFixed(1)}). Cần ưu tiên củng cố: ${input.missedTopics
            .slice(0, 2)
            .map((t) => t.topic)
            .join('; ')}.`
        : `Đánh giá đầu vào xuất sắc (${input.score}/${total} câu) → xác định trình độ ${input.detectedLevel} (HSK ${clampedHsk.toFixed(1)}). Sẵn sàng học chuyên sâu và luyện đề nâng cao.`;

    const nextHistory: ScoreHistoryPoint[] = [
      ...current.scoreHistoryJson,
      {
        date: formatVnShortDate(),
        hsk: clampedHsk,
        score: pct,
        source: 'exam' as const,
        note: `Đánh giá đầu vào (${input.score}/${total})`
      }
    ].slice(-12);

    return learnerProfileRepository.upsert(userId, {
      estimatedHsk: clampedHsk,
      levelLabel: formatLevelLabel(clampedHsk),
      totalAnalyzedTurns: current.totalAnalyzedTurns + 1,
      vocabScore: nextVocab,
      grammarScore: nextGrammar,
      fluencyScore: nextFluency,
      naturalnessScore: nextNatural,
      lexicalStatsJson: current.lexicalStatsJson,
      recurringErrorsJson: mergedErrors,
      strengthsJson: mergeStrengths(current.strengthsJson, newStrengths),
      focusTopicsJson: buildFocusTopics(mergedErrors, clampedHsk),
      memorySummary: nextSummary,
      nextCheckinPromptJson: current.nextCheckinPromptJson,
      scoreHistoryJson: nextHistory,
      lastAnalyzedAt: new Date()
    });
  },

  async refreshPersonalizedPrompt(userId: string): Promise<{ prompt: PersonalizedCheckinPrompt; profile: LearnerAiProfileRecord }> {
    const current = await this.getOrCreateProfile(userId);
    const user = await userRepository.findSafeById(userId);
    const topWeak = current.recurringErrorsJson[0];
    const prompt = await generatePersonalizedCheckinPrompt({
      userLevel: user?.currentLevel || `HSK ${Math.round(current.estimatedHsk)}`,
      estimatedHsk: current.estimatedHsk,
      targetWeakness: topWeak?.topic || 'Phản xạ giao tiếp tự nhiên theo cấp độ HSK',
      grammarKeyword: topWeak?.grammarKeyword,
      previousTopic: current.nextCheckinPromptJson?.topic
    });

    const updated = await learnerProfileRepository.upsert(userId, {
      estimatedHsk: current.estimatedHsk,
      levelLabel: current.levelLabel,
      totalAnalyzedTurns: current.totalAnalyzedTurns,
      vocabScore: current.vocabScore,
      grammarScore: current.grammarScore,
      fluencyScore: current.fluencyScore,
      naturalnessScore: current.naturalnessScore,
      lexicalStatsJson: current.lexicalStatsJson,
      recurringErrorsJson: current.recurringErrorsJson,
      strengthsJson: current.strengthsJson,
      focusTopicsJson: current.focusTopicsJson,
      memorySummary: current.memorySummary,
      nextCheckinPromptJson: prompt,
      scoreHistoryJson: current.scoreHistoryJson,
      lastAnalyzedAt: current.lastAnalyzedAt
    });
    return { prompt, profile: updated };
  },

  async ingestVoiceTurn(
    userId: string,
    input: {
      transcript: string;
      turnScore: number;
      errors: VoiceDetectedError[];
      strengthNote?: string;
    }
  ): Promise<LearnerAiProfileRecord> {
    const current = await this.getOrCreateProfile(userId);
    const hasChinese = (input.transcript.match(/[\u4e00-\u9fff]/g) || []).length >= 2;
    if (!hasChinese && input.errors.length === 0) {
      return current;
    }

    const { stats: lexicalStats, lexicalHsk } = await analyzeLexicalProduction(
      [input.transcript],
      current.lexicalStatsJson
    );
    const pct = Math.max(25, Math.min(98, Math.round(input.turnScore * 10)));
    const nextTurns = current.totalAnalyzedTurns + 1;
    const nextHsk = emaHsk(
      current.estimatedHsk,
      input.errors.length > 0 ? Math.min(lexicalHsk, current.estimatedHsk) : Math.max(lexicalHsk, current.estimatedHsk),
      nextTurns
    );
    const nextVocab = emaInt(current.vocabScore, pct, nextTurns);
    const nextGrammar = emaInt(
      current.grammarScore,
      input.errors.length > 0 ? Math.min(pct, 62) : pct,
      nextTurns
    );
    const nextFluency = emaInt(current.fluencyScore, pct, nextTurns);
    const nextNatural = emaInt(current.naturalnessScore, pct, nextTurns);

    const incomingErrors: IncomingProfileError[] = input.errors.map((e) => ({
      code: e.code,
      topic: e.topic,
      category: e.category,
      example: e.spoken,
      correction: e.correction,
      grammarKeyword: e.grammarKeyword
    }));

    const mergedErrors =
      incomingErrors.length > 0
        ? await mergeRecurringErrors(current.recurringErrorsJson, incomingErrors)
        : current.recurringErrorsJson;

    const newStrengths =
      input.errors.length === 0 && input.strengthNote
        ? [input.strengthNote]
        : input.errors.length === 0 && input.turnScore >= 8
        ? ['Phản xạ giao tiếp giọng nói tiếng Trung tự nhiên']
        : [];

    const nextSummary =
      input.errors.length > 0
        ? `Ước lượng HSK ${nextHsk.toFixed(1)}. Trong phiên giao tiếp thoại AI vừa phát hiện lỗi "${input.errors[0].topic}" (${input.errors[0].spoken} → ${input.errors[0].correction}) và đã đưa vào trọng tâm ôn luyện.`
        : `Ước lượng HSK ${nextHsk.toFixed(1)}. Giao tiếp giọng nói tiếng Trung trôi chảy (${input.turnScore.toFixed(1)}/10).`;

    const nextHistory: ScoreHistoryPoint[] = [
      ...current.scoreHistoryJson,
      {
        date: formatVnShortDate(),
        hsk: nextHsk,
        score: pct,
        source: 'speaking' as const,
        note:
          input.errors.length > 0
            ? `Thoại AI · Sửa: ${input.errors[0].topic.slice(0, 24)}`
            : `Giao tiếp thoại AI (${input.turnScore.toFixed(1)}/10)`
      }
    ].slice(-12);

    return learnerProfileRepository.upsert(userId, {
      estimatedHsk: nextHsk,
      levelLabel: formatLevelLabel(nextHsk),
      totalAnalyzedTurns: nextTurns,
      vocabScore: nextVocab,
      grammarScore: nextGrammar,
      fluencyScore: nextFluency,
      naturalnessScore: nextNatural,
      lexicalStatsJson: lexicalStats,
      recurringErrorsJson: mergedErrors,
      strengthsJson: mergeStrengths(current.strengthsJson, newStrengths),
      focusTopicsJson: buildFocusTopics(mergedErrors, nextHsk),
      memorySummary: nextSummary,
      nextCheckinPromptJson: current.nextCheckinPromptJson,
      scoreHistoryJson: nextHistory,
      lastAnalyzedAt: new Date()
    });
  },

  async dismissRecurringError(userId: string, code: string): Promise<LearnerAiProfileRecord> {
    const current = await this.getOrCreateProfile(userId);
    const remaining = current.recurringErrorsJson.filter((e) => e.code !== code);
    const bumpedGrammar = Math.min(98, current.grammarScore + (remaining.length < current.recurringErrorsJson.length ? 3 : 0));
    const nextSummary =
      remaining.length > 0
        ? `Ước lượng HSK ${current.estimatedHsk.toFixed(1)}. Còn ${remaining.length} điểm cần tiếp tục theo dõi: ${remaining
            .slice(0, 2)
            .map((e) => e.topic)
            .join('; ')}.`
        : `Ước lượng HSK ${current.estimatedHsk.toFixed(1)}. Bạn đã xử lý tốt các lỗi trước đó — sẵn sàng nâng cấp vốn từ & câu phức!`;

    return learnerProfileRepository.upsert(userId, {
      estimatedHsk: current.estimatedHsk,
      levelLabel: current.levelLabel,
      totalAnalyzedTurns: current.totalAnalyzedTurns,
      vocabScore: current.vocabScore,
      grammarScore: bumpedGrammar,
      fluencyScore: current.fluencyScore,
      naturalnessScore: current.naturalnessScore,
      lexicalStatsJson: current.lexicalStatsJson,
      recurringErrorsJson: remaining,
      strengthsJson: current.strengthsJson,
      focusTopicsJson: buildFocusTopics(remaining, current.estimatedHsk),
      memorySummary: nextSummary,
      nextCheckinPromptJson: current.nextCheckinPromptJson,
      scoreHistoryJson: current.scoreHistoryJson,
      lastAnalyzedAt: new Date()
    });
  },

  /** System-wide insights for Admin Portal AI Telemetry */
  async getSystemInsights() {
    const profiles = await learnerProfileRepository.findAll();
    const totalAnalyzedTurns = profiles.reduce((acc, p) => acc + p.totalAnalyzedTurns, 0);
    const avgEstimatedHsk =
      profiles.length > 0
        ? Number((profiles.reduce((acc, p) => acc + p.estimatedHsk, 0) / profiles.length).toFixed(1))
        : 0;

    const errAgg = new Map<string, { code: string; topic: string; grammarKeyword: string; totalOccurrences: number; affectedLearners: number }>();
    for (const p of profiles) {
      for (const e of p.recurringErrorsJson) {
        const key = e.grammarKeyword || e.code;
        const cur = errAgg.get(key);
        if (cur) {
          cur.totalOccurrences += e.count;
          cur.affectedLearners += 1;
        } else {
          errAgg.set(key, {
            code: e.code,
            topic: e.topic,
            grammarKeyword: e.grammarKeyword,
            totalOccurrences: e.count,
            affectedLearners: 1
          });
        }
      }
    }

    const topSystemErrors = [...errAgg.values()]
      .sort((a, b) => b.totalOccurrences - a.totalOccurrences)
      .slice(0, 6);

    return {
      profilesCount: profiles.length,
      totalAnalyzedTurns,
      avgEstimatedHsk,
      topSystemErrors
    };
  }
};
