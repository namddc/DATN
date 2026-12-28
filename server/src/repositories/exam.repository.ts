import { prisma } from '../lib/prisma';

const EXAM_CATALOG_TTL_MS = 300_000;
let examCatalogCache: {
  value: Array<{
    id: number;
    level: number;
    title: string;
    durationMin: number;
    description: string;
    questionCount: number;
  }>;
  expiresAt: number;
} | null = null;

export const examRepository = {
  invalidateCatalogCache() {
    examCatalogCache = null;
  },

  async listExamsWithBestAttempt(userId: string) {
    const now = Date.now();
    const catalogPromise =
      examCatalogCache && examCatalogCache.expiresAt > now
        ? Promise.resolve(examCatalogCache.value)
        : prisma.hskExam
            .findMany({
              orderBy: [{ level: 'asc' }, { id: 'asc' }],
              include: {
                _count: { select: { questions: true } }
              }
            })
            .then((rows) => {
              const mapped = rows.map((e) => ({
                id: e.id,
                level: e.level,
                title: e.title,
                durationMin: e.durationMin,
                description: e.description,
                questionCount: e._count.questions
              }));
              examCatalogCache = { value: mapped, expiresAt: Date.now() + EXAM_CATALOG_TTL_MS };
              return mapped;
            });

    const [exams, userAttempts] = await Promise.all([
      catalogPromise,
      prisma.examAttempt.findMany({
        where: { userId },
        orderBy: { score: 'desc' },
        select: { id: true, examId: true, score: true, totalQuestions: true, durationSec: true, createdAt: true }
      })
    ]);

    const bestByExam = new Map<number, (typeof userAttempts)[number]>();
    for (const att of userAttempts) {
      if (!bestByExam.has(att.examId)) {
        bestByExam.set(att.examId, att);
      }
    }

    return exams.map((e) => ({
      ...e,
      bestAttempt: bestByExam.get(e.id) || null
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

  async createExam(data: { level: number; title: string; durationMin: number; description: string }) {
    const created = await prisma.hskExam.create({ data });
    examCatalogCache = null;
    return created;
  },

  async deleteExam(id: number) {
    const deleted = await prisma.hskExam.delete({ where: { id } });
    examCatalogCache = null;
    return deleted;
  }
};
