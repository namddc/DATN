import { prisma } from '../lib/prisma';

export interface RecurringErrorItem {
  code: string;
  topic: string;
  category: 'grammar' | 'vocab' | 'word_order' | 'usage' | 'tone' | 'listening' | 'reading' | 'exam';
  count: number;
  lastExample: string;
  correction: string;
  grammarKeyword: string;
  grammarLessonId?: number;
  grammarTitle?: string;
  deepLink: string;
  lastSeenAt: string;
}

export interface FocusTopicItem {
  label: string;
  reason: string;
  targetScreen: string;
  deepLink: string;
}

export interface LexicalStats {
  totalHanziProduced: number;
  uniqueWordsByHsk: Record<string, number>;
  highestHskUsed: number;
  topUsedWords: string[];
}

export interface ScoreHistoryPoint {
  date: string;
  hsk: number;
  score: number;
  source: 'chat' | 'checkin' | 'writing' | 'speaking' | 'exam' | 'grammar' | 'listening' | 'reading' | 'vocab';
  note: string;
}

export interface PersonalizedCheckinPrompt {
  topic: string;
  targetWeakness: string;
  aiPromptHanzi: string;
  aiPromptPinyin: string;
  aiPromptVi: string;
  sampleWeak: string;
  sampleGood: string;
  isAiGenerated: boolean;
}

export interface LearnerAiProfileRecord {
  id: number;
  userId: string;
  estimatedHsk: number;
  levelLabel: string;
  totalAnalyzedTurns: number;
  vocabScore: number;
  grammarScore: number;
  fluencyScore: number;
  naturalnessScore: number;
  lexicalStatsJson: LexicalStats;
  recurringErrorsJson: RecurringErrorItem[];
  strengthsJson: string[];
  focusTopicsJson: FocusTopicItem[];
  memorySummary: string;
  nextCheckinPromptJson: PersonalizedCheckinPrompt | null;
  scoreHistoryJson: ScoreHistoryPoint[];
  lastAnalyzedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

function parseJsonField<T>(val: unknown, fallback: T): T {
  if (val === null || val === undefined) return fallback;
  if (typeof val === 'string') {
    try {
      return JSON.parse(val) as T;
    } catch {
      return fallback;
    }
  }
  return val as T;
}

function normalizeRow(row: any): LearnerAiProfileRecord {
  return {
    id: Number(row.id),
    userId: String(row.userId),
    estimatedHsk: Number(row.estimatedHsk ?? 1.0),
    levelLabel: String(row.levelLabel || 'HSK 1 · Nền tảng'),
    totalAnalyzedTurns: Number(row.totalAnalyzedTurns ?? 0),
    vocabScore: Number(row.vocabScore ?? 55),
    grammarScore: Number(row.grammarScore ?? 55),
    fluencyScore: Number(row.fluencyScore ?? 55),
    naturalnessScore: Number(row.naturalnessScore ?? 55),
    lexicalStatsJson: parseJsonField<LexicalStats>(row.lexicalStatsJson, {
      totalHanziProduced: 0,
      uniqueWordsByHsk: { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 },
      highestHskUsed: 1,
      topUsedWords: []
    }),
    recurringErrorsJson: parseJsonField<RecurringErrorItem[]>(row.recurringErrorsJson, []),
    strengthsJson: parseJsonField<string[]>(row.strengthsJson, []),
    focusTopicsJson: parseJsonField<FocusTopicItem[]>(row.focusTopicsJson, []),
    memorySummary: String(row.memorySummary || ''),
    nextCheckinPromptJson: parseJsonField<PersonalizedCheckinPrompt | null>(row.nextCheckinPromptJson, null),
    scoreHistoryJson: parseJsonField<ScoreHistoryPoint[]>(row.scoreHistoryJson, []),
    lastAnalyzedAt: row.lastAnalyzedAt ? new Date(row.lastAnalyzedAt) : null,
    createdAt: new Date(row.createdAt),
    updatedAt: new Date(row.updatedAt)
  };
}

export const learnerProfileRepository = {
  async findByUserId(userId: string): Promise<LearnerAiProfileRecord | null> {
    const rows = await prisma.$queryRaw<any[]>`
      SELECT * FROM "LearnerAiProfile" WHERE "userId" = ${userId} LIMIT 1
    `;
    if (!rows.length) return null;
    return normalizeRow(rows[0]);
  },

  async upsert(
    userId: string,
    data: {
      estimatedHsk: number;
      levelLabel: string;
      totalAnalyzedTurns: number;
      vocabScore: number;
      grammarScore: number;
      fluencyScore: number;
      naturalnessScore: number;
      lexicalStatsJson: LexicalStats;
      recurringErrorsJson: RecurringErrorItem[];
      strengthsJson: string[];
      focusTopicsJson: FocusTopicItem[];
      memorySummary: string;
      nextCheckinPromptJson: PersonalizedCheckinPrompt | null;
      scoreHistoryJson: ScoreHistoryPoint[];
      lastAnalyzedAt: Date | null;
    }
  ): Promise<LearnerAiProfileRecord> {
    const lexStr = JSON.stringify(data.lexicalStatsJson);
    const errStr = JSON.stringify(data.recurringErrorsJson);
    const strStr = JSON.stringify(data.strengthsJson);
    const focStr = JSON.stringify(data.focusTopicsJson);
    const promptStr = data.nextCheckinPromptJson ? JSON.stringify(data.nextCheckinPromptJson) : null;
    const histStr = JSON.stringify(data.scoreHistoryJson);
    const now = new Date();

    const rows = await prisma.$queryRaw<any[]>`
      INSERT INTO "LearnerAiProfile" (
        "userId", "estimatedHsk", "levelLabel", "totalAnalyzedTurns",
        "vocabScore", "grammarScore", "fluencyScore", "naturalnessScore",
        "lexicalStatsJson", "recurringErrorsJson", "strengthsJson", "focusTopicsJson",
        "memorySummary", "nextCheckinPromptJson", "scoreHistoryJson",
        "lastAnalyzedAt", "createdAt", "updatedAt"
      ) VALUES (
        ${userId}, ${data.estimatedHsk}, ${data.levelLabel}, ${data.totalAnalyzedTurns},
        ${data.vocabScore}, ${data.grammarScore}, ${data.fluencyScore}, ${data.naturalnessScore},
        ${lexStr}::jsonb, ${errStr}::jsonb, ${strStr}::jsonb, ${focStr}::jsonb,
        ${data.memorySummary}, ${promptStr}::jsonb, ${histStr}::jsonb,
        ${data.lastAnalyzedAt}, ${now}, ${now}
      )
      ON CONFLICT ("userId") DO UPDATE SET
        "estimatedHsk" = EXCLUDED."estimatedHsk",
        "levelLabel" = EXCLUDED."levelLabel",
        "totalAnalyzedTurns" = EXCLUDED."totalAnalyzedTurns",
        "vocabScore" = EXCLUDED."vocabScore",
        "grammarScore" = EXCLUDED."grammarScore",
        "fluencyScore" = EXCLUDED."fluencyScore",
        "naturalnessScore" = EXCLUDED."naturalnessScore",
        "lexicalStatsJson" = EXCLUDED."lexicalStatsJson",
        "recurringErrorsJson" = EXCLUDED."recurringErrorsJson",
        "strengthsJson" = EXCLUDED."strengthsJson",
        "focusTopicsJson" = EXCLUDED."focusTopicsJson",
        "memorySummary" = EXCLUDED."memorySummary",
        "nextCheckinPromptJson" = EXCLUDED."nextCheckinPromptJson",
        "scoreHistoryJson" = EXCLUDED."scoreHistoryJson",
        "lastAnalyzedAt" = EXCLUDED."lastAnalyzedAt",
        "updatedAt" = ${now}
      RETURNING *
    `;
    return normalizeRow(rows[0]);
  },

  async findAll(): Promise<LearnerAiProfileRecord[]> {
    const rows = await prisma.$queryRaw<any[]>`
      SELECT * FROM "LearnerAiProfile" ORDER BY "updatedAt" DESC
    `;
    return rows.map(normalizeRow);
  }
};
