import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  MessageSquareHeart,
  Sparkles,
  Volume2,
  X
} from 'lucide-react';
import { Layout } from '../components/Layout';
import { LearnerAiProfileData, LearnerAiProfilePanel } from '../components/LearnerAiProfilePanel';
import { PlacementTestModal } from '../components/PlacementTestModal';
import { apiFetch, apiFetchCached, getCachedApi, invalidateApiCache } from '../lib/api';
import { speakChinese } from '../lib/speech';
import { useApp } from '../context/AppContext';

interface RoadmapStage {
  id: number;
  weekLabel: string;
  title: string;
  status: 'done' | 'active' | 'upcoming';
  aiReason: string;
  lessonsJson: string[];
  targetScreen: string;
  ctaLabel: string;
  isAiGenerated: boolean;
}

interface DailyLog {
  id: number;
  dayNumber: number;
  topic: string;
  userResponse: string;
  score: number;
  issue: string;
  correction: string;
  actionTaken: string;
}

interface RoadmapData {
  user: { name: string; currentLevel: string; targetLevel: string; streak: number; dailyGoalPct: number };
  todayPrompt: {
    topic: string;
    targetWeakness?: string;
    isAiGenerated?: boolean;
    aiPromptHanzi: string;
    aiPromptPinyin: string;
    aiPromptVi: string;
    sampleWeak: string;
    sampleGood: string;
  };
  stages: RoadmapStage[];
  logs: DailyLog[];
  aiProfile?: LearnerAiProfileData;
}

export function RoadmapPage() {
  const initialRoadmap = getCachedApi<RoadmapData>('/roadmap');
  const initialPresets = getCachedApi<{ presets: Record<string, any> }>('/roadmap/presets')?.presets ?? null;
  const { notify, refreshStreak, refreshUser } = useApp();
  const [mode, setMode] = useState<'mine' | 'beginner' | 'hsk2' | 'hsk3'>('mine');
  const [data, setData] = useState<RoadmapData | null>(initialRoadmap);
  const [presets, setPresets] = useState<Record<string, any> | null>(initialPresets);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [placementOpen, setPlacementOpen] = useState(false);
  const [showProfileDetail, setShowProfileDetail] = useState(false);
  const [checkinInput, setCheckinInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [lastEval, setLastEval] = useState<any>(null);

  const loadPresets = async (force = false) => {
    try {
      const presetRes = await apiFetchCached<{ presets: Record<string, any> }>('/roadmap/presets', {
        ttlMs: 300_000,
        force
      });
      setPresets(presetRes.presets);
    } catch {
      // non-blocking
    }
  };

  const loadMine = async (force = false) => {
    setLoadError(null);
    try {
      const mine = await apiFetchCached<RoadmapData>('/roadmap', { force });
      setData(mine);
    } catch (err: any) {
      const msg = err?.message || 'Không thể tải lộ trình học AI.';
      setLoadError(msg);
      if (data) notify(msg, 'warn');
    }
  };

  useEffect(() => {
    void loadMine(Boolean(initialRoadmap));
    void loadPresets(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (mode !== 'mine' && !presets) {
      void loadPresets(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, presets]);

  const handleCheckin = async () => {
    if (!checkinInput.trim()) return;
    setSubmitting(true);
    try {
      const res = await apiFetch<{ evaluation: any; log: DailyLog; newStage: RoadmapStage }>('/roadmap/checkin', {
        method: 'POST',
        body: JSON.stringify({ userResponse: checkinInput })
      });
      setLastEval(res.evaluation);
      setCheckinInput('');
      notify('AI đã chấm bài & cập nhật lộ trình mới!', 'ai');
      await Promise.all([loadMine(true), refreshStreak()]);
    } catch (err: any) {
      notify(err.message || 'Lỗi khi gửi bài giao tiếp AI', 'warn');
    } finally {
      setSubmitting(false);
    }
  };

  const toggleStageDone = async (st: RoadmapStage) => {
    const nextStatus = st.status === 'done' ? 'active' : 'done';
    await apiFetch(`/roadmap/stages/${st.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: nextStatus })
    });
    notify(nextStatus === 'done' ? 'Đã hoàn thành chặng học!' : 'Đã mở lại chặng học.', 'success');
    await loadMine(true);
  };

  const handleDismissError = async (code: string) => {
    try {
      const res = await apiFetch<{ profile: LearnerAiProfileData }>('/ai/profile/dismiss-error', {
        method: 'POST',
        body: JSON.stringify({ code })
      });
      setData((prev) => (prev ? { ...prev, aiProfile: res.profile } : prev));
      notify('Đã đánh dấu nắm vững điểm này!', 'success');
    } catch (err: any) {
      notify(err.message || 'Cập nhật thất bại.', 'warn');
    }
  };

  if (!data) {
    return (
      <Layout>
        <div className="luminous-card rounded-3xl p-10 text-center space-y-3">
          <div className="text-sm font-semibold text-muted">
            {loadError ? loadError : 'Đang tải lộ trình học AI...'}
          </div>
          {loadError && (
            <button
              type="button"
              onClick={() => void loadMine(true)}
              className="px-4 py-2 rounded-xl bg-lacquer text-white text-xs font-bold shadow-sm hover:opacity-90"
            >
              Thử lại
            </button>
          )}
        </div>
      </Layout>
    );
  }

  const viewingPreset = mode !== 'mine' && presets ? presets[mode] : null;
  const activeStages: RoadmapStage[] = viewingPreset ? viewingPreset.stages : data.stages;
  const doneCount = activeStages.filter((s) => s.status === 'done').length;
  const progressPct = activeStages.length > 0 ? Math.round((doneCount / activeStages.length) * 100) : 0;
  const profile = data.aiProfile;
  const topErrors = profile?.recurringErrorsJson?.slice(0, 3) || [];

  return (
    <Layout>
      <div className="space-y-5 fade-in">
        {/* 1. Compact Header + Progress Bar + Controls */}
        <div className="luminous-card rounded-3xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-2 min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg sm:text-xl font-extrabold text-ink">
                {viewingPreset ? `Lộ trình mẫu · ${viewingPreset.badge}` : 'Lộ trình học của bạn'}
              </h1>
              <span className="px-2.5 py-0.5 rounded-full bg-seal-soft text-seal text-xs font-extrabold">
                {viewingPreset
                  ? `${viewingPreset.currentLevel} → ${viewingPreset.targetLevel}`
                  : `${data.user.currentLevel} → ${data.user.targetLevel}`}
              </span>
              {mode === 'mine' && profile && (
                <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 text-[11px] font-bold">
                  {profile.levelLabel}
                </span>
              )}
            </div>

            <div className="flex items-center gap-3 max-w-md">
              <div className="flex-1 h-2 rounded-full bg-black/5 overflow-hidden">
                <div
                  className="h-full rounded-full bg-celadon transition-all duration-500"
                  style={{ width: `${viewingPreset ? viewingPreset.progressPct : progressPct}%` }}
                />
              </div>
              <span className="text-xs font-bold text-muted tabular-nums shrink-0">
                {doneCount}/{activeStages.length} chặng
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <select
              value={mode}
              onChange={(e) => setMode(e.target.value as any)}
              aria-label="Chọn lộ trình hiển thị"
              className="px-3 py-2 rounded-xl bg-white border border-black/10 text-xs font-bold text-ink focus:outline-none focus:border-seal cursor-pointer"
            >
              <option value="mine">Lộ trình của tôi ({data.user.currentLevel})</option>
              <option value="beginner">Xem mẫu: Mới bắt đầu (HSK 0→1)</option>
              <option value="hsk2">Xem mẫu: Trung sơ cấp (HSK 2→3)</option>
              <option value="hsk3">Xem mẫu: Trung cấp (HSK 3→4)</option>
            </select>

            <button
              type="button"
              onClick={() => setPlacementOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl ai-aura text-white text-xs font-bold shadow-sm hover:opacity-95 transition"
            >
              <ClipboardCheck className="w-4 h-4" />
              <span>Đánh giá trình độ</span>
            </button>
          </div>
        </div>

        {/* 2. Compact Competency & Weak-Points Strip (1 glance, expandable on demand) */}
        {mode === 'mine' && profile && (
          <div className="luminous-card rounded-3xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 flex-1 min-w-0">
                {[
                  { label: 'Từ vựng', val: profile.vocabScore, bar: 'bg-celadon' },
                  { label: 'Ngữ pháp', val: profile.grammarScore, bar: 'bg-seal' },
                  { label: 'Lưu loát', val: profile.fluencyScore, bar: 'bg-indigo-600' },
                  { label: 'Tự nhiên', val: profile.naturalnessScore, bar: 'bg-gold' }
                ].map((m) => (
                  <div key={m.label} className="px-3 py-2 rounded-2xl bg-xuan border border-black/5 space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-bold text-muted">{m.label}</span>
                      <span className="font-extrabold text-ink tabular-nums">{m.val}</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-black/5 overflow-hidden">
                      <div className={`h-full rounded-full ${m.bar}`} style={{ width: `${m.val}%` }} />
                    </div>
                  </div>
                ))}
              </div>

              <button
                type="button"
                onClick={() => setShowProfileDetail((v) => !v)}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-white border border-black/10 hover:border-indigo-400 text-xs font-bold text-muted hover:text-indigo-600 transition shrink-0"
              >
                <span>{showProfileDetail ? 'Thu gọn' : 'Chi tiết'}</span>
                {showProfileDetail ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
            </div>

            {topErrors.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-black/5 text-xs">
                <span className="text-[11px] font-extrabold text-seal mr-1">Cần ôn ngay:</span>
                {topErrors.map((err) => (
                  <div
                    key={err.code}
                    className="inline-flex items-center rounded-full bg-seal-soft/75 border border-seal/20 overflow-hidden"
                  >
                    <Link
                      to={err.deepLink || '/grammar'}
                      className="inline-flex items-center gap-1.5 pl-3 pr-2 py-1 text-[11px] font-bold text-ink hover:text-seal transition"
                    >
                      <span>{err.topic}</span>
                      <span className="text-seal font-extrabold tabular-nums">×{err.count}</span>
                    </Link>
                    <button
                      type="button"
                      onClick={() => void handleDismissError(err.code)}
                      title="Đánh dấu đã nắm vững"
                      className="px-2 py-1 text-muted hover:bg-celadon hover:text-white transition border-l border-seal/15"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Optional Expanded Detailed AI Profile */}
        {mode === 'mine' && profile && showProfileDetail && (
          <LearnerAiProfilePanel profile={profile} onDismissError={handleDismissError} />
        )}

        {/* 3. Main 2-Column Workspace: Roadmap Timeline (Left 8) + Daily Quick Practice (Right 4) */}
        <div className="grid lg:grid-cols-12 gap-5 items-start">
          {/* LEFT 8 COLS (Full width when previewing preset): Clean Visual Roadmap Timeline */}
          <div className={`${mode === 'mine' ? 'lg:col-span-8' : 'lg:col-span-12'} space-y-3`}>
            <div className="flex items-center justify-between px-1">
              <h2 className="text-sm font-extrabold text-ink">Các chặng học theo thứ tự ưu tiên</h2>
              <span className="text-[11px] font-semibold text-muted">
                Làm bài thi / viết / hội thoại sẽ tự cập nhật chặng mới
              </span>
            </div>

            {activeStages.map((st, idx) => {
              const lessons: string[] = Array.isArray(st.lessonsJson) ? st.lessonsJson : (st as any).lessons || [];
              const isAiNew = Boolean(st.isAiGenerated);
              const isDone = st.status === 'done';
              const isActive = st.status === 'active';

              return (
                <div
                  key={st.id || idx}
                  className={`rounded-3xl p-4 sm:p-5 transition ${
                    isDone
                      ? 'luminous-card opacity-75 hover:opacity-100'
                      : isAiNew
                      ? 'ai-border-card border-2 border-indigo-300'
                      : isActive
                      ? 'luminous-card ring-2 ring-seal/25'
                      : 'luminous-card'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <span
                        className={`w-8 h-8 rounded-xl text-xs font-extrabold flex items-center justify-center shrink-0 mt-0.5 tabular-nums ${
                          isDone
                            ? 'bg-celadon text-white'
                            : isAiNew
                            ? 'ai-aura text-white'
                            : isActive
                            ? 'seal-stamp text-white'
                            : 'bg-xuan border border-black/10 text-muted'
                        }`}
                      >
                        {isDone ? <Check className="w-4 h-4" /> : idx + 1}
                      </span>

                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[10px] font-extrabold uppercase tracking-wide text-muted">
                            {st.weekLabel}
                          </span>
                          {isAiNew && (
                            <span className="px-2 py-0.5 rounded-full ai-aura text-white text-[9px] font-extrabold">
                              AI Ưu tiên
                            </span>
                          )}
                          {isDone && (
                            <span className="px-2 py-0.5 rounded-full bg-celadon-soft text-celadon text-[9px] font-extrabold">
                              Đã xong
                            </span>
                          )}
                        </div>
                        <h3 className={`text-sm sm:text-base font-extrabold leading-snug ${isDone ? 'text-muted line-through' : 'text-ink'}`}>
                          {st.title}
                        </h3>
                        {st.aiReason && (
                          <p className="text-xs text-muted leading-relaxed line-clamp-2">{st.aiReason}</p>
                        )}
                      </div>
                    </div>

                    {mode === 'mine' && (
                      <button
                        type="button"
                        onClick={() => void toggleStageDone(st)}
                        title={isDone ? 'Mở lại chặng này' : 'Đánh dấu hoàn thành'}
                        className={`px-2.5 py-1 rounded-xl text-[11px] font-bold shrink-0 transition ${
                          isDone
                            ? 'bg-celadon-soft text-celadon hover:bg-celadon hover:text-white'
                            : 'bg-xuan border border-black/10 text-muted hover:text-celadon hover:border-celadon'
                        }`}
                      >
                        {isDone ? '✓ Xong' : 'Đánh dấu xong'}
                      </button>
                    )}
                  </div>

                  {/* Compact Lesson Tags + Action CTA on one clean row */}
                  <div className="mt-3.5 pt-3 border-t border-black/5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 pl-11">
                    <div className="flex flex-wrap gap-1.5">
                      {lessons.slice(0, 3).map((ls) => (
                        <span
                          key={ls}
                          className="px-2.5 py-1 rounded-lg bg-xuan border border-black/5 text-[11px] font-semibold text-ink"
                        >
                          {ls}
                        </span>
                      ))}
                    </div>

                    <Link
                      to={st.targetScreen || '/dashboard'}
                      className={`px-4 py-2 rounded-xl text-xs font-bold shrink-0 self-start sm:self-center transition ${
                        isDone
                          ? 'bg-white border border-black/10 text-muted hover:text-ink'
                          : isAiNew
                          ? 'ai-aura text-white shadow-sm hover:opacity-95'
                          : isActive
                          ? 'bg-lacquer text-white hover:opacity-90'
                          : 'bg-white border border-black/10 text-ink hover:border-seal'
                      }`}
                    >
                      {st.ctaLabel || 'Học ngay'}
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>

          {/* RIGHT 4 COLS: Compact Daily Check-in + Recent 3 Scores */}
          {mode === 'mine' && (
            <div className="lg:col-span-4 space-y-4 sticky top-20">
              <div className="ai-border-card rounded-3xl p-4 sm:p-5 space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-xl ai-aura text-white flex items-center justify-center shrink-0">
                      <MessageSquareHeart className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-xs sm:text-sm font-extrabold text-ink">Thử thách hôm nay</h3>
                      <div className="text-[10px] font-semibold text-muted">{data.todayPrompt.topic}</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => speakChinese(data.todayPrompt.aiPromptHanzi)}
                    title="Nghe câu hỏi"
                    className="p-2 rounded-xl bg-celadon-soft text-celadon hover:bg-celadon hover:text-white transition shrink-0"
                  >
                    <Volume2 className="w-4 h-4" />
                  </button>
                </div>

                <div className="p-3.5 rounded-2xl bg-xuan border border-black/5 space-y-1">
                  <div className="font-han text-base font-bold text-ink leading-snug">
                    {data.todayPrompt.aiPromptHanzi}
                  </div>
                  <div className="pinyin-text text-[11px] text-seal font-semibold">
                    {data.todayPrompt.aiPromptPinyin}
                  </div>
                  <div className="text-xs text-muted">{data.todayPrompt.aiPromptVi}</div>
                </div>

                <div className="space-y-2">
                  <input
                    value={checkinInput}
                    onChange={(e) => setCheckinInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && checkinInput.trim() && !submitting) {
                        void handleCheckin();
                      }
                    }}
                    placeholder="Gõ câu trả lời tiếng Trung..."
                    className="w-full px-3.5 py-2.5 rounded-xl border border-black/10 bg-white font-han text-sm focus:outline-none focus:border-indigo-500"
                  />
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setCheckinInput(data.todayPrompt.sampleGood)}
                        className="font-bold text-celadon hover:underline"
                      >
                        Điền mẫu tốt
                      </button>
                      <span className="text-black/20">·</span>
                      <button
                        type="button"
                        onClick={() => setCheckinInput(data.todayPrompt.sampleWeak)}
                        className="font-bold text-muted hover:text-seal hover:underline"
                      >
                        Thử câu lỗi
                      </button>
                    </div>

                    <button
                      type="button"
                      disabled={submitting || !checkinInput.trim()}
                      onClick={() => void handleCheckin()}
                      className="px-3.5 py-2 rounded-xl ai-aura text-white text-xs font-bold shadow-sm inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      {submitting ? 'Đang chấm...' : 'Gửi AI'}
                    </button>
                  </div>
                </div>

                {lastEval && (
                  <div className="p-3.5 rounded-2xl bg-white border border-indigo-200 space-y-1.5 fade-in text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-extrabold text-indigo-600">Kết quả AI</span>
                      <span className="px-2 py-0.5 rounded-lg bg-celadon-soft text-celadon font-extrabold tabular-nums">
                        {lastEval.score}/10
                      </span>
                    </div>
                    <p className="text-ink leading-relaxed">{lastEval.issue}</p>
                    <p className="text-celadon font-semibold leading-relaxed">✓ {lastEval.correction}</p>
                  </div>
                )}
              </div>

              {data.logs.length > 0 && (
                <div className="luminous-card rounded-3xl p-4 space-y-2.5">
                  <h3 className="text-xs font-extrabold text-ink px-1">Lịch sử gần đây</h3>
                  <div className="space-y-2">
                    {data.logs.slice(0, 3).map((lg) => (
                      <div key={lg.id} className="p-3 rounded-2xl bg-xuan border border-black/5 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-ink truncate">
                            Ngày {lg.dayNumber} · {lg.topic}
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-celadon-soft text-celadon text-[11px] font-extrabold tabular-nums shrink-0">
                            {lg.score}/10
                          </span>
                        </div>
                        <div className="text-[11px] text-indigo-600 font-semibold line-clamp-1">
                          {lg.actionTaken}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <PlacementTestModal
        open={placementOpen}
        mode="roadmap"
        onClose={() => setPlacementOpen(false)}
        onComplete={({ result }) => {
          setMode('mine');
          invalidateApiCache(['/roadmap', '/dashboard', '/streak']);
          notify(
            `AI xác định trình độ ${result.detectedLevel} (${result.score}/${result.total} câu) và đã cập nhật lộ trình!`,
            'ai'
          );
          void Promise.all([loadMine(true), refreshUser(), refreshStreak()]);
        }}
      />
    </Layout>
  );
}
