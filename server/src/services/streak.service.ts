import { prisma } from '../lib/prisma';
import { userRepository } from '../repositories/user.repository';

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const DAILY_GOAL_MINUTES = 30;

export const STREAK_MILESTONES = [
  { days: 3, title: 'Khởi đầu vững', badge: '🌱' },
  { days: 7, title: 'Tuần lễ bền bỉ', badge: '🔥' },
  { days: 14, title: 'Hai tuần bứt phá', badge: '⚡' },
  { days: 30, title: 'Cao thủ HSK', badge: '🏆' },
  { days: 60, title: 'Học giả Hán ngữ', badge: '👑' }
] as const;

const VN_DAY_LABELS = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'] as const;

function toVnDateKey(date: Date): string {
  const vn = new Date(date.getTime() + VN_OFFSET_MS);
  const y = vn.getUTCFullYear();
  const m = String(vn.getUTCMonth() + 1).padStart(2, '0');
  const d = String(vn.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getShiftedDateKey(daysAgo: number): string {
  return toVnDateKey(new Date(Date.now() - daysAgo * DAY_MS));
}

function getDayMetaFromOffset(daysAgo: number) {
  const vn = new Date(Date.now() - daysAgo * DAY_MS + VN_OFFSET_MS);
  const dateKey = toVnDateKey(new Date(Date.now() - daysAgo * DAY_MS));
  const dayLabel = VN_DAY_LABELS[vn.getUTCDay()];
  const dayNum = vn.getUTCDate();
  return { dateKey, dayLabel, dayNum };
}

export const streakService = {
  async recordActivity(
    userId: string,
    title: string,
    category: string,
    scoreLabel: string,
    minutesSpent = 15
  ) {
    const safeMinutes = Math.max(1, Math.round(minutesSpent));
    const since = new Date(Date.now() - 35 * DAY_MS);

    const [user, recentActivities] = await Promise.all([
      prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, streak: true, dailyGoalPct: true }
      }),
      prisma.studyActivity.findMany({
        where: { userId, createdAt: { gte: since } },
        orderBy: { createdAt: 'desc' }
      })
    ]);

    const todayKey = getShiftedDateKey(0);
    const yesterdayKey = getShiftedDateKey(1);

    let hadActivityToday = false;
    let hadActivityYesterday = false;
    let priorTodayMinutes = 0;

    for (const act of recentActivities) {
      const key = toVnDateKey(act.createdAt);
      if (key === todayKey) {
        hadActivityToday = true;
        priorTodayMinutes += act.minutesSpent;
      } else if (key === yesterdayKey) {
        hadActivityYesterday = true;
      }
    }

    const activity = await userRepository.logActivity(userId, title, category, scoreLabel, safeMinutes);

    const currentStreak = user?.streak ?? 1;
    let newStreak = currentStreak;

    if (!hadActivityToday) {
      if (hadActivityYesterday || (recentActivities.length === 0 && currentStreak >= 1)) {
        newStreak = Math.max(1, currentStreak) + 1;
      } else {
        newStreak = 1;
      }
    }

    const todayMinutes = priorTodayMinutes + safeMinutes;
    const newDailyGoalPct = Math.min(100, Math.max(10, Math.round((todayMinutes / DAILY_GOAL_MINUTES) * 100)));

    await prisma.user.update({
      where: { id: userId },
      data: {
        streak: newStreak,
        dailyGoalPct: newDailyGoalPct
      }
    });

    return {
      activity,
      streak: newStreak,
      dailyGoalPct: newDailyGoalPct,
      streakIncreased: !hadActivityToday
    };
  },

  async getStreakSummary(userId: string) {
    const since = new Date(Date.now() - 35 * DAY_MS);
    const [user, recentActivities] = await Promise.all([
      userRepository.findSafeById(userId),
      prisma.studyActivity.findMany({
        where: { userId, createdAt: { gte: since } },
        orderBy: { createdAt: 'desc' }
      })
    ]);

    if (!user) {
      throw Object.assign(new Error('Không tìm thấy tài khoản.'), { status: 404 });
    }

    const todayKey = getShiftedDateKey(0);
    const byDate = new Map<string, { minutes: number; activities: typeof recentActivities }>();

    for (const act of recentActivities) {
      const key = toVnDateKey(act.createdAt);
      const entry = byDate.get(key) || { minutes: 0, activities: [] };
      entry.minutes += act.minutesSpent;
      entry.activities.push(act);
      byDate.set(key, entry);
    }

    const todayEntry = byDate.get(todayKey);
    const todayActivities = todayEntry?.activities || [];
    const todayMinutes = todayEntry?.minutes || 0;
    const checkedInToday = todayActivities.length > 0;

    const todayGoalPct = checkedInToday
      ? Math.min(100, Math.round((todayMinutes / DAILY_GOAL_MINUTES) * 100))
      : 0;

    const weekCalendar = [];
    for (let offset = 6; offset >= 0; offset--) {
      const meta = getDayMetaFromOffset(offset);
      const entry = byDate.get(meta.dateKey);
      const hasRealActivity = Boolean(entry && entry.activities.length > 0);
      const matchesExistingStreak =
        offset > 0 && (checkedInToday ? offset < user.streak : offset <= user.streak);

      weekCalendar.push({
        dateKey: meta.dateKey,
        dayLabel: meta.dayLabel,
        dayNum: meta.dayNum,
        isToday: offset === 0,
        completed: hasRealActivity || matchesExistingStreak,
        minutes: entry?.minutes || 0
      });
    }

    const milestones = STREAK_MILESTONES.map((m) => ({
      days: m.days,
      title: m.title,
      badge: m.badge,
      unlocked: user.streak >= m.days
    }));

    const nextTarget = STREAK_MILESTONES.find((m) => m.days > user.streak) || null;
    const nextMilestone = nextTarget
      ? {
          target: nextTarget.days,
          title: nextTarget.title,
          badge: nextTarget.badge,
          remaining: nextTarget.days - user.streak,
          progressPct: Math.min(100, Math.round((user.streak / nextTarget.days) * 100))
        }
      : {
          target: user.streak,
          title: 'Huyền thoại giữ chuỗi',
          badge: '👑',
          remaining: 0,
          progressPct: 100
        };

    return {
      streak: user.streak,
      checkedInToday,
      todayMinutes,
      dailyGoalMinutes: DAILY_GOAL_MINUTES,
      todayGoalPct,
      dailyGoalPct: user.dailyGoalPct,
      weekCalendar,
      todayActivities: todayActivities.slice(0, 5).map((a) => ({
        id: a.id,
        title: a.title,
        category: a.category,
        scoreLabel: a.scoreLabel,
        minutesSpent: a.minutesSpent,
        createdAt: a.createdAt
      })),
      milestones,
      nextMilestone
    };
  },

  async dailyCheckin(userId: string) {
    const current = await this.getStreakSummary(userId);
    if (current.checkedInToday) {
      const user = await userRepository.findSafeById(userId);
      return {
        alreadyCheckedIn: true,
        streakIncreased: false,
        summary: current,
        user
      };
    }

    await this.recordActivity(
      userId,
      'Điểm danh giữ chuỗi hàng ngày',
      'Điểm danh',
      '+5 phút',
      5
    );

    const [summary, user] = await Promise.all([
      this.getStreakSummary(userId),
      userRepository.findSafeById(userId)
    ]);

    return {
      alreadyCheckedIn: false,
      streakIncreased: true,
      summary,
      user
    };
  }
};
