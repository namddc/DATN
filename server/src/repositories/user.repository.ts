import { Role } from '@prisma/client';
import { prisma } from '../lib/prisma';

export const userRepository = {
  findByEmail(email: string) {
    return prisma.user.findUnique({ where: { email } });
  },

  findSafeById(id: string) {
    return prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        currentLevel: true,
        targetLevel: true,
        streak: true,
        dailyGoalPct: true,
        isActive: true,
        createdAt: true
      }
    });
  },

  create(data: {
    email: string;
    passwordHash: string;
    name: string;
    currentLevel?: string;
    targetLevel?: string;
    role?: Role;
    isActive?: boolean;
  }) {
    return prisma.user.create({
      data,
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        currentLevel: true,
        targetLevel: true,
        streak: true,
        dailyGoalPct: true,
        isActive: true,
        createdAt: true
      }
    });
  },

  updateProfile(id: string, data: { name?: string; currentLevel?: string; targetLevel?: string }) {
    return prisma.user.update({
      where: { id },
      data,
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        currentLevel: true,
        targetLevel: true,
        streak: true,
        dailyGoalPct: true,
        isActive: true,
        createdAt: true
      }
    });
  },

  listAll() {
    return prisma.user.findMany({
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        currentLevel: true,
        targetLevel: true,
        streak: true,
        dailyGoalPct: true,
        isActive: true,
        createdAt: true
      }
    });
  },

  adminUpdate(
    id: string,
    data: {
      name?: string;
      email?: string;
      passwordHash?: string;
      currentLevel?: string;
      targetLevel?: string;
      isActive?: boolean;
    }
  ) {
    return prisma.user.update({
      where: { id },
      data,
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        currentLevel: true,
        targetLevel: true,
        streak: true,
        dailyGoalPct: true,
        isActive: true,
        createdAt: true
      }
    });
  },

  deleteById(id: string) {
    return prisma.user.delete({ where: { id } });
  },

  logActivity(userId: string, title: string, category: string, scoreLabel: string, minutesSpent = 15) {
    return prisma.studyActivity.create({
      data: { userId, title, category, scoreLabel, minutesSpent }
    });
  },

  getRecentActivities(userId: string, take = 6) {
    return prisma.studyActivity.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take
    });
  }
};
