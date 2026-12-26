import { Role } from '@prisma/client';
import { NextFunction, Request, Response } from 'express';
import { AUTH_COOKIE_NAME, JwtPayload, verifyAuthToken } from '../lib/auth';
import { prisma } from '../lib/prisma';

export interface AuthRequest extends Request {
  user?: JwtPayload;
}

interface CachedAuthUser {
  id: string;
  email: string;
  role: Role;
  isActive: boolean;
  expiresAt: number;
}

const AUTH_USER_TTL_MS = 15_000;
const authUserCache = new Map<string, CachedAuthUser>();

export function invalidateAuthUserCache(userId?: string): void {
  if (userId) {
    authUserCache.delete(userId);
  } else {
    authUserCache.clear();
  }
}

export async function requireAuth(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  const token = req.cookies?.[AUTH_COOKIE_NAME] || req.headers.authorization?.replace(/^Bearer\s+/i, '');
  if (!token) {
    res.status(401).json({ error: 'Vui lòng đăng nhập để tiếp tục.' });
    return;
  }
  const payload = verifyAuthToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Phiên đăng nhập đã hết hạn hoặc không hợp lệ.' });
    return;
  }

  const now = Date.now();
  let dbUser = authUserCache.get(payload.userId);
  if (!dbUser || dbUser.expiresAt <= now) {
    const fresh = await prisma.user.findUnique({
      where: { id: payload.userId },
      select: { id: true, email: true, role: true, isActive: true }
    });
    if (!fresh) {
      authUserCache.delete(payload.userId);
      res.status(403).json({ error: 'Tài khoản không tồn tại hoặc đã bị khóa.' });
      return;
    }
    dbUser = { ...fresh, expiresAt: now + AUTH_USER_TTL_MS };
    authUserCache.set(payload.userId, dbUser);
  }

  if (!dbUser.isActive) {
    res.status(403).json({ error: 'Tài khoản không tồn tại hoặc đã bị khóa.' });
    return;
  }

  req.user = { userId: dbUser.id, email: dbUser.email, role: dbUser.role };
  next();
}

export function requireAdmin(req: AuthRequest, res: Response, next: NextFunction): void {
  if (!req.user || req.user.role !== 'ADMIN') {
    res.status(403).json({ error: 'Bạn không có quyền truy cập chức năng Quản trị.' });
    return;
  }
  next();
}
