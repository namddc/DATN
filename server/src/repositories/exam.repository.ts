import { prisma } from '../lib/prisma';

export const examRepository = {
  async listExamsWithBestAttempt(userId: string) {
    const exams = await prisma.hskExam.findMany({
      orderBy: [{ level: 'asc' }, { id: 'asc' }],
      include: {
        _count: { select: { questions: true } },
        attempts: {
          where: { userId },
          orderBy: { score: 'desc' },
          take: 1
        }
      }
    });

    return exams.map((e) => ({
      id: e.id,
      level: e.level,
      title: e.title,
      durationMin: e.durationMin,
      description: e.description,
      questionCount: e._count.questions,
      bestAttempt: e.attempts[0] || null
    }));
  },

  findExamWithQuestions(id: number) {
    return prisma.hskExam.findUnique({
      where: { id },
      include: {
        questions: {
          orderBy: { orderIndex: 'asc' }
        }
      }
    });
  },

  createAttempt(data: { userId: string; examId: number; score: number; totalQuestions: number; answersJson: any; durationSec: number }) {
    return prisma.examAttempt.create({ data });
  },

  getUserAttempts(userId: string) {
    return prisma.examAttempt.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 10,
      include: { exam: { select: { title: true, level: true } } }
    });
  },

  createExam(data: { level: number; title: string; durationMin: number; description: string }) {
    return prisma.hskExam.create({ data });
  },

  deleteExam(id: number) {
    return prisma.hskExam.delete({ where: { id } });
  }
};
