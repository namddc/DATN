import fs from 'fs';
import path from 'path';
import { VocabStatus } from '@prisma/client';
import { evaluateSpeaking, gradeWriting } from '../lib/ai-client';
import { learningRepository } from '../repositories/learning.repository';
import { userRepository } from '../repositories/user.repository';
import { learnerProfileService } from './learner-profile.service';
import { RoadmapAdjustmentInfo, roadmapService } from './roadmap.service';
import { streakService } from './streak.service';

export interface SpeakingExerciseItem {
  id: number;
  hskLevel: number;
  taskType: string;
  title: string;
  promptHanzi: string;
  promptPinyin: string;
  promptVi: string;
  sampleAnswer: string;
  samplePinyin: string;
  sampleVi: string;
  tips: string;
}

let cachedSpeaking: SpeakingExerciseItem[] | null = null;
let cachedSpeakingMtimeMs = 0;
let lastSpeakingStatAt = 0;

function loadSpeakingBank(): SpeakingExerciseItem[] {
  const candidates = [
    path.resolve(__dirname, '../../prisma/data/hsk1-5-skills.json'),
    path.join(process.cwd(), 'server/prisma/data/hsk1-5-skills.json'),
    path.join(process.cwd(), 'prisma/data/hsk1-5-skills.json')
  ];
  const p = candidates.find((c) => fs.existsSync(c)) || candidates[0];
  const now = Date.now();
  if (cachedSpeaking && now - lastSpeakingStatAt < 30_000) {
    return cachedSpeaking;
  }
  lastSpeakingStatAt = now;
  if (!fs.existsSync(p)) return [];
  const mtime = fs.statSync(p).mtimeMs;
  if (cachedSpeaking && mtime === cachedSpeakingMtimeMs) {
    return cachedSpeaking;
  }
  const raw = JSON.parse(fs.readFileSync(p, 'utf8')) as { speaking?: SpeakingExerciseItem[] };
  cachedSpeaking = Array.isArray(raw.speaking) ? raw.speaking : [];
  cachedSpeakingMtimeMs = mtime;
  return cachedSpeaking;
}

export function invalidateSpeakingCache(): void {
  cachedSpeaking = null;
  cachedSpeakingMtimeMs = 0;
  lastSpeakingStatAt = 0;
}

export const learningService = {
  getVocab(userId: string, filters: { hsk?: number; search?: string; status?: VocabStatus; page?: number; limit?: number }) {
    return learningRepository.getVocabWithProgress(userId, filters);
  },

  async updateVocabProgress(userId: string, vocabId: number, status: VocabStatus) {
    const progress = await learningRepository.upsertVocabProgress(userId, vocabId, status);
    await streakService.recordActivity(userId, 'Ôn tập Flashcard từ vựng', 'Từ vựng', status === 'mastered' ? 'Đã thuộc' : 'Đang ôn', 5);
    try {
      await learnerProfileService.ingestVocabReview(userId, { vocabId, status });
    } catch (err) {
      console.warn('[LearnerProfile] Vocab ingest error:', err);
    }
    return progress;
  },

  getGrammar(userId: string) {
    return learningRepository.getGrammarWithProgress(userId);
  },

  async submitGrammarQuiz(userId: string, lessonId: number, answers: number[]) {
    const lesson = await learningRepository.findGrammarById(lessonId);
    if (!lesson) {
      throw Object.assign(new Error('Không tìm thấy bài học ngữ pháp.'), { status: 404 });
    }
    const quizzes = lesson.quizzesJson as Array<{ answer: number; explain: string }>;
    let score = 0;
    const results = quizzes.map((q, idx) => {
      const picked = answers[idx];
      const isCorrect = picked === q.answer;
      if (isCorrect) score += 1;
      return { picked, correctAnswer: q.answer, isCorrect, explain: q.explain };
    });

    const completed = score === quizzes.length;
    await learningRepository.upsertGrammarProgress(userId, lessonId, completed, score);
    await streakService.recordActivity(userId, `Ngữ pháp: ${lesson.title}`, 'Ngữ pháp', `${score}/${quizzes.length} đúng`, 10);
    try {
      await learnerProfileService.ingestGrammarQuiz(userId, {
        lessonId: lesson.id,
        hskLevel: lesson.hskLevel,
        title: lesson.title,
        formula: lesson.formula,
        score,
        total: quizzes.length
      });
    } catch (err) {
      console.warn('[LearnerProfile] Grammar quiz ingest error:', err);
    }

    let roadmapAdjusted: RoadmapAdjustmentInfo | null = null;
    try {
      const cleanTitle = lesson.title.replace(/^HSK\s*\d+\s*[·\-–—:]\s*/i, '').trim();
      const kwMatch = `${cleanTitle} ${lesson.formula || ''}`.match(/[\u4e00-\u9fff]{1,4}/);
      const kw = kwMatch ? kwMatch[0] : '';
      const targetScreen = `/grammar?q=${encodeURIComponent(kw || cleanTitle.slice(0, 20))}`;
      const pct = Math.round((score / Math.max(1, quizzes.length)) * 100);

      if (pct < 65) {
        roadmapAdjusted = await roadmapService.upsertAdaptiveStage(userId, {
          weekLabel: 'AI điều chỉnh · Ngữ pháp',
          title: `Ôn kỹ cấu trúc: ${cleanTitle}`,
          aiReason: `Bạn đạt ${score}/${quizzes.length} câu (${pct}%) ở Mini-Quiz "${cleanTitle}". AI chèn bài ôn này lên đầu lộ trình để tránh lặp lại lỗi.`,
          lessons: [
            `Ghi nhớ công thức: ${lesson.formula}`,
            'Đọc lại ví dụ mẫu & làm lại Mini-Quiz đạt 100%',
            'Thực hành đặt 2 câu với AI Gia sư'
          ],
          targetScreen,
          ctaLabel: 'Ôn lại bài ngữ pháp',
          matchKey: kw || cleanTitle.slice(0, 16)
        });
      } else if (completed) {
        roadmapAdjusted = await roadmapService.completeAdaptiveStages(userId, {
          targetScreen,
          keyword: kw || cleanTitle.slice(0, 16)
        });
      }
    } catch (err) {
      console.warn('[Roadmap] Grammar adaptive stage error:', err);
    }

    return { score, total: quizzes.length, completed, results, roadmapAdjusted };
  },

  async getSkillSummary() {
    const dbCounts = await learningRepository.getSkillCountsByLevel();
    const speakingBank = loadSpeakingBank();
    const speakingByLevel: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    for (const item of speakingBank) {
      if (speakingByLevel[item.hskLevel] !== undefined) {
        speakingByLevel[item.hskLevel] += 1;
      }
    }
    const counts: Record<number, { listening: number; reading: number; speaking: number; writing: number }> = {
      1: { listening: dbCounts[1]?.listening ?? 0, reading: dbCounts[1]?.reading ?? 0, speaking: speakingByLevel[1], writing: dbCounts[1]?.writing ?? 0 },
      2: { listening: dbCounts[2]?.listening ?? 0, reading: dbCounts[2]?.reading ?? 0, speaking: speakingByLevel[2], writing: dbCounts[2]?.writing ?? 0 },
      3: { listening: dbCounts[3]?.listening ?? 0, reading: dbCounts[3]?.reading ?? 0, speaking: speakingByLevel[3], writing: dbCounts[3]?.writing ?? 0 },
      4: { listening: dbCounts[4]?.listening ?? 0, reading: dbCounts[4]?.reading ?? 0, speaking: speakingByLevel[4], writing: dbCounts[4]?.writing ?? 0 },
      5: { listening: dbCounts[5]?.listening ?? 0, reading: dbCounts[5]?.reading ?? 0, speaking: speakingByLevel[5], writing: dbCounts[5]?.writing ?? 0 }
    };
    return { counts };
  },

  getListening(hsk?: number) {
    return learningRepository.getListeningExercises(hsk);
  },

  getReading(hsk?: number) {
    return learningRepository.getReadingExercises(hsk);
  },

  async recordSkillPractice(
    userId: string,
    input: { kind: 'listening' | 'reading'; title: string; hskLevel: number; score: number; total: number }
  ) {
    const category = input.kind === 'listening' ? 'Nghe hiểu' : 'Đọc hiểu';
    const prefix = input.kind === 'listening' ? 'Nghe' : 'Đọc';
    const safeTotal = Math.max(1, input.total);
    const safeScore = Math.max(0, Math.min(safeTotal, input.score));
    await streakService.recordActivity(
      userId,
      `${prefix} HSK ${input.hskLevel}: ${input.title}`,
      category,
      `${safeScore}/${safeTotal} đúng`,
      10
    );
    try {
      await learnerProfileService.ingestSkillPractice(userId, {
        kind: input.kind,
        title: input.title,
        hskLevel: input.hskLevel,
        score: safeScore,
        total: safeTotal
      });
    } catch (err) {
      console.warn('[LearnerProfile] Skill practice ingest error:', err);
    }
    let roadmapAdjusted: RoadmapAdjustmentInfo | null = null;
    try {
      const pct = Math.round((safeScore / safeTotal) * 100);
      const targetScreen = `/skills?hsk=${input.hskLevel}&tab=${input.kind}`;
      if (pct < 65) {
        roadmapAdjusted = await roadmapService.upsertAdaptiveStage(userId, {
          weekLabel: 'AI điều chỉnh · Kỹ năng',
          title: `Củng cố ${category} HSK ${input.hskLevel}`,
          aiReason: `Bài "${input.title}" đạt ${safeScore}/${safeTotal} câu (${pct}% < 65%). AI đưa kỹ năng ${category} HSK ${input.hskLevel} lên đầu lộ trình ôn luyện.`,
          lessons: [
            `Luyện nghe/đọc chậm theo từng câu ở HSK ${input.hskLevel}`,
            'Tra từ mới chưa rõ và nghe/đọc lại không phụ đề',
            `Hoàn thành bài luyện đạt ≥ 85% để đóng chặng này`
          ],
          targetScreen,
          ctaLabel: `Luyện ${category} HSK ${input.hskLevel}`,
          matchKey: `hsk=${input.hskLevel}&tab=${input.kind}`
        });
      } else if (pct >= 85) {
        roadmapAdjusted = await roadmapService.completeAdaptiveStages(userId, { targetScreen });
      }
    } catch (err) {
      console.warn('[Roadmap] Skill practice adaptive stage error:', err);
    }

    return { saved: true, score: safeScore, total: safeTotal, roadmapAdjusted };
  },

  async getWritingWorkspace(userId: string, hsk?: number) {
    const [prompts, submissions] = await Promise.all([
      learningRepository.getWritingPrompts(hsk),
      learningRepository.getWritingSubmissionsByUser(userId)
    ]);
    return { prompts, submissions };
  },

  getSpeaking(hsk?: number) {
    const all = loadSpeakingBank();
    return hsk ? all.filter((x) => x.hskLevel === hsk) : all;
  },

  async gradeSpeakingSubmission(
    userId: string,
    input: { exerciseId?: number; hskLevel?: number; transcript: string }
  ) {
    const all = loadSpeakingBank();
    const exercise = input.exerciseId ? all.find((x) => x.id === input.exerciseId) : undefined;
    const hskLevel = exercise?.hskLevel || input.hskLevel || 2;
    const graded = await evaluateSpeaking({
      hskLevel,
      taskType: exercise?.taskType || 'Luyện Nói HSK 3.0',
      promptHanzi: exercise?.promptHanzi || 'Nói tự do theo chủ đề HSK 3.0.',
      sampleAnswer: exercise?.sampleAnswer || '我每天坚持用汉语练习口语。',
      samplePinyin: exercise?.samplePinyin || 'Wǒ měitiān jiānchí yòng Hànyǔ liànxí kǒuyǔ.',
      transcript: input.transcript
    });

    await streakService.recordActivity(
      userId,
      `Nói HSK ${hskLevel}: ${exercise?.title || 'Luyện phản xạ nói'}`,
      'Luyện Nói 3.0',
      `${graded.scoreOverall}/10`,
      10
    );
    void learnerProfileService.ingestSpeakingGrade(userId, input.transcript, graded).catch((err) => {
      console.warn('[LearnerProfile] Speaking ingest error:', err);
    });

    let roadmapAdjusted: RoadmapAdjustmentInfo | null = null;
    try {
      const targetScreen = `/skills?hsk=${hskLevel}&tab=speaking`;
      if (graded.scoreOverall < 6.5) {
        roadmapAdjusted = await roadmapService.upsertAdaptiveStage(userId, {
          weekLabel: 'AI điều chỉnh · Luyện Nói',
          title: `Rèn phản xạ Nói HSK ${hskLevel}`,
          aiReason: `Bài luyện nói vừa rồi đạt ${graded.scoreOverall.toFixed(1)}/10 (phát âm ${graded.scorePronunciation}/10, lưu loát ${graded.scoreFluency}/10). AI đề xuất luyện nói câu mẫu tốc độ chậm.`,
          lessons: [
            `Nghe & nhắc lại câu mẫu bài "${exercise?.title || `HSK ${hskLevel}`}"`,
            'Tập trung sửa thanh điệu và ngắt nhịp tự nhiên',
            'Thu âm lại mục tiêu đạt ≥ 7.5/10'
          ],
          targetScreen,
          ctaLabel: `Luyện Nói HSK ${hskLevel}`,
          matchKey: `hsk=${hskLevel}&tab=speaking`
        });
      } else if (graded.scoreOverall >= 8.0) {
        roadmapAdjusted = await roadmapService.completeAdaptiveStages(userId, { targetScreen });
      }
    } catch (err) {
      console.warn('[Roadmap] Speaking adaptive stage error:', err);
    }

    return { graded, exercise, roadmapAdjusted };
  },

  async gradeWritingSubmission(
    userId: string,
    input: { promptId?: number; inputMode: 'keyboard' | 'handwrite'; content: string; imageBase64?: string }
  ) {
    const [user, prompt] = await Promise.all([
      userRepository.findSafeById(userId),
      input.promptId ? learningRepository.findWritingPromptById(input.promptId) : Promise.resolve(null)
    ]);

    const graded = await gradeWriting({
      content: input.content,
      imageBase64: input.imageBase64,
      promptInstruction: prompt?.instruction || 'Viết đoạn văn ngắn tiếng Trung theo trình độ HSK.',
      userLevel: user?.currentLevel || 'HSK 2'
    });

    const finalText = graded.recognizedText || input.content || '[Bài viết tay bằng nét vẽ]';

    const saved = await learningRepository.createWritingSubmission({
      userId,
      promptId: prompt?.id,
      inputMode: input.inputMode,
      content: finalText,
      hasHandwritingImage: Boolean(input.imageBase64),
      scoreOverall: graded.scoreOverall,
      scoreGrammar: graded.scoreGrammar,
      scoreVocab: graded.scoreVocab,
      scoreCoherence: graded.scoreCoherence,
      feedbackJson: {
        errors: graded.errors,
        improvedVersion: graded.improvedVersion,
        isFallback: graded.isFallback
      }
    });

    await streakService.recordActivity(userId, `Bài viết: ${prompt?.title || 'Luyện viết'}`, 'AI Chấm', `${graded.scoreOverall}/10`, 15);
    void learnerProfileService.ingestWritingGrade(userId, finalText, graded).catch((err) => {
      console.warn('[LearnerProfile] Writing ingest error:', err);
    });
    let roadmapAdjusted: RoadmapAdjustmentInfo | null = null;
    try {
      const promptHsk = prompt?.hskLevel || 2;
      const firstErr = (graded.errors || [])[0];
      const kwMatch = firstErr
        ? `${firstErr.original} ${firstErr.corrected} ${firstErr.explain}`.match(/把|被|比|了|过|着|虽然|但是|因为|所以|没|不|得|地/)
        : null;
      const kw = kwMatch ? kwMatch[0] : '';

      if (graded.scoreOverall < 6.5 || (graded.scoreGrammar < 6.5 && Boolean(firstErr))) {
        const targetScreen = kw
          ? `/grammar?q=${encodeURIComponent(kw)}`
          : `/skills?hsk=${promptHsk}&tab=writing`;
        roadmapAdjusted = await roadmapService.upsertAdaptiveStage(userId, {
          weekLabel: 'AI điều chỉnh · Luyện Viết',
          title: kw
            ? `Sửa lỗi viết cấu trúc "${kw}" (từ bài viết AI chấm)`
            : `Cải thiện kỹ năng Viết HSK ${promptHsk}`,
          aiReason: firstErr
            ? `Bài viết "${prompt?.title || 'Luyện viết'}" đạt ${graded.scoreOverall.toFixed(1)}/10. AI phát hiện lỗi: "${firstErr.original}" → "${firstErr.corrected}" (${firstErr.explain.slice(0, 90)}).`
            : `Bài viết "${prompt?.title || 'Luyện viết'}" đạt ${graded.scoreOverall.toFixed(1)}/10 (Ngữ pháp ${graded.scoreGrammar}/10, Từ vựng ${graded.scoreVocab}/10).`,
          lessons: [
            firstErr ? `Xem lại cách sửa: "${firstErr.corrected}"` : 'Đọc lại bản viết nâng cấp do AI gợi ý',
            kw ? `Ôn cấu trúc ngữ pháp "${kw}" và làm Mini-Quiz` : `Luyện viết lại đoạn ngắn HSK ${promptHsk}`,
            'Nộp lại bài viết mục tiêu ≥ 7.5/10'
          ],
          targetScreen,
          ctaLabel: kw ? `Ôn ngữ pháp "${kw}"` : `Luyện Viết HSK ${promptHsk}`,
          matchKey: kw || `hsk=${promptHsk}&tab=writing`
        });
      } else if (graded.scoreOverall >= 8.0) {
        roadmapAdjusted = await roadmapService.completeAdaptiveStages(userId, {
          targetScreen: `/skills?hsk=${promptHsk}&tab=writing`
        });
      }
    } catch (err) {
      console.warn('[Roadmap] Writing adaptive stage error:', err);
    }

    return { submission: saved, graded, roadmapAdjusted };
  }
};
