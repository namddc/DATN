import { useEffect, useState } from 'react';
import { CheckCircle2, ChevronLeft, ChevronRight, ClipboardCheck, RotateCcw, Sparkles, X, XCircle } from 'lucide-react';
import { apiFetch, apiFetchCached } from '../lib/api';

export interface PlacementQuestion {
  id: number;
  hskLevel: number;
  skill: 'vocab' | 'grammar' | 'reading';
  skillLabel: string;
  prompt: string;
  hanzi: string;
  pinyin?: string;
  options: string[];
}

export interface PlacementReviewItem {
  id: number;
  hskLevel: number;
  skill: 'vocab' | 'grammar' | 'reading';
  skillLabel: string;
  prompt: string;
  hanzi: string;
  options: string[];
  picked: number;
  correctIndex: number;
  isCorrect: boolean;
  explain: string;
}

export interface PlacementResult {
  score: number;
  total: number;
  pct: number;
  detectedLevel: string;
  targetLevel: string;
  estimatedHsk: number;
  breakdown: {
    vocabPct: number;
    grammarPct: number;
    readingPct: number;
  };
  weakTopics: Array<{
    code: string;
    topic: string;
    category: string;
    correction: string;
    deepLink: string;
  }>;
  summary: string;
  review: PlacementReviewItem[];
}

interface PlacementTestModalProps {
  open: boolean;
  mode: 'register' | 'roadmap';
  onClose: () => void;
  onComplete: (payload: {
    result: PlacementResult;
    answers: number[];
    user?: any;
    stages?: any[];
    aiProfile?: any;
  }) => void;
}

export function PlacementTestModal({ open, mode, onClose, onComplete }: PlacementTestModalProps) {
  const [questions, setQuestions] = useState<PlacementQuestion[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [idx, setIdx] = useState(0);
  const [picked, setPicked] = useState<Record<number, number>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [resultPayload, setResultPayload] = useState<{
    result: PlacementResult;
    answers: number[];
    user?: any;
    stages?: any[];
    aiProfile?: any;
  } | null>(null);
  const [showReview, setShowReview] = useState(false);

  const loadQuestions = async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await apiFetchCached<{ questions: PlacementQuestion[] }>('/roadmap/placement-test', {
        ttlMs: 300_000
      });
      setQuestions(res.questions);
    } catch (err: any) {
      setLoadError(err?.message || 'Không thể tải bài kiểm tra đầu vào.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    setIdx(0);
    setPicked({});
    setSubmitError(null);
    setResultPayload(null);
    setShowReview(false);
    if (questions.length === 0) {
      void loadQuestions();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  const answeredCount = Object.keys(picked).length;
  const totalQ = questions.length;
  const currentQ = questions[idx];
  const allAnswered = totalQ > 0 && answeredCount === totalQ;

  const handleSelectOption = (optionIdx: number) => {
    if (!currentQ) return;
    setPicked((prev) => ({ ...prev, [idx]: optionIdx }));
    setSubmitError(null);
  };

  const handleSubmit = async () => {
    if (!allAnswered || submitting) return;
    setSubmitting(true);
    setSubmitError(null);
    const answers = questions.map((_, i) => picked[i] ?? -1);
    try {
      if (mode === 'roadmap') {
        const res = await apiFetch<{
          result: PlacementResult;
          user: any;
          stages: any[];
          aiProfile: any;
        }>('/roadmap/placement-test/submit', {
          method: 'POST',
          body: JSON.stringify({ answers })
        });
        setResultPayload({ ...res, answers });
      } else {
        const res = await apiFetch<{ result: PlacementResult }>('/roadmap/placement-test/evaluate', {
          method: 'POST',
          body: JSON.stringify({ answers })
        });
        setResultPayload({ result: res.result, answers });
      }
    } catch (err: any) {
      setSubmitError(err?.message || 'Không thể chấm bài đánh giá lúc này.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReset = () => {
    setIdx(0);
    setPicked({});
    setResultPayload(null);
    setSubmitError(null);
    setShowReview(false);
  };

  const skillBadgeColor = (skill: PlacementQuestion['skill']) => {
    if (skill === 'grammar') return 'bg-indigo-50 text-indigo-700 border-indigo-200';
    if (skill === 'reading') return 'bg-celadon-soft text-celadon border-teal-200';
    return 'bg-gold-soft text-gold border-amber-200';
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
      className="fixed inset-0 z-50 bg-lacquer/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
    >
      <div className="w-full max-w-2xl bg-white rounded-[28px] shadow-2xl border border-black/10 overflow-hidden my-auto fade-in">
        {/* Header */}
        <div className="lacquer-panel text-white px-5 sm:px-6 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl ai-aura flex items-center justify-center shrink-0 shadow-md">
              <ClipboardCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-extrabold truncate">
                Đánh giá trình độ đầu vào (HSK 0 → 5)
              </h3>
              <p className="text-[11px] text-slate-300 truncate">
                8 câu trắc nghiệm nhanh: Từ vựng · Ngữ pháp · Đọc hiểu — AI tự động xếp lộ trình chuẩn cấp
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6 max-h-[78vh] overflow-y-auto">
          {loading ? (
            <div className="py-12 text-center text-sm text-muted">Đang chuẩn bị bộ câu hỏi đánh giá trình độ...</div>
          ) : loadError ? (
            <div className="py-10 text-center space-y-3">
              <div className="text-sm text-seal font-semibold">{loadError}</div>
              <button
                type="button"
                onClick={() => void loadQuestions()}
                className="px-4 py-2 rounded-xl bg-lacquer text-white text-xs font-bold"
              >
                Thử lại
              </button>
            </div>
          ) : resultPayload ? (
            <div className="space-y-5">
              {/* Diagnosis Hero */}
              <div className="p-5 rounded-2xl ai-border-card space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="px-3 py-1 rounded-lg seal-stamp text-white text-xs font-extrabold">
                      {resultPayload.result.detectedLevel}
                    </span>
                    <span className="text-xs font-bold text-muted">
                      Mục tiêu đề xuất: <b className="text-ink">{resultPayload.result.targetLevel}</b>
                    </span>
                  </div>
                  <span className="px-3 py-1 rounded-lg bg-celadon-soft text-celadon font-mono text-xs font-extrabold">
                    {resultPayload.result.score}/{resultPayload.result.total} câu ({resultPayload.result.pct}%)
                  </span>
                </div>

                <p className="text-xs sm:text-sm text-ink leading-relaxed">{resultPayload.result.summary}</p>

                <div className="grid grid-cols-3 gap-2.5 pt-1">
                  {[
                    { label: 'Từ vựng', pct: resultPayload.result.breakdown.vocabPct, color: 'bg-gold' },
                    { label: 'Ngữ pháp', pct: resultPayload.result.breakdown.grammarPct, color: 'bg-indigo-600' },
                    { label: 'Đọc hiểu', pct: resultPayload.result.breakdown.readingPct, color: 'bg-celadon' }
                  ].map((s) => (
                    <div key={s.label} className="p-3 rounded-xl bg-xuan border border-black/5">
                      <div className="flex items-center justify-between text-[11px] font-bold mb-1.5">
                        <span className="text-muted">{s.label}</span>
                        <span className="text-ink font-mono">{s.pct}%</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-black/10 overflow-hidden">
                        <div className={`h-full rounded-full ${s.color}`} style={{ width: `${s.pct}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Weak Topics */}
              {resultPayload.result.weakTopics.length > 0 && (
                <div className="p-4 rounded-2xl bg-xuan border border-black/5 space-y-2">
                  <div className="text-xs font-extrabold text-ink flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-indigo-600" /> Nội dung AI ưu tiên đưa lên đầu lộ trình
                  </div>
                  <ul className="space-y-1.5">
                    {resultPayload.result.weakTopics.map((wt) => (
                      <li key={wt.code} className="text-xs text-muted flex items-start gap-2">
                        <span className="w-1.5 h-1.5 rounded-full bg-seal mt-1.5 shrink-0" />
                        <span>
                          <b className="text-ink">{wt.topic}:</b> {wt.correction}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Toggle Answer Review */}
              <div>
                <button
                  type="button"
                  onClick={() => setShowReview((v) => !v)}
                  className="text-xs font-bold text-indigo-600 hover:underline"
                >
                  {showReview ? 'Ẩn chi tiết đáp án 8 câu' : 'Xem giải thích chi tiết từng câu'}
                </button>

                {showReview && (
                  <div className="mt-3 space-y-2.5">
                    {resultPayload.result.review.map((rv, i) => (
                      <div
                        key={rv.id}
                        className={`p-3.5 rounded-2xl border text-xs space-y-1 ${
                          rv.isCorrect ? 'bg-celadon-soft/40 border-teal-200' : 'bg-seal-soft/50 border-red-200'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-extrabold text-ink">
                            Câu {i + 1} · HSK {rv.hskLevel} ({rv.skillLabel})
                          </span>
                          {rv.isCorrect ? (
                            <span className="inline-flex items-center gap-1 text-celadon font-bold">
                              <CheckCircle2 className="w-3.5 h-3.5" /> Đúng
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-seal font-bold">
                              <XCircle className="w-3.5 h-3.5" /> Sai
                            </span>
                          )}
                        </div>
                        <div className="font-han font-bold text-ink whitespace-pre-line">{rv.hanzi}</div>
                        {!rv.isCorrect && (
                          <div className="text-muted">
                            Bạn chọn: <span className="text-seal font-semibold">{rv.options[rv.picked] ?? 'Chưa chọn'}</span> · Đáp án đúng:{' '}
                            <span className="text-celadon font-bold">{rv.options[rv.correctIndex]}</span>
                          </div>
                        )}
                        <div className="text-muted leading-relaxed">💡 {rv.explain}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Result Actions */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-black/5">
                {mode === 'register' && (
                  <button
                    type="button"
                    onClick={handleReset}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-xuan text-xs font-bold text-muted hover:text-ink"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> Làm lại
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    onComplete(resultPayload);
                    onClose();
                  }}
                  className="ml-auto px-5 py-2.5 rounded-xl ai-aura text-white text-xs font-extrabold shadow-md hover:opacity-95"
                >
                  {mode === 'register'
                    ? `Áp dụng trình độ ${resultPayload.result.detectedLevel} & tiếp tục đăng ký`
                    : 'Xem lộ trình vừa cá nhân hóa'}
                </button>
              </div>
            </div>
          ) : currentQ ? (
            <div className="space-y-4">
              {/* Progress & Quick Jump Pills */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-extrabold text-ink">
                    Câu {idx + 1} / {totalQ}
                  </span>
                  <span className="text-muted font-semibold">
                    Đã chọn {answeredCount}/{totalQ} câu
                  </span>
                </div>
                <div className="grid grid-cols-8 gap-1.5">
                  {questions.map((q, i) => {
                    const isDone = typeof picked[i] === 'number';
                    const isCur = i === idx;
                    return (
                      <button
                        key={q.id}
                        type="button"
                        onClick={() => setIdx(i)}
                        className={`h-7 rounded-lg text-[11px] font-mono font-bold transition ${
                          isCur
                            ? 'bg-lacquer text-white shadow-sm'
                            : isDone
                            ? 'bg-celadon-soft text-celadon border border-teal-200'
                            : 'bg-xuan text-muted border border-black/5 hover:border-black/20'
                        }`}
                      >
                        {i + 1}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Question Card */}
              <div className="p-4 sm:p-5 rounded-2xl bg-xuan border border-black/10 space-y-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2.5 py-0.5 rounded-md seal-stamp text-white text-[10px] font-extrabold">
                    HSK {currentQ.hskLevel}
                  </span>
                  <span className={`px-2.5 py-0.5 rounded-md border text-[10px] font-bold ${skillBadgeColor(currentQ.skill)}`}>
                    {currentQ.skillLabel}
                  </span>
                </div>
                <div className="text-xs font-semibold text-muted">{currentQ.prompt}</div>
                <div className="font-serifhan text-base sm:text-lg font-bold text-ink whitespace-pre-line leading-relaxed">
                  {currentQ.hanzi}
                </div>
                {currentQ.pinyin && (
                  <div className="pinyin-text text-xs text-seal font-semibold">{currentQ.pinyin}</div>
                )}
              </div>

              {/* Options */}
              <div className="space-y-2">
                {currentQ.options.map((opt, oIdx) => {
                  const selected = picked[idx] === oIdx;
                  const letter = String.fromCharCode(65 + oIdx);
                  return (
                    <button
                      key={oIdx}
                      type="button"
                      onClick={() => handleSelectOption(oIdx)}
                      className={`w-full p-3.5 rounded-2xl border text-left flex items-center gap-3 transition ${
                        selected
                          ? 'bg-indigo-50 border-indigo-500 ring-1 ring-indigo-400 text-ink shadow-sm'
                          : 'bg-white border-black/10 hover:border-seal/40 hover:bg-xuan/60 text-ink'
                      }`}
                    >
                      <span
                        className={`w-7 h-7 rounded-lg font-mono text-xs font-extrabold flex items-center justify-center shrink-0 ${
                          selected ? 'bg-indigo-600 text-white' : 'bg-xuan border border-black/10 text-muted'
                        }`}
                      >
                        {letter}
                      </span>
                      <span className="text-xs sm:text-sm font-han font-semibold leading-snug">{opt}</span>
                    </button>
                  );
                })}
              </div>

              {submitError && (
                <div className="p-3 rounded-xl bg-seal-soft text-seal text-xs font-semibold">{submitError}</div>
              )}

              {/* Navigation Footer */}
              <div className="flex items-center justify-between gap-2 pt-3 border-t border-black/5">
                <button
                  type="button"
                  disabled={idx === 0}
                  onClick={() => setIdx((i) => Math.max(0, i - 1))}
                  className="inline-flex items-center gap-1 px-3.5 py-2.5 rounded-xl bg-xuan text-xs font-bold text-ink disabled:opacity-40"
                >
                  <ChevronLeft className="w-4 h-4" /> Câu trước
                </button>

                {idx < totalQ - 1 ? (
                  <button
                    type="button"
                    onClick={() => setIdx((i) => Math.min(totalQ - 1, i + 1))}
                    className="inline-flex items-center gap-1 px-4 py-2.5 rounded-xl bg-lacquer text-white text-xs font-bold shadow-sm hover:opacity-90"
                  >
                    Câu tiếp theo <ChevronRight className="w-4 h-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!allAnswered || submitting}
                    onClick={handleSubmit}
                    className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl ai-aura text-white text-xs font-extrabold shadow-md disabled:opacity-50"
                  >
                    <Sparkles className="w-4 h-4" />
                    {submitting
                      ? 'AI đang phân tích trình độ...'
                      : allAnswered
                      ? 'Hoàn tất & Xác định trình độ'
                      : `Còn ${totalQ - answeredCount} câu chưa chọn`}
                  </button>
                )}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
