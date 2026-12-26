import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { ApiError, apiFetch, apiFetchCached, clearApiCache, setCachedApi } from '../lib/api';

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  role: 'LEARNER' | 'ADMIN';
  currentLevel: string;
  targetLevel: string;
  streak: number;
  dailyGoalPct: number;
  isActive: boolean;
}

export type PinyinMode = 'show' | 'hover' | 'hide';

export interface StreakDayItem {
  dateKey: string;
  dayLabel: string;
  dayNum: number;
  isToday: boolean;
  completed: boolean;
  minutes: number;
}

export interface StreakMilestoneItem {
  days: number;
  title: string;
  badge: string;
  unlocked: boolean;
}

export interface StreakSummary {
  streak: number;
  checkedInToday: boolean;
  todayMinutes: number;
  dailyGoalMinutes: number;
  todayGoalPct: number;
  dailyGoalPct: number;
  weekCalendar: StreakDayItem[];
  todayActivities: Array<{
    id: number;
    title: string;
    category: string;
    scoreLabel: string;
    minutesSpent: number;
    createdAt: string;
  }>;
  milestones: StreakMilestoneItem[];
  nextMilestone: {
    target: number;
    title: string;
    badge: string;
    remaining: number;
    progressPct: number;
  };
}

export interface CopilotMsg {
  role: 'user' | 'ai';
  text: string;
  hanzi?: string;
  pinyin?: string;
}

interface ToastItem {
  id: number;
  message: string;
  tone: 'info' | 'success' | 'ai' | 'warn';
}

interface AppContextValue {
  user: UserProfile | null;
  authLoading: boolean;
  pinyinMode: PinyinMode;
  setPinyinMode: (mode: PinyinMode, silent?: boolean) => void;
  cyclePinyinMode: () => void;
  showPinyin: boolean;
  togglePinyin: () => void;
  streakSummary: StreakSummary | null;
  streakLoading: boolean;
  refreshStreak: () => Promise<void>;
  checkinStreak: () => Promise<void>;
  refreshUser: () => Promise<void>;
  login: (email: string, password: string) => Promise<UserProfile>;
  adminLogin: (email: string, password: string) => Promise<UserProfile>;
  register: (payload: {
    email: string;
    password: string;
    name: string;
    currentLevel?: string;
    targetLevel?: string;
    placementAnswers?: number[];
  }) => Promise<UserProfile>;
  updateProfile: (payload: { name?: string; currentLevel?: string; targetLevel?: string }) => Promise<UserProfile>;
  logout: () => Promise<void>;
  copilotOpen: boolean;
  setCopilotOpen: (open: boolean) => void;
  copilotMessages: CopilotMsg[];
  copilotLoading: boolean;
  askCopilot: (prompt?: string) => Promise<void>;
  notify: (message: string, tone?: ToastItem['tone']) => void;
}

const PINYIN_STORAGE_KEY = 'hanyuai_pinyin_mode';
const USER_CACHE_KEY = 'hanyuai_cached_user';
const STREAK_CACHE_KEY = 'hanyuai_cached_streak';
const PINYIN_ORDER: PinyinMode[] = ['show', 'hover', 'hide'];
const PINYIN_LABELS: Record<PinyinMode, string> = {
  show: 'Hiện đầy đủ Pinyin',
  hover: 'Gợi ý Pinyin (lia chuột để xem)',
  hide: 'Ẩn Pinyin (Luyện đọc thuần chữ Hán)'
};

function readSessionJson<T>(key: string): T | null {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function writeSessionJson(key: string, val: unknown): void {
  try {
    if (val === null || val === undefined) {
      sessionStorage.removeItem(key);
    } else {
      sessionStorage.setItem(key, JSON.stringify(val));
    }
  } catch {
    // ignore storage errors
  }
}

function readInitialPinyinMode(): PinyinMode {
  try {
    const saved = localStorage.getItem(PINYIN_STORAGE_KEY);
    if (saved === 'show' || saved === 'hover' || saved === 'hide') {
      return saved;
    }
  } catch {
    // ignore storage errors
  }
  return 'show';
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(() => readSessionJson<UserProfile>(USER_CACHE_KEY));
  const [authLoading, setAuthLoading] = useState<boolean>(() => !readSessionJson<UserProfile>(USER_CACHE_KEY));
  const [pinyinMode, setPinyinModeState] = useState<PinyinMode>(readInitialPinyinMode);
  const [streakSummary, setStreakSummary] = useState<StreakSummary | null>(() =>
    readSessionJson<StreakSummary>(STREAK_CACHE_KEY)
  );
  const [streakLoading, setStreakLoading] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const [copilotOpen, setCopilotOpen] = useState(false);
  const [copilotLoading, setCopilotLoading] = useState(false);
  const [copilotMessages, setCopilotMessages] = useState<CopilotMsg[]>([
    {
      role: 'ai',
      hanzi: '温故而知新，可以为师矣。',
      pinyin: 'Wēn gù ér zhī xīn, kěyǐ wéi shī yǐ.',
      text: 'Xin chào! Tôi là Trợ lý AI HanyuAI. Bạn có thể hỏi nhanh nghĩa từ, cấu trúc ngữ pháp hoặc dịch câu ngay tại bài đang học.'
    }
  ]);

  const notify = useCallback((message: string, tone: ToastItem['tone'] = 'info') => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, message, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3000);
  }, []);

  const refreshStreak = useCallback(async () => {
    try {
      setStreakLoading(true);
      const data = await apiFetchCached<{ summary: StreakSummary }>('/streak', { force: true });
      setStreakSummary(data.summary);
      writeSessionJson(STREAK_CACHE_KEY, data.summary);
      setUser((prev) => {
        if (!prev) return prev;
        const nextUser = {
          ...prev,
          streak: data.summary.streak,
          dailyGoalPct: data.summary.dailyGoalPct
        };
        writeSessionJson(USER_CACHE_KEY, nextUser);
        return nextUser;
      });
    } catch {
      // ignore if not authenticated
    } finally {
      setStreakLoading(false);
    }
  }, []);

  const checkinStreak = useCallback(async () => {
    try {
      setStreakLoading(true);
      const res = await apiFetch<{
        alreadyCheckedIn: boolean;
        streakIncreased: boolean;
        summary: StreakSummary;
        user: UserProfile | null;
      }>('/streak/checkin', { method: 'POST' });
      setStreakSummary(res.summary);
      setCachedApi('/streak', { summary: res.summary });
      writeSessionJson(STREAK_CACHE_KEY, res.summary);
      if (res.user) {
        setUser(res.user);
        writeSessionJson(USER_CACHE_KEY, res.user);
      }
      if (res.alreadyCheckedIn) {
        notify('Hôm nay bạn đã điểm danh giữ chuỗi rồi!', 'info');
      } else {
        notify(`Tuyệt vời! Chuỗi học tập tăng lên ${res.summary.streak} ngày liên tiếp!`, 'success');
      }
    } catch (err: any) {
      notify(err.message || 'Không thể điểm danh lúc này.', 'warn');
    } finally {
      setStreakLoading(false);
    }
  }, [notify]);

  const setPinyinMode = useCallback(
    (mode: PinyinMode, silent = false) => {
      setPinyinModeState(mode);
      if (!silent) {
        notify(`Pinyin: ${PINYIN_LABELS[mode]}`, 'info');
      }
    },
    [notify]
  );

  const cyclePinyinMode = useCallback(() => {
    setPinyinModeState((prev) => {
      const next = PINYIN_ORDER[(PINYIN_ORDER.indexOf(prev) + 1) % PINYIN_ORDER.length];
      notify(`Pinyin: ${PINYIN_LABELS[next]}`, 'info');
      return next;
    });
  }, [notify]);

  useEffect(() => {
    document.documentElement.dataset.pinyinMode = pinyinMode;
    try {
      localStorage.setItem(PINYIN_STORAGE_KEY, pinyinMode);
    } catch {
      // ignore
    }
  }, [pinyinMode]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.key.toLowerCase() !== 'p') return;
      if (window.location.pathname.startsWith('/admin')) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }
      e.preventDefault();
      cyclePinyinMode();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [cyclePinyinMode]);

  const refreshUser = useCallback(async () => {
    try {
      const data = await apiFetch<{ user: UserProfile | null }>('/auth/me');
      if (data.user) {
        setUser(data.user);
        writeSessionJson(USER_CACHE_KEY, data.user);
      } else {
        setUser(null);
        setStreakSummary(null);
        writeSessionJson(USER_CACHE_KEY, null);
        writeSessionJson(STREAK_CACHE_KEY, null);
        clearApiCache();
      }
    } catch (err) {
      if (!readSessionJson<UserProfile>(USER_CACHE_KEY) || (err instanceof ApiError && (err.status === 401 || err.status === 403))) {
        setUser(null);
        setStreakSummary(null);
        writeSessionJson(USER_CACHE_KEY, null);
        writeSessionJson(STREAK_CACHE_KEY, null);
        clearApiCache();
      }
    } finally {
      setAuthLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

  useEffect(() => {
    if (user && user.role === 'LEARNER') {
      refreshStreak();
    } else if (!user) {
      setStreakSummary(null);
      writeSessionJson(STREAK_CACHE_KEY, null);
    }
  }, [user?.id, user?.role, refreshStreak]);

  const login = async (email: string, password: string) => {
    clearApiCache();
    const data = await apiFetch<{ user: UserProfile }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password })
    });
    setUser(data.user);
    writeSessionJson(USER_CACHE_KEY, data.user);
    return data.user;
  };

  const adminLogin = async (email: string, password: string) => {
    clearApiCache();
    const data = await apiFetch<{ user: UserProfile }>('/admin/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password })
    });
    setUser(data.user);
    writeSessionJson(USER_CACHE_KEY, data.user);
    return data.user;
  };

  const register = async (payload: {
    email: string;
    password: string;
    name: string;
    currentLevel?: string;
    targetLevel?: string;
    placementAnswers?: number[];
  }) => {
    clearApiCache();
    const data = await apiFetch<{ user: UserProfile }>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    setUser(data.user);
    writeSessionJson(USER_CACHE_KEY, data.user);
    return data.user;
  };

  const updateProfile = async (payload: { name?: string; currentLevel?: string; targetLevel?: string }) => {
    const data = await apiFetch<{ user: UserProfile }>('/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify(payload)
    });
    setUser(data.user);
    writeSessionJson(USER_CACHE_KEY, data.user);
    return data.user;
  };

  const logout = async () => {
    await apiFetch('/auth/logout', { method: 'POST' });
    clearApiCache();
    writeSessionJson(USER_CACHE_KEY, null);
    writeSessionJson(STREAK_CACHE_KEY, null);
    setUser(null);
    setStreakSummary(null);
  };

  const askCopilot = async (prompt?: string) => {
    setCopilotOpen(true);
    if (!prompt?.trim()) return;
    const clean = prompt.trim();
    setCopilotMessages((prev) => [...prev, { role: 'user', text: clean }]);
    setCopilotLoading(true);
    try {
      const res = await apiFetch<{ hanzi: string; pinyin: string; reply: string }>('/ai/copilot', {
        method: 'POST',
        body: JSON.stringify({ prompt: clean })
      });
      setCopilotMessages((prev) => [...prev, { role: 'ai', hanzi: res.hanzi, pinyin: res.pinyin, text: res.reply }]);
    } catch (err: any) {
      notify(err.message || 'Lỗi kết nối AI Copilot', 'warn');
    } finally {
      setCopilotLoading(false);
    }
  };

  const toneStyle: Record<ToastItem['tone'], string> = {
    info: 'bg-lacquer text-white border-white/10',
    success: 'bg-celadon text-white border-teal-400',
    ai: 'ai-aura text-white border-indigo-300',
    warn: 'bg-seal text-white border-red-400'
  };

  return (
    <AppContext.Provider
      value={{
        user,
        authLoading,
        pinyinMode,
        setPinyinMode,
        cyclePinyinMode,
        showPinyin: pinyinMode === 'show',
        togglePinyin: cyclePinyinMode,
        streakSummary,
        streakLoading,
        refreshStreak,
        checkinStreak,
        refreshUser,
        login,
        adminLogin,
        register,
        updateProfile,
        logout,
        copilotOpen,
        setCopilotOpen,
        copilotMessages,
        copilotLoading,
        askCopilot,
        notify
      }}
    >
      {children}
      <div className="fixed top-4 right-4 z-50 flex flex-col gap-2 max-w-sm pointer-events-none">
        {toasts.map((t) => (
          <div key={t.id} className={`${toneStyle[t.tone]} border pointer-events-auto px-4 py-2.5 rounded-2xl shadow-xl text-xs font-semibold fade-in`}>
            {t.message}
          </div>
        ))}
      </div>
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
