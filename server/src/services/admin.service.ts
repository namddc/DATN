import { Role } from '@prisma/client';
import { AI_LIMITS } from '../config/ai-prompts';
import { env } from '../config/env';
import { quickCopilotReply } from '../lib/ai-client';
import { comparePassword, hashPassword, signAuthToken } from '../lib/auth';
import { prisma } from '../lib/prisma';
import { invalidateAuthUserCache } from '../middleware/auth.middleware';
import { learningRepository } from '../repositories/learning.repository';
import { roadmapRepository } from '../repositories/roadmap.repository';
import { userRepository } from '../repositories/user.repository';
import { examRepository } from '../repositories/exam.repository';
import { learnerProfileService } from './learner-profile.service';
import { dictionaryService } from './dictionary.service';
import { invalidateSpeakingCache, learningService } from './learning.service';
import { buildStarterRoadmap, resolveTargetLevel } from './roadmap.service';

let publicStatsCache: { value: any; expiresAt: number } | null = null;
const PUBLIC_STATS_TTL_MS = 60_000;

export function invalidatePublicStatsCache(): void {
  publicStatsCache = null;
}

function mapLevelBucket(level: string): 'Beginner' | 'HSK 1-2' | 'HSK 3+' {
  const normalized = (level || '').toLowerCase();
  if (normalized.includes('mới') || normalized.includes('beginner') || normalized.includes('0')) {
    return 'Beginner';
  }
  if (normalized.includes('3') || normalized.includes('4') || normalized.includes('5') || normalized.includes('6')) {
    return 'HSK 3+';
  }
  return 'HSK 1-2';
}

export const adminService = {
  async login(identifier: string, password: string) {
    const normalized = identifier.trim().toLowerCase();
    const user = await userRepository.findByEmail(normalized);
    if (!user) {
      throw Object.assign(new Error('Tài khoản hoặc mật khẩu quản trị không đúng.'), { status: 401 });
    }
    const ok = await comparePassword(password, user.passwordHash);
    if (!ok || user.role !== Role.ADMIN) {
      throw Object.assign(new Error('Tài khoản hoặc mật khẩu quản trị không đúng.'), { status: 401 });
    }
    if (!user.isActive) {
      throw Object.assign(new Error('Tài khoản Quản trị viên đang bị khóa.'), { status: 403 });
    }
    const safeUser = await userRepository.findSafeById(user.id);
    const token = signAuthToken({ userId: user.id, email: user.email, role: user.role });
    return { user: safeUser, token };
  },

  async getStats() {
    const [
      usersCount,
      activeUsersCount,
      vocabCount,
      grammarCount,
      examsCount,
      chatCount,
      writingCount,
      checkinCount,
      examAttemptsCount
    ] = await Promise.all([
      prisma.user.count(),
      prisma.user.count({ where: { isActive: true } }),
      prisma.vocabulary.count(),
      prisma.grammarLesson.count(),
      prisma.hskExam.count(),
      prisma.chatMessage.count({ where: { role: 'user' } }),
      prisma.writingSubmission.count(),
      prisma.dailyCheckinLog.count(),
      prisma.examAttempt.count()
    ]);

    const [
      recentUsers,
      allLearners,
      recentWritings,
      recentCheckins,
      recentChats,
      listeningCount,
      readingCount,
      writingPromptCount
    ] = await Promise.all([
      prisma.user.findMany({
        orderBy: [{ streak: 'desc' }, { createdAt: 'desc' }],
        take: 6,
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          currentLevel: true,
          targetLevel: true,
          streak: true,
          dailyGoalPct: true,
          isActive: true,
          createdAt: true
        }
      }),
      prisma.user.findMany({
        where: { role: 'LEARNER' },
        select: { currentLevel: true }
      }),
      prisma.writingSubmission.findMany({
        orderBy: { createdAt: 'desc' },
        take: 4,
        include: { user: { select: { name: true, currentLevel: true } } }
      }),
      prisma.dailyCheckinLog.findMany({
        orderBy: { createdAt: 'desc' },
        take: 4,
        include: { user: { select: { name: true, currentLevel: true } } }
      }),
      prisma.chatMessage.findMany({
        where: { role: 'user' },
        orderBy: { createdAt: 'desc' },
        take: 4,
        include: { session: { include: { user: { select: { name: true, currentLevel: true } } } } }
      }),
      prisma.listeningExercise.count(),
      prisma.readingExercise.count(),
      prisma.writingPrompt.count()
    ]);

    const buckets: Record<'Beginner' | 'HSK 1-2' | 'HSK 3+', number> = {
      Beginner: 0,
      'HSK 1-2': 0,
      'HSK 3+': 0
    };
    for (const u of allLearners) {
      buckets[mapLevelBucket(u.currentLevel)] += 1;
    }

    const totalLearners = allLearners.length || 1;
    const levelDistribution = [
      {
        label: 'Mới bắt đầu',
        key: 'Beginner',
        count: buckets.Beginner,
        pct: Math.round((buckets.Beginner / totalLearners) * 100),
        color: '#2F6F5E'
      },
      {
        label: 'HSK 1 – 2',
        key: 'HSK 1-2',
        count: buckets['HSK 1-2'],
        pct: Math.round((buckets['HSK 1-2'] / totalLearners) * 100),
        color: '#C9963B'
      },
      {
        label: 'HSK 3+',
        key: 'HSK 3+',
        count: buckets['HSK 3+'],
        pct: Math.max(0, 100 - Math.round((buckets.Beginner / totalLearners) * 100) - Math.round((buckets['HSK 1-2'] / totalLearners) * 100)),
        color: '#B8332A'
      }
    ];

    const recentAiFeed = [
      ...recentWritings.map((w) => ({
        id: `writing-${w.id}`,
        type: 'writing' as const,
        model: w.hasHandwritingImage ? env.aiVisionModel : env.aiModel,
        userName: w.user.name,
        userLevel: w.user.currentLevel,
        title: w.hasHandwritingImage ? 'Chấm viết tay chữ Hán (Vision OCR)' : 'Chấm bài viết tiếng Trung',
        detail: `${w.content.slice(0, 48)}${w.content.length > 48 ? '...' : ''} · Điểm ${w.scoreOverall.toFixed(1)}/10`,
        createdAt: w.createdAt
      })),
      ...recentCheckins.map((c) => ({
        id: `checkin-${c.id}`,
        type: 'roadmap' as const,
        model: env.aiModel,
        userName: c.user.name,
        userLevel: c.user.currentLevel,
        title: `Giao tiếp Check-in Ngày ${c.dayNumber}: ${c.topic}`,
        detail: `${c.actionTaken} · Điểm ${c.score.toFixed(1)}/10`,
        createdAt: c.createdAt
      })),
      ...recentChats.map((m) => ({
        id: `chat-${m.id}`,
        type: 'copilot' as const,
        model: env.aiModel,
        userName: m.session.user.name,
        userLevel: m.session.user.currentLevel,
        title: 'Gia sư Qwen AI Copilot',
        detail: m.content.slice(0, 64) + (m.content.length > 64 ? '...' : ''),
        createdAt: m.createdAt
      }))
    ]
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 8);

    const speakingCount = learningService.getSpeaking().length;
    const dictionaryStats = dictionaryService.getTelemetry();

    return {
      usersCount,
      activeUsersCount,
      vocabCount,
      grammarCount,
      examsCount,
      examAttemptsCount,
      aiInteractionsCount: chatCount + writingCount + checkinCount,
      skillsCount: listeningCount + readingCount + writingPromptCount + speakingCount,
      speakingCount,
      dictionaryStats,
      recentUsers,
      levelDistribution,
      recentAiFeed
    };
  },

  async getPublicStats() {
    const now = Date.now();
    if (publicStatsCache && publicStatsCache.expiresAt > now) {
      return publicStatsCache.value;
    }
    const [
      vocabCount,
      grammarCount,
      examsCount,
      questionsCount,
      listeningCount,
      readingCount,
      writingPromptCount,
      vocabGrouped
    ] = await Promise.all([
      prisma.vocabulary.count(),
      prisma.grammarLesson.count(),
      prisma.hskExam.count(),
      prisma.hskQuestion.count(),
      prisma.listeningExercise.count(),
      prisma.readingExercise.count(),
      prisma.writingPrompt.count(),
      prisma.vocabulary.groupBy({ by: ['hskLevel'], _count: { _all: true } })
    ]);
    const speakingCount = learningService.getSpeaking().length;
    const dictTele = dictionaryService.getTelemetry();
    const vocabByLevel: Record<string, number> = {};
    for (const g of vocabGrouped) vocabByLevel[String(g.hskLevel)] = g._count._all;

    const value = {
      vocabCount,
      grammarCount,
      examsCount,
      questionsCount,
      skillsCount: listeningCount + readingCount + writingPromptCount + speakingCount,
      listeningCount,
      readingCount,
      writingPromptCount,
      speakingCount,
      bilingualWordsCount: dictTele.offlineWordsCount,
      offlineCharsCount: dictTele.offlineCharsCount,
      vocabByLevel
    };
    publicStatsCache = { value, expiresAt: now + PUBLIC_STATS_TTL_MS };
    return value;
  },

  async syncAllCaches() {
    learningRepository.invalidateAllCaches();
    examRepository.invalidateCatalogCache();
    dictionaryService.invalidateVocabIndex({ clearAllCaches: true });
    learnerProfileService.invalidateVocabCache();
    invalidateSpeakingCache();
    invalidateAuthUserCache();
    invalidatePublicStatsCache();
    const publicStats = await this.getPublicStats();
    return {
      syncedAt: new Date().toISOString(),
      stats: publicStats
    };
  },

  async listVocab(filters: { hsk?: number; search?: string; page?: number; limit?: number }) {
    const where: any = {};
    if (filters.hsk) where.hskLevel = filters.hsk;
    if (filters.search?.trim()) {
      const q = filters.search.trim();
      where.OR = [
        { hanzi: { contains: q, mode: 'insensitive' } },
        { pinyin: { contains: q, mode: 'insensitive' } },
        { meaning: { contains: q, mode: 'insensitive' } }
      ];
    }

    const page = Math.max(1, filters.page || 1);
    const limit = Math.min(200, Math.max(1, filters.limit || 48));
    const skip = (page - 1) * limit;

    const [items, total, grouped] = await Promise.all([
      prisma.vocabulary.findMany({
        where,
        orderBy: [{ hskLevel: 'asc' }, { id: 'asc' }],
        skip,
        take: limit
      }),
      prisma.vocabulary.count({ where }),
      prisma.vocabulary.groupBy({
        by: ['hskLevel'],
        _count: { _all: true }
      })
    ]);

    const countsByLevel: Record<string, number> = {
      total: 0,
      '1': 0,
      '2': 0,
      '3': 0,
      '4': 0,
      '5': 0,
      '6': 0
    };
    for (const g of grouped) {
      countsByLevel[String(g.hskLevel)] = g._count._all;
      countsByLevel.total += g._count._all;
    }

    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      countsByLevel
    };
  },

  async listExams() {
    const exams = await prisma.hskExam.findMany({
      orderBy: [{ level: 'asc' }, { id: 'asc' }],
      include: { _count: { select: { questions: true, attempts: true } } }
    });
    return exams.map((e) => ({
      id: e.id,
      level: e.level,
      title: e.title,
      durationMin: e.durationMin,
      description: e.description,
      questionCount: e._count.questions,
      attemptCount: e._count.attempts
    }));
  },

  listUsers() {
    return userRepository.listAll();
  },

  async createUser(input: {
    name: string;
    email: string;
    password: string;
    currentLevel?: string;
    targetLevel?: string;
    isActive?: boolean;
  }) {
    const normalizedEmail = input.email.trim().toLowerCase();
    if (normalizedEmail === 'admin' || normalizedEmail.startsWith('admin@hanyuai')) {
      throw Object.assign(new Error('Email này không được phép dùng cho học viên.'), { status: 403 });
    }
    const existing = await userRepository.findByEmail(normalizedEmail);
    if (existing) {
      throw Object.assign(new Error('Email này đã tồn tại trong hệ thống.'), { status: 409 });
    }
    const passwordHash = await hashPassword(input.password);
    const cur = input.currentLevel || 'Mới bắt đầu (HSK 0)';
    const tgt = input.targetLevel || resolveTargetLevel(cur);

    const created = await userRepository.create({
      email: normalizedEmail,
      passwordHash,
      name: input.name.trim(),
      role: Role.LEARNER,
      currentLevel: cur,
      targetLevel: tgt,
      isActive: input.isActive ?? true
    });

    await roadmapRepository.createStagesMany(buildStarterRoadmap(created.id, cur));
    return created;
  },

  async updateUser(
    id: string,
    data: {
      name?: string;
      email?: string;
      password?: string;
      currentLevel?: string;
      targetLevel?: string;
      isActive?: boolean;
    }
  ) {
    const target = await prisma.user.findUnique({ where: { id }, select: { id: true, email: true, role: true } });
    if (!target) {
      throw Object.assign(new Error('Không tìm thấy tài khoản.'), { status: 404 });
    }
    if (target.role === Role.ADMIN) {
      throw Object.assign(new Error('Không thể sửa, khóa hoặc thay đổi quyền tài khoản Quản trị duy nhất.'), { status: 403 });
    }

    const updateData: {
      name?: string;
      email?: string;
      passwordHash?: string;
      currentLevel?: string;
      targetLevel?: string;
      isActive?: boolean;
    } = {};

    if (typeof data.name === 'string') updateData.name = data.name.trim();
    if (typeof data.currentLevel === 'string') updateData.currentLevel = data.currentLevel;
    if (typeof data.targetLevel === 'string') updateData.targetLevel = data.targetLevel;
    if (typeof data.isActive === 'boolean') updateData.isActive = data.isActive;

    if (typeof data.email === 'string') {
      const normalizedEmail = data.email.trim().toLowerCase();
      if (normalizedEmail === 'admin' || normalizedEmail.startsWith('admin@hanyuai')) {
        throw Object.assign(new Error('Email này không được phép dùng cho học viên.'), { status: 403 });
      }
      if (normalizedEmail !== target.email) {
        const dup = await userRepository.findByEmail(normalizedEmail);
        if (dup && dup.id !== id) {
          throw Object.assign(new Error('Email này đã được sử dụng bởi tài khoản khác.'), { status: 409 });
        }
        updateData.email = normalizedEmail;
      }
    }

    if (typeof data.password === 'string' && data.password.length >= 6) {
      updateData.passwordHash = await hashPassword(data.password);
    }

    const updated = await userRepository.adminUpdate(id, updateData);
    invalidateAuthUserCache(id);
    return updated;
  },

  async deleteUser(id: string) {
    const target = await prisma.user.findUnique({ where: { id }, select: { id: true, role: true } });
    if (!target) {
      throw Object.assign(new Error('Không tìm thấy tài khoản học viên.'), { status: 404 });
    }
    if (target.role === Role.ADMIN) {
      throw Object.assign(new Error('Không thể xóa tài khoản Quản trị duy nhất.'), { status: 403 });
    }
    await userRepository.deleteById(id);
    invalidateAuthUserCache(id);
    return { ok: true };
  },

  async createVocab(input: {
    hanzi: string;
    pinyin: string;
    meaning: string;
    pos: string;
    hskLevel: number;
    topic: string;
    exampleHanzi: string;
    examplePinyin: string;
    exampleVi: string;
  }) {
    const created = await learningRepository.createVocab(input);
    dictionaryService.invalidateVocabIndex({ hanzi: created.hanzi, meaning: created.meaning });
    learnerProfileService.invalidateVocabCache();
    invalidatePublicStatsCache();
    return created;
  },

  async updateVocab(id: number, data: any) {
    const prev = await prisma.vocabulary.findUnique({ where: { id }, select: { hanzi: true, meaning: true } });
    const updated = await learningRepository.updateVocab(id, data);
    dictionaryService.invalidateVocabIndex({
      hanzi: updated.hanzi,
      meaning: updated.meaning,
      oldHanzi: prev?.hanzi,
      oldMeaning: prev?.meaning
    });
    learnerProfileService.invalidateVocabCache();
    invalidatePublicStatsCache();
    return updated;
  },

  async deleteVocab(id: number) {
    const prev = await prisma.vocabulary.findUnique({ where: { id }, select: { hanzi: true, meaning: true } });
    const deleted = await learningRepository.deleteVocab(id);
    dictionaryService.invalidateVocabIndex({ oldHanzi: prev?.hanzi, oldMeaning: prev?.meaning });
    learnerProfileService.invalidateVocabCache();
    invalidatePublicStatsCache();
    return deleted;
  },

  async createExam(input: { level: number; title: string; durationMin: number; description: string }) {
    const created = await examRepository.createExam(input);
    invalidatePublicStatsCache();
    return created;
  },

  async importExamWithQuestions(input: {
    level: number;
    title: string;
    durationMin: number;
    description: string;
    questions: Array<{
      orderIndex?: number;
      part: string;
      questionType: 'choice' | 'writing' | 'speaking';
      prompt: string;
      audioText?: string | null;
      audioUrl?: string | null;
      imageUrl?: string | null;
      pinyin?: string | null;
      options: string[];
      optionImages?: Array<string | null> | null;
      correctIndex: number;
      answerText?: string | null;
      explain: string;
    }>;
  }) {
    const exam = await prisma.$transaction(async (tx) => {
      const createdExam = await tx.hskExam.create({
        data: {
          level: input.level,
          title: input.title,
          durationMin: input.durationMin,
          description: input.description
        }
      });

      await tx.hskQuestion.createMany({
        data: input.questions.map((q, idx) => ({
          examId: createdExam.id,
          orderIndex: q.orderIndex ?? idx + 1,
          part: q.part,
          questionType: q.questionType,
          prompt: q.prompt,
          audioText: q.audioText || null,
          audioUrl: q.audioUrl || null,
          imageUrl: q.imageUrl || null,
          pinyin: q.pinyin || null,
          optionsJson: q.options,
          optionImagesJson: q.optionImages && q.optionImages.some(Boolean) ? q.optionImages : undefined,
          correctIndex: q.questionType === 'choice' ? q.correctIndex : 0,
          answerText: q.answerText || null,
          explain: q.explain
        }))
      });

      return createdExam;
    });

    examRepository.invalidateCatalogCache();
    invalidatePublicStatsCache();
    return {
      exam,
      importedCount: input.questions.length
    };
  },

  async deleteExam(id: number) {
    const deleted = await examRepository.deleteExam(id);
    invalidatePublicStatsCache();
    return deleted;
  },

  async listGrammar() {
    const lessons = await prisma.grammarLesson.findMany({
      orderBy: [{ hskLevel: 'asc' }, { id: 'asc' }],
      include: { _count: { select: { userProgress: true } } }
    });
    return lessons.map((g) => ({
      id: g.id,
      slug: g.slug,
      title: g.title,
      hskLevel: g.hskLevel,
      summary: g.summary,
      formula: g.formula,
      examplesCount: Array.isArray(g.examplesJson) ? g.examplesJson.length : 0,
      quizzesCount: Array.isArray(g.quizzesJson) ? g.quizzesJson.length : 0,
      learnersCount: g._count.userProgress,
      createdAt: g.createdAt
    }));
  },

  async listSkillsSummary() {
    const [listening, reading, writingPrompts] = await Promise.all([
      learningRepository.getListeningExercises(),
      learningRepository.getReadingExercises(),
      learningRepository.getWritingPrompts()
    ]);
    const speaking = learningService.getSpeaking();
    return {
      listening: listening.map((l) => ({
        id: l.id,
        title: l.title,
        hskLevel: l.hskLevel,
        pinyin: l.pinyin,
        translation: l.translation,
        questionsCount: Array.isArray(l.questionsJson) ? l.questionsJson.length : 0
      })),
      reading: reading.map((r) => ({
        id: r.id,
        title: r.title,
        hskLevel: r.hskLevel,
        paragraphsCount: Array.isArray(r.paragraphsJson) ? r.paragraphsJson.length : 0,
        questionsCount: Array.isArray(r.questionsJson) ? r.questionsJson.length : 0
      })),
      speaking: speaking.map((s) => ({
        id: s.id,
        title: s.title,
        hskLevel: s.hskLevel,
        taskType: s.taskType,
        promptHanzi: s.promptHanzi,
        promptVi: s.promptVi
      })),
      writing: writingPrompts
    };
  },

  async getExamQuestions(examId: number) {
    const exam = await examRepository.findExamWithQuestions(examId);
    if (!exam) {
      throw Object.assign(new Error('Không tìm thấy đề thi.'), { status: 404 });
    }
    return {
      exam: {
        id: exam.id,
        level: exam.level,
        title: exam.title,
        durationMin: exam.durationMin,
        description: exam.description
      },
      questions: exam.questions
    };
  },

  async addExamQuestion(
    examId: number,
    input: {
      part: string;
      questionType?: 'choice' | 'writing' | 'speaking';
      prompt: string;
      audioText?: string;
      pinyin?: string;
      options: string[];
      correctIndex: number;
      answerText?: string;
      explain: string;
    }
  ) {
    const exam = await prisma.hskExam.findUnique({ where: { id: examId } });
    if (!exam) {
      throw Object.assign(new Error('Không tìm thấy đề thi.'), { status: 404 });
    }
    const maxOrder = await prisma.hskQuestion.aggregate({
      where: { examId },
      _max: { orderIndex: true }
    });
    const orderIndex = (maxOrder._max.orderIndex ?? 0) + 1;
    const qType = input.questionType || 'choice';
    const created = await prisma.hskQuestion.create({
      data: {
        examId,
        orderIndex,
        part: input.part,
        questionType: qType,
        prompt: input.prompt,
        audioText: input.audioText || null,
        pinyin: input.pinyin || null,
        optionsJson: qType === 'choice' ? input.options : [],
        correctIndex: qType === 'choice' ? input.correctIndex : 0,
        answerText: qType !== 'choice' ? (input.answerText || null) : null,
        explain: input.explain
      }
    });
    invalidatePublicStatsCache();
    return created;
  },

  async deleteExamQuestion(questionId: number) {
    const existing = await prisma.hskQuestion.findUnique({ where: { id: questionId } });
    if (!existing) {
      throw Object.assign(new Error('Không tìm thấy câu hỏi.'), { status: 404 });
    }
    const deleted = await prisma.hskQuestion.delete({ where: { id: questionId } });
    invalidatePublicStatsCache();
    return deleted;
  },

  async getUserDetail360(userId: string) {
    const user = await userRepository.findSafeById(userId);
    if (!user) {
      throw Object.assign(new Error('Không tìm thấy học viên.'), { status: 404 });
    }

    const [vocabStats, grammarDone, writings, attempts, checkins, roadmapStages, activities, chatCount, aiProfile] = await Promise.all([
      prisma.userVocabProgress.groupBy({
        by: ['status'],
        where: { userId },
        _count: { _all: true }
      }),
      prisma.userGrammarProgress.count({ where: { userId, completed: true } }),
      prisma.writingSubmission.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 5
      }),
      prisma.examAttempt.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 5,
        include: { exam: { select: { title: true, level: true } } }
      }),
      prisma.dailyCheckinLog.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 5
      }),
      prisma.roadmapStage.findMany({
        where: { userId },
        orderBy: { orderIndex: 'asc' },
        take: 6
      }),
      prisma.studyActivity.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 6
      }),
      prisma.chatMessage.count({
        where: { role: 'user', session: { userId } }
      }),
      learnerProfileService.getOrCreateProfile(userId)
    ]);

    const masteredVocab = vocabStats.find((s) => s.status === 'mastered')?._count._all ?? 0;
    const learningVocab = vocabStats.find((s) => s.status === 'learning')?._count._all ?? 0;
    const avgWriting = writings.length
      ? writings.reduce((sum, w) => sum + w.scoreOverall, 0) / writings.length
      : 0;
    const avgCheckin = checkins.length
      ? checkins.reduce((sum, c) => sum + c.score, 0) / checkins.length
      : 0;
    const avgExamPct = attempts.length
      ? attempts.reduce((sum, a) => sum + (a.totalQuestions ? (a.score / a.totalQuestions) * 100 : 0), 0) / attempts.length
      : 0;

    const writeScore =
      writings.length && checkins.length
        ? Math.round(((avgWriting + avgCheckin) / 2) * 10)
        : writings.length
        ? Math.round(avgWriting * 10)
        : checkins.length
        ? Math.round(avgCheckin * 10)
        : 0;

    const skills = [
      { label: 'Từ vựng', score: masteredVocab + learningVocab === 0 ? 0 : Math.min(100, Math.max(2, Math.round(((masteredVocab + learningVocab * 0.4) / 300) * 100))) },
      { label: 'Ngữ pháp', score: grammarDone === 0 ? 0 : Math.min(100, Math.max(3, Math.round((grammarDone / 70) * 100))) },
      { label: 'Nghe hiểu', score: attempts.length ? Math.min(100, Math.round(avgExamPct)) : 0 },
      { label: 'Đọc hiểu', score: attempts.length ? Math.min(100, Math.round(avgExamPct)) : 0 },
      { label: 'Viết Hán', score: Math.min(100, writeScore) }
    ];

    return {
      user,
      summary: {
        masteredVocab,
        learningVocab,
        grammarDone,
        writingsCount: writings.length,
        attemptsCount: attempts.length,
        checkinsCount: checkins.length,
        chatCount
      },
      skills,
      roadmapStages,
      recentWritings: writings.map((w) => ({
        id: w.id,
        inputMode: w.inputMode,
        content: w.content,
        scoreOverall: w.scoreOverall,
        hasHandwritingImage: w.hasHandwritingImage,
        createdAt: w.createdAt
      })),
      recentAttempts: attempts.map((a) => ({
        id: a.id,
        examTitle: a.exam.title,
        level: a.exam.level,
        score: a.score,
        totalQuestions: a.totalQuestions,
        durationSec: a.durationSec,
        createdAt: a.createdAt
      })),
      recentCheckins: checkins,
      recentActivities: activities,
      aiProfile
    };
  },

  async getAiTelemetry() {
    const [chatCount, writingCount, visionWritingCount, checkinCount, writings, checkins, chats, profileInsights] = await Promise.all([
      prisma.chatMessage.count({ where: { role: 'user' } }),
      prisma.writingSubmission.count(),
      prisma.writingSubmission.count({ where: { hasHandwritingImage: true } }),
      prisma.dailyCheckinLog.count(),
      prisma.writingSubmission.findMany({
        orderBy: { createdAt: 'desc' },
        take: 10,
        include: { user: { select: { name: true, currentLevel: true } } }
      }),
      prisma.dailyCheckinLog.findMany({
        orderBy: { createdAt: 'desc' },
        take: 10,
        include: { user: { select: { name: true, currentLevel: true } } }
      }),
      prisma.chatMessage.findMany({
        where: { role: 'user' },
        orderBy: { createdAt: 'desc' },
        take: 10,
        include: { session: { include: { user: { select: { name: true, currentLevel: true } } } } }
      }),
      learnerProfileService.getSystemInsights()
    ]);

    const logs = [
      ...writings.map((w) => ({
        id: `wr-${w.id}`,
        channel: w.hasHandwritingImage ? 'Qwen-VL Chấm Viết Tay' : 'Qwen Chấm Viết',
        model: w.hasHandwritingImage ? env.aiVisionModel : env.aiModel,
        userName: w.user.name,
        userLevel: w.user.currentLevel,
        promptPreview: w.content,
        resultSummary: `Điểm tổng ${w.scoreOverall.toFixed(1)}/10 · Ngữ pháp ${w.scoreGrammar.toFixed(1)}`,
        status: env.aiApiKey.trim() ? 'live' : 'fallback',
        createdAt: w.createdAt
      })),
      ...checkins.map((c) => ({
        id: `ck-${c.id}`,
        channel: 'Lộ trình AI Check-in',
        model: env.aiModel,
        userName: c.user.name,
        userLevel: c.user.currentLevel,
        promptPreview: `${c.topic}: ${c.userResponse}`,
        resultSummary: `${c.actionTaken} (${c.score.toFixed(1)}/10)`,
        status: env.aiApiKey.trim() ? 'live' : 'fallback',
        createdAt: c.createdAt
      })),
      ...chats.map((m) => ({
        id: `ch-${m.id}`,
        channel: `Gia sư Copilot (${m.session.mode})`,
        model: env.aiModel,
        userName: m.session.user.name,
        userLevel: m.session.user.currentLevel,
        promptPreview: m.content,
        resultSummary: 'Đã phản hồi song ngữ + Pinyin',
        status: env.aiApiKey.trim() ? 'live' : 'fallback',
        createdAt: m.createdAt
      }))
    ]
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 18);

    return {
      config: {
        baseUrl: env.aiBaseUrl,
        model: env.aiModel,
        visionModel: env.aiVisionModel,
        hasApiKey: Boolean(env.aiApiKey.trim()),
        mode: env.aiApiKey.trim()
          ? env.aiBaseUrl.includes('expsolution.io')
            ? 'NoraCI Live Cloud'
            : 'Qwen Live Cloud'
          : 'Offline',
        rolesCount: 11,
        historyWindow: AI_LIMITS.maxHistoryMessages,
        maxInputChars: AI_LIMITS.maxChatInputChars,
        ttsEngine: 'Studio Neural TTS (Xiaoxiao / Yunxi + MP3 Cache)',
        dictionaryStats: dictionaryService.getTelemetry()
      },
      totals: {
        totalCalls: chatCount + writingCount + checkinCount,
        chatCount,
        writingCount,
        visionWritingCount,
        checkinCount,
        profilesCount: profileInsights.profilesCount,
        analyzedTurns: profileInsights.totalAnalyzedTurns,
        avgEstimatedHsk: profileInsights.avgEstimatedHsk
      },
      topSystemErrors: profileInsights.topSystemErrors,
      logs
    };
  },

  async testAiPrompt(prompt: string, level = 'HSK 2') {
    const startedAt = Date.now();
    const reply = await quickCopilotReply(prompt, level);
    return {
      ...reply,
      modelUsed: reply.isFallback ? 'Smart Fallback Engine' : env.aiModel,
      latencyMs: Date.now() - startedAt
    };
  }
};
