import { Response } from 'express';
import { z } from 'zod';
import { AuthRequest } from '../middleware/auth.middleware';
import { dictionaryService } from '../services/dictionary.service';

const DATA_IMAGE_URI_RE = /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=\s]+$/;

const handwriteSchema = z.object({
  strokes: z
    .array(
      z.object({
        x: z.array(z.number()).min(1).max(400),
        y: z.array(z.number()).min(1).max(400)
      })
    )
    .max(60)
    .default([]),
  width: z.number().min(80).max(1000).optional(),
  height: z.number().min(80).max(1000).optional(),
  imageBase64: z
    .string()
    .max(500_000)
    .regex(DATA_IMAGE_URI_RE, 'Ảnh chữ viết tay phải là chuỗi base64 hợp lệ (PNG/JPEG/WebP).')
    .optional()
});

function parseDir(raw: unknown): 'auto' | 'zh-vi' | 'vi-zh' {
  if (raw === 'zh-vi' || raw === 'vi-zh' || raw === 'auto') return raw;
  return 'auto';
}

export const dictionaryController = {
  async suggest(req: AuthRequest, res: Response) {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const limit = req.query.limit ? Number(req.query.limit) : 10;
    const dir = parseDir(req.query.dir);
    const { suggestions, detectedDirection } = await dictionaryService.suggestWithMeta(
      q,
      Number.isFinite(limit) ? limit : 10,
      dir
    );
    res.json({ suggestions, detectedDirection });
  },

  async lookup(req: AuthRequest, res: Response) {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const ai = req.query.ai === '1' || req.query.ai === 'true';
    const dir = parseDir(req.query.dir);
    const result = await dictionaryService.lookupBidirectional(req.user?.userId || null, q, { ai, dir });
    res.json(result);
  },

  async handwrite(req: AuthRequest, res: Response) {
    const parsed = handwriteSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dữ liệu nét vẽ không hợp lệ.' });
      return;
    }
    const result = await dictionaryService.recognizeHandwriting(parsed.data);
    res.json(result);
  }
};
