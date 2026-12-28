import { prisma } from '../lib/prisma';
import { getVocabCountsByLevel } from '../repositories/learning.repository';
import { userRepository } from '../repositories/user.repository';
import { learnerProfileService } from './learner-profile.service';

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const DAILY_GOAL_MINUTES = 30;
const VN_DAY_LABELS = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'] as const;

const VOCAB_TARGET_BY_LEVEL: Record<number, number> = {
  1: 300,
  2: 500,
  3: 1000,
  4: 2000,
  5: 3600
};

const GRAMMAR_TARGET_BY_LEVEL: Record<number, number> = {
  1: 70,
  2: 78,
  3: 96,
  4: 95,
  5: 70
};

function toVnDateKey(date: Date): string {
  const vn = new Date(date.getTime() + VN_OFFSET_MS);
  const y = vn.getUTCFullYear();
  const m = String(vn.getUTCMonth() + 1).padStart(2, '0');
  const d = String(vn.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseHskLevelNum(levelStr?: string | null, fallback = 2): number {
  const m = (levelStr || '').match(/([1-5])/);
  return m ? Number(m[1]) : fallback;
}

export const dashboardService = {
  async getSummary(userId: string) {
    const since7d = new Date(Date.now() - 7 * DAY_MS);

    const [
      user,
      vocabCounts,
      masteredVocab,
      learningVocab,
      grammarProgress,
      writingSubs,
      examAttempts,
      weekActivities,
      recentActivities,
      activeStages,
      dailyCheckins,
      skillActivities,
      aiProfile
    ] = await Promise.all([
      userRepository.findSafeById(userId),
      getVocabCountsByLevel(),
      prisma.userVocabProgress.count({ where: { userId, status: 'mastered' } }),
      prisma.userVocabProgress.count({ where: { userId, status: 'learning' } }),
      prisma.userGrammarProgress.findMany({ where: { userId } }),
      prisma.writingSubmission.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 30 }),
      prisma.examAttempt.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 25,
        include: {
          exam: {
            include: {
              questions: {
                select: { id: true, orderIndex: true, part: true, questionType: true, correctIndex: true }
              }
            }
          }
        }
      }),
      prisma.studyActivity.findMany({
        where: { userId, createdAt: { gte: since7d } },
        orderBy: { createdAt: 'asc' }
      }),
      userRepository.getRecentActivities(userId, 5),
      prisma.roadmapStage.findMany({ where: { userId, status: 'active' }, orderBy: { orderIndex: 'asc' }, take: 3 }),
      prisma.dailyCheckinLog.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 20 }),
      prisma.studyActivity.findMany({
        where: { userId, category: { in: ['Nghe hiểu', 'Đọc hiểu'] } },
        orderBy: { createdAt: 'desc' },
        take: 40,
        select: { category: true, scoreLabel: true }
      }),
      learnerProfileService.getOrCreateProfile(userId)
    ]);

    if (!user) {
      throw Object.assign(new Error('Không tìm thấy tài khoản học viên.'), { status: 404 });
    }
    const totalVocab = vocabCounts.total || 0;

    // 1. Weekly study chart from real StudyActivity rows (UTC+7)
    const minutesByDate = new Map<string, number>();
    for (const act of weekActivities) {
      const key = toVnDateKey(act.createdAt);
      minutesByDate.set(key, (minutesByDate.get(key) || 0) + act.minutesSpent);
    }

    const weeklyStudy: Array<{ dateKey: string; day: string; isToday: boolean; mins: number }> = [];
    for (let offset = 6; offset >= 0; offset--) {
      const shifted = new Date(Date.now() - offset * DAY_MS);
      const vn = new Date(shifted.getTime() + VN_OFFSET_MS);
      const dateKey = toVnDateKey(shifted);
      weeklyStudy.push({
        dateKey,
        day: VN_DAY_LABELS[vn.getUTCDay()],
        isToday: offset === 0,
        mins: minutesByDate.get(dateKey) || 0
      });
    }

    const weeklyMinutesTotal = weeklyStudy.reduce((acc, w) => acc + w.mins, 0);
    const todayMinutes = weeklyStudy[weeklyStudy.length - 1]?.mins ?? 0;
    const todayGoalPct = Math.min(100, Math.round((todayMinutes / DAILY_GOAL_MINUTES) * 100));

    // 2. Real Exam & Writing KPIs
    const latestAttempt = examAttempts[0] || null;
    const avgWriting = writingSubs.length
      ? Number((writingSubs.reduce((acc, s) => acc + s.scoreOverall, 0) / writingSubs.length).toFixed(1))
      : null;

    // 3. Real 5-skill Radar from PostgreSQL tables (0% when no records yet)
    const targetLv = parseHskLevelNum(user.targetLevel, 2);
    const vocabTarget = VOCAB_TARGET_BY_LEVEL[targetLv] || 500;
    const grammarTarget = GRAMMAR_TARGET_BY_LEVEL[targetLv] || 78;

    const vocabPct =
      masteredVocab === 0 && learningVocab === 0
        ? 0
        : Math.min(100, Math.max(1, Math.round(((masteredVocab + learningVocab * 0.4) / vocabTarget) * 100)));

    const grammarDoneCount = grammarProgress.filter((g) => g.completed).length;
    const grammarAttemptCount = grammarProgress.length;
    const grammarPct =
      grammarAttemptCount === 0
        ? 0
        : Math.min(
            100,
            Math.max(
              1,
              Math.round(((grammarDoneCount + (grammarAttemptCount - grammarDoneCount) * 0.4) / grammarTarget) * 100)
            )
          );

    let listenCorrect = 0;
    let listenTotal = 0;
    let readCorrect = 0;
    let readTotal = 0;
    let overallExamCorrect = 0;
    let overallExamTotal = 0;

    for (const att of examAttempts) {
      overallExamCorrect += att.score;
      overallExamTotal += att.totalQuestions;
      const ansObj =
        att.answersJson && typeof att.answersJson === 'object' && !Array.isArray(att.answersJson)
          ? (att.answersJson as Record<string, unknown>)
          : {};

      for (const q of att.exam.questions) {
        if (q.questionType !== 'choice') continue;
        const picked = ansObj[String(q.id)] ?? ansObj[String(q.orderIndex)];
        const isRight = typeof picked === 'number' && picked === q.correctIndex;
        if (q.part.startsWith('Nghe')) {
          listenTotal += 1;
          if (isRight) listenCorrect += 1;
        } else if (q.part.startsWith('Đọc')) {
          readTotal += 1;
          if (isRight) readCorrect += 1;
        }
      }
    }

    for (const act of skillActivities) {
      const m = (act.scoreLabel || '').match(/(\d+)\s*\/\s*(\d+)/);
      if (!m) continue;
      const sc = Number(m[1]);
      const tot = Number(m[2]);
      if (tot <= 0) continue;
      if (act.category === 'Nghe hiểu') {
        listenCorrect += sc;
        listenTotal += tot;
      } else if (act.category === 'Đọc hiểu') {
        readCorrect += sc;
        readTotal += tot;
      }
    }

    const fallbackExamPct = overallExamTotal > 0 ? Math.round((overallExamCorrect / overallExamTotal) * 100) : 0;
    const listenPct = listenTotal > 0 ? Math.round((listenCorrect / listenTotal) * 100) : fallbackExamPct;
    const readPct = readTotal > 0 ? Math.round((readCorrect / readTotal) * 100) : fallbackExamPct;

    const avgCheckin = dailyCheckins.length
      ? dailyCheckins.reduce((acc, c) => acc + c.score, 0) / dailyCheckins.length
      : null;
    const writePct =
      avgWriting !== null
        ? Math.min(100, Math.round(avgWriting * 10))
        : avgCheckin !== null
        ? Math.min(100, Math.round(avgCheckin * 10))
        : 0;

    return {
      user: {
        ...user,
        dailyGoalPct: todayGoalPct
      },
      kpis: {
        masteredVocab,
        learningVocab,
        totalVocab,
        latestExamScore: latestAttempt ? `${latestAttempt.score}/${latestAttempt.totalQuestions}` : 'Chưa thi',
        latestExamLevel: latestAttempt ? `HSK ${latestAttempt.exam.level}` : 'Sẵn sàng',
        writingCount: writingSubs.length,
        avgWritingScore: avgWriting,
        weeklyMinutesTotal,
        todayMinutes,
        studyHoursWeek: Number((weeklyMinutesTotal / 60).toFixed(1))
      },
      radarSkills: [
        { label: 'Từ vựng', pct: vocabPct },
        { label: 'Ngữ pháp', pct: grammarPct },
        { label: 'Nghe hiểu', pct: listenPct },
        { label: 'Đọc hiểu', pct: readPct },
        { label: 'Viết', pct: writePct }
      ],
      weeklyStudy,
      recentActivities: recentActivities.map((a) => ({
        ...a,
        minutesSpent: a.minutesSpent
      })),
      activeRecommendations: activeStages,
      aiProfile: {
        estimatedHsk: aiProfile.estimatedHsk,
        levelLabel: aiProfile.levelLabel,
        totalAnalyzedTurns: aiProfile.totalAnalyzedTurns,
        vocabScore: aiProfile.vocabScore,
        grammarScore: aiProfile.grammarScore,
        fluencyScore: aiProfile.fluencyScore,
        naturalnessScore: aiProfile.naturalnessScore,
        memorySummary: aiProfile.memorySummary,
        topErrors: aiProfile.recurringErrorsJson.slice(0, 3),
        strengths: aiProfile.strengthsJson.slice(0, 3)
      }
    };
  }
};
