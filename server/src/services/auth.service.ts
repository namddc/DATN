import { Role } from '@prisma/client';
import { comparePassword, hashPassword, signAuthToken } from '../lib/auth';
import { invalidateAuthUserCache } from '../middleware/auth.middleware';
import { userRepository } from '../repositories/user.repository';
import { roadmapRepository } from '../repositories/roadmap.repository';
import { buildStarterRoadmap, resolveTargetLevel, roadmapService } from './roadmap.service';

export const authService = {
  async register(input: {
    email: string;
    password: string;
    name: string;
    currentLevel?: string;
    targetLevel?: string;
    placementAnswers?: number[];
  }) {
    const normalizedEmail = input.email.trim().toLowerCase();
    if (normalizedEmail === 'admin' || normalizedEmail.startsWith('admin@hanyuai')) {
      throw Object.assign(new Error('Email này không được phép đăng ký.'), { status: 403 });
    }
    const existing = await userRepository.findByEmail(normalizedEmail);
    if (existing) {
      throw Object.assign(new Error('Email này đã được đăng ký.'), { status: 409 });
    }
    const passwordHash = await hashPassword(input.password);
    const cur = input.currentLevel || 'Mới bắt đầu (HSK 0)';
    const tgt = input.targetLevel || resolveTargetLevel(cur);

    let user = await userRepository.create({
      email: normalizedEmail,
      passwordHash,
      name: input.name.trim(),
      role: Role.LEARNER,
      currentLevel: cur,
      targetLevel: tgt
    });

    if (Array.isArray(input.placementAnswers) && input.placementAnswers.length > 0) {
      const placed = await roadmapService.submitPlacementTest(user.id, input.placementAnswers);
      user = placed.user;
    } else {
      await roadmapRepository.createStagesMany(buildStarterRoadmap(user.id, cur));
    }

    const token = signAuthToken({ userId: user.id, email: user.email, role: user.role });
    return { user, token };
  },

  async login(email: string, password: string) {
    const normalizedEmail = email.trim().toLowerCase();
    const user = await userRepository.findByEmail(normalizedEmail);
    if (!user) {
      throw Object.assign(new Error('Email hoặc mật khẩu không đúng.'), { status: 401 });
    }
    const ok = await comparePassword(password, user.passwordHash);
    if (!ok) {
      throw Object.assign(new Error('Email hoặc mật khẩu không đúng.'), { status: 401 });
    }
    if (user.role === Role.ADMIN) {
      throw Object.assign(new Error('Tài khoản Quản trị vui lòng đăng nhập tại cổng /admin/login.'), { status: 403 });
    }
    if (!user.isActive) {
      throw Object.assign(new Error('Tài khoản đang bị tạm khóa bởi Quản trị viên.'), { status: 403 });
    }
    const safeUser = await userRepository.findSafeById(user.id);
    const token = signAuthToken({ userId: user.id, email: user.email, role: user.role });
    return { user: safeUser, token };
  },

  async getMe(userId: string) {
    return userRepository.findSafeById(userId);
  },

  async updateProfile(userId: string, data: { name?: string; currentLevel?: string; targetLevel?: string }) {
    const updated = await userRepository.updateProfile(userId, data);
    invalidateAuthUserCache(userId);
    return updated;
  }
};
