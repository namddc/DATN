import { prisma } from '../lib/prisma';

export const aiRepository = {
  async listSessions(userId: string) {
    const rows = await prisma.chatSession.findMany({
      where: { userId },
      orderBy: { updatedAt: 'desc' },
      include: {
        _count: { select: { messages: true } },
        messages: {
          where: { role: 'user' },
          select: { id: true },
          take: 1
        }
      }
    });
    return rows.map(({ messages, ...rest }) => ({
      ...rest,
      hasUserMessages: messages.length > 0
    }));
  },

  findEmptySessions(userId: string) {
    return prisma.chatSession.findMany({
      where: {
        userId,
        messages: { none: { role: 'user' } }
      },
      orderBy: { updatedAt: 'desc' },
      include: {
        messages: { orderBy: { createdAt: 'asc' } },
        _count: { select: { messages: true } }
      }
    });
  },

  deleteSessionsByIds(ids: string[], userId: string) {
    if (ids.length === 0) return Promise.resolve({ count: 0 });
    return prisma.chatSession.deleteMany({
      where: { id: { in: ids }, userId }
    });
  },

  async findSession(sessionId: string, userId: string) {
    const session = await prisma.chatSession.findFirst({
      where: { id: sessionId, userId },
      include: {
        messages: {
          orderBy: { createdAt: 'desc' },
          take: 120
        }
      }
    });
    if (!session) return null;
    return { ...session, messages: session.messages.reverse() };
  },

  createSession(userId: string, title: string, mode = 'qa') {
    return prisma.chatSession.create({
      data: {
        userId,
        title,
        mode,
        messages: {
          create: {
            role: 'assistant',
            hanzi: '你好！有什么我可以帮你的吗？',
            pinyin: 'Nǐ hǎo! Yǒu shénme wǒ kěyǐ bāng nǐ de ma?',
            content: 'Chào bạn! Bạn muốn hỏi ngữ pháp, dịch câu hay luyện hội thoại tiếng Trung chủ đề nào?'
          }
        }
      },
      include: { messages: { orderBy: { createdAt: 'asc' } } }
    });
  },

  deleteSession(sessionId: string, userId: string) {
    return prisma.chatSession.deleteMany({ where: { id: sessionId, userId } });
  },

  updateSessionTitle(sessionId: string, title: string) {
    return prisma.chatSession.update({
      where: { id: sessionId },
      data: { title }
    });
  },

  addMessage(
    sessionId: string,
    role: string,
    content: string,
    hanzi?: string | null,
    pinyin?: string | null,
    imageUrl?: string | null
  ) {
    return prisma.$transaction([
      prisma.chatMessage.create({
        data: {
          sessionId,
          role,
          content,
          hanzi: hanzi ?? null,
          pinyin: pinyin ?? null,
          imageUrl: imageUrl ?? null
        }
      }),
      prisma.chatSession.update({
        where: { id: sessionId },
        data: { updatedAt: new Date() }
      })
    ]);
  },

  async rateMessage(messageId: number, userId: string, rating: number, feedbackNote?: string | null) {
    const existing = await prisma.chatMessage.findFirst({
      where: {
        id: messageId,
        role: 'assistant',
        session: { userId }
      },
      select: { id: true }
    });
    if (!existing) return null;

    return prisma.chatMessage.update({
      where: { id: messageId },
      data: {
        rating,
        feedbackNote: feedbackNote !== undefined ? feedbackNote : undefined
      }
    });
  },

  async getRecentFeedback(userId: string, limit = 4) {
    return prisma.chatMessage.findMany({
      where: {
        role: 'assistant',
        rating: { not: null },
        session: { userId }
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
      select: {
        rating: true,
        feedbackNote: true
      }
    });
  }
};
