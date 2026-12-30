import { Response } from 'express';
import { z } from 'zod';
import { AI_LIMITS } from '../config/ai-prompts';
import { generateVoiceTutorTurn, quickCopilotReply, streamTutorReply } from '../lib/ai-client';
import { generateGuidedTutorClip } from '../lib/tts-service';
import { AuthRequest } from '../middleware/auth.middleware';
import { aiRepository } from '../repositories/ai.repository';
import { userRepository } from '../repositories/user.repository';
import { learnerProfileService } from '../services/learner-profile.service';
import { RoadmapAdjustmentInfo, roadmapService } from '../services/roadmap.service';
import { streakService } from '../services/streak.service';

const DATA_IMAGE_URI_RE = /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=\s]+$/;

export const aiController = {
  async listSessions(req: AuthRequest, res: Response) {
    const userId = req.user!.userId;
    const includeLatest = req.query.includeLatest === '1' || req.query.includeLatest === 'true';
    let sessions = await aiRepository.listSessions(userId);

    if (!includeLatest) {
      res.json({ sessions });
      return;
    }

    // Single round-trip bootstrap for AiTutorPage: ensure at least 1 session exists and return its messages
    if (sessions.length === 0) {
      const created = await aiRepository.createSession(userId, 'Hội thoại cùng Gia sư AI', 'qa');
      const summary = {
        id: created.id,
        userId: created.userId,
        title: created.title,
        mode: created.mode,
        createdAt: created.createdAt,
        updatedAt: created.updatedAt,
        _count: { messages: created.messages.length },
        hasUserMessages: false
      };
      res.json({ sessions: [summary], activeSession: created });
      return;
    }

    const requestedId = typeof req.query.activeId === 'string' ? req.query.activeId : undefined;
    const targetId =
      (requestedId && sessions.some((s) => s.id === requestedId) ? requestedId : sessions[0]?.id) || null;
    const activeSession = targetId ? await aiRepository.findSession(targetId, userId) : null;
    res.json({ sessions, activeSession });
  },

  async createSession(req: AuthRequest, res: Response) {
    const schema = z.object({
      title: z.string().min(1).max(80).default('Hội thoại mới với AI Gia sư'),
      mode: z.string().max(32).default('qa')
    });
    const parsed = schema.safeParse(req.body || {});
    const title = parsed.success ? parsed.data.title : 'Hội thoại mới với AI Gia sư';
    const mode = parsed.success ? parsed.data.mode : 'qa';
    const userId = req.user!.userId;

    // Enforce at most 1 empty (unasked) conversation per learner at any time
    const empties = await aiRepository.findEmptySessions(userId);
    if (empties.length > 0) {
      const [latestEmpty, ...duplicates] = empties;
      if (duplicates.length > 0) {
        await aiRepository.deleteSessionsByIds(
          duplicates.map((d) => d.id),
          userId
        );
      }
      res.status(200).json({
        session: { ...latestEmpty, hasUserMessages: false },
        reused: true
      });
      return;
    }

    const session = await aiRepository.createSession(userId, title, mode);
    res.status(201).json({
      session: { ...session, hasUserMessages: false },
      reused: false
    });
  },

  async getSessionMessages(req: AuthRequest, res: Response) {
    const session = await aiRepository.findSession(req.params.id, req.user!.userId);
    if (!session) {
      res.status(404).json({ error: 'Không tìm thấy phiên trò chuyện.' });
      return;
    }
    res.json({ session });
  },

  async deleteSession(req: AuthRequest, res: Response) {
    await aiRepository.deleteSession(req.params.id, req.user!.userId);
    res.json({ ok: true });
  },

  async rateMessage(req: AuthRequest, res: Response) {
    const messageId = Number(req.params.id);
    if (!Number.isInteger(messageId) || messageId <= 0) {
      res.status(400).json({ error: 'ID tin nhắn không hợp lệ.' });
      return;
    }
    const schema = z.object({
      rating: z.number().int().min(1).max(5),
      feedbackNote: z.string().trim().max(160).optional().nullable()
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Đánh giá phải từ 1 đến 5 sao.' });
      return;
    }
    const updated = await aiRepository.rateMessage(
      messageId,
      req.user!.userId,
      parsed.data.rating,
      parsed.data.feedbackNote ?? null
    );
    if (!updated) {
      res.status(404).json({ error: 'Không tìm thấy câu trả lời để đánh giá.' });
      return;
    }
    res.json({ message: updated });
  },

  async sendMessageStream(req: AuthRequest, res: Response) {
    const schema = z.object({
      content: z.string().trim().max(2000, 'Tin nhắn tối đa 2.000 ký tự.').default(''),
      mode: z.string().max(32).default('qa'),
      imageBase64: z
        .string()
        .max(2_500_000, 'Ảnh đính kèm vượt quá dung lượng cho phép.')
        .regex(DATA_IMAGE_URI_RE, 'Ảnh đính kèm phải đúng định dạng base64 (PNG/JPEG/WebP).')
        .optional()
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.errors[0]?.message || 'Dữ liệu tin nhắn không hợp lệ.' });
      return;
    }

    const hasImage = Boolean(parsed.data.imageBase64);
    const userText = parsed.data.content.trim();
    if (!userText && !hasImage) {
      res.status(400).json({ error: 'Vui lòng nhập câu hỏi, nói hoặc gửi ảnh.' });
      return;
    }

    const session = await aiRepository.findSession(req.params.id, req.user!.userId);
    if (!session) {
      res.status(404).json({ error: 'Không tìm thấy phiên trò chuyện.' });
      return;
    }

    const [user, memoryContext] = await Promise.all([
      userRepository.findSafeById(req.user!.userId),
      learnerProfileService.getPromptMemoryContext(req.user!.userId)
    ]);

    const storedUserContent = hasImage
      ? userText
        ? `[Ảnh đính kèm] ${userText}`
        : '[Ảnh đính kèm] Hãy đọc và giải thích nội dung tiếng Trung trong ảnh này.'
      : userText;

    await aiRepository.addMessage(
      session.id,
      'user',
      storedUserContent,
      null,
      null,
      hasImage ? parsed.data.imageBase64 ?? null : null
    );

    let updatedTitle: string | undefined;
    const isGenericTitle =
      !session.title ||
      session.title === 'Hội thoại cùng Gia sư AI' ||
      session.title === 'Hội thoại mới với AI Gia sư';
    if (isGenericTitle) {
      const baseTitle = userText
        ? userText.replace(/\s+/g, ' ').slice(0, 46)
        : 'Phân tích ảnh tiếng Trung';
      if (baseTitle) {
        updatedTitle = baseTitle.length >= 46 ? `${baseTitle.slice(0, 43)}...` : baseTitle;
        await aiRepository.updateSessionTitle(session.id, updatedTitle).catch(() => undefined);
      }
    }

    const recentSaved = session.messages.slice(-(AI_LIMITS.maxHistoryMessages - 1));
    const history = [
      ...recentSaved.map((m) => ({
        role: (m.role === 'user' ? 'user' : 'assistant') as 'user' | 'assistant',
        content: m.content
      })),
      {
        role: 'user' as const,
        content:
          userText ||
          'Hãy đọc chính xác chữ Hán trong ảnh, cung cấp Pinyin, dịch nghĩa tiếng Việt và giải thích chi tiết (nếu là câu hỏi/bài tập hoặc chữ viết tay thì hướng dẫn cách giải hoặc chỉ ra lỗi sai).'
      }
    ];

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    try {
      const result = await streamTutorReply(
        history,
        parsed.data.mode,
        user?.currentLevel || 'HSK 2',
        (delta) => {
          res.write(`data: ${JSON.stringify({ type: 'delta', delta })}\n\n`);
        },
        memoryContext,
        parsed.data.imageBase64
      );

      if (result.isFallback) {
        res.write(
          `data: ${JSON.stringify({
            type: 'done',
            message: { id: `tmp-${Date.now()}`, role: 'assistant', content: result.fullText, hanzi: null, pinyin: null },
            isFallback: true
          })}\n\n`
        );
        res.end();
        return;
      }

      const [savedMsg] = await aiRepository.addMessage(session.id, 'assistant', result.fullText, result.hanzi, result.pinyin);
      await userRepository.logActivity(
        req.user!.userId,
        hasImage ? 'Hỏi đáp AI (Phân tích ảnh)' : 'Hỏi đáp AI Gia sư',
        'AI Gia sư',
        'Hoàn thành',
        5
      );

      // Silent automatic background AI Learner Profiling when learner writes >= 4 Chinese chars
      const hasChineseToProfile = (userText.match(/[\u4e00-\u9fff]/g) || []).length >= 4;
      if (hasChineseToProfile) {
        learnerProfileService.analyzeChatMessageInBackground(req.user!.userId, userText, parsed.data.mode);
      }

      res.write(
        `data: ${JSON.stringify({
          type: 'done',
          message: savedMsg,
          sessionTitle: updatedTitle,
          isFallback: false
        })}\n\n`
      );
      res.end();
    } catch (err) {
      console.error('[AI Stream Error]', err);
      res.write(`data: ${JSON.stringify({ type: 'error', error: 'Lỗi khi xử lý phản hồi AI.' })}\n\n`);
      res.end();
    }
  },

  async voiceTurn(req: AuthRequest, res: Response) {
    const schema = z.object({
      sessionId: z.string().min(1).max(64).optional(),
      transcript: z.string().trim().min(1, 'Chưa nhận được nội dung bạn nói.').max(1000, 'Nội dung nói quá dài.'),
      speechLang: z.enum(['vi-VN', 'zh-CN']).optional(),
      speechRate: z.number().min(0.6).max(1.3).optional(),
      voiceGender: z.enum(['female', 'male']).optional()
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.errors[0]?.message || 'Dữ liệu thoại không hợp lệ.' });
      return;
    }

    const userId = req.user!.userId;
    const { transcript, sessionId, speechLang, speechRate, voiceGender } = parsed.data;

    let session = sessionId ? await aiRepository.findSession(sessionId, userId) : null;
    if (!session) {
      const existing = await aiRepository.listSessions(userId);
      if (existing.length > 0) {
        session = await aiRepository.findSession(existing[0].id, userId);
      } else {
        session = await aiRepository.createSession(userId, 'Giao tiếp thoại với Gia sư AI', 'qa');
      }
    }

    const [user, memoryContext] = await Promise.all([
      userRepository.findSafeById(userId),
      learnerProfileService.getPromptMemoryContext(userId)
    ]);

    const recentHistory = (session?.messages || [])
      .slice(-6)
      .map((m) => {
        // Never feed accidentally corrupted JSON strings from past turns back into LLM context
        const cleanContent = /^\s*[\[{].*[\]}]\s*$/.test((m.content || '').trim()) ? '' : m.content;
        return {
          role: (m.role === 'user' ? 'user' : 'assistant') as 'user' | 'assistant',
          content: m.hanzi ? `${m.hanzi}${cleanContent ? ` (${cleanContent})` : ''}` : cleanContent || '...'
        };
      });

    const turn = await generateVoiceTutorTurn({
      history: recentHistory,
      transcript,
      userLevel: user?.currentLevel || 'HSK 2',
      memoryContext,
      speechLang
    });

    // Generate ONE seamless single-voice Studio Neural clip speaking the ENTIRE guided reply (Vietnamese + Chinese)
    const spokenDialogue = (turn.speakText || [turn.replyVi, turn.followUpVi].filter(Boolean).join(' ') || turn.replyHanzi).trim();
    const audioClipsPromise = spokenDialogue
      ? generateGuidedTutorClip(spokenDialogue, speechRate || 1, voiceGender || 'female').catch((err) => {
          console.warn('[Voice Tutor] Pre-synth guided clip failed, client will fallback to /api/tts:', err);
          return [] as string[];
        })
      : Promise.resolve([] as string[]);

    let savedUserMessage: any = null;
    let savedAssistantMessage: any = null;
    let updatedTitle: string | undefined;

    if (session) {
      const [uMsg] = await aiRepository.addMessage(session.id, 'user', transcript);
      savedUserMessage = uMsg;

      const isGenericTitle =
        !session.title ||
        session.title === 'Hội thoại cùng Gia sư AI' ||
        session.title === 'Hội thoại mới với AI Gia sư';
      if (isGenericTitle) {
        const cleanTitle = `Thoại: ${transcript.replace(/\s+/g, ' ').slice(0, 38)}`;
        updatedTitle = cleanTitle;
        await aiRepository.updateSessionTitle(session.id, cleanTitle).catch(() => undefined);
      }

      const assistantBody = [
        turn.replyVi,
        turn.followUpVi,
        ...turn.errors.map(
          (e) => `💡 Sửa nhẹ (${e.topic}): ${e.spoken} → ${e.correction}${e.explainVi ? ` — ${e.explainVi}` : ''}`
        )
      ]
        .filter(Boolean)
        .join('\n');

      const [aMsg] = await aiRepository.addMessage(
        session.id,
        'assistant',
        assistantBody || turn.replyHanzi || 'Bạn muốn hỏi tiếp từ nào?',
        turn.replyHanzi || undefined,
        turn.replyPinyin || undefined
      );
      savedAssistantMessage = aMsg;
    }

    // Real-time Learner Profile + Adaptive Roadmap update when practicing Chinese or errors occur
    let roadmapAdjusted: RoadmapAdjustmentInfo | null = null;
    try {
      if (turn.isChinesePractice || turn.errors.length > 0) {
        await learnerProfileService.ingestVoiceTurn(userId, {
          transcript,
          turnScore: turn.turnScore,
          errors: turn.errors,
          strengthNote: turn.strengthNote
        });
      }

      if (turn.errors.length > 0) {
        const primary = turn.errors[0];
        const targetScreen = primary.grammarKeyword
          ? `/grammar?q=${encodeURIComponent(primary.grammarKeyword)}`
          : primary.category === 'vocab'
          ? '/vocab'
          : '/grammar';
        roadmapAdjusted = await roadmapService.upsertAdaptiveStage(userId, {
          weekLabel: 'AI điều chỉnh · Giao tiếp thoại',
          title: `Khắc phục lỗi nói: ${primary.topic}`,
          aiReason: `Khi giao tiếp thoại với Gia sư AI, bạn nói "${primary.spoken}" → chuẩn là "${primary.correction}". ${primary.explainVi}`,
          lessons: [
            `Ôn trọng tâm: ${primary.topic}`,
            `Luyện nói lại câu chuẩn: ${primary.correction}`,
            'Thực hành đặt thêm 2 câu tương tự với Gia sư AI'
          ],
          targetScreen,
          ctaLabel: primary.grammarKeyword ? `Ôn ngữ pháp "${primary.grammarKeyword}"` : 'Ôn lại ngay',
          matchKey: primary.grammarKeyword || primary.code
        });
      }
    } catch (err) {
      console.warn('[Voice Tutor] Profile/Roadmap adaptive update error:', err);
    }

    await streakService
      .recordActivity(
        userId,
        turn.errors.length > 0 ? `Thoại AI · Sửa: ${turn.errors[0].topic}` : 'Giao tiếp thoại với Gia sư AI',
        'AI Gia sư',
        turn.isChinesePractice ? `${turn.turnScore.toFixed(1)}/10` : 'Song ngữ',
        3
      )
      .catch(() => undefined);

    const audioClips = await audioClipsPromise;

    res.json({
      ...turn,
      audioClips,
      roadmapAdjusted,
      sessionId: session?.id,
      sessionTitle: updatedTitle,
      savedUserMessage,
      savedAssistantMessage
    });
  },

  async copilot(req: AuthRequest, res: Response) {
    const schema = z.object({ prompt: z.string().trim().min(1).max(1200, 'Câu hỏi tối đa 1.200 ký tự.') });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Vui lòng nhập câu hỏi cho AI Copilot.' });
      return;
    }
    const [user, memoryContext] = await Promise.all([
      userRepository.findSafeById(req.user!.userId),
      learnerProfileService.getPromptMemoryContext(req.user!.userId)
    ]);
    const reply = await quickCopilotReply(parsed.data.prompt, user?.currentLevel || 'HSK 2', memoryContext);
    res.json(reply);
  },

  async getProfile(req: AuthRequest, res: Response) {
    const profile = await learnerProfileService.getOrCreateProfile(req.user!.userId);
    res.json({ profile });
  },

  async analyzeProfile(req: AuthRequest, res: Response) {
    const sessionId = typeof req.body?.sessionId === 'string' ? req.body.sessionId : undefined;
    const result = await learnerProfileService.analyzeChatSessionNow(req.user!.userId, sessionId);
    res.json(result);
  },

  async refreshPrompt(req: AuthRequest, res: Response) {
    const result = await learnerProfileService.refreshPersonalizedPrompt(req.user!.userId);
    res.json(result);
  },

  async dismissError(req: AuthRequest, res: Response) {
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
    if (!code) {
      res.status(400).json({ error: 'Thiếu mã lỗi cần đánh dấu đã khắc phục.' });
      return;
    }
    const profile = await learnerProfileService.dismissRecurringError(req.user!.userId, code);
    res.json({ profile });
  }
};
