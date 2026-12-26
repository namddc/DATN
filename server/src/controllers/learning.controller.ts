import { StageStatus, VocabStatus } from '@prisma/client';
import { Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { generateChineseTtsMp3, TtsVoiceMode } from '../lib/tts-service';
import { AuthRequest } from '../middleware/auth.middleware';
import { dashboardService } from '../services/dashboard.service';
import { examService } from '../services/exam.service';
import { learningService } from '../services/learning.service';
import { roadmapService } from '../services/roadmap.service';
import { streakService } from '../services/streak.service';

const DATA_IMAGE_URI_RE = /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=\s]+$/;

export const learningController = {
  async getDashboard(req: AuthRequest, res: Response) {
    const data = await dashboardService.getSummary(req.user!.userId);
    res.json(data);
  },

  // Study Streak
  async getStreak(req: AuthRequest, res: Response) {
    const summary = await streakService.getStreakSummary(req.user!.userId);
    res.json({ summary });
  },

  async checkinStreak(req: AuthRequest, res: Response) {
    const result = await streakService.dailyCheckin(req.user!.userId);
    res.json(result);
  },

  // Roadmap
  async getRoadmap(req: AuthRequest, res: Response) {
    const data = await roadmapService.getUserRoadmap(req.user!.userId);
    res.json(data);
  },

  getRoadmapPresets(_req: AuthRequest, res: Response) {
    res.json({ presets: roadmapService.getComparisonPresets() });
  },

  getPlacementTest(_req: AuthRequest, res: Response) {
    res.json({ questions: roadmapService.getPlacementTestQuestions() });
  },

  evaluatePlacementTest(req: AuthRequest, res: Response) {
    const schema = z.object({
      answers: z.array(z.number().int()).min(1, 'Vui lòng chọn đáp án trước khi nộp bài.')
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.errors[0]?.message || 'Dữ liệu đáp án không hợp lệ.' });
      return;
    }
    const result = roadmapService.evaluatePlacementTest(parsed.data.answers);
    res.json({ result });
  },

  async submitPlacementTest(req: AuthRequest, res: Response) {
    const schema = z.object({
      answers: z.array(z.number().int()).min(1, 'Vui lòng chọn đáp án trước khi nộp bài.')
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.errors[0]?.message || 'Dữ liệu đáp án không hợp lệ.' });
      return;
    }
    const data = await roadmapService.submitPlacementTest(req.user!.userId, parsed.data.answers);
    res.json(data);
  },

  async submitDailyCheckin(req: AuthRequest, res: Response) {
    const schema = z.object({
      userResponse: z.string().trim().min(1, 'Vui lòng nhập câu trả lời tiếng Trung.').max(1000, 'Câu trả lời tối đa 1.000 ký tự.')
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.errors[0]?.message });
      return;
    }
    const result = await roadmapService.submitDailyCheckin(req.user!.userId, parsed.data.userResponse);
    res.json(result);
  },

  async updateStageStatus(req: AuthRequest, res: Response) {
    const schema = z.object({ status: z.nativeEnum(StageStatus) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Trạng thái không hợp lệ.' });
      return;
    }
    const result = await roadmapService.updateStageStatus(req.user!.userId, Number(req.params.id), parsed.data.status);
    res.json(result);
  },

  // Vocabulary
  async getVocab(req: AuthRequest, res: Response) {
    const hsk = req.query.hsk ? Number(req.query.hsk) : undefined;
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    const rawStatus = typeof req.query.status === 'string' ? req.query.status : undefined;
    const status: VocabStatus | undefined =
      rawStatus === 'new' || rawStatus === 'learning' || rawStatus === 'mastered' ? rawStatus : undefined;
    const page = req.query.page ? Number(req.query.page) : undefined;
    const limit = req.query.limit ? Number(req.query.limit) : undefined;
    const result = await learningService.getVocab(req.user!.userId, { hsk, search, status, page, limit });
    res.json(result);
  },

  async lookupVocab(req: AuthRequest, res: Response) {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (!q) {
      res.json({ word: null });
      return;
    }
    const clean = q.replace(/[，。？！、；：“”‘’（）().,?!\s]/g, '');
    if (!clean) {
      res.json({ word: null });
      return;
    }
    let word = await prisma.vocabulary.findFirst({
      where: { hanzi: clean },
      select: { id: true, hanzi: true, pinyin: true, meaning: true, pos: true, hskLevel: true, exampleHanzi: true, examplePinyin: true, exampleVi: true }
    });
    if (!word && clean.length > 1) {
      word = await prisma.vocabulary.findFirst({
        where: { hanzi: { contains: clean } },
        orderBy: { hskLevel: 'asc' },
        select: { id: true, hanzi: true, pinyin: true, meaning: true, pos: true, hskLevel: true, exampleHanzi: true, examplePinyin: true, exampleVi: true }
      });
    }
    res.json({ word: word || null });
  },

  async speakTts(req: AuthRequest, res: Response) {
    const text = typeof req.query.text === 'string' ? req.query.text.trim() : '';
    if (!text) {
      res.status(400).json({ error: 'Thiếu nội dung cần đọc.' });
      return;
    }
    const rawVoice = typeof req.query.voice === 'string' ? req.query.voice : 'female';
    const allowedVoices: TtsVoiceMode[] = [
      'female',
      'male',
      'dialogue',
      'vi',
      'vi_male',
      'bilingual',
      'bilingual_male'
    ];
    const voice: TtsVoiceMode = allowedVoices.includes(rawVoice as TtsVoiceMode)
      ? (rawVoice as TtsVoiceMode)
      : 'female';
    const rate = req.query.rate ? Number(req.query.rate) : 1;

    try {
      const mp3 = await generateChineseTtsMp3(text, voice, rate);
      const total = mp3.length;
      const range = req.headers.range;
      res.setHeader('Content-Type', 'audio/mpeg');
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Cache-Control', 'public, max-age=2592000');

      if (range && /^bytes=\d*-\d*$/.test(range)) {
        const [rawStart, rawEnd] = range.replace('bytes=', '').split('-');
        const start = rawStart ? parseInt(rawStart, 10) : 0;
        const end = rawEnd ? Math.min(parseInt(rawEnd, 10), total - 1) : total - 1;
        if (start >= total || start > end) {
          res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
          return;
        }
        const slice = mp3.subarray(start, end + 1);
        res.status(206);
        res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
        res.setHeader('Content-Length', String(slice.length));
        res.end(slice);
        return;
      }

      res.setHeader('Content-Length', String(total));
      res.end(mp3);
    } catch (err) {
      console.error('[TTS Route Error]', err);
      res.status(503).json({ error: 'Tạm thời không tạo được âm thanh.' });
    }
  },

  async updateVocabProgress(req: AuthRequest, res: Response) {
    const schema = z.object({ status: z.nativeEnum(VocabStatus) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Trạng thái từ vựng không hợp lệ.' });
      return;
    }
    const progress = await learningService.updateVocabProgress(req.user!.userId, Number(req.params.id), parsed.data.status);
    res.json({ progress });
  },

  // Grammar
  async getGrammar(req: AuthRequest, res: Response) {
    const lessons = await learningService.getGrammar(req.user!.userId);
    res.json({ lessons });
  },

  async submitGrammarQuiz(req: AuthRequest, res: Response) {
    const schema = z.object({ answers: z.array(z.number().int()) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Danh sách đáp án không hợp lệ.' });
      return;
    }
    const result = await learningService.submitGrammarQuiz(req.user!.userId, Number(req.params.id), parsed.data.answers);
    res.json(result);
  },

  // Skills
  async getSkillSummary(_req: AuthRequest, res: Response) {
    const data = await learningService.getSkillSummary();
    res.json(data);
  },

  async getListening(req: AuthRequest, res: Response) {
    const hsk = req.query.hsk ? Number(req.query.hsk) : undefined;
    const exercises = await learningService.getListening(hsk);
    res.json({ exercises });
  },

  async getReading(req: AuthRequest, res: Response) {
    const hsk = req.query.hsk ? Number(req.query.hsk) : undefined;
    const exercises = await learningService.getReading(hsk);
    res.json({ exercises });
  },

  async completeSkillPractice(req: AuthRequest, res: Response) {
    const schema = z.object({
      kind: z.enum(['listening', 'reading']),
      title: z.string().min(1),
      hskLevel: z.number().int().min(1).max(6).default(1),
      score: z.number().int().min(0),
      total: z.number().int().min(1)
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dữ liệu kết quả luyện tập không hợp lệ.' });
      return;
    }
    const result = await learningService.recordSkillPractice(req.user!.userId, parsed.data);
    res.json(result);
  },

  async getWritingWorkspace(req: AuthRequest, res: Response) {
    const hsk = req.query.hsk ? Number(req.query.hsk) : undefined;
    const data = await learningService.getWritingWorkspace(req.user!.userId, hsk);
    res.json(data);
  },

  getSpeaking(req: AuthRequest, res: Response) {
    const hsk = req.query.hsk ? Number(req.query.hsk) : undefined;
    const exercises = learningService.getSpeaking(hsk);
    res.json({ exercises });
  },

  async gradeSpeaking(req: AuthRequest, res: Response) {
    const schema = z.object({
      exerciseId: z.number().int().optional(),
      hskLevel: z.number().int().min(1).max(6).optional(),
      transcript: z.string().trim().min(1, 'Vui lòng thu âm hoặc nhập câu nói tiếng Trung.').max(1200, 'Nội dung nói tối đa 1.200 ký tự.')
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.errors[0]?.message || 'Dữ liệu luyện nói không hợp lệ.' });
      return;
    }
    const result = await learningService.gradeSpeakingSubmission(req.user!.userId, parsed.data);
    res.json(result);
  },

  async gradeWriting(req: AuthRequest, res: Response) {
    const schema = z.object({
      promptId: z.number().int().optional(),
      inputMode: z.enum(['keyboard', 'handwrite']).default('keyboard'),
      content: z.string().max(4000, 'Bài viết tối đa 4.000 ký tự.').default(''),
      imageBase64: z
        .string()
        .max(2_500_000, 'Ảnh bài viết vượt quá giới hạn dung lượng cho phép.')
        .regex(DATA_IMAGE_URI_RE, 'Ảnh đính kèm phải đúng định dạng base64 (PNG/JPEG/WebP).')
        .optional()
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dữ liệu bài viết không hợp lệ.' });
      return;
    }
    if (!parsed.data.content.trim() && !parsed.data.imageBase64) {
      res.status(400).json({ error: 'Vui lòng nhập hoặc vẽ nội dung trước khi nộp bài.' });
      return;
    }
    const result = await learningService.gradeWritingSubmission(req.user!.userId, parsed.data);
    res.json(result);
  },

  // HSK Exams
  async listExams(req: AuthRequest, res: Response) {
    const exams = await examService.listExams(req.user!.userId);
    const attempts = await examService.getAttempts(req.user!.userId);
    res.json({ exams, attempts });
  },

  async getExamDetail(req: AuthRequest, res: Response) {
    const exam = await examService.getExamForTaking(Number(req.params.id));
    res.json({ exam });
  },

  async submitExam(req: AuthRequest, res: Response) {
    const schema = z.object({
      answers: z.record(z.string(), z.union([z.number().int(), z.string()])),
      durationSec: z.number().int().nonnegative().default(0)
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dữ liệu nộp bài không hợp lệ.' });
      return;
    }
    const result = await examService.submitExam(req.user!.userId, Number(req.params.id), parsed.data.answers, parsed.data.durationSec);
    res.json(result);
  }
};
