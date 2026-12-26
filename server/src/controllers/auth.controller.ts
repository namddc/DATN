import { Response } from 'express';
import { z } from 'zod';
import { clearAuthCookie, setAuthCookie } from '../lib/auth';
import { AuthRequest } from '../middleware/auth.middleware';
import { authService } from '../services/auth.service';

const registerSchema = z.object({
  email: z.string().trim().email('Email không hợp lệ.').max(120, 'Email tối đa 120 ký tự.'),
  password: z.string().min(6, 'Mật khẩu tối thiểu 6 ký tự.').max(72, 'Mật khẩu tối đa 72 ký tự.'),
  name: z.string().trim().min(2, 'Họ tên tối thiểu 2 ký tự.').max(80, 'Họ tên tối đa 80 ký tự.'),
  currentLevel: z.string().max(40).optional(),
  targetLevel: z.string().max(40).optional(),
  placementAnswers: z.array(z.number().int().min(-1).max(10)).max(20).optional()
});

const loginSchema = z.object({
  email: z.string().trim().email('Email không hợp lệ.').max(120),
  password: z.string().min(1, 'Vui lòng nhập mật khẩu.').max(72)
});

export const authController = {
  async register(req: AuthRequest, res: Response) {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.errors[0]?.message || 'Dữ liệu không hợp lệ.' });
      return;
    }
    const result = await authService.register(parsed.data);
    setAuthCookie(res, result.token);
    res.status(201).json({ user: result.user });
  },

  async login(req: AuthRequest, res: Response) {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.errors[0]?.message || 'Dữ liệu không hợp lệ.' });
      return;
    }
    const result = await authService.login(parsed.data.email, parsed.data.password);
    setAuthCookie(res, result.token);
    res.json({ user: result.user });
  },

  logout(_req: AuthRequest, res: Response) {
    clearAuthCookie(res);
    res.json({ ok: true });
  },

  async me(req: AuthRequest, res: Response) {
    const user = await authService.getMe(req.user!.userId);
    res.json({ user });
  },

  async updateProfile(req: AuthRequest, res: Response) {
    const schema = z.object({
      name: z.string().trim().min(2).max(80).optional(),
      currentLevel: z.string().max(40).optional(),
      targetLevel: z.string().max(40).optional()
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Thông tin cập nhật không hợp lệ.' });
      return;
    }
    const user = await authService.updateProfile(req.user!.userId, parsed.data);
    res.json({ user });
  }
};
