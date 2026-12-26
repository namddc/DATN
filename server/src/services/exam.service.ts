import { examRepository } from '../repositories/exam.repository';
import { learnerProfileService } from './learner-profile.service';
import { RoadmapAdjustmentInfo, roadmapService } from './roadmap.service';
import { streakService } from './streak.service';

function classifyExamSection(questionType: string, part = ''): 'listening' | 'reading' | 'writing' | 'speaking' {
  const qt = (questionType || '').toLowerCase();
  if (qt === 'writing') return 'writing';
  if (qt === 'speaking') return 'speaking';
  const p = (part || '').toLowerCase();
  if (p.includes('nghe') || p.includes('听') || p.includes('listen')) return 'listening';
  if (p.includes('viết') || p.includes('写') || p.includes('writ')) return 'writing';
  if (p.includes('nói') || p.includes('口') || p.includes('speak')) return 'speaking';
  return 'reading';
}

function normalizeZhText(text: string): string {
  return text
    .replace(/[\s，。？！、；：“”‘’（）().,?!;:"'—…·\-]/g, '')
    .trim();
}

function countHanziChars(text: string): number {
  const matches = text.match(/[\u4e00-\u9fff]/g);
  return matches ? matches.length : 0;
}

function evaluateWritingAnswer(
  pickedRaw: string,
  prompt: string,
  optionsJson: unknown,
  answerText: string | null
): { isCorrect: boolean; referenceAnswer: string } {
  const candidates: string[] = [];
  if (answerText && answerText.trim()) candidates.push(answerText.trim());
  if (Array.isArray(optionsJson)) {
    for (const opt of optionsJson) {
      const s = String(opt || '').trim();
      if (s) candidates.push(s);
    }
  }
  const referenceAnswer = candidates[0] || '';
  const userText = pickedRaw.trim();
  if (!userText) {
    return { isCorrect: false, referenceAnswer };
  }

  const normUser = normalizeZhText(userText);
  if (!normUser) {
    return { isCorrect: false, referenceAnswer };
  }

  for (const cand of candidates) {
    if (normalizeZhText(cand) === normUser) {
      return { isCorrect: true, referenceAnswer };
    }
  }

  // Open-ended sentence / paragraph prompts (e.g., 用“...”造句, 写一篇短文)
  const isParagraphPrompt = /短文|作文|不少于|80字|100字/.test(prompt);
  if (isParagraphPrompt) {
    return { isCorrect: countHanziChars(userText) >= 30, referenceAnswer };
  }

  const isOpenSentence = /造句|写一句话|写句子|结合图片|用[「『"“]/.test(prompt);
  if (isOpenSentence) {
    const kwMatch = prompt.match(/[「『"“]([\u4e00-\u9fff]{1,6})[」』"”]/);
    const hasMinHanzi = countHanziChars(userText) >= 6;
    const hasKeyword = kwMatch ? userText.includes(kwMatch[1]) : true;
    return { isCorrect: hasMinHanzi && hasKeyword, referenceAnswer };
  }

  // Single-character or short sentence construction fallback: exact or >= 6 Hanzi matching key words
  if (candidates.length > 0 && countHanziChars(candidates[0]) >= 5) {
    const cleanRef = normalizeZhText(candidates[0]);
    const overlap = [...normUser].filter((ch) => cleanRef.includes(ch)).length;
    if (overlap >= Math.ceil(cleanRef.length * 0.85) && normUser.length >= cleanRef.length - 1) {
      return { isCorrect: true, referenceAnswer };
    }
  }

  return { isCorrect: false, referenceAnswer };
}

function evaluateSpeakingAnswer(
  pickedRaw: string,
  prompt: string,
  answerText: string | null
): { isCorrect: boolean; referenceAnswer: string } {
  const referenceAnswer = (answerText || '').trim();
  const userText = pickedRaw.trim();
  if (!userText) return { isCorrect: false, referenceAnswer };

  const normUser = normalizeZhText(userText);
  if (!normUser) return { isCorrect: false, referenceAnswer };

  const isRepeatTask = /Nghe nhắc lại|听后重复|nhắc lại/.test(prompt);
  if (isRepeatTask && referenceAnswer) {
    const cleanRef = normalizeZhText(referenceAnswer);
    const overlap = [...normUser].filter((ch) => cleanRef.includes(ch)).length;
    const ratio = overlap / Math.max(1, cleanRef.length);
    return {
      isCorrect: ratio >= 0.7 && normUser.length >= Math.floor(cleanRef.length * 0.65),
      referenceAnswer
    };
  }

  return { isCorrect: countHanziChars(userText) >= 8, referenceAnswer };
}

export const examService = {
  listExams(userId: string) {
    return examRepository.listExamsWithBestAttempt(userId);
  },

  async getExamForTaking(examId: number) {
    const exam = await examRepository.findExamWithQuestions(examId);
    if (!exam) {
      throw Object.assign(new Error('Không tìm thấy đề thi HSK.'), { status: 404 });
    }
    return {
      ...exam,
      questions: exam.questions.map((q) => ({
        id: q.id,
        orderIndex: q.orderIndex,
        part: q.part,
        questionType: q.questionType,
        prompt: q.prompt,
        audioText: q.audioText,
        audioUrl: q.audioUrl,
        imageUrl: q.imageUrl,
        pinyin: q.pinyin,
        options: q.optionsJson,
        optionImages: q.optionImagesJson
      }))
    };
  },

  async submitExam(
    userId: string,
    examId: number,
    answers: Record<string, number | string>,
    durationSec: number
  ) {
    const exam = await examRepository.findExamWithQuestions(examId);
    if (!exam) {
      throw Object.assign(new Error('Không tìm thấy đề thi HSK.'), { status: 404 });
    }

    let score = 0;
    const review = exam.questions.map((q) => {
      const picked = answers[String(q.id)] ?? answers[String(q.orderIndex)];

      if (q.questionType === 'writing') {
        const pickedStr = typeof picked === 'string' ? picked : '';
        const { isCorrect, referenceAnswer } = evaluateWritingAnswer(
          pickedStr,
          q.prompt,
          q.optionsJson,
          q.answerText
        );
        if (isCorrect) score += 1;
        return {
          questionId: q.id,
          orderIndex: q.orderIndex,
          questionType: q.questionType,
          picked: pickedStr || null,
          correctIndex: q.correctIndex,
          referenceAnswer,
          isCorrect,
          explain: q.explain
        };
      }

      if (q.questionType === 'speaking') {
        const pickedStr = typeof picked === 'string' ? picked : '';
        const { isCorrect, referenceAnswer } = evaluateSpeakingAnswer(
          pickedStr,
          q.part + ' ' + q.prompt,
          q.answerText
        );
        if (isCorrect) score += 1;
        return {
          questionId: q.id,
          orderIndex: q.orderIndex,
          questionType: q.questionType,
          picked: pickedStr || null,
          correctIndex: q.correctIndex,
          referenceAnswer,
          isCorrect,
          explain: q.explain
        };
      }

      const pickedNum = typeof picked === 'number' ? picked : undefined;
      const isCorrect = pickedNum === q.correctIndex;
      if (isCorrect) score += 1;
      return {
        questionId: q.id,
        orderIndex: q.orderIndex,
        questionType: q.questionType,
        picked: pickedNum ?? null,
        correctIndex: q.correctIndex,
        referenceAnswer: null,
        isCorrect,
        explain: q.explain
      };
    });

    const attempt = await examRepository.createAttempt({
      userId,
      examId,
      score,
      totalQuestions: exam.questions.length,
      answersJson: answers,
      durationSec
    });

    await streakService.recordActivity(userId, exam.title, 'Thi HSK', `${score}/${exam.questions.length} đúng`, Math.max(5, Math.round(durationSec / 60)));

    const qById = new Map(exam.questions.map((q) => [q.id, q]));
    try {
      await learnerProfileService.ingestExamAttempt(userId, {
        examId: exam.id,
        examTitle: exam.title,
        hskLevel: exam.level,
        score,
        totalQuestions: exam.questions.length,
        review: review.map((r) => {
          const q = qById.get(r.questionId);
          return {
            questionType: r.questionType,
            part: q?.part || '',
            prompt: q?.prompt || '',
            picked: r.picked,
            isCorrect: r.isCorrect,
            explain: r.explain
          };
        })
      });
    } catch (err) {
      console.warn('[LearnerProfile] Exam ingest error:', err);
    }

    // Step 5 Adaptive Loop: auto-adjust or auto-complete RoadmapStage from HSK Exam performance
    let roadmapAdjusted: RoadmapAdjustmentInfo | null = null;
    try {
      const totalQ = Math.max(1, exam.questions.length);
      const overallPct = Math.round((score / totalQ) * 100);
      const secStats: Record<string, { correct: number; total: number }> = {};
      const wrongGrammar = new Map<string, number>();

      for (const r of review) {
        const q = qById.get(r.questionId);
        const sec = classifyExamSection(r.questionType, q?.part || '');
        if (!secStats[sec]) secStats[sec] = { correct: 0, total: 0 };
        secStats[sec].total += 1;
        if (r.isCorrect) secStats[sec].correct += 1;
        else if (sec === 'reading' || sec === 'writing') {
          const matches = `${q?.prompt || ''} ${r.explain || ''}`.match(/把|被|比|虽然|但是|因为|所以|不但|只要|除了|了|过|着/g);
          if (matches) {
            for (const kw of new Set(matches)) {
              wrongGrammar.set(kw, (wrongGrammar.get(kw) || 0) + 1);
            }
          }
        }
      }

      const secLabels: Record<string, string> = {
        listening: 'Nghe hiểu',
        reading: 'Đọc hiểu',
        writing: 'Viết',
        speaking: 'Nói HSK 3.0'
      };
      const weakSections: Array<{ sec: string; pct: number; correct: number; total: number }> = [];

      for (const [sec, st] of Object.entries(secStats)) {
        if (st.total < 2) continue;
        const sPct = Math.round((st.correct / st.total) * 100);
        if (sPct >= 80) {
          const closed = await roadmapService.completeAdaptiveStages(userId, {
            targetScreen: `/skills?hsk=${exam.level}&tab=${sec}`
          });
          if (closed && !roadmapAdjusted) roadmapAdjusted = closed;
        } else if (sPct < 65) {
          weakSections.push({ sec, pct: sPct, correct: st.correct, total: st.total });
        }
      }

      weakSections.sort((a, b) => a.pct - b.pct);
      const topGram = [...wrongGrammar.entries()]
        .filter(([, cnt]) => cnt >= 2)
        .sort((a, b) => b[1] - a[1])[0];

      if (weakSections.length > 0) {
        const w = weakSections[0];
        const secName = secLabels[w.sec] || w.sec;
        roadmapAdjusted = await roadmapService.upsertAdaptiveStage(userId, {
          weekLabel: 'AI điều chỉnh · Thi HSK',
          title: `Củng cố ${secName} HSK ${exam.level} sau bài thi thử`,
          aiReason: `Bạn đạt ${w.correct}/${w.total} câu (${w.pct}%) phần ${secName} trong "${exam.title}" (tổng ${score}/${totalQ} câu). AI tự động ưu tiên chặng ôn tập này lên đầu lộ trình.`,
          lessons: [
            `Ôn lại các câu sai phần ${secName} cấp HSK ${exam.level}`,
            `Hoàn thành 2 bài luyện ${secName} HSK ${exam.level} đạt ≥ 80%`,
            'Thi lại đề mô phỏng để kiểm chứng tiến bộ'
          ],
          targetScreen: `/skills?hsk=${exam.level}&tab=${w.sec}`,
          ctaLabel: `Luyện ${secName} HSK ${exam.level}`,
          matchKey: `hsk=${exam.level}&tab=${w.sec}`
        });
      } else if (topGram && overallPct < 75) {
        const [kw, cnt] = topGram;
        roadmapAdjusted = await roadmapService.upsertAdaptiveStage(userId, {
          weekLabel: 'AI điều chỉnh · Thi HSK',
          title: `Khắc phục cấu trúc "${kw}" từ đề thi HSK ${exam.level}`,
          aiReason: `AI phát hiện bạn sai ${cnt} câu liên quan đến ngữ pháp "${kw}" trong "${exam.title}" (${score}/${totalQ} câu).`,
          lessons: [
            `Xem lại công thức & ví dụ cấu trúc "${kw}"`,
            `Hoàn thành 100% Mini-Quiz ngữ pháp "${kw}"`,
            'Áp dụng đặt 2 câu với Gia sư AI'
          ],
          targetScreen: `/grammar?q=${encodeURIComponent(kw)}`,
          ctaLabel: `Ôn ngữ pháp "${kw}"`,
          matchKey: kw
        });
      } else if (overallPct < 65) {
        roadmapAdjusted = await roadmapService.upsertAdaptiveStage(userId, {
          weekLabel: 'AI điều chỉnh · Thi HSK',
          title: `Ôn tập tổng hợp nền tảng HSK ${exam.level}`,
          aiReason: `Kết quả "${exam.title}" đạt ${score}/${totalQ} câu (${overallPct}% < 65%). AI đề xuất củng cố lại từ vựng và đọc hiểu trước khi thi lại.`,
          lessons: [
            `Rà soát từ vựng cốt lõi HSK ${exam.level}`,
            `Luyện Đọc & Nghe HSK ${exam.level}`,
            `Thử sức lại đề thi HSK ${exam.level} mục tiêu ≥ 75%`
          ],
          targetScreen: `/skills?hsk=${exam.level}&tab=reading`,
          ctaLabel: `Ôn kỹ năng HSK ${exam.level}`,
          matchKey: `hsk=${exam.level}`
        });
      }
    } catch (err) {
      console.warn('[Roadmap] Exam adaptive stage error:', err);
    }

    return { attempt, score, totalQuestions: exam.questions.length, review, roadmapAdjusted };
  },

  getAttempts(userId: string) {
    return examRepository.getUserAttempts(userId);
  }
};
