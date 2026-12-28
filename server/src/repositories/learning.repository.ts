import { VocabStatus } from '@prisma/client';
import { prisma } from '../lib/prisma';

const REPO_CACHE_TTL_MS = 300_000;
let vocabCountsCache: { value: Record<string, number>; expiresAt: number } | null = null;
let grammarLessonsCache: { value: any[]; expiresAt: number } | null = null;
let skillCountsCache: {
  value: Record<number, { listening: number; reading: number; writing: number }>;
  expiresAt: number;
} | null = null;
const listeningCache = new Map<string, { value: any[]; expiresAt: number }>();
const readingCache = new Map<string, { value: any[]; expiresAt: number }>();

export async function getVocabCountsByLevel(): Promise<Record<string, number>> {
  const now = Date.now();
  if (vocabCountsCache && vocabCountsCache.expiresAt > now) {
    return { ...vocabCountsCache.value };
  }
  const grouped = await prisma.vocabulary.groupBy({
    by: ['hskLevel'],
    _count: { _all: true }
  });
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
  vocabCountsCache = { value: countsByLevel, expiresAt: now + REPO_CACHE_TTL_MS };
  return { ...countsByLevel };
}

export const learningRepository = {
  invalidateAllCaches() {
    vocabCountsCache = null;
    grammarLessonsCache = null;
    skillCountsCache = null;
    listeningCache.clear();
    readingCache.clear();
  },

  // Vocabulary
  async getVocabWithProgress(
    userId: string,
    filters: { hsk?: number; search?: string; status?: VocabStatus; page?: number; limit?: number }
  ) {
    const andClauses: any[] = [];
    if (filters.hsk) andClauses.push({ hskLevel: filters.hsk });
    if (filters.search?.trim()) {
      const q = filters.search.trim();
      andClauses.push({
        OR: [
          { hanzi: { contains: q, mode: 'insensitive' } },
          { pinyin: { contains: q, mode: 'insensitive' } },
          { meaning: { contains: q, mode: 'insensitive' } }
        ]
      });
    }
    if (filters.status === 'learning' || filters.status === 'mastered') {
      andClauses.push({
        userProgress: { some: { userId, status: filters.status } }
      });
    } else if (filters.status === 'new') {
      andClauses.push({
        OR: [
          { userProgress: { none: { userId } } },
          { userProgress: { some: { userId, status: 'new' } } }
        ]
      });
    }
    const where: any = andClauses.length > 0 ? { AND: andClauses } : {};

    const page = Math.max(1, filters.page || 1);
    const limit = Math.min(200, Math.max(1, filters.limit || 50));
    const skip = (page - 1) * limit;

    const [items, total, countsByLevel, statusGrouped] = await Promise.all([
      prisma.vocabulary.findMany({
        where,
        orderBy: [{ hskLevel: 'asc' }, { id: 'asc' }],
        skip,
        take: limit,
        include: {
          userProgress: {
            where: { userId },
            select: { status: true, reviewCount: true }
          }
        }
      }),
      prisma.vocabulary.count({ where }),
      getVocabCountsByLevel(),
      prisma.userVocabProgress.groupBy({
        by: ['status'],
        where: { userId },
        _count: { _all: true }
      })
    ]);

    const countsByStatus: Record<'learning' | 'mastered' | 'new', number> = {
      learning: 0,
      mastered: 0,
      new: countsByLevel.total
    };
    for (const sg of statusGrouped) {
      if (sg.status === 'learning') countsByStatus.learning = sg._count._all;
      if (sg.status === 'mastered') countsByStatus.mastered = sg._count._all;
    }
    countsByStatus.new = Math.max(0, countsByLevel.total - countsByStatus.learning - countsByStatus.mastered);

    return {
      items: items.map((v) => ({
        id: v.id,
        hanzi: v.hanzi,
        pinyin: v.pinyin,
        meaning: v.meaning,
        pos: v.pos,
        hskLevel: v.hskLevel,
        topic: v.topic,
        exampleHanzi: v.exampleHanzi,
        examplePinyin: v.examplePinyin,
        exampleVi: v.exampleVi,
        status: v.userProgress[0]?.status ?? 'new',
        reviewCount: v.userProgress[0]?.reviewCount ?? 0
      })),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      countsByLevel,
      countsByStatus
    };
  },

  upsertVocabProgress(userId: string, vocabId: number, status: VocabStatus) {
    return prisma.userVocabProgress.upsert({
      where: { userId_vocabId: { userId, vocabId } },
      update: { status, reviewCount: { increment: 1 } },
      create: { userId, vocabId, status, reviewCount: 1 }
    });
  },

  async createVocab(data: {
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
    const created = await prisma.vocabulary.create({ data });
    vocabCountsCache = null;
    return created;
  },

  async updateVocab(id: number, data: Partial<{ hanzi: string; pinyin: string; meaning: string; pos: string; hskLevel: number; topic: string; exampleHanzi: string; examplePinyin: string; exampleVi: string }>) {
    const updated = await prisma.vocabulary.update({ where: { id }, data });
    vocabCountsCache = null;
    return updated;
  },

  async deleteVocab(id: number) {
    const deleted = await prisma.vocabulary.delete({ where: { id } });
    vocabCountsCache = null;
    return deleted;
  },

  // Grammar — cache static 414-lesson catalog in memory (5m TTL) and fetch only tiny user progress rows
  async getGrammarWithProgress(userId: string) {
    const now = Date.now();
    const lessonsPromise =
      grammarLessonsCache && grammarLessonsCache.expiresAt > now
        ? Promise.resolve(grammarLessonsCache.value)
        : prisma.grammarLesson
            .findMany({
              orderBy: [{ hskLevel: 'asc' }, { id: 'asc' }]
            })
            .then((rows) => {
              grammarLessonsCache = { value: rows, expiresAt: Date.now() + REPO_CACHE_TTL_MS };
              return rows;
            });

    const [lessons, progressRows] = await Promise.all([
      lessonsPromise,
      prisma.userGrammarProgress.findMany({
        where: { userId },
        select: { lessonId: true, completed: true, score: true }
      })
    ]);

    const progressMap = new Map(progressRows.map((p) => [p.lessonId, p]));
    return lessons.map((l) => {
      const p = progressMap.get(l.id);
      return {
        ...l,
        completed: p?.completed ?? false,
        score: p?.score ?? 0
      };
    });
  },

  findGrammarById(id: number) {
    return prisma.grammarLesson.findUnique({ where: { id } });
  },

  upsertGrammarProgress(userId: string, lessonId: number, completed: boolean, score: number) {
    return prisma.userGrammarProgress.upsert({
      where: { userId_lessonId: { userId, lessonId } },
      update: { completed, score },
      create: { userId, lessonId, completed, score }
    });
  },

  // Listening / Reading / Writing
  async getSkillCountsByLevel() {
    const now = Date.now();
    if (skillCountsCache && skillCountsCache.expiresAt > now) {
      return skillCountsCache.value;
    }
    const [lCounts, rCounts, wCounts] = await Promise.all([
      prisma.listeningExercise.groupBy({ by: ['hskLevel'], _count: { _all: true } }),
      prisma.readingExercise.groupBy({ by: ['hskLevel'], _count: { _all: true } }),
      prisma.writingPrompt.groupBy({ by: ['hskLevel'], _count: { _all: true } })
    ]);
    const counts: Record<number, { listening: number; reading: number; writing: number }> = {
      1: { listening: 0, reading: 0, writing: 0 },
      2: { listening: 0, reading: 0, writing: 0 },
      3: { listening: 0, reading: 0, writing: 0 },
      4: { listening: 0, reading: 0, writing: 0 },
      5: { listening: 0, reading: 0, writing: 0 }
    };
    for (const row of lCounts) if (counts[row.hskLevel]) counts[row.hskLevel].listening = row._count._all;
    for (const row of rCounts) if (counts[row.hskLevel]) counts[row.hskLevel].reading = row._count._all;
    for (const row of wCounts) if (counts[row.hskLevel]) counts[row.hskLevel].writing = row._count._all;
    skillCountsCache = { value: counts, expiresAt: now + REPO_CACHE_TTL_MS };
    return counts;
  },

  async getListeningExercises(hsk?: number) {
    const key = String(hsk ?? 'all');
    const now = Date.now();
    const hit = listeningCache.get(key);
    if (hit && hit.expiresAt > now) return hit.value;
    const rows = await prisma.listeningExercise.findMany({
      where: hsk ? { hskLevel: hsk } : undefined,
      orderBy: [{ hskLevel: 'asc' }, { id: 'asc' }]
    });
    listeningCache.set(key, { value: rows, expiresAt: now + REPO_CACHE_TTL_MS });
    return rows;
  },

  async getReadingExercises(hsk?: number) {
    const key = String(hsk ?? 'all');
    const now = Date.now();
    const hit = readingCache.get(key);
    if (hit && hit.expiresAt > now) return hit.value;
    const rows = await prisma.readingExercise.findMany({
      where: hsk ? { hskLevel: hsk } : undefined,
      orderBy: [{ hskLevel: 'asc' }, { id: 'asc' }]
    });
    readingCache.set(key, { value: rows, expiresAt: now + REPO_CACHE_TTL_MS });
    return rows;
  },

  getWritingPrompts(hsk?: number) {
    return prisma.writingPrompt.findMany({
      where: hsk ? { hskLevel: hsk } : undefined,
      orderBy: [{ hskLevel: 'asc' }, { id: 'asc' }]
    });
  },

  findWritingPromptById(id: number) {
    return prisma.writingPrompt.findUnique({ where: { id } });
  },

  createWritingSubmission(data: {
    userId: string;
    promptId?: number;
    inputMode: string;
    content: string;
    hasHandwritingImage: boolean;
    scoreOverall: number;
    scoreGrammar: number;
    scoreVocab: number;
    scoreCoherence: number;
    feedbackJson: any;
  }) {
    return prisma.writingSubmission.create({ data });
  },

  getWritingSubmissionsByUser(userId: string) {
    return prisma.writingSubmission.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 10
    });
  }
};
