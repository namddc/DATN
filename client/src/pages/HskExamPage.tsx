import { useEffect, useMemo, useRef, useState } from 'react';
import { Award, CheckCircle2, Flag, Grid, Mic, MicOff, PenTool, Search, Sparkles, Timer, Volume2, X, XCircle } from 'lucide-react';
import { Layout } from '../components/Layout';
import { useApp } from '../context/AppContext';
import { apiFetch, apiFetchCached, getCachedApi } from '../lib/api';
import {
  ChineseRecognitionHandle,
  isSpeechRecognitionSupported,
  speakChinese,
  startChineseRecognition
} from '../lib/speech';

export function HskExamPage() {
  const initialExams = getCachedApi<{ exams: any[] }>('/exams')?.exams ?? [];
  const { askCopilot, notify, refreshStreak } = useApp();
  const [exams, setExams] = useState<any[]>(initialExams);
  const [loading, setLoading] = useState(initialExams.length === 0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [levelFilter, setLevelFilter] = useState<number | 'ALL'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeExam, setActiveExam] = useState<any | null>(null);
  const [partFilter, setPartFilter] = useState<string>('ALL');
  const [answers, setAnswers] = useState<Record<string, number | string>>({});
  const [flags, setFlags] = useState<Record<number, boolean>>({});
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [reviewData, setReviewData] = useState<any | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [mobileMatrixOpen, setMobileMatrixOpen] = useState(false);
  const [exitConfirmOpen, setExitConfirmOpen] = useState(false);
  const autoSubmittedRef = useRef(false);
  const [recordingQId, setRecordingQId] = useState<number | null>(null);
  const recRef = useRef<ChineseRecognitionHandle | null>(null);

  const toggleExamMic = (qId: number) => {
    if (recordingQId === qId) {
      recRef.current?.stop();
      setRecordingQId(null);
      return;
    }
    if (!isSpeechRecognitionSupported()) {
      notify('Trình duyệt chưa hỗ trợ Micro nhận diện giọng nói. Bạn có thể gõ câu trả lời tiếng Trung.', 'warn');
      return;
    }
    recRef.current?.stop();
    setRecordingQId(qId);
    recRef.current = startChineseRecognition({
      onInterim: (txt) => setAnswers((prev) => ({ ...prev, [String(qId)]: txt })),
      onFinal: (txt) => setAnswers((prev) => ({ ...prev, [String(qId)]: txt })),
      onError: (msg) => {
        notify(msg, 'warn');
        setRecordingQId(null);
      },
      onEnd: () => setRecordingQId(null)
    });
  };

  const loadList = async (force = false) => {
    setLoadError(null);
    if (exams.length === 0) setLoading(true);
    try {
      const res = await apiFetchCached<{ exams: any[] }>('/exams', { ttlMs: 60_000, force });
      setExams(res.exams);
    } catch (err: any) {
      const msg = err?.message || 'Không thể tải danh sách đề thi HSK.';
      setLoadError(msg);
      if (exams.length > 0) notify(msg, 'warn');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadList(initialExams.length > 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!activeExam || reviewData) return;
    if (secondsLeft === 0 && !autoSubmittedRef.current) {
      autoSubmittedRef.current = true;
      notify('Hết thời gian làm bài! Hệ thống tự động nộp bài của bạn.', 'warn');
      handleSubmit();
      return;
    }
    const id = setInterval(() => {
      setSecondsLeft((s) => (s > 0 ? s - 1 : 0));
    }, 1000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeExam, reviewData, secondsLeft]);

  const startExam = async (examId: number) => {
    const res = await apiFetch<{ exam: any }>(`/exams/${examId}`);
    autoSubmittedRef.current = false;
    setExitConfirmOpen(false);
    setActiveExam(res.exam);
    setPartFilter('ALL');
    setAnswers({});
    setFlags({});
    setReviewData(null);
    setSecondsLeft(res.exam.durationMin * 60);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSubmit = async () => {
    if (!activeExam || submitting) return;
    setSubmitting(true);
    try {
      const durationSec = Math.max(10, activeExam.durationMin * 60 - secondsLeft);
      const res = await apiFetch<{
        score: number;
        totalQuestions: number;
        review: any[];
        roadmapAdjusted?: { action: 'created' | 'updated' | 'completed'; title: string; targetScreen: string } | null;
      }>(
        `/exams/${activeExam.id}/submit`,
        {
          method: 'POST',
          body: JSON.stringify({ answers, durationSec })
        }
      );
      setReviewData(res);
      notify(`Hoàn thành bài thi: ${res.score}/${res.totalQuestions} câu đúng!`, 'success');
      if (res.roadmapAdjusted) {
        notify(
          res.roadmapAdjusted.action === 'completed'
            ? `AI đã đánh dấu hoàn thành chặng "${res.roadmapAdjusted.title}" trên Lộ trình!`
            : `AI đã tự động điều chỉnh Lộ trình học: "${res.roadmapAdjusted.title}"`,
          'ai'
        );
      }
      await Promise.all([loadList(true), refreshStreak()]);
    } catch (err: any) {
      notify(err.message || 'Nộp bài thi thất bại.', 'warn');
    } finally {
      setSubmitting(false);
    }
  };

  const formatTime = (sec: number) =>
    `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;

  const countsByLevel = useMemo(() => {
    const map: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    for (const ex of exams) {
      map[ex.level] = (map[ex.level] || 0) + 1;
    }
    return map;
  }, [exams]);

  const totalQuestionsBank = useMemo(
    () => exams.reduce((acc, ex) => acc + (ex.questionCount || 0), 0),
    [exams]
  );

  const filteredExams = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return exams.filter((ex) => {
      if (levelFilter !== 'ALL' && ex.level !== levelFilter) return false;
      if (q) {
        return (
          (ex.title || '').toLowerCase().includes(q) ||
          (ex.description || '').toLowerCase().includes(q) ||
          `hsk ${ex.level}`.includes(q)
        );
      }
      return true;
    });
  }, [exams, levelFilter, searchQuery]);

  const isQuestionAnswered = (val: number | string | undefined) => {
    if (typeof val === 'number') return true;
    if (typeof val === 'string') return val.trim().length > 0;
    return false;
  };

  if (!activeExam) {
    return (
      <Layout>
        <div className="luminous-card rounded-3xl p-4 sm:p-6 mb-3.5 sm:mb-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 sm:gap-4">
          <div>
            <h2 className="text-base sm:text-xl font-extrabold text-ink leading-snug">
              Phòng thi thử HSK 3.0 — {exams.length} bộ đề ·{' '}
              {totalQuestionsBank.toLocaleString('vi-VN')} câu
            </h2>
            <p className="text-[11px] sm:text-xs text-muted mt-1 leading-relaxed">
              Đề mô phỏng theo cấu trúc HSK 3.0 (Cấp 1–5): Nghe, Đọc, Viết và Luyện Nói.
            </p>
          </div>

          <div className="relative shrink-0">
            <Search className="w-3.5 h-3.5 text-muted absolute left-3 top-3 sm:top-2.5" />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm bộ đề HSK 1–5..."
              className="pl-8 pr-3 py-2.5 sm:py-2 rounded-xl border border-black/10 bg-white text-base sm:text-xs w-full sm:w-64 focus:outline-none focus:border-seal"
            />
          </div>
        </div>

        {/* HSK 1-5 Level Filter Pills */}
        <div className="flex flex-nowrap overflow-x-auto no-scrollbar sm:flex-wrap items-center gap-1.5 sm:gap-2 mb-4 sm:mb-5 pb-0.5">
          {(['ALL', 1, 2, 3, 4, 5] as const).map((lv) => {
            const count = lv === 'ALL' ? exams.length : countsByLevel[lv] || 0;
            const active = levelFilter === lv;
            return (
              <button
                key={String(lv)}
                type="button"
                onClick={() => setLevelFilter(lv)}
                className={`inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-2 sm:py-1.5 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition ${
                  active
                    ? 'bg-lacquer text-white shadow-sm'
                    : 'bg-white border border-black/10 text-muted hover:text-ink'
                }`}
              >
                <span>{lv === 'ALL' ? 'Tất cả' : `HSK ${lv}`}</span>
                <span
                  className={`px-1.5 py-0.2 rounded text-[10px] font-mono ${
                    active ? 'bg-white/15 text-white' : 'bg-black/5 text-muted'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {loading && exams.length === 0 ? (
          <div className="luminous-card rounded-3xl p-10 text-center text-xs text-muted">
            Đang tải phòng thi thử HSK 3.0...
          </div>
        ) : loadError && exams.length === 0 ? (
          <div className="luminous-card rounded-3xl p-10 text-center space-y-3">
            <div className="text-xs text-muted">{loadError}</div>
            <button
              type="button"
              onClick={() => void loadList(true)}
              className="px-4 py-2 rounded-xl bg-lacquer text-white text-xs font-bold shadow-sm hover:opacity-90"
            >
              Thử lại
            </button>
          </div>
        ) : filteredExams.length === 0 ? (
          <div className="luminous-card rounded-3xl p-10 text-center text-xs text-muted">
            Không tìm thấy bộ đề phù hợp với từ khóa hoặc cấp độ đã chọn.
          </div>
        ) : (
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-5">
            {filteredExams.map((ex) => (
              <div key={ex.id} className="luminous-card rounded-3xl p-4 sm:p-6 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between mb-2.5 sm:mb-3">
                    <span className="px-2.5 py-1 rounded-md seal-stamp text-white text-xs font-bold">
                      HSK {ex.level}
                    </span>
                    <span className="text-xs tabular-nums font-bold text-muted">{ex.durationMin} phút</span>
                  </div>
                  <h3 className="font-extrabold text-sm text-ink mb-1.5 leading-snug">
                    {ex.title.replace(/Đề thi thử mô phỏng HSK 3\.0\s*[—–-]\s*Cấp độ \d+\s*/i, `Đề mô phỏng HSK ${ex.level} `)}
                  </h3>
                  <p className="text-xs text-muted mb-3 line-clamp-2">
                    {ex.description.replace(/^Đề thi thử mô phỏng theo cấu trúc HSK 3\.0 Cấp \d+(?:\s*\(2025\))?[:\s]*/i, '')}
                  </p>
                  <div className="flex items-center justify-between text-xs text-muted pt-1 border-t border-black/5">
                    <span>
                      <b>{ex.questionCount} câu</b>
                    </span>
                    <span>
                      Cao nhất:{' '}
                      <b className="text-celadon">
                        {ex.bestAttempt
                          ? `${ex.bestAttempt.score}/${ex.bestAttempt.totalQuestions}`
                          : 'Chưa thi'}
                      </b>
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => startExam(ex.id)}
                  className="mt-4 sm:mt-5 w-full min-h-[42px] py-2.5 rounded-xl bg-lacquer text-white text-xs font-bold hover:opacity-90 transition"
                >
                  Vào phòng thi
                </button>
              </div>
            ))}
          </div>
        )}
      </Layout>
    );
  }

  const questions: any[] = activeExam.questions || [];
  const distinctParts: string[] = Array.from(new Set(questions.map((q) => String(q.part || 'Chung'))));
  const visibleQuestions =
    partFilter === 'ALL' ? questions : questions.filter((q) => q.part === partFilter);
  const reviewMap = new Map<number, any>((reviewData?.review || []).map((r: any) => [r.questionId, r]));
  const answeredCount = questions.filter((q) => isQuestionAnswered(answers[String(q.id)])).length;

  const scrollToQuestion = (q: any) => {
    if (partFilter !== 'ALL' && q.part !== partFilter) {
      setPartFilter('ALL');
      setTimeout(() => {
        document.getElementById(`exam-q-${q.orderIndex}`)?.scrollIntoView({
          behavior: 'smooth',
          block: 'center'
        });
      }, 60);
      return;
    }
    document.getElementById(`exam-q-${q.orderIndex}`)?.scrollIntoView({
      behavior: 'smooth',
      block: 'center'
    });
  };

  return (
    <Layout>
      <div className="sticky top-2 lg:top-[76px] z-20 luminous-card rounded-2xl p-2.5 sm:p-4 mb-4 sm:mb-5 flex flex-wrap items-center justify-between gap-1.5 sm:gap-3">
        <div className="flex items-center gap-1.5 sm:gap-3">
          <button
            type="button"
            onClick={() => {
              if (!reviewData && answeredCount > 0) {
                setExitConfirmOpen(true);
                return;
              }
              setMobileMatrixOpen(false);
              setActiveExam(null);
            }}
            className="px-2 sm:px-3 py-1.5 rounded-xl bg-white border border-black/10 text-[11px] sm:text-xs font-bold hover:border-seal whitespace-nowrap"
          >
            ← Thoát
          </button>
          <span className="text-xs font-bold text-ink hidden md:inline">{activeExam.title}</span>
          <span className="text-[11px] sm:text-xs text-muted font-mono font-bold whitespace-nowrap">
            {answeredCount}/{questions.length}
          </span>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-3">
          <button
            type="button"
            onClick={() => setMobileMatrixOpen(true)}
            className="lg:hidden inline-flex items-center gap-1 px-2 py-1.5 rounded-xl bg-xuan border border-black/10 text-ink text-[11px] font-bold whitespace-nowrap"
          >
            <Grid className="w-3.5 h-3.5 text-seal" />
            <span>Ma trận</span>
          </button>
          <div className="px-2 sm:px-3.5 py-1.5 rounded-xl bg-seal-soft text-seal font-mono font-bold text-[11px] sm:text-sm flex items-center gap-1 sm:gap-1.5 whitespace-nowrap">
            <Timer className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            <span>{formatTime(secondsLeft)}</span>
          </div>
          {!reviewData ? (
            <button
              type="button"
              disabled={submitting}
              onClick={handleSubmit}
              className="px-2.5 sm:px-4 py-1.5 sm:py-2 rounded-xl seal-stamp text-white text-[11px] sm:text-xs font-bold whitespace-nowrap disabled:opacity-60"
            >
              {submitting ? 'Chấm...' : 'Nộp bài'}
            </button>
          ) : (
            <span className="inline-flex items-center gap-1 px-2 sm:px-3 py-1.5 rounded-xl bg-celadon-soft text-celadon text-[11px] sm:text-xs font-extrabold whitespace-nowrap">
              <Award className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> {reviewData.score}/{reviewData.totalQuestions}
            </span>
          )}
        </div>
      </div>

      <div className="grid lg:grid-cols-12 gap-5 lg:gap-6 items-start">
        <div className="lg:col-span-8 space-y-4">
          {/* Section Filter Pills if multi-part exam */}
          {distinctParts.length > 1 && (
            <div className="flex flex-nowrap overflow-x-auto no-scrollbar items-center gap-1.5 bg-white/80 p-2 rounded-2xl border border-black/5">
              <button
                type="button"
                onClick={() => setPartFilter('ALL')}
                className={`px-3 py-1.5 rounded-xl text-[11px] font-bold whitespace-nowrap shrink-0 transition ${
                  partFilter === 'ALL' ? 'bg-lacquer text-white' : 'text-muted hover:text-ink'
                }`}
              >
                Tất cả ({questions.length})
              </button>
              {distinctParts.map((partName) => {
                const partCount = questions.filter((q) => q.part === partName).length;
                return (
                  <button
                    key={partName}
                    type="button"
                    onClick={() => setPartFilter(partName)}
                    className={`px-3 py-1.5 rounded-xl text-[11px] font-bold whitespace-nowrap shrink-0 transition ${
                      partFilter === partName ? 'bg-lacquer text-white' : 'text-muted hover:text-ink'
                    }`}
                  >
                    {partName} ({partCount})
                  </button>
                );
              })}
            </div>
          )}

          {visibleQuestions.map((q) => {
            const picked = answers[String(q.id)];
            const rev = reviewMap.get(q.id);
            const isWriting = q.questionType === 'writing';
            const isSpeaking = q.questionType === 'speaking';
            const optionImages: Array<string | null> = Array.isArray(q.optionImages)
              ? q.optionImages
              : [];

            return (
              <div id={`exam-q-${q.orderIndex}`} key={q.id} className="luminous-card rounded-2xl sm:rounded-3xl p-4 sm:p-5">
                <div className="flex items-center justify-between mb-2">
                  <span
                    className={`px-2.5 py-0.5 rounded-lg border text-xs font-bold ${
                      isSpeaking
                        ? 'bg-indigo-50 border-indigo-200 text-indigo-700'
                        : isWriting
                        ? 'bg-gold-soft border-gold/30 text-gold'
                        : 'bg-xuan border-black/5 text-ink'
                    }`}
                  >
                    Câu {q.orderIndex} • {q.part}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setFlags((prev) => ({ ...prev, [q.orderIndex]: !prev[q.orderIndex] }))
                    }
                    className={`text-xs flex items-center gap-1 ${
                      flags[q.orderIndex] ? 'text-gold font-bold' : 'text-muted'
                    }`}
                  >
                    <Flag className="w-3.5 h-3.5" /> {flags[q.orderIndex] ? 'Đã gắn cờ' : 'Xem lại'}
                  </button>
                </div>

                {/* Question Prompt & Pinyin */}
                <p className="text-sm font-bold text-ink mb-2 whitespace-pre-line font-han leading-relaxed">
                  {q.prompt}
                </p>
                {q.pinyin && (
                  <p className="pinyin-text font-pinyin text-xs text-celadon font-semibold mb-3">
                    {q.pinyin}
                  </p>
                )}

                {/* Question Image (if any) */}
                {q.imageUrl && (
                  <div className="mb-3">
                    <img
                      src={q.imageUrl}
                      loading="lazy"
                      alt={`Hình minh họa câu ${q.orderIndex}`}
                      className="max-h-60 rounded-2xl border border-black/10 bg-white object-contain p-1"
                    />
                  </div>
                )}

                {/* Real Audio Player + Studio Neural Audio (normal + slow beginner option) */}
                {(q.audioUrl || q.audioText) && (
                  <div className="mb-3 flex flex-wrap items-center gap-2">
                    {q.audioUrl && (
                      <audio
                        controls
                        preload="none"
                        src={q.audioUrl}
                        className="h-9 max-w-full sm:w-72"
                      />
                    )}
                    {q.audioText && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            speakChinese(q.audioText, 1, { voice: 'dialogue' });
                            notify(`Đang phát âm câu ${q.orderIndex}`, 'success');
                          }}
                          className="inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-2 rounded-xl bg-celadon-soft text-celadon text-xs font-bold hover:opacity-90"
                        >
                          <Volume2 className="w-4 h-4 shrink-0" />
                          <span className="sm:hidden">Nghe</span>
                          <span className="hidden sm:inline">
                            {q.audioUrl ? `Giọng đọc rõ câu ${q.orderIndex}` : `Nghe câu ${q.orderIndex}`}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            speakChinese(q.audioText, 0.72, { voice: 'dialogue' });
                            notify(`Đang phát chậm 0.72x câu ${q.orderIndex}`, 'success');
                          }}
                          className="inline-flex items-center gap-1 px-2.5 sm:px-3 py-2 rounded-xl bg-gold-soft text-gold text-xs font-bold hover:opacity-90"
                        >
                          <span className="sm:hidden">0.72x</span>
                          <span className="hidden sm:inline">Nghe chậm (0.72x)</span>
                        </button>
                      </>
                    )}
                  </div>
                )}

                {/* Writing / Speaking Input OR Multiple-Choice Options */}
                {isWriting || isSpeaking ? (
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold text-muted">
                      <div className="flex items-center gap-1.5">
                        {isSpeaking ? (
                          <Mic className="w-3.5 h-3.5 text-indigo-600" />
                        ) : (
                          <PenTool className="w-3.5 h-3.5 text-seal" />
                        )}
                        <span>
                          {isSpeaking
                            ? 'Bấm Micro nói tiếng Trung (hoặc nhập/chỉnh sửa trực tiếp):'
                            : 'Nhập câu trả lời bằng chữ Hán:'}
                        </span>
                      </div>
                      {isSpeaking && !rev && (
                        <button
                          type="button"
                          onClick={() => toggleExamMic(q.id)}
                          className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-[11px] font-bold transition ${
                            recordingQId === q.id
                              ? 'bg-seal text-white animate-pulse'
                              : 'bg-lacquer text-white hover:opacity-90'
                          }`}
                        >
                          {recordingQId === q.id ? <MicOff className="w-3 h-3" /> : <Mic className="w-3 h-3 text-amber-300" />}
                          {recordingQId === q.id ? 'Đang nghe... (Bấm dừng)' : 'Ghi âm trả lời'}
                        </button>
                      )}
                    </div>
                    <textarea
                      rows={3}
                      disabled={Boolean(rev)}
                      value={typeof picked === 'string' ? picked : ''}
                      onChange={(e) =>
                        setAnswers((prev) => ({ ...prev, [String(q.id)]: e.target.value }))
                      }
                      placeholder={
                        isSpeaking
                          ? 'Bấm "Ghi âm trả lời" để thu giọng nói tiếng Trung hoặc gõ câu trả lời tại đây...'
                          : 'Gõ chữ Hán / câu hoàn chỉnh hoặc đoạn văn tại đây...'
                      }
                      className="w-full px-4 py-3 rounded-2xl border border-black/10 bg-white text-base sm:text-sm font-han focus:outline-none focus:border-seal disabled:bg-xuan"
                    />
                    {rev && (
                      <div className="p-3 rounded-2xl bg-white border border-black/10 text-xs space-y-1.5">
                        <div className="flex items-center gap-1.5 font-extrabold">
                          {rev.isCorrect ? (
                            <span className="inline-flex items-center gap-1 text-celadon">
                              <CheckCircle2 className="w-4 h-4" /> Đạt yêu cầu
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-seal">
                              <XCircle className="w-4 h-4" /> Cần xem lại đáp án mẫu
                            </span>
                          )}
                        </div>
                        {rev.referenceAnswer && (
                          <div className="text-ink font-han">
                            <b className="font-sans text-gold">Đáp án tham khảo:</b>{' '}
                            {rev.referenceAnswer}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="grid sm:grid-cols-2 gap-2.5">
                    {(q.options as string[]).map((opt, idx) => {
                      const optImg = optionImages[idx];
                      let cls = 'bg-white border-black/10 hover:border-seal';
                      if (rev) {
                        if (idx === rev.correctIndex)
                          cls = 'bg-celadon-soft border-celadon text-celadon font-bold';
                        else if (picked === idx)
                          cls = 'bg-seal-soft border-seal text-seal font-bold';
                      } else if (picked === idx) {
                        cls = 'bg-seal-soft border-seal text-seal font-bold';
                      }
                      return (
                        <button
                          key={idx}
                          type="button"
                          disabled={Boolean(rev)}
                          onClick={() => setAnswers((prev) => ({ ...prev, [String(q.id)]: idx }))}
                          className={`min-h-[44px] p-3 rounded-xl border text-left text-xs transition font-han space-y-2 ${cls}`}
                        >
                          {optImg && (
                            <img
                              src={optImg}
                              loading="lazy"
                              alt={opt}
                              className="h-28 w-full object-contain rounded-lg bg-white border border-black/5"
                            />
                          )}
                          <div>{opt}</div>
                        </button>
                      );
                    })}
                  </div>
                )}

                {rev && (
                  <div className="mt-3 p-3 rounded-xl bg-xuan border border-black/5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="leading-relaxed">
                      <b>Giải thích:</b> {rev.explain}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const userAns = typeof picked === 'string' && picked.trim() ? `\nBài làm của tôi: ${picked}` : '';
                        askCopilot(
                          isSpeaking
                            ? `Hãy chấm, nhận xét phát âm/diễn đạt và gợi ý câu trả lời hay hơn cho câu Thi Nói HSK 3.0 sau:\nĐề bài: ${q.prompt}${userAns}\nCâu mẫu: ${rev.referenceAnswer || ''}`
                            : isWriting
                            ? `Hãy chấm, nhận xét và sửa lỗi chi tiết cho câu Viết HSK sau:\nĐề bài: ${q.prompt}${userAns}\nĐáp án mẫu: ${rev.referenceAnswer || ''}`
                            : `Giải thích sâu câu HSK: ${q.prompt}`
                        );
                      }}
                      className="inline-flex items-center gap-1 text-indigo-600 font-bold hover:underline shrink-0"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      {isSpeaking
                        ? 'Nhờ AI Copilot nhận xét câu Nói'
                        : isWriting
                        ? 'Nhờ AI Copilot chấm & sửa bài viết'
                        : 'Hỏi AI Copilot'}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="hidden lg:block lg:col-span-4 luminous-card rounded-3xl p-5 sticky top-20">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-extrabold text-ink">Ma trận câu hỏi</h3>
            <span className="text-[11px] font-mono font-bold text-muted">
              {answeredCount}/{questions.length}
            </span>
          </div>
          <div className="grid grid-cols-5 gap-2 mb-4 max-h-[420px] overflow-y-auto pr-1">
            {questions.map((q) => {
              let cls = 'bg-xuan text-muted border border-black/5 hover:border-seal';
              if (reviewData) {
                const rev = reviewMap.get(q.id);
                cls = rev?.isCorrect ? 'bg-celadon text-white' : 'bg-seal text-white';
              } else if (flags[q.orderIndex]) {
                cls = 'bg-gold-soft text-gold border border-gold';
              } else if (isQuestionAnswered(answers[String(q.id)])) {
                cls = 'bg-celadon text-white';
              }
              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => scrollToQuestion(q)}
                  className={`h-9 rounded-xl font-mono text-xs font-bold flex items-center justify-center transition ${cls}`}
                >
                  {q.orderIndex}
                </button>
              );
            })}
          </div>
          <div className="text-[11px] text-muted space-y-1">
            <div className="flex items-center gap-2">
              <span className="w-3 h-3 rounded bg-celadon inline-block" /> Đã trả lời
            </div>
            <div className="flex items-center gap-2">
              <span className="w-3 h-3 rounded bg-gold-soft border border-gold inline-block" /> Gắn cờ xem lại
            </div>
            <div className="text-[10px] text-muted pt-1">
              Nhấn vào ô số để cuộn nhanh tới câu hỏi tương ứng.
            </div>
          </div>
        </div>
      </div>

      {/* Mobile Question Matrix Bottom Sheet (< lg) */}
      {mobileMatrixOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 bg-lacquer/50 backdrop-blur-sm flex items-end"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileMatrixOpen(false);
          }}
        >
          <div className="w-full bg-xuan rounded-t-3xl p-5 max-h-[75vh] flex flex-col shadow-2xl safe-bottom fade-in">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h3 className="text-sm font-extrabold text-ink">Ma trận câu hỏi</h3>
                <p className="text-[11px] text-muted">
                  Đã làm {answeredCount}/{questions.length} câu • Chạm số để nhảy nhanh
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMobileMatrixOpen(false)}
                className="p-2 rounded-xl bg-white border border-black/10 text-muted"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-6 gap-2 overflow-y-auto pr-1 pb-2">
              {questions.map((q) => {
                let cls = 'bg-white text-muted border border-black/10';
                if (reviewData) {
                  const rev = reviewMap.get(q.id);
                  cls = rev?.isCorrect ? 'bg-celadon text-white' : 'bg-seal text-white';
                } else if (flags[q.orderIndex]) {
                  cls = 'bg-gold-soft text-gold border border-gold';
                } else if (isQuestionAnswered(answers[String(q.id)])) {
                  cls = 'bg-celadon text-white';
                }
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => {
                      setMobileMatrixOpen(false);
                      scrollToQuestion(q);
                    }}
                    className={`h-10 rounded-xl font-mono text-xs font-bold flex items-center justify-center ${cls}`}
                  >
                    {q.orderIndex}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
      {/* Exit mid-exam confirmation dialog */}
      {exitConfirmOpen && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setExitConfirmOpen(false);
          }}
          className="fixed inset-0 z-50 bg-lacquer/50 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-sm bg-white rounded-3xl p-5 shadow-2xl border border-black/10 space-y-4 fade-in">
            <h3 className="text-base font-extrabold text-ink">Thoát khỏi bài thi đang làm?</h3>
            <p className="text-xs text-muted leading-relaxed">
              Bạn đã trả lời <b>{answeredCount}/{questions.length} câu</b>. Nếu thoát ngay bây giờ, các câu trả lời chưa nộp sẽ bị hủy.
            </p>
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setExitConfirmOpen(false)}
                className="flex-1 py-2.5 rounded-xl bg-xuan text-ink text-xs font-bold"
              >
                Tiếp tục làm bài
              </button>
              <button
                type="button"
                onClick={() => {
                  setExitConfirmOpen(false);
                  setMobileMatrixOpen(false);
                  setActiveExam(null);
                }}
                className="flex-1 py-2.5 rounded-xl seal-stamp text-white text-xs font-bold"
              >
                Vẫn thoát
              </button>
            </div>
          </div>
        </div>
      )}
    </Layout>
  );
}
