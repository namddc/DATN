import { StageStatus } from '@prisma/client';
import { prisma } from '../lib/prisma';

export const roadmapRepository = {
  getStages(userId: string) {
    return prisma.roadmapStage.findMany({
      where: { userId },
      orderBy: [{ isAiGenerated: 'desc' }, { orderIndex: 'asc' }, { createdAt: 'desc' }]
    });
  },

  getLogs(userId: string) {
    return prisma.dailyCheckinLog.findMany({
      where: { userId },
      orderBy: [{ createdAt: 'desc' }, { dayNumber: 'desc' }],
      take: 10
    });
  },

  createStage(data: {
    userId: string;
    orderIndex: number;
    weekLabel: string;
    title: string;
    status: StageStatus;
    aiReason: string;
    lessonsJson: any;
    targetScreen: string;
    ctaLabel: string;
    isAiGenerated?: boolean;
  }) {
    return prisma.roadmapStage.create({ data });
  },

  createStagesMany(
    stages: Array<{
      userId: string;
      orderIndex: number;
      weekLabel: string;
      title: string;
      status: StageStatus;
      aiReason: string;
      lessonsJson: any;
      targetScreen: string;
      ctaLabel: string;
    }>
  ) {
    return prisma.roadmapStage.createMany({ data: stages });
  },

  updateStageStatus(id: number, userId: string, status: StageStatus) {
    return prisma.roadmapStage.updateMany({
      where: { id, userId },
      data: { status }
    });
  },

  findActiveAiStages(userId: string) {
    return prisma.roadmapStage.findMany({
      where: { userId, isAiGenerated: true, status: StageStatus.active },
      orderBy: { createdAt: 'desc' }
    });
  },

  updateStageById(
    id: number,
    data: Partial<{
      orderIndex: number;
      weekLabel: string;
      title: string;
      status: StageStatus;
      aiReason: string;
      lessonsJson: any;
      targetScreen: string;
      ctaLabel: string;
      createdAt: Date;
    }>
  ) {
    return prisma.roadmapStage.update({
      where: { id },
      data
    });
  },

  async replaceUserStages(
    userId: string,
    stages: Array<{
      userId: string;
      orderIndex: number;
      weekLabel: string;
      title: string;
      status: StageStatus;
      aiReason: string;
      lessonsJson: any;
      targetScreen: string;
      ctaLabel: string;
      isAiGenerated?: boolean;
    }>
  ) {
    await prisma.$transaction([
      prisma.roadmapStage.deleteMany({ where: { userId } }),
      prisma.roadmapStage.createMany({ data: stages })
    ]);
    return prisma.roadmapStage.findMany({
      where: { userId },
      orderBy: [{ isAiGenerated: 'desc' }, { orderIndex: 'asc' }, { createdAt: 'desc' }]
    });
  },

  createCheckinLog(data: {
    userId: string;
    dayNumber: number;
    topic: string;
    aiPromptHanzi: string;
    aiPromptPinyin: string;
    aiPromptVi: string;
    userResponse: string;
    score: number;
    issue: string;
    correction: string;
    actionTaken: string;
  }) {
    return prisma.dailyCheckinLog.create({ data });
  }
};
