import { Response } from 'express';
import { z } from 'zod';
import { setAuthCookie } from '../lib/auth';
import { AuthRequest } from '../middleware/auth.middleware';
import { adminService } from '../services/admin.service';
import { examImportService, normalizeExamToHsk30 } from '../services/exam-import.service';

function parsePositiveInt(raw: string): number | null {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

const vocabSchema = z.object({
  hanzi: z.string().min(1),
  pinyin: z.string().min(1),
  meaning: z.string().min(1),
  pos: z.string().default('Danh từ'),
  hskLevel: z.number().int().min(1).max(6).default(1),
  topic: z.string().default('Chung'),
  exampleHanzi: z.string().default(''),
  examplePinyin: z.string().default(''),
  exampleVi: z.string().default('')
});

export const adminController = {
  async login(req: AuthRequest, res: Response) {
    const schema = z.object({
      email: z.string().trim().min(1, 'Vui lòng nhập tài khoản quản trị.').max(120),
      password: z.string().min(1, 'Vui lòng nhập mật khẩu.').max(72)
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.errors[0]?.message || 'Dữ liệu không hợp lệ.' });
      return;
    }
    const result = await adminService.login(parsed.data.email, parsed.data.password);
    setAuthCookie(res, result.token, 'ADMIN');
    res.json({ user: result.user });
  },

  async getStats(_req: AuthRequest, res: Response) {
    const stats = await adminService.getStats();
    res.json({ stats });
  },

  async getPublicStats(_req: AuthRequest, res: Response) {
    const stats = await adminService.getPublicStats();
    res.json({ stats });
  },

  async syncCache(_req: AuthRequest, res: Response) {
    const result = await adminService.syncAllCaches();
    res.json(result);
  },

  async listVocab(req: AuthRequest, res: Response) {
    const hsk = req.query.hsk ? Number(req.query.hsk) : undefined;
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    const page = req.query.page ? Number(req.query.page) : undefined;
    const limit = req.query.limit ? Number(req.query.limit) : undefined;
    const result = await adminService.listVocab({ hsk, search, page, limit });
    res.json(result);
  },

  async listExams(_req: AuthRequest, res: Response) {
    const exams = await adminService.listExams();
    res.json({ exams });
  },

  async listUsers(_req: AuthRequest, res: Response) {
    const users = await adminService.listUsers();
    res.json({ users });
  },

  async createUser(req: AuthRequest, res: Response) {
    if (req.body && typeof req.body.role !== 'undefined' && req.body.role !== 'LEARNER') {
      res.status(403).json({ error: 'Hệ thống chỉ duy trì duy nhất 1 tài khoản Quản trị và chỉ cho phép thêm tài khoản Học viên.' });
      return;
    }
    const schema = z.object({
      name: z.string().trim().min(2, 'Họ tên tối thiểu 2 ký tự.').max(80, 'Họ tên tối đa 80 ký tự.'),
      email: z.string().trim().email('Email không hợp lệ.').max(120, 'Email tối đa 120 ký tự.'),
      password: z.string().min(6, 'Mật khẩu tối thiểu 6 ký tự.').max(72, 'Mật khẩu tối đa 72 ký tự.'),
      currentLevel: z.string().trim().max(40).optional(),
      targetLevel: z.string().trim().max(40).optional(),
      isActive: z.boolean().optional()
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.errors[0]?.message || 'Dữ liệu học viên không hợp lệ.' });
      return;
    }
    const user = await adminService.createUser(parsed.data);
    res.status(201).json({ user });
  },

  async updateUser(req: AuthRequest, res: Response) {
    if (req.body && typeof req.body.role !== 'undefined') {
      res.status(403).json({ error: 'Hệ thống chỉ duy trì duy nhất 1 tài khoản Quản trị và không cho phép thay đổi quyền.' });
      return;
    }
    const schema = z.object({
      name: z.string().trim().min(2, 'Họ tên tối thiểu 2 ký tự.').max(80, 'Họ tên tối đa 80 ký tự.').optional(),
      email: z.string().trim().email('Email không hợp lệ.').max(120, 'Email tối đa 120 ký tự.').optional(),
      password: z
        .string()
        .max(72, 'Mật khẩu tối đa 72 ký tự.')
        .refine((v) => v === '' || v.length >= 6, 'Mật khẩu mới tối thiểu 6 ký tự.')
        .optional(),
      currentLevel: z.string().trim().max(40).optional(),
      targetLevel: z.string().trim().max(40).optional(),
      isActive: z.boolean().optional()
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.errors[0]?.message || 'Dữ liệu cập nhật người dùng không hợp lệ.' });
      return;
    }
    const { password, ...rest } = parsed.data;
    const payload = {
      ...rest,
      ...(password && password.length >= 6 ? { password } : {})
    };
    if (Object.keys(payload).length === 0) {
      res.status(400).json({ error: 'Không có thông tin nào cần cập nhật.' });
      return;
    }
    const user = await adminService.updateUser(req.params.id, payload);
    res.json({ user });
  },

  async deleteUser(req: AuthRequest, res: Response) {
    await adminService.deleteUser(req.params.id);
    res.json({ ok: true });
  },

  async createVocab(req: AuthRequest, res: Response) {
    const parsed = vocabSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dữ liệu từ vựng không hợp lệ.' });
      return;
    }
    const vocab = await adminService.createVocab(parsed.data);
    res.status(201).json({ vocab });
  },

  async updateVocab(req: AuthRequest, res: Response) {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'ID từ vựng không hợp lệ.' });
      return;
    }
    const parsed = vocabSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dữ liệu cập nhật từ vựng không hợp lệ.' });
      return;
    }
    const vocab = await adminService.updateVocab(id, parsed.data);
    res.json({ vocab });
  },

  async deleteVocab(req: AuthRequest, res: Response) {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'ID từ vựng không hợp lệ.' });
      return;
    }
    await adminService.deleteVocab(id);
    res.json({ ok: true });
  },

  async createExam(req: AuthRequest, res: Response) {
    const schema = z.object({
      level: z.number().int().min(1).max(6),
      title: z.string().min(3),
      durationMin: z.number().int().min(5).max(180).default(30),
      description: z.string().default('Đề thi thử HSK chuẩn.')
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dữ liệu đề thi không hợp lệ.' });
      return;
    }
    const exam = await adminService.createExam(parsed.data);
    res.status(201).json({ exam });
  },

  async parseExamFile(req: AuthRequest, res: Response) {
    const schema = z.object({
      fileName: z.string().trim().min(1, 'Thiếu tên file tải lên.').max(240),
      fileBase64: z.string().min(4, 'Nội dung file không hợp lệ.').max(14_500_000, 'File vượt quá giới hạn 10 MB.'),
      examIndex: z.number().int().min(0).max(200).optional(),
      overrideLevel: z.number().int().min(1).max(6).optional()
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.errors[0]?.message || 'Dữ liệu file tải lên không hợp lệ.' });
      return;
    }
    const preview = await examImportService.parseAndNormalizeFile(parsed.data);
    res.json({ preview });
  },

  async importExam(req: AuthRequest, res: Response) {
    const questionSchema = z.object({
      part: z.string().trim().min(1).max(120).default('Đọc hiểu'),
      questionType: z.enum(['choice', 'writing', 'speaking']).default('choice'),
      prompt: z.string().trim().min(1, 'Mỗi câu hỏi phải có nội dung đề bài.').max(3000),
      audioText: z.string().trim().max(1500).optional().nullable(),
      audioUrl: z.string().trim().max(600).optional().nullable(),
      imageUrl: z.string().trim().max(600).optional().nullable(),
      pinyin: z.string().trim().max(1500).optional().nullable(),
      options: z.array(z.string().trim().min(1).max(500)).max(6).default([]),
      optionImages: z.array(z.string().trim().max(600).nullable()).max(6).optional().nullable(),
      correctIndex: z.number().int().min(0).max(5).default(0),
      answerText: z.string().trim().max(1500).optional().nullable(),
      explain: z.string().trim().max(2000).default('')
    });

    const schema = z.object({
      level: z.number().int().min(1).max(6),
      title: z.string().trim().min(3, 'Tên bộ đề tối thiểu 3 ký tự.').max(160),
      durationMin: z.number().int().min(5).max(180).default(55),
      description: z.string().trim().max(600).default(''),
      questions: z
        .array(questionSchema)
        .min(1, 'File bộ đề cần có ít nhất 1 câu hỏi.')
        .max(200, 'Tối đa 200 câu hỏi cho mỗi bộ đề.')
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.errors[0]?.message || 'Dữ liệu bộ đề không hợp lệ.'
      });
      return;
    }

    // Always pass through canonical HSK 3.0 normalizer before writing to PostgreSQL
    const canonical = normalizeExamToHsk30(
      {
        title: parsed.data.title,
        level: parsed.data.level,
        durationMin: parsed.data.durationMin,
        description: parsed.data.description,
        questions: parsed.data.questions
      },
      {
        fileName: parsed.data.title,
        sourceFormat: 'Chuẩn HSK 3.0',
        parserUsed: 'structured',
        overrideLevel: parsed.data.level
      }
    );

    const result = await adminService.importExamWithQuestions({
      level: canonical.level,
      title: canonical.title,
      durationMin: canonical.durationMin,
      description: canonical.description,
      questions: canonical.questions
    });
    res.status(201).json({ ...result, report: canonical.report });
  },

  async deleteExam(req: AuthRequest, res: Response) {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'ID đề thi không hợp lệ.' });
      return;
    }
    await adminService.deleteExam(id);
    res.json({ ok: true });
  },

  async listGrammar(_req: AuthRequest, res: Response) {
    const items = await adminService.listGrammar();
    res.json({ items });
  },

  async listSkills(_req: AuthRequest, res: Response) {
    const skills = await adminService.listSkillsSummary();
    res.json({ skills });
  },

  async getExamQuestions(req: AuthRequest, res: Response) {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'ID đề thi không hợp lệ.' });
      return;
    }
    const data = await adminService.getExamQuestions(id);
    res.json(data);
  },

  async addExamQuestion(req: AuthRequest, res: Response) {
    const examId = parsePositiveInt(req.params.id);
    if (!examId) {
      res.status(400).json({ error: 'ID đề thi không hợp lệ.' });
      return;
    }
    const schema = z.object({
      part: z.string().min(1).default('Đọc hiểu'),
      questionType: z.enum(['choice', 'writing', 'speaking']).default('choice'),
      prompt: z.string().min(1),
      audioText: z.string().optional(),
      pinyin: z.string().optional(),
      options: z.array(z.string().min(1)).max(6).default([]),
      correctIndex: z.number().int().min(0).max(5).default(0),
      answerText: z.string().optional(),
      explain: z.string().default('Đáp án tham khảo theo cấu trúc đề mô phỏng HSK 3.0.')
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.errors[0]?.message || 'Dữ liệu câu hỏi không hợp lệ.' });
      return;
    }
    if (parsed.data.questionType === 'choice' && parsed.data.options.length < 2) {
      res.status(400).json({ error: 'Câu hỏi trắc nghiệm cần ít nhất 2 phương án trả lời.' });
      return;
    }
    const question = await adminService.addExamQuestion(examId, parsed.data);
    res.status(201).json({ question });
  },

  async deleteExamQuestion(req: AuthRequest, res: Response) {
    const qId = parsePositiveInt(req.params.qId);
    if (!qId) {
      res.status(400).json({ error: 'ID câu hỏi không hợp lệ.' });
      return;
    }
    await adminService.deleteExamQuestion(qId);
    res.json({ ok: true });
  },

  async getUserDetail(req: AuthRequest, res: Response) {
    const detail = await adminService.getUserDetail360(req.params.id);
    res.json(detail);
  },

  async getAiTelemetry(_req: AuthRequest, res: Response) {
    const telemetry = await adminService.getAiTelemetry();
    res.json({ telemetry });
  },

  async testAiPrompt(req: AuthRequest, res: Response) {
    const schema = z.object({
      prompt: z.string().min(1, 'Vui lòng nhập prompt kiểm thử.'),
      level: z.string().optional()
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.errors[0]?.message || 'Prompt không hợp lệ.' });
      return;
    }
    const result = await adminService.testAiPrompt(parsed.data.prompt, parsed.data.level);
    res.json({ result });
  }
};
