import React, { useEffect, useRef } from 'react';
import {
  Check,
  ChevronDown,
  Eye,
  EyeOff,
  Flame,
  Sparkles,
  Target,
  Trophy
} from 'lucide-react';
import { PinyinMode, useApp } from '../context/AppContext';

export type HeaderMenuKind = 'pinyin' | 'streak' | null;

const PINYIN_OPTIONS: Array<{
  mode: PinyinMode;
  title: string;
  desc: string;
  dotCls: string;
  badge?: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    mode: 'show',
    title: 'Hiện đầy đủ',
    desc: 'Luôn hiển thị phiên âm — phù hợp mới học & HSK 1–2',
    dotCls: 'bg-celadon',
    icon: Eye
  },
  {
    mode: 'hover',
    title: 'Lia chuột để xem',
    desc: 'Làm mờ Pinyin, di chuột vào chữ hoặc thẻ để xem gợi ý',
    dotCls: 'bg-gold',
    badge: 'Gợi ý',
    icon: Sparkles
  },
  {
    mode: 'hide',
    title: 'Ẩn hoàn toàn (Thi HSK)',
    desc: 'Thuần chữ Hán giống đề thi thật HSK 3–5',
    dotCls: 'bg-slate-400',
    badge: 'Ẩn',
    icon: EyeOff
  }
];

function usePopoverDismiss(
  isOpen: boolean,
  containerRef: React.RefObject<HTMLDivElement | null>,
  onClose: () => void
) {
  useEffect(() => {
    if (!isOpen) return;

    const handleMouseDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };

    document.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, containerRef, onClose]);
}

export function PinyinControl({
  open,
  onToggle,
  onClose
}: {
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
}) {
  const { pinyinMode, setPinyinMode } = useApp();
  const ref = useRef<HTMLDivElement | null>(null);
  usePopoverDismiss(open, ref, onClose);

  const activeOpt = PINYIN_OPTIONS.find((o) => o.mode === pinyinMode) || PINYIN_OPTIONS[0];

  return (
    <div ref={ref} className="relative order-2 md:order-1">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        title="Chế độ hiển thị Pinyin (Phím tắt: Alt + P)"
        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-[11px] font-bold transition ${
          open
            ? 'border-seal/40 bg-white text-ink shadow-sm'
            : 'border-black/10 bg-white/75 text-ink hover:bg-white'
        }`}
      >
        <span className={`w-2 h-2 rounded-full ${activeOpt.dotCls}`} />
        <span>Pinyin</span>
        {activeOpt.badge && (
          <span className="hidden sm:inline px-1.5 py-0.5 rounded-md bg-black/5 text-[9px] font-extrabold text-muted leading-none">
            {activeOpt.badge}
          </span>
        )}
        <ChevronDown className={`w-3 h-3 text-muted transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="fixed sm:absolute left-4 right-4 sm:left-auto sm:right-0 top-[74px] sm:top-auto sm:mt-2 sm:w-80 bg-white rounded-2xl p-3 shadow-2xl border border-black/10 z-50 fade-in">
          <div className="flex items-center justify-between px-1 pb-2 border-b border-black/5">
            <div>
              <div className="text-xs font-extrabold text-ink">Chế độ phiên âm Pinyin</div>
              <div className="text-[10px] text-muted">Áp dụng tức thì toàn bộ cổng học viên</div>
            </div>
            <span className="px-1.5 py-0.5 rounded-md bg-xuan border border-black/10 text-[10px] font-mono font-bold text-muted">
              Alt+P
            </span>
          </div>

          <div className="mt-2 space-y-1.5">
            {PINYIN_OPTIONS.map((opt) => {
              const Icon = opt.icon;
              const selected = pinyinMode === opt.mode;
              return (
                <button
                  key={opt.mode}
                  type="button"
                  onClick={() => {
                    setPinyinMode(opt.mode);
                    onClose();
                  }}
                  className={`w-full text-left p-2.5 rounded-xl border transition flex items-start gap-2.5 ${
                    selected
                      ? 'border-seal/35 bg-seal-soft/50 shadow-sm'
                      : 'border-transparent bg-xuan/60 hover:bg-white hover:border-black/10'
                  }`}
                >
                  <div
                    className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                      selected ? 'bg-seal text-white' : 'bg-white border border-black/10 text-muted'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold text-ink flex items-center gap-1.5">
                        <span className={`w-1.5 h-1.5 rounded-full ${opt.dotCls}`} />
                        {opt.title}
                      </span>
                      {selected && <Check className="w-3.5 h-3.5 text-seal shrink-0" />}
                    </div>
                    <p className="text-[11px] text-muted mt-0.5 leading-snug">{opt.desc}</p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

export function StreakControl({
  open,
  onToggle,
  onClose
}: {
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
}) {
  const { user, streakSummary, streakLoading, checkinStreak, refreshStreak } = useApp();
  const ref = useRef<HTMLDivElement | null>(null);
  usePopoverDismiss(open, ref, onClose);

  const streakCount = streakSummary?.streak ?? user?.streak ?? 1;
  const checkedInToday = streakSummary?.checkedInToday ?? false;
  const todayMinutes = streakSummary?.todayMinutes ?? 0;
  const goalMinutes = streakSummary?.dailyGoalMinutes ?? 30;
  const todayGoalPct = streakSummary?.todayGoalPct ?? 0;

  return (
    <div ref={ref} className="relative order-1 md:order-2">
      <button
        type="button"
        onClick={() => {
          if (!open) refreshStreak();
          onToggle();
        }}
        aria-expanded={open}
        title={
          checkedInToday
            ? `Chuỗi ${streakCount} ngày — Đã giữ chuỗi hôm nay`
            : `Chuỗi ${streakCount} ngày — Bấm để xem lịch & điểm danh hôm nay`
        }
        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold border transition ${
          checkedInToday
            ? 'bg-gradient-to-r from-amber-50 to-orange-50 border-amber-300/80 text-amber-800 hover:border-amber-400'
            : 'bg-gold-soft gold-hairline text-gold hover:bg-amber-100/70'
        } ${open ? 'ring-2 ring-gold/30' : ''}`}
      >
        <span>🔥</span>
        <span>{streakCount}</span>
        {checkedInToday ? (
          <span className="w-3.5 h-3.5 rounded-full bg-celadon text-white inline-flex items-center justify-center">
            <Check className="w-2.5 h-2.5" />
          </span>
        ) : (
          <span className="w-1.5 h-1.5 rounded-full bg-seal animate-pulse" />
        )}
      </button>

      {open && (
        <div className="fixed sm:absolute left-4 right-4 sm:left-auto sm:right-0 top-[74px] sm:top-auto sm:mt-2 sm:w-[348px] bg-white rounded-3xl p-4 shadow-2xl border border-black/10 z-50 fade-in space-y-3.5">
          {/* Hero Streak Banner */}
          <div className="p-3.5 rounded-2xl lacquer-panel text-white flex items-center justify-between gap-3">
            <div>
              <div className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-amber-300">
                <Flame className="w-3 h-3" /> Chuỗi học tập liên tiếp
              </div>
              <div className="text-2xl font-extrabold mt-0.5 leading-none">
                {streakCount} ngày
              </div>
              <div className="text-[11px] text-slate-300 mt-1">
                {checkedInToday
                  ? '✓ Đã giữ chuỗi hôm nay'
                  : 'Hôm nay chưa có hoạt động giữ chuỗi'}
              </div>
            </div>

            {checkedInToday ? (
              <span className="px-2.5 py-1.5 rounded-xl bg-celadon/25 border border-celadon/40 text-emerald-200 text-[11px] font-bold inline-flex items-center gap-1 shrink-0">
                <Check className="w-3.5 h-3.5" /> Đã giữ
              </span>
            ) : (
              <button
                type="button"
                disabled={streakLoading}
                onClick={checkinStreak}
                className="px-3 py-2 rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 text-lacquer text-xs font-extrabold shadow-md hover:opacity-95 disabled:opacity-60 shrink-0"
              >
                {streakLoading ? 'Đang lưu...' : 'Điểm danh'}
              </button>
            )}
          </div>

          {/* Daily Goal Progress */}
          <div className="p-3 rounded-2xl bg-xuan border border-black/5 space-y-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-bold text-ink inline-flex items-center gap-1.5">
                <Target className="w-3.5 h-3.5 text-seal" /> Mục tiêu hôm nay
              </span>
              <span className="tabular-nums font-bold text-ink">
                {todayMinutes}/{goalMinutes} phút ({todayGoalPct}%)
              </span>
            </div>
            <div className="h-2 rounded-full bg-black/5 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-gold to-seal transition-all duration-300"
                style={{ width: `${Math.min(100, todayGoalPct)}%` }}
              />
            </div>
          </div>

          {/* 7-Day Calendar */}
          <div>
            <div className="flex items-center justify-between text-[11px] font-bold text-muted mb-2 px-0.5">
              <span>7 ngày gần nhất</span>
              {streakSummary?.nextMilestone && streakSummary.nextMilestone.remaining > 0 ? (
                <span className="text-seal">
                  Còn {streakSummary.nextMilestone.remaining} ngày → {streakSummary.nextMilestone.badge}{' '}
                  {streakSummary.nextMilestone.target}đ
                </span>
              ) : (
                <span className="text-celadon">Đã đạt mốc cao nhất 👑</span>
              )}
            </div>
            <div className="grid grid-cols-7 gap-1.5">
              {(streakSummary?.weekCalendar || []).map((day) => (
                <div
                  key={day.dateKey}
                  title={`${day.dayLabel} (${day.dateKey}): ${
                    day.completed
                      ? day.minutes > 0
                        ? `${day.minutes} phút học`
                        : 'Đã hoàn thành chuỗi'
                      : 'Chưa học'
                  }`}
                  className={`flex flex-col items-center py-1.5 rounded-xl border text-center transition ${
                    day.completed
                      ? 'bg-amber-50 border-amber-300/80 text-amber-800'
                      : day.isToday
                      ? 'bg-seal-soft/60 border-seal/40 text-seal'
                      : 'bg-white border-black/5 text-muted'
                  } ${day.isToday ? 'ring-2 ring-gold/30' : ''}`}
                >
                  <span className="text-[9px] font-bold uppercase">{day.dayLabel}</span>
                  <div
                    className={`w-6 h-6 mt-1 rounded-full flex items-center justify-center text-[10px] font-extrabold ${
                      day.completed
                        ? 'bg-gradient-to-br from-amber-400 to-orange-500 text-white shadow-sm'
                        : day.isToday
                        ? 'bg-white border border-dashed border-seal text-seal'
                        : 'bg-black/[0.04] text-muted'
                    }`}
                  >
                    {day.completed ? <Check className="w-3 h-3" /> : day.dayNum}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Milestones */}
          <div className="space-y-1.5">
            <div className="text-[11px] font-bold text-muted inline-flex items-center gap-1 px-0.5">
              <Trophy className="w-3.5 h-3.5 text-gold" /> Mốc thành tích
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {(streakSummary?.milestones || []).slice(0, 4).map((m) => (
                <div
                  key={m.days}
                  title={m.title}
                  className={`px-2 py-1.5 rounded-xl border text-center ${
                    m.unlocked
                      ? 'bg-gold-soft/80 border-amber-300/70 text-ink'
                      : 'bg-white/60 border-black/5 text-muted opacity-65'
                  }`}
                >
                  <div className="text-sm leading-none">{m.badge}</div>
                  <div className="text-[10px] font-extrabold mt-1">{m.days} ngày</div>
                </div>
              ))}
            </div>
          </div>

          {/* Today Activities (if any) */}
          {streakSummary && streakSummary.todayActivities.length > 0 && (
            <div className="space-y-1 pt-1 border-t border-black/5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-muted px-0.5">
                Hoạt động hôm nay
              </div>
              {streakSummary.todayActivities.slice(0, 3).map((act) => (
                <div
                  key={act.id}
                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-xuan border border-black/5 text-[11px]"
                >
                  <span className="font-semibold text-ink truncate">{act.title}</span>
                  <span className="tabular-nums font-bold text-celadon shrink-0">{act.scoreLabel}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
