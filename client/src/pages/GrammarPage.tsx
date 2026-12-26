import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Search, Sparkles, Volume2 } from 'lucide-react';
import { Layout } from '../components/Layout';
import { useApp } from '../context/AppContext';
import { apiFetch, apiFetchCached, getCachedApi } from '../lib/api';
import { speakChinese } from '../lib/speech';

interface GrammarLesson {
  id: number;
  slug: string;
  title: string;
  hskLevel: number;
  summary: string;
  formula: string;
  notesJson: string[];
  examplesJson: Array<{ hanzi: string; pinyin: string; vi: string }>;
  quizzesJson: Array<{ q: string; options: string[]; answer: number; explain: string }>;
  completed: boolean;
  score: number;
}

export function GrammarPage() {
  const initialGrammar = getCachedApi<{ lessons: GrammarLesson[] }>('/grammar')?.lessons ?? [];
  const { askCopilot, notify, refreshStreak } = useApp();
  const [searchParams] = useSearchParams();
  const initialQuery = searchParams.get('q') || '';
  const [lessons, setLessons] = useState<GrammarLesson[]>(initialGrammar);
  const [loading, setLoading] = useState(initialGrammar.length === 0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [hskFilter, setHskFilter] = useState<number | 'ALL'>('ALL');
  const [search, setSearch] = useState(initialQuery);
  const [selectedId, setSelectedId] = useState<number | null>(() => initialGrammar[0]?.id ?? null);
  const [mobileView, setMobileView] = useState<'lesson' | 'list'>('lesson');
  const [picked, setPicked] = useState<Record<number, number>>({});
  const [quizResult, setQuizResult] = useState<{ score: number; total: number } | null>(null);

  useEffect(() => {
    const qParam = searchParams.get('q');
    if (qParam !== null) {
      setSearch(qParam);
      setHskFilter('ALL');
      setMobileView('lesson');
    }
  }, [searchParams]);

  const loadGrammar = async (force = false) => {
    setLoadError(null);
    if (lessons.length === 0) setLoading(true);
    try {
      const res = await apiFetchCached<{ lessons: GrammarLesson[] }>('/grammar', { ttlMs: 60_000, force });
      setLessons(res.lessons);
      setSelectedId((prev) => prev ?? res.lessons[0]?.id ?? null);
    } catch (err: any) {
      const msg = err?.message || 'Không thể tải giáo trình ngữ pháp.';
      setLoadError(msg);
      if (lessons.length > 0) notify(msg, 'warn');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadGrammar(initialGrammar.length > 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const countsByLevel = useMemo(() => {
    const map: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    for (const g of lessons) {
      map[g.hskLevel] = (map[g.hskLevel] || 0) + 1;
    }
    return map;
  }, [lessons]);

  const filteredLessons = useMemo(() => {
    const q = search.trim().toLowerCase();
    return lessons.filter((g) => {
      if (hskFilter !== 'ALL' && g.hskLevel !== hskFilter) return false;
      if (q) {
        return (
          g.title.toLowerCase().includes(q) ||
          g.formula.toLowerCase().includes(q) ||
          g.summary.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [lessons, hskFilter, search]);

  useEffect(() => {
    if (filteredLessons.length > 0 && !filteredLessons.some((l) => l.id === selectedId)) {
      setSelectedId(filteredLessons[0].id);
      setPicked({});
      setQuizResult(null);
    }
  }, [filteredLessons, selectedId]);

  const lesson =
    filteredLessons.find((l) => l.id === selectedId) || filteredLessons[0] || lessons[0];
  const lessonIdx = lesson ? filteredLessons.findIndex((l) => l.id === lesson.id) : -1;

  const selectLessonByIndex = (idx: number) => {
    const next = filteredLessons[idx];
    if (!next) return;
    setSelectedId(next.id);
    setPicked({});
    setQuizResult(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSubmitQuiz = async () => {
    if (!lesson) return;
    const answers = lesson.quizzesJson.map((_, idx) => picked[idx] ?? -1);
    const res = await apiFetch<{
      score: number;
      total: number;
      roadmapAdjusted?: { action: 'created' | 'updated' | 'completed'; title: string } | null;
    }>(`/grammar/${lesson.id}/quiz`, {
      method: 'POST',
      body: JSON.stringify({ answers })
    });
    setQuizResult(res);
    setLessons((prev) =>
      prev.map((l) =>
        l.id === lesson.id ? { ...l, completed: res.score === res.total, score: res.score } : l
      )
    );
    notify(`Bạn đạt ${res.score}/${res.total} câu Mini-Quiz!`, 'success');
    if (res.roadmapAdjusted) {
      notify(
        res.roadmapAdjusted.action === 'completed'
          ? `Chúc mừng! AI đã đánh dấu hoàn thành chặng "${res.roadmapAdjusted.title}" trên Lộ trình!`
          : `AI đã tự động đưa bài ôn này lên đầu Lộ trình: "${res.roadmapAdjusted.title}"`,
        'ai'
      );
    }
    refreshStreak();
  };

  if (lessons.length === 0) {
    return (
      <Layout>
        <div className="luminous-card rounded-3xl p-10 text-center space-y-3">
          <div className="text-sm text-muted">
            {loading ? 'Đang tải giáo trình ngữ pháp HSK 1–5...' : loadError || 'Chưa có dữ liệu ngữ pháp.'}
          </div>
          {!loading && (
            <button
              type="button"
              onClick={() => void loadGrammar(true)}
              className="px-4 py-2 rounded-xl bg-lacquer text-white text-xs font-bold shadow-sm hover:opacity-90"
            >
              Thử lại
            </button>
          )}
        </div>
      </Layout>
    );
  }

  return (
    <Layout>
      {/* Mobile View Switcher (< lg) */}
      <div className="lg:hidden space-y-2.5 mb-3.5">
        <div className="grid grid-cols-2 gap-1.5 p-1.5 rounded-2xl luminous-card">
          <button
            type="button"
            onClick={() => setMobileView('lesson')}
            className={`py-2.5 rounded-xl text-xs font-extrabold transition ${
              mobileView === 'lesson' ? 'bg-lacquer text-white shadow-sm' : 'text-muted'
            }`}
          >
            Bài giảng chi tiết
          </button>
          <button
            type="button"
            onClick={() => setMobileView('list')}
            className={`py-2.5 rounded-xl text-xs font-extrabold transition ${
              mobileView === 'list' ? 'bg-lacquer text-white shadow-sm' : 'text-muted'
            }`}
          >
            Mục lục ({filteredLessons.length})
          </button>
        </div>

        {/* Mobile Quick HSK Filter directly in lesson view */}
        {mobileView === 'lesson' && (
          <div className="flex flex-nowrap overflow-x-auto no-scrollbar gap-1.5 pb-0.5">
            {(['ALL', 1, 2, 3, 4, 5] as const).map((lv) => {
              const active = hskFilter === lv;
              return (
                <button
                  key={String(lv)}
                  type="button"
                  onClick={() => setHskFilter(lv)}
                  className={`px-3 py-1.5 rounded-xl text-[11px] font-bold whitespace-nowrap shrink-0 transition ${
                    active
                      ? 'bg-lacquer text-white shadow-sm'
                      : 'bg-white/90 border border-black/10 text-muted'
                  }`}
                >
                  {lv === 'ALL' ? 'Tất cả' : `HSK ${lv}`}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="grid lg:grid-cols-12 gap-5 lg:gap-6 items-start">
        {/* Left Navigation & Filters */}
        <div
          className={`lg:col-span-4 luminous-card rounded-3xl p-4 space-y-3 ${
            mobileView === 'list' ? 'block' : 'hidden lg:block'
          }`}
        >
          <div className="flex items-center justify-between px-1">
            <span className="text-[10px] font-bold uppercase tracking-widest text-muted">
              Ngữ pháp theo khung HSK 3.0 (1–5)
            </span>
            <span className="text-[11px] tabular-nums font-bold text-seal">
              Hiển thị {filteredLessons.length} chủ điểm
            </span>
          </div>

          {/* Search Input */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-muted absolute left-3 top-2.5" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm cấu trúc, công thức, chữ Hán..."
              className="w-full pl-8 pr-3 py-2.5 sm:py-2 rounded-xl border border-black/10 bg-white text-base sm:text-xs font-han focus:outline-none focus:border-seal"
            />
          </div>

          {/* HSK 1-5 Filter Pills */}
          <div className="flex flex-nowrap overflow-x-auto no-scrollbar sm:flex-wrap gap-1.5 pb-0.5 sm:pb-0">
            {(['ALL', 1, 2, 3, 4, 5] as const).map((lv) => {
              const cnt = lv === 'ALL' ? lessons.length : countsByLevel[lv] || 0;
              const active = hskFilter === lv;
              return (
                <button
                  key={String(lv)}
                  type="button"
                  onClick={() => setHskFilter(lv)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 sm:py-1 rounded-lg text-[11px] font-bold whitespace-nowrap shrink-0 transition ${
                    active ? 'bg-lacquer text-white' : 'bg-xuan text-muted hover:text-ink'
                  }`}
                >
                  <span>{lv === 'ALL' ? 'Tất cả' : `HSK ${lv}`}</span>
                  <span
                    className={`px-1 rounded text-[9px] font-mono ${
                      active ? 'bg-white/15 text-white' : 'bg-black/5 text-muted'
                    }`}
                  >
                    {cnt}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Scrollable Lesson List */}
          <div className="space-y-2 max-h-[580px] overflow-y-auto pr-1">
            {filteredLessons.map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => {
                  setSelectedId(g.id);
                  setPicked({});
                  setQuizResult(null);
                  setMobileView('lesson');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className={`w-full text-left p-3.5 rounded-2xl border transition ${
                  lesson && g.id === lesson.id
                    ? 'border-seal/35 bg-seal-soft/50 shadow-sm'
                    : 'border-black/5 bg-white/60 hover:bg-white'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="px-2 py-0.5 rounded bg-white border border-black/10 text-[10px] font-bold text-seal">
                    HSK {g.hskLevel}
                  </span>
                  {g.completed && <span className="text-[10px] font-bold text-celadon">✓ Đã xong</span>}
                </div>
                <div className="font-extrabold text-xs sm:text-sm text-ink mt-1.5 line-clamp-2 font-han">
                  {g.title.replace(/^HSK\s*\d+\s*[·\-–—:]\s*/i, '')}
                </div>
                <div className="text-[11px] text-muted mt-0.5 line-clamp-2">{g.summary}</div>
              </button>
            ))}

            {filteredLessons.length === 0 && (
              <div className="text-center py-8 text-xs text-muted">
                Không tìm thấy chủ điểm ngữ pháp phù hợp.
              </div>
            )}
          </div>
        </div>

        {/* Right Detail Panel */}
        <div
          className={`lg:col-span-8 space-y-5 ${
            mobileView === 'lesson' ? 'block' : 'hidden lg:block'
          }`}
        >
          {lesson && (
            <>
              <article className="luminous-card rounded-3xl sm:rounded-[28px] p-4 sm:p-8 space-y-4 sm:space-y-5 min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="px-2 sm:px-2.5 py-1 rounded-md seal-stamp text-white text-[10px] sm:text-[11px] font-bold">
                    HSK {lesson.hskLevel}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      askCopilot(`Tạo thêm 3 ví dụ thực tế dùng ${lesson.title} kèm Pinyin và giải thích`)
                    }
                    className="inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-1.5 rounded-xl ai-aura text-white text-[11px] sm:text-xs font-bold shadow-sm"
                  >
                    <Sparkles className="w-3.5 h-3.5" /> AI tạo thêm ví dụ
                  </button>
                </div>

                <div>
                  <h2 className="text-base sm:text-2xl font-extrabold text-ink font-han leading-snug break-words">
                    {lesson.title.replace(/^HSK\s*\d+\s*[·\-–—:]\s*/i, '')}
                  </h2>
                  <p className="text-xs sm:text-sm text-muted mt-1.5 leading-relaxed">{lesson.summary}</p>
                </div>

                <div className="p-3.5 sm:p-5 rounded-2xl lacquer-panel text-white gold-hairline">
                  <div className="text-[10px] font-bold uppercase tracking-widest text-amber-300 mb-1">
                    Công thức chuẩn
                  </div>
                  <div className="font-semibold text-xs sm:text-base font-han break-words leading-relaxed">{lesson.formula}</div>
                </div>

                <div className="p-4 rounded-2xl bg-seal-soft/70 border border-seal/20 space-y-1.5">
                  <div className="text-xs font-extrabold text-seal flex items-center gap-1.5">
                    <AlertCircle className="w-4 h-4" /> Lưu ý lỗi thường gặp
                  </div>
                  {lesson.notesJson.map((n, idx) => (
                    <div key={idx} className="text-xs text-ink leading-relaxed">
                      • {n}
                    </div>
                  ))}
                </div>

                <div className="space-y-2.5">
                  <div className="text-xs font-bold uppercase tracking-wider text-muted">
                    Ví dụ minh họa
                  </div>
                  {lesson.examplesJson.map((ex, i) => (
                    <div
                      key={i}
                      className="p-4 rounded-2xl bg-xuan border border-black/5 flex items-start justify-between gap-3"
                    >
                      <div className="pinyin-scope">
                        <div className="font-han text-base font-bold text-ink">{ex.hanzi}</div>
                        <div className="pinyin-text text-xs text-seal font-semibold mt-0.5">
                          {ex.pinyin}
                        </div>
                        <div className="text-xs text-muted mt-1">{ex.vi}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          speakChinese(ex.hanzi);
                          notify(`Phát âm: "${ex.hanzi}"`, 'success');
                        }}
                        className="p-2 rounded-xl bg-white border border-black/10 text-celadon hover:bg-celadon-soft shrink-0"
                      >
                        <Volume2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </article>

              <div className="luminous-card rounded-3xl p-4 sm:p-6 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-extrabold text-ink flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-celadon" /> Mini-Quiz thực hành ngay
                  </h3>
                  {quizResult && (
                    <span className="px-3 py-1 rounded-lg bg-celadon-soft text-celadon text-xs font-extrabold">
                      Kết quả: {quizResult.score}/{quizResult.total}
                    </span>
                  )}
                </div>

                {lesson.quizzesJson.map((q, qIdx) => {
                  const chosen = picked[qIdx];
                  const showAns = quizResult !== null;
                  return (
                    <div key={qIdx} className="p-3.5 sm:p-4 rounded-2xl bg-xuan border border-black/5">
                      <div className="text-xs font-bold text-ink mb-3 font-han">
                        {qIdx + 1}. {q.q}
                      </div>
                      <div className="grid sm:grid-cols-2 gap-2">
                        {q.options.map((opt, oIdx) => {
                          let cls = 'bg-white border-black/10 hover:border-seal';
                          if (showAns) {
                            if (oIdx === q.answer)
                              cls = 'bg-celadon-soft border-celadon text-celadon font-bold';
                            else if (oIdx === chosen)
                              cls = 'bg-seal-soft border-seal text-seal font-bold';
                          } else if (chosen === oIdx) {
                            cls = 'bg-seal-soft border-seal text-seal font-bold';
                          }
                          return (
                            <button
                              key={oIdx}
                              type="button"
                              onClick={() => setPicked((prev) => ({ ...prev, [qIdx]: oIdx }))}
                              className={`min-h-[44px] p-3 sm:p-2.5 rounded-xl border text-left text-xs transition font-han ${cls}`}
                            >
                              {opt}
                            </button>
                          );
                        })}
                      </div>
                      {showAns && (
                        <div className="mt-2.5 text-xs p-2.5 rounded-xl bg-white border border-black/5">
                          <b>{chosen === q.answer ? '✅ Chính xác:' : '❌ Chưa đúng:'}</b> {q.explain}
                        </div>
                      )}
                    </div>
                  );
                })}

                <button
                  type="button"
                  onClick={handleSubmitQuiz}
                  className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 rounded-xl seal-stamp text-white text-xs font-bold shadow-sm"
                >
                  Kiểm tra đáp án &amp; Lưu tiến độ
                </button>
              </div>

              {filteredLessons.length > 1 && (
                <div className="lg:hidden grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={lessonIdx <= 0}
                    onClick={() => selectLessonByIndex(lessonIdx - 1)}
                    className="min-h-[44px] px-3.5 py-2.5 rounded-xl bg-white border border-black/10 text-xs font-bold text-ink disabled:opacity-40"
                  >
                    ← Chủ điểm trước
                  </button>
                  <button
                    type="button"
                    disabled={lessonIdx < 0 || lessonIdx >= filteredLessons.length - 1}
                    onClick={() => selectLessonByIndex(lessonIdx + 1)}
                    className="min-h-[44px] px-3.5 py-2.5 rounded-xl bg-white border border-black/10 text-xs font-bold text-ink disabled:opacity-40"
                  >
                    Chủ điểm tiếp →
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </Layout>
  );
}
