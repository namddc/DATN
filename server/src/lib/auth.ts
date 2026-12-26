import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { Response } from 'express';
import { env } from '../config/env';

export interface JwtPayload {
  userId: string;
  email: string;
  role: 'LEARNER' | 'ADMIN';
}

export const AUTH_COOKIE_NAME = 'hanyuai_token';

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

export async function comparePassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export function signAuthToken(payload: JwtPayload): string {
  const expiresIn = payload.role === 'ADMIN' ? '12h' : '7d';
  return jwt.sign(payload, env.jwtSecret, { expiresIn });
}

export function verifyAuthToken(token: string): JwtPayload | null {
  try {
    return jwt.verify(token, env.jwtSecret) as JwtPayload;
  } catch {
    return null;
  }
}

function resolveSecureCookie(res: Response): boolean {
  const forwardedProto = String(res.req?.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return Boolean(res.req?.secure) || forwardedProto === 'https';
}

export function setAuthCookie(res: Response, token: string, role: 'LEARNER' | 'ADMIN' = 'LEARNER'): void {
  const isHttps = resolveSecureCookie(res);
  res.cookie(AUTH_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isHttps,
    maxAge: role === 'ADMIN' ? 12 * 60 * 60 * 1000 : 7 * 24 * 60 * 60 * 1000,
    path: '/'
  });
}

export function clearAuthCookie(res: Response): void {
  const isHttps = resolveSecureCookie(res);
  res.clearCookie(AUTH_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isHttps,
    path: '/'
  });
}
