import { NextFunction, Request, Response, Router } from 'express';
import rateLimit from 'express-rate-limit';
import { adminController } from '../controllers/admin.controller';
import { aiController } from '../controllers/ai.controller';
import { authController } from '../controllers/auth.controller';
import { dictionaryController } from '../controllers/dictionary.controller';
import { learningController } from '../controllers/learning.controller';
import { requireAdmin, requireAuth } from '../middleware/auth.middleware';

const asyncWrap = (fn: (req: any, res: Response, next: NextFunction) => Promise<any>) => (req: Request, res: Response, next: NextFunction) => {
  Promise.resolve(fn(req, res, next)).catch(next);
};

const aiRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  keyGenerator: (req: any) => req.user?.userId || req.ip || 'unknown',
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Bạn thao tác AI quá nhanh, vui lòng thử lại sau ít giây.' }
});

const authLoginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Bạn đăng nhập sai quá nhiều lần. Vui lòng thử lại sau 15 phút.' }
});

const authRegisterLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Bạn thao tác đăng ký quá nhiều lần. Vui lòng thử lại sau.' }
});

const adminLoginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Đăng nhập quản trị sai quá nhiều lần. Vui lòng thử lại sau 15 phút.' }
});

export const router = Router();

router.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'hanyuai-server', timestamp: new Date().toISOString() });
});

router.get('/stats/public', asyncWrap(adminController.getPublicStats));

const ttsRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 90,
  message: { error: 'Bạn phát âm quá nhanh, vui lòng thử lại sau ít giây.' }
});
router.get('/tts', ttsRateLimiter, asyncWrap(learningController.speakTts));

// Auth
router.post('/auth/register', authRegisterLimiter, asyncWrap(authController.register));
router.post('/auth/login', authLoginLimiter, asyncWrap(authController.login));
router.post('/auth/logout', authController.logout);
router.get('/auth/me', requireAuth, asyncWrap(authController.me));
router.patch('/auth/profile', requireAuth, asyncWrap(authController.updateProfile));

// Dashboard & Streak
router.get('/dashboard', requireAuth, asyncWrap(learningController.getDashboard));
router.get('/streak', requireAuth, asyncWrap(learningController.getStreak));
router.post('/streak/checkin', requireAuth, asyncWrap(learningController.checkinStreak));

// Adaptive AI Roadmap & Initial Placement Test
router.get('/roadmap/placement-test', learningController.getPlacementTest);
router.post('/roadmap/placement-test/evaluate', learningController.evaluatePlacementTest);
router.post('/roadmap/placement-test/submit', requireAuth, asyncWrap(learningController.submitPlacementTest));
router.get('/roadmap', requireAuth, asyncWrap(learningController.getRoadmap));
router.get('/roadmap/presets', requireAuth, learningController.getRoadmapPresets);
router.post('/roadmap/checkin', requireAuth, aiRateLimiter, asyncWrap(learningController.submitDailyCheckin));
router.patch('/roadmap/stages/:id', requireAuth, asyncWrap(learningController.updateStageStatus));

// Vocabulary & Grammar
router.get('/vocab', requireAuth, asyncWrap(learningController.getVocab));
router.get('/vocab/lookup', requireAuth, asyncWrap(learningController.lookupVocab));
router.post('/vocab/:id/progress', requireAuth, asyncWrap(learningController.updateVocabProgress));
router.get('/grammar', requireAuth, asyncWrap(learningController.getGrammar));
router.post('/grammar/:id/quiz', requireAuth, asyncWrap(learningController.submitGrammarQuiz));

// Hanzii-style Dictionary (Lookup, Autocomplete, Real Handwriting Recognition)
router.get('/dictionary/suggest', requireAuth, asyncWrap(dictionaryController.suggest));
router.get('/dictionary/lookup', requireAuth, asyncWrap(dictionaryController.lookup));
router.post('/dictionary/handwrite', requireAuth, aiRateLimiter, asyncWrap(dictionaryController.handwrite));

// Skills (Listening, Reading, Speaking, Writing + AI Grading)
router.get('/skills/summary', requireAuth, asyncWrap(learningController.getSkillSummary));
router.get('/skills/listening', requireAuth, asyncWrap(learningController.getListening));
router.get('/skills/reading', requireAuth, asyncWrap(learningController.getReading));
router.post('/skills/practice/complete', requireAuth, asyncWrap(learningController.completeSkillPractice));
router.get('/skills/speaking', requireAuth, learningController.getSpeaking);
router.post('/skills/speaking/grade', requireAuth, aiRateLimiter, asyncWrap(learningController.gradeSpeaking));
router.get('/skills/writing', requireAuth, asyncWrap(learningController.getWritingWorkspace));
router.post('/skills/writing/grade', requireAuth, aiRateLimiter, asyncWrap(learningController.gradeWriting));

// HSK Exams
router.get('/exams', requireAuth, asyncWrap(learningController.listExams));
router.get('/exams/:id', requireAuth, asyncWrap(learningController.getExamDetail));
router.post('/exams/:id/submit', requireAuth, asyncWrap(learningController.submitExam));

// AI Tutor, Copilot & Adaptive Learner Profile (Long-term AI Memory)
router.get('/ai/sessions', requireAuth, asyncWrap(aiController.listSessions));
router.post('/ai/sessions', requireAuth, asyncWrap(aiController.createSession));
router.get('/ai/sessions/:id/messages', requireAuth, asyncWrap(aiController.getSessionMessages));
router.delete('/ai/sessions/:id', requireAuth, asyncWrap(aiController.deleteSession));
router.post('/ai/sessions/:id/messages', requireAuth, aiRateLimiter, asyncWrap(aiController.sendMessageStream));
router.post('/ai/messages/:id/rate', requireAuth, asyncWrap(aiController.rateMessage));
router.post('/ai/voice-turn', requireAuth, aiRateLimiter, asyncWrap(aiController.voiceTurn));
router.post('/ai/copilot', requireAuth, aiRateLimiter, asyncWrap(aiController.copilot));
router.get('/ai/profile', requireAuth, asyncWrap(aiController.getProfile));
router.post('/ai/profile/analyze', requireAuth, aiRateLimiter, asyncWrap(aiController.analyzeProfile));
router.post('/ai/profile/refresh-prompt', requireAuth, aiRateLimiter, asyncWrap(aiController.refreshPrompt));
router.post('/ai/profile/dismiss-error', requireAuth, asyncWrap(aiController.dismissError));

// Admin CMS (Separate Admin Portal Auth + Endpoints)
router.post('/admin/auth/login', adminLoginLimiter, asyncWrap(adminController.login));
router.get('/admin/stats', requireAuth, requireAdmin, asyncWrap(adminController.getStats));
router.get('/admin/users', requireAuth, requireAdmin, asyncWrap(adminController.listUsers));
router.post('/admin/users', requireAuth, requireAdmin, asyncWrap(adminController.createUser));
router.get('/admin/users/:id/detail', requireAuth, requireAdmin, asyncWrap(adminController.getUserDetail));
router.patch('/admin/users/:id', requireAuth, requireAdmin, asyncWrap(adminController.updateUser));
router.delete('/admin/users/:id', requireAuth, requireAdmin, asyncWrap(adminController.deleteUser));
router.get('/admin/vocab', requireAuth, requireAdmin, asyncWrap(adminController.listVocab));
router.post('/admin/vocab', requireAuth, requireAdmin, asyncWrap(adminController.createVocab));
router.patch('/admin/vocab/:id', requireAuth, requireAdmin, asyncWrap(adminController.updateVocab));
router.delete('/admin/vocab/:id', requireAuth, requireAdmin, asyncWrap(adminController.deleteVocab));
router.get('/admin/grammar', requireAuth, requireAdmin, asyncWrap(adminController.listGrammar));
router.get('/admin/skills', requireAuth, requireAdmin, asyncWrap(adminController.listSkills));
router.get('/admin/exams', requireAuth, requireAdmin, asyncWrap(adminController.listExams));
router.post('/admin/exams', requireAuth, requireAdmin, asyncWrap(adminController.createExam));
router.post('/admin/exams/parse-file', requireAuth, requireAdmin, asyncWrap(adminController.parseExamFile));
router.post('/admin/exams/import', requireAuth, requireAdmin, asyncWrap(adminController.importExam));
router.delete('/admin/exams/:id', requireAuth, requireAdmin, asyncWrap(adminController.deleteExam));
router.get('/admin/exams/:id/questions', requireAuth, requireAdmin, asyncWrap(adminController.getExamQuestions));
router.post('/admin/exams/:id/questions', requireAuth, requireAdmin, asyncWrap(adminController.addExamQuestion));
router.delete('/admin/exams/questions/:qId', requireAuth, requireAdmin, asyncWrap(adminController.deleteExamQuestion));
router.get('/admin/ai-telemetry', requireAuth, requireAdmin, asyncWrap(adminController.getAiTelemetry));
router.post('/admin/ai-test', requireAuth, requireAdmin, aiRateLimiter, asyncWrap(adminController.testAiPrompt));
router.post('/admin/sync-cache', requireAuth, requireAdmin, asyncWrap(adminController.syncCache));
