import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Award, Clock, Layers, PenTool } from 'lucide-react';
import { Layout } from '../components/Layout';
import { ProgressRingSvg, ShanShuiSvg, SkillRadarSvg } from '../components/ShanShuiSvg';
import { apiFetchCached, getCachedApi } from '../lib/api';

interface DashboardData {
  user: { name: string; currentLevel: string; targetLevel: string; dailyGoalPct: number; streak: number };
  kpis: {
    masteredVocab: number;
    learningVocab?: number;
    totalVocab: number;
    latestExamScore: string;
    latestExamLevel: string;
    writingCount: number;
    avgWritingScore: number | null;
    weeklyMinutesTotal?: number;
    todayMinutes?: number;
    studyHoursWeek: number;
  };
  radarSkills: Array<{ label: string; pct: number }>;
  weeklyStudy: Array<{ dateKey?: string; day: string; isToday?: boolean; mins: number }>;
  recentActivities: Array<{ id: number; title: string; category: string; scoreLabel: string; minutesSpent?: number; createdAt: string }>;
  activeRecommendations: Array<{ id: number; title: string; weekLabel: string; aiReason: string; targetScreen: string }>;
  aiProfile?: {
    estimatedHsk: number;
    levelLabel: string;
    totalAnalyzedTurns: number;
    vocabScore: number;
    grammarScore: number;
    fluencyScore: number;
    naturalnessScore: number;
    memorySummary: string;
    topErrors: Array<{ code: string; topic: string; count: number; deepLink: string; grammarTitle?: string }>;
    strengths: string[];
  };
}

export function DashboardPage() {
  const initialDashboard = getCachedApi<DashboardData>('/dashboard');
  const [data, setData] = useState<DashboardData | null>(initialDashboard);
  const [loading, setLoading] = useState(!initialDashboard);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadDashboard = async (force = false) => {
    setLoadError(null);
    if (!data) setLoading(true);
    try {
      const res = await apiFetchCached<DashboardData>('/dashboard', { force });
      setData(res);
    } catch (err: any) {
      setLoadError(err?.message || 'Không thể tải dữ liệu tổng quan.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadDashboard(Boolean(initialDashboard));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!data) {
    return (
      <Layout>
        <div className="luminous-card rounded-3xl p-10 text-center space-y-3">
          <div className="text-sm font-semibold text-muted">
            {loading ? 'Đang tải dữ liệu học tập...' : loadError || 'Không thể tải dữ liệu học tập.'}
          </div>
          {!loading && (
            <button
              type="button"
              onClick={() => void loadDashboard(true)}
              className="px-4 py-2 rounded-xl bg-lacquer text-white text-xs font-bold shadow-sm hover:opacity-90"
            >
              Thử lại
            </button>
          )}
        </div>
      </Layout>
    );
  }

  const weeklyMinutesTotal =
    data.kpis.weeklyMinutesTotal ?? data.weeklyStudy.reduce((acc, w) => acc + w.mins, 0);
  const maxWeekMins = Math.max(30, ...data.weeklyStudy.map((w) => w.mins));

  const kpis = [
    {
      label: 'Từ vựng đã thuộc',
      val: `${data.kpis.masteredVocab} / ${data.kpis.totalVocab}`,
      sub:
        (data.kpis.learningVocab ?? 0) > 0
          ? `Đang ôn ${data.kpis.learningVocab} từ`
          : 'Đang theo dõi tiến độ',
      icon: Layers,
      cls: 'bg-seal-soft text-seal'
    },
    {
      label: 'Điểm HSK gần nhất',
      val: data.kpis.latestExamScore,
      sub: data.kpis.latestExamLevel,
      icon: Award,
      cls: 'bg-celadon-soft text-celadon'
    },
    {
      label: 'Bài viết AI đã chấm',
      val: `${data.kpis.writingCount} bài`,
      sub:
        data.kpis.writingCount > 0 && data.kpis.avgWritingScore !== null
          ? `TB ${data.kpis.avgWritingScore} / 10`
          : 'Chưa có bài chấm',
      icon: PenTool,
      cls: 'bg-indigo-50 text-indigo-600'
    },
    {
      label: 'Thời gian học tuần',
      val: weeklyMinutesTotal < 60 ? `${weeklyMinutesTotal} phút` : `${data.kpis.studyHoursWeek} giờ`,
      sub: `Chuỗi ${data.user.streak} ngày`,
      icon: Clock,
      cls: 'bg-gold-soft text-gold'
    }
  ];

  return (
    <Layout>
      <div className="lacquer-panel text-white rounded-3xl sm:rounded-[28px] p-4 sm:p-8 mb-5 sm:mb-6 relative overflow-hidden shadow-xl">
        <div className="absolute inset-x-0 bottom-0 h-36 pointer-events-none">
          <ShanShuiSvg dark />
        </div>
        <div className="relative grid lg:grid-cols-12 gap-4 sm:gap-6 items-center">
          <div className="lg:col-span-8 space-y-2.5 sm:space-y-3 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2 sm:px-2.5 py-0.5 rounded-md seal-stamp text-[10px] font-bold">MỤC TIÊU {data.user.targetLevel}</span>
              <span className="text-[11px] sm:text-xs text-slate-300">
                Xin chào, <b className="text-white">{data.user.name}</b>
              </span>
            </div>
            <h1 className="text-lg sm:text-3xl font-extrabold leading-tight">
              Ôn cũ biết mới — Lộ trình <span className="text-amber-300">{data.user.currentLevel}</span> → <span className="text-teal-300">{data.user.targetLevel}</span>
            </h1>
            <div className="inline-flex flex-wrap items-center gap-2 sm:gap-3 px-3 py-2 rounded-2xl bg-white/10 border border-white/10 text-[11px] sm:text-xs">
              <span className="font-serifhan text-sm sm:text-base font-bold text-amber-300">温故知新</span>
              <span className="text-slate-300"><span className="font-pinyin text-amber-100">wēn gù zhī xīn</span> — Ôn lại kiến thức cũ để hiểu điều mới mẻ</span>
            </div>
          </div>
          <div className="lg:col-span-4 flex items-center justify-between lg:justify-end gap-3 sm:gap-5">
            <ProgressRingSvg pct={data.user.dailyGoalPct} valueLabel={`${data.user.dailyGoalPct}%`} subLabel="Hôm nay" color="#14B8A6" />
            <Link to="/vocab" className="px-3.5 sm:px-4 py-2.5 sm:py-3 rounded-2xl seal-stamp text-white text-[11px] sm:text-xs font-bold hover:opacity-95 transition shrink-0">
              Học từ vựng ngay
            </Link>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4 mb-5 sm:mb-6">
        {kpis.map((k) => {
          const Icon = k.icon;
          return (
            <div key={k.label} className="luminous-card rounded-2xl p-3 sm:p-4 min-w-0">
              <div className="flex items-center justify-between gap-1.5 mb-2">
                <span className="text-[11px] sm:text-xs font-semibold text-muted truncate">{k.label}</span>
                <div className={`w-7 h-7 sm:w-8 sm:h-8 rounded-xl ${k.cls} flex items-center justify-center shrink-0`}>
                  <Icon className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                </div>
              </div>
              <div className="text-base sm:text-xl font-extrabold tabular-nums text-ink truncate">{k.val}</div>
              <div className="text-[10px] sm:text-[11px] font-bold text-celadon mt-1 truncate">{k.sub}</div>
            </div>
          );
        })}
      </div>

      <div className="grid lg:grid-cols-12 gap-5">
        <div className="lg:col-span-4 luminous-card rounded-3xl p-5">
          <h3 className="text-sm font-extrabold text-ink mb-2">Radar 5 kỹ năng</h3>
          <SkillRadarSvg stats={data.radarSkills} />
        </div>

        <div className="lg:col-span-4 luminous-card rounded-3xl p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-extrabold text-ink">Thời lượng học 7 ngày</h3>
            <span className="text-xs tabular-nums font-bold text-celadon">
              {weeklyMinutesTotal} phút
            </span>
          </div>
          <div className="flex items-end justify-between gap-2 h-44 pt-4">
            {data.weeklyStudy.map((w) => {
              const barHeight =
                w.mins === 0 ? '4px' : `${Math.max(10, Math.round((w.mins / maxWeekMins) * 100))}%`;
              return (
                <div key={w.dateKey || w.day} className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end">
                  <span className="text-[10px] font-mono text-muted">{w.mins}p</span>
                  <div
                    className={`w-full rounded-t-xl transition-all ${
                      w.mins === 0
                        ? 'bg-black/10 rounded-xl'
                        : w.isToday
                        ? 'bg-seal'
                        : w.mins >= 30
                        ? 'bg-celadon'
                        : 'bg-celadon/45'
                    }`}
                    style={{ height: barHeight }}
                  />
                  <span className={`text-[11px] font-bold ${w.isToday ? 'text-seal' : 'text-ink'}`}>
                    {w.day}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-4 luminous-card rounded-3xl p-5">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-extrabold text-ink">Hoạt động gần đây</h3>
            <Link to="/hsk" className="text-xs font-bold text-seal hover:underline">
              Thi HSK
            </Link>
          </div>
          <div className="space-y-2.5">
            {data.recentActivities.length > 0 ? (
              data.recentActivities.map((h) => (
                <div key={h.id} className="p-3 rounded-2xl bg-xuan border border-black/5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-ink truncate">{h.title}</div>
                    <div className="text-[10px] text-muted">{h.category}</div>
                  </div>
                  <span className="px-2 py-1 rounded-lg bg-celadon-soft text-celadon tabular-nums text-[11px] font-bold shrink-0">{h.scoreLabel}</span>
                </div>
              ))
            ) : (
              <div className="p-4 rounded-2xl bg-xuan border border-black/5 text-xs text-muted text-center">
                Chưa có hoạt động học nào gần đây. Hãy bắt đầu ôn từ vựng hoặc thi thử HSK!
              </div>
            )}
          </div>
        </div>
      </div>
    </Layout>
  );
}
