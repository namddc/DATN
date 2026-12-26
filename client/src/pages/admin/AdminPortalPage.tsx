import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Activity,
  Award,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Cpu,
  Database,
  Edit3,
  FileText,
  Globe,
  Headphones,
  LayoutGrid,
  List,
  Lock,
  Mic,
  PenTool,
  Plus,
  RefreshCw,
  Search,
  Server,
  ShieldCheck,
  Sparkles,
  Trash2,
  Unlock,
  Users,
  Volume2,
  X
} from 'lucide-react';
import AdminLayout, { AdminSection } from '../../components/AdminLayout';
import { AreaSparkline, DualAreaChart, LevelDonutChart } from '../../components/AdminCharts';
import { ProgressRingSvg, ShanShuiSvg } from '../../components/ShanShuiSvg';
import {
  LearnerAccountDrawer,
  User360Drawer,
  UserSummary,
  VocabItem,
  VocabStudioDrawer,
  speakChinese
} from '../../components/admin/AdminDrawers';
import AdminExamSplitEditor from '../../components/admin/AdminExamSplitEditor';
import { AdminCreateExamModal } from '../../components/admin/AdminCreateExamModal';
import { useApp } from '../../context/AppContext';
import { apiFetch } from '../../lib/api';

interface AdminStatsResponse {
  usersCount: number;
  activeUsersCount: number;
  vocabCount: number;
  grammarCount: number;
  examsCount: number;
  examAttemptsCount: number;
  aiInteractionsCount: number;
  skillsCount: number;
  dictionaryStats?: {
    totalLookups: number;
    zeroTokenLookups?: number;
    viZhLookups?: number;
    viZhZeroTokenLookups?: number;
    viZhCachedCount?: number;
    cacheHits: number;
    aiLookups: number;
    handwritingCalls: number;
    cachedWordsCount: number;
    offlineWordsCount?: number;
    hskOfflineWordsCount?: number;
    offlineCharsCount?: number;
  };
  recentUsers: UserSummary[];
  levelDistribution: Array<{
    label: string;
    key: string;
    count: number;
    pct: number;
    color: string;
  }>;
  recentAiFeed: Array<{
    id: string;
    type: 'writing' | 'roadmap' | 'copilot';
    model: string;
    userName: string;
    userLevel: string;
    title: string;
    detail: string;
    createdAt: string;
  }>;
}

interface GrammarAdminItem {
  id: number;
  slug: string;
  title: string;
  hskLevel: number;
  summary: string;
  formula: string;
  examplesCount: number;
  quizzesCount: number;
  learnersCount: number;
}

interface SkillsAdminSummary {
  listening: Array<{
    id: number;
    title: string;
    hskLevel: number;
    pinyin: string;
    translation: string;
    questionsCount: number;
  }>;
  reading: Array<{
    id: number;
    title: string;
    hskLevel: number;
    paragraphsCount: number;
    questionsCount: number;
  }>;
  speaking: Array<{
    id: number;
    title: string;
    hskLevel: number;
    taskType: string;
    promptHanzi: string;
    promptVi: string;
  }>;
  writing: Array<{
    id: number;
    title: string;
    hskLevel: number;
    instruction: string;
    sampleHint: string;
  }>;
}

interface ExamSummary {
  id: number;
  level: number;
  title: string;
  durationMin: number;
  description: string;
  questionCount: number;
  attemptCount: number;
}

interface AiTelemetryData {
  config: {
    baseUrl: string;
    model: string;
    visionModel: string;
    hasApiKey: boolean;
    mode: string;
    rolesCount?: number;
    historyWindow?: number;
    maxInputChars?: number;
    ttsEngine?: string;
    dictionaryStats?: {
      totalLookups: number;
      zeroTokenLookups?: number;
      viZhLookups?: number;
      viZhZeroTokenLookups?: number;
      viZhCachedCount?: number;
      cacheHits: number;
      aiLookups: number;
      handwritingCalls: number;
      cachedWordsCount: number;
      offlineWordsCount?: number;
      hskOfflineWordsCount?: number;
      offlineCharsCount?: number;
    };
  };
  totals: {
    totalCalls: number;
    chatCount: number;
    writingCount: number;
    visionWritingCount: number;
    checkinCount: number;
    profilesCount?: number;
    analyzedTurns?: number;
    avgEstimatedHsk?: number;
  };
  topSystemErrors?: Array<{
    code: string;
    topic: string;
    grammarKeyword: string;
    totalOccurrences: number;
    affectedLearners: number;
  }>;
  logs: Array<{
    id: string;
    channel: string;
    model: string;
    userName: string;
    userLevel: string;
    promptPreview: string;
    resultSummary: string;
    status: string;
    createdAt: string;
  }>;
}

function formatShortTime(iso: string) {
  try {
    return new Date(iso).toLocaleString('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: '2-digit'
    });
  } catch {
    return '';
  }
}

export function AdminPortalPage({ section }: { section: AdminSection }) {
  const { notify } = useApp();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  // Overview state
  const [timeframe, setTimeframe] = useState<'1d' | '7d' | '30d'>('7d');
  const [stats, setStats] = useState<AdminStatsResponse | null>(null);

  // Content Studio state
  const [contentTab, setContentTab] = useState<'vocab' | 'grammar' | 'skills'>('vocab');
  const [vocabViewMode, setVocabViewMode] = useState<'gallery' | 'table'>('gallery');
  const [vocabHskFilter, setVocabHskFilter] = useState<number | 'ALL'>('ALL');
  const [vocabSearch, setVocabSearch] = useState('');
  const [vocabDebouncedSearch, setVocabDebouncedSearch] = useState('');
  const [vocabPage, setVocabPage] = useState(1);
  const [vocabTotal, setVocabTotal] = useState(0);
  const [vocabTotalPages, setVocabTotalPages] = useState(1);
  const [vocabCountsByLevel, setVocabCountsByLevel] = useState<Record<string, number>>({});
  const [vocabList, setVocabList] = useState<VocabItem[]>([]);
  const [grammarList, setGrammarList] = useState<GrammarAdminItem[]>([]);
  const [grammarHskFilter, setGrammarHskFilter] = useState<number | 'ALL'>('ALL');
  const [grammarSearch, setGrammarSearch] = useState('');
  const [grammarPage, setGrammarPage] = useState(1);
  const [skillsSummary, setSkillsSummary] = useState<SkillsAdminSummary | null>(null);
  const [vocabDrawerOpen, setVocabDrawerOpen] = useState(false);
  const [editingVocab, setEditingVocab] = useState<VocabItem | null>(null);

  // Exams state
  const [exams, setExams] = useState<ExamSummary[]>([]);
  const [examHskFilter, setExamHskFilter] = useState<number | 'ALL'>('ALL');
  const [examSearch, setExamSearch] = useState('');
  const [editingExamId, setEditingExamId] = useState<number | null>(null);
  const [showExamModal, setShowExamModal] = useState(false);

  // Users 360 state
  const [users, setUsers] = useState<UserSummary[]>([]);
  const [userFilter, setUserFilter] = useState<'ALL' | 'LEARNER' | 'ADMIN' | 'LOCKED'>('ALL');
  const [userSearch, setUserSearch] = useState('');
  const [inspectUserId, setInspectUserId] = useState<string | null>(null);
  const [userDrawerOpen, setUserDrawerOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserSummary | null>(null);
  const [deletingUser, setDeletingUser] = useState<UserSummary | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);

  // Qwen AI Telemetry state
  const [aiTelemetry, setAiTelemetry] = useState<AiTelemetryData | null>(null);
  const [aiTestPrompt, setAiTestPrompt] = useState('Phân biệt nhanh trợ từ 了 và 过 cho HSK 2');
  const [aiTestLevel, setAiTestLevel] = useState('HSK 2');
  const [aiTesting, setAiTesting] = useState(false);
  const [syncingCaches, setSyncingCaches] = useState(false);
  const [aiTestResult, setAiTestResult] = useState<{
    hanzi: string;
    pinyin: string;
    reply: string;
    modelUsed: string;
    latencyMs: number;
    isFallback: boolean;
  } | null>(null);

  const loadStats = useCallback(async () => {
    const res = await apiFetch<{ stats: AdminStatsResponse }>('/admin/stats');
    setStats(res.stats);
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      setVocabDebouncedSearch(vocabSearch);
      setVocabPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [vocabSearch]);

  const loadContent = useCallback(async () => {
    const params = new URLSearchParams();
    if (vocabHskFilter !== 'ALL') params.set('hsk', String(vocabHskFilter));
    if (vocabDebouncedSearch.trim()) params.set('search', vocabDebouncedSearch.trim());
    params.set('page', String(vocabPage));
    params.set('limit', '48');
    const qs = `?${params.toString()}`;
    const [vRes, gRes, sRes] = await Promise.all([
      apiFetch<{
        items: VocabItem[];
        total: number;
        page: number;
        totalPages: number;
        countsByLevel: Record<string, number>;
      }>(`/admin/vocab${qs}`),
      apiFetch<{ items: GrammarAdminItem[] }>('/admin/grammar'),
      apiFetch<{ skills: SkillsAdminSummary }>('/admin/skills')
    ]);
    setVocabList(vRes.items);
    setVocabTotal(vRes.total);
    setVocabTotalPages(vRes.totalPages || 1);
    setVocabCountsByLevel(vRes.countsByLevel || {});
    setGrammarList(gRes.items);
    setSkillsSummary(sRes.skills);
  }, [vocabHskFilter, vocabDebouncedSearch, vocabPage]);

  const loadExams = useCallback(async () => {
    const res = await apiFetch<{ exams: ExamSummary[] }>('/admin/exams');
    setExams(res.exams);
  }, []);

  const loadUsers = useCallback(async () => {
    const res = await apiFetch<{ users: UserSummary[] }>('/admin/users');
    setUsers(res.users);
  }, []);

  const loadAiTelemetry = useCallback(async () => {
    const res = await apiFetch<{ telemetry: AiTelemetryData }>('/admin/ai-telemetry');
    setAiTelemetry(res.telemetry);
  }, []);

  useEffect(() => {
    (async () => {
      try {
        if (section === 'overview') await loadStats();
        else if (section === 'content') await loadContent();
        else if (section === 'exams') await loadExams();
        else if (section === 'users') await loadUsers();
        else if (section === 'ai') await loadAiTelemetry();
        else if (section === 'settings') await loadStats();
      } catch (err: any) {
        notify(err.message || 'Không thể tải dữ liệu quản trị.', 'warn');
      }
    })();
  }, [section, loadStats, loadContent, loadExams, loadUsers, loadAiTelemetry, notify]);

  // Support Command Palette "+ Thêm Từ vựng" trigger
  useEffect(() => {
    if (section === 'content' && searchParams.get('action') === 'add-vocab') {
      setContentTab('vocab');
      setEditingVocab(null);
      setVocabDrawerOpen(true);
      searchParams.delete('action');
      setSearchParams(searchParams, { replace: true });
    }
  }, [section, searchParams, setSearchParams]);

  // Reset split editor when navigating away from exams
  useEffect(() => {
    if (section !== 'exams') setEditingExamId(null);
  }, [section]);

  const openAddVocabDrawer = () => {
    if (section !== 'content') {
      navigate('/admin/content?action=add-vocab');
      return;
    }
    setContentTab('vocab');
    setEditingVocab(null);
    setVocabDrawerOpen(true);
  };

  const handleDeleteVocab = async (item: VocabItem) => {
    try {
      await apiFetch(`/admin/vocab/${item.id}`, { method: 'DELETE' });
      notify(`Đã xóa từ "${item.hanzi}" khỏi PostgreSQL & đồng bộ từ điển.`, 'info');
      await Promise.all([loadContent(), loadStats()]);
    } catch (err: any) {
      notify(err.message || 'Không thể xóa từ vựng.', 'warn');
    }
  };

  const handleSyncAllCaches = async () => {
    setSyncingCaches(true);
    try {
      const res = await apiFetch<{ syncedAt: string; stats: { vocabCount: number; examsCount: number; bilingualWordsCount: number } }>(
        '/admin/sync-cache',
        { method: 'POST' }
      );
      await Promise.all([loadStats(), loadAiTelemetry()]);
      notify(
        `Đã đồng bộ toàn bộ bộ đệm dữ liệu (${res.stats.vocabCount.toLocaleString('vi-VN')} từ HSK · ${res.stats.examsCount} đề · ${res.stats.bilingualWordsCount.toLocaleString('vi-VN')} từ điển song ngữ)!`,
        'success'
      );
    } catch (err: any) {
      notify(err.message || 'Không thể đồng bộ bộ đệm.', 'warn');
    } finally {
      setSyncingCaches(false);
    }
  };

  const handleDeleteExam = async (exam: ExamSummary) => {
    try {
      await apiFetch(`/admin/exams/${exam.id}`, { method: 'DELETE' });
      notify(`Đã xóa đề "${exam.title}".`, 'info');
      await Promise.all([loadExams(), loadStats()]);
    } catch (err: any) {
      notify(err.message || 'Không thể xóa đề thi.', 'warn');
    }
  };

  const handleQuickToggleActive = async (u: UserSummary) => {
    try {
      await apiFetch(`/admin/users/${u.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !u.isActive })
      });
      notify(
        u.isActive ? `Đã khóa tài khoản ${u.name}.` : `Đã mở khóa tài khoản ${u.name}.`,
        'success'
      );
      await Promise.all([loadUsers(), loadStats()]);
    } catch (err: any) {
      notify(err.message || 'Cập nhật thất bại.', 'warn');
    }
  };

  const handleConfirmDeleteUser = async () => {
    if (!deletingUser) return;
    setDeletingBusy(true);
    try {
      await apiFetch(`/admin/users/${deletingUser.id}`, { method: 'DELETE' });
      notify(`Đã xóa vĩnh viễn tài khoản học viên "${deletingUser.name}".`, 'info');
      setDeletingUser(null);
      await Promise.all([loadUsers(), loadStats()]);
    } catch (err: any) {
      notify(err.message || 'Không thể xóa tài khoản học viên.', 'warn');
    } finally {
      setDeletingBusy(false);
    }
  };

  const handleRunAiTest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!aiTestPrompt.trim()) return;
    setAiTesting(true);
    try {
      const res = await apiFetch<{
        result: {
          hanzi: string;
          pinyin: string;
          reply: string;
          modelUsed: string;
          latencyMs: number;
          isFallback: boolean;
        };
      }>('/admin/ai-test', {
        method: 'POST',
        body: JSON.stringify({ prompt: aiTestPrompt.trim(), level: aiTestLevel })
      });
      setAiTestResult(res.result);
      notify(`Qwen AI phản hồi sau ${res.result.latencyMs}ms.`, 'ai');
    } catch (err: any) {
      notify(err.message || 'Kiểm thử AI thất bại.', 'warn');
    } finally {
      setAiTesting(false);
    }
  };

  const filteredUsers = users.filter((u) => {
    if (userFilter === 'LEARNER' && u.role !== 'LEARNER') return false;
    if (userFilter === 'ADMIN' && u.role !== 'ADMIN') return false;
    if (userFilter === 'LOCKED' && u.isActive) return false;
    if (userSearch.trim()) {
      const q = userSearch.trim().toLowerCase();
      return (
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.currentLevel.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const examCountsByLevel = exams.reduce<Record<number, number>>((acc, ex) => {
    acc[ex.level] = (acc[ex.level] || 0) + 1;
    return acc;
  }, {});
  const totalExamQuestions = exams.reduce((acc, ex) => acc + (ex.questionCount || 0), 0);
  const filteredExams = exams.filter((ex) => {
    if (examHskFilter !== 'ALL' && ex.level !== examHskFilter) return false;
    if (examSearch.trim()) {
      const q = examSearch.trim().toLowerCase();
      return (
        ex.title.toLowerCase().includes(q) ||
        ex.description.toLowerCase().includes(q) ||
        `hsk ${ex.level}`.includes(q)
      );
    }
    return true;
  });

  const grammarCountsByLevel = grammarList.reduce<Record<number, number>>((acc, g) => {
    acc[g.hskLevel] = (acc[g.hskLevel] || 0) + 1;
    return acc;
  }, {});
  const filteredGrammar = grammarList.filter((g) => {
    if (grammarHskFilter !== 'ALL' && g.hskLevel !== grammarHskFilter) return false;
    if (grammarSearch.trim()) {
      const q = grammarSearch.trim().toLowerCase();
      return (
        g.title.toLowerCase().includes(q) ||
        g.formula.toLowerCase().includes(q) ||
        g.summary.toLowerCase().includes(q)
      );
    }
    return true;
  });
  const GRAMMAR_PER_PAGE = 24;
  const grammarTotalPages = Math.max(1, Math.ceil(filteredGrammar.length / GRAMMAR_PER_PAGE));
  const pagedGrammar = filteredGrammar.slice(
    (grammarPage - 1) * GRAMMAR_PER_PAGE,
    grammarPage * GRAMMAR_PER_PAGE
  );

  const activePct = stats?.usersCount
    ? Math.round((stats.activeUsersCount / stats.usersCount) * 100)
    : 92;

  return (
    <AdminLayout activeSection={section} onQuickAddVocab={openAddVocabDrawer}>
      {/* ================================================================ */}
      {/* 1. IMPERIAL PAVILION OVERVIEW                                     */}
      {/* ================================================================ */}
      {section === 'overview' && (
        <div className="space-y-6">
          {/* Dark Lacquer Imperial Banner */}
          <div className="lacquer-panel text-white rounded-3xl sm:rounded-[28px] p-4 sm:p-8 relative overflow-hidden shadow-xl">
            <div className="absolute inset-x-0 bottom-0 h-36 pointer-events-none">
              <ShanShuiSvg dark />
            </div>

            <div className="relative flex flex-col lg:flex-row lg:items-center justify-between gap-4 sm:gap-6">
              <div className="space-y-2.5 sm:space-y-3 max-w-xl min-w-0">
                <div className="inline-flex items-center gap-2 px-2.5 sm:px-3 py-1 rounded-full bg-white/10 border border-white/10 text-[10px] sm:text-[11px] font-bold text-amber-300">
                  <span className="w-1.5 h-1.5 rounded-full bg-seal animate-pulse" />
                  <span className="font-han">御览台</span> · Trung tâm Điều hành HanyuAI
                </div>
                <h1 className="text-lg sm:text-3xl font-extrabold tracking-tight leading-snug">
                  Trung tâm Điều hành Học liệu HSK 3.0 &amp; AI
                </h1>
                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                  Đồng bộ toàn diện cổng Học viên HSK 1–5: {(stats?.vocabCount ?? 3654).toLocaleString('vi-VN')} từ vựng, {(stats?.grammarCount ?? 414).toLocaleString('vi-VN')} bài ngữ pháp Việt hóa, {(stats?.skillsCount ?? 1047).toLocaleString('vi-VN')} bài luyện Nghe – Nói – Đọc – Viết, {stats?.examsCount ?? 60} đề thi thử mô phỏng và giám sát AI + Từ điển song ngữ 0 token.
                </p>
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={openAddVocabDrawer}
                    className="px-3.5 sm:px-4 py-2 rounded-xl seal-stamp text-white text-[11px] sm:text-xs font-bold inline-flex items-center gap-1.5 hover:opacity-95 transition"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Thêm Từ vựng HSK
                  </button>
                  <Link
                    to="/admin/ai"
                    className="px-3.5 sm:px-4 py-2 rounded-xl bg-white/10 border border-white/15 text-white text-[11px] sm:text-xs font-bold inline-flex items-center gap-1.5 hover:bg-white/20 transition"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-indigo-300" />
                    Giám sát AI &amp; TTS
                  </Link>
                </div>
              </div>

              {/* Dual SVG Progress Rings */}
              <div className="flex items-center gap-4 sm:gap-5 shrink-0">
                <ProgressRingSvg
                  pct={activePct}
                  valueLabel={`${stats?.activeUsersCount ?? '--'}/${stats?.usersCount ?? '--'}`}
                  subLabel="Hoạt động"
                  color="#14B8A6"
                />
                <ProgressRingSvg
                  pct={88}
                  valueLabel={`${stats?.vocabCount ?? '--'}`}
                  subLabel="Từ HSK 1–5"
                  color="#F59E0B"
                />
              </div>
            </div>
          </div>

          {/* Timeframe Bar & 4 KPI Cards with Area Sparklines */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-extrabold text-ink">Chỉ số Vận hành Cốt lõi</h2>
              <p className="text-xs text-muted">Số liệu đồng bộ trực tiếp từ PostgreSQL 16</p>
            </div>
            <div className="inline-flex items-center p-1 rounded-xl bg-white border border-black/10 text-xs font-bold">
              {(
                [
                  { id: '1d', label: 'Hôm nay' },
                  { id: '7d', label: '7 ngày' },
                  { id: '30d', label: '30 ngày' }
                ] as const
              ).map((tf) => (
                <button
                  key={tf.id}
                  type="button"
                  onClick={() => setTimeframe(tf.id)}
                  className={`px-3 py-1 rounded-lg transition ${
                    timeframe === tf.id ? 'bg-lacquer text-white' : 'text-muted hover:text-ink'
                  }`}
                >
                  {tf.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
            {[
              {
                id: 'users',
                label: 'Học viên hệ thống',
                value: stats?.usersCount ?? 0,
                delta: `${stats?.activeUsersCount ?? 0} đang mở`,
                pts: [28, 42, 48, 65, 76, 92],
                color: '#0D9488'
              },
              {
                id: 'vocab',
                label: 'Kho từ vựng HSK 1–5',
                value: stats?.vocabCount ?? 0,
                delta: `${stats?.grammarCount ?? 0} bài ngữ pháp`,
                pts: [40, 50, 58, 70, 84, 90],
                color: '#D1342F'
              },
              {
                id: 'exams',
                label: 'Lượt thi thử HSK',
                value: stats?.examAttemptsCount ?? 0,
                delta: `${stats?.examsCount ?? 0} bộ đề mô phỏng`,
                pts: [22, 36, 42, 60, 74, 88],
                color: '#C88A2E'
              },
              {
                id: 'ai',
                label: 'Tương tác AI Live',
                value: stats?.aiInteractionsCount ?? 0,
                delta: `${stats?.skillsCount ?? 0} bài kỹ năng`,
                pts: [30, 46, 62, 70, 86, 96],
                color: '#4F46E5'
              }
            ].map((kpi) => (
              <div
                key={kpi.id}
                className="luminous-card rounded-2xl sm:rounded-3xl p-3.5 sm:p-5 flex items-center justify-between gap-2 sm:gap-3 min-w-0"
              >
                <div className="min-w-0">
                  <div className="text-[10px] sm:text-[11px] font-bold text-muted truncate">{kpi.label}</div>
                  <div className="text-lg sm:text-2xl font-extrabold font-mono text-ink mt-1 tabular-nums">
                    {kpi.value}
                  </div>
                  <div className="text-[10px] sm:text-[11px] font-bold mt-1 truncate" style={{ color: kpi.color }}>
                    {kpi.delta}
                  </div>
                </div>
                <div className="hidden sm:block shrink-0">
                  <AreaSparkline id={kpi.id} points={kpi.pts} stroke={kpi.color} />
                </div>
              </div>
            ))}
          </div>

          {/* Dual Area Chart + HSK Level Donut */}
          <div className="grid lg:grid-cols-12 gap-5">
            <div className="lg:col-span-8 luminous-card rounded-3xl p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                <div>
                  <h3 className="font-extrabold text-sm text-ink">
                    Lưu lượng Học tập &amp; Phản hồi Qwen AI
                  </h3>
                  <p className="text-xs text-muted">
                    Tần suất truy cập bài học so với lượt gọi Qwen Chat / Vision Writing
                  </p>
                </div>
                <div className="flex items-center gap-3 text-[11px] font-bold">
                  <span className="inline-flex items-center gap-1.5 text-indigo-600">
                    <span className="w-2.5 h-2.5 rounded-full bg-indigo-600" />
                    Qwen AI
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-celadon">
                    <span className="w-2.5 h-2.5 rounded-full bg-celadon" />
                    Học viên
                  </span>
                </div>
              </div>
              <DualAreaChart timeframe={timeframe} />
            </div>

            <div className="lg:col-span-4 luminous-card rounded-3xl p-5 sm:p-6 flex flex-col justify-between">
              <div>
                <h3 className="font-extrabold text-sm text-ink">Phân bố Trình độ HSK</h3>
                <p className="text-xs text-muted">Phân tầng thực tế của học viên trong hệ thống</p>
              </div>
              <div className="my-4 flex justify-center">
                <LevelDonutChart
                  totalCount={stats?.usersCount ?? 0}
                  segments={
                    stats?.levelDistribution?.length
                      ? stats.levelDistribution
                      : [
                          { label: 'Mới bắt đầu', pct: 35, color: '#2F6F5E' },
                          { label: 'HSK 1 – 2', pct: 40, color: '#C9963B' },
                          { label: 'HSK 3+', pct: 25, color: '#B8332A' }
                        ]
                  }
                />
              </div>
              <div className="space-y-1.5 text-xs">
                {(stats?.levelDistribution || []).map((lv) => (
                  <div key={lv.key} className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-2 font-semibold text-ink">
                      <span
                        className="w-2.5 h-2.5 rounded-full"
                        style={{ backgroundColor: lv.color }}
                      />
                      {lv.label}
                    </span>
                    <span className="font-mono font-bold text-muted">
                      {lv.count} ({lv.pct}%)
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Bottom 2 Columns: Featured Learners + Live Qwen AI Feed */}
          <div className="grid lg:grid-cols-12 gap-5">
            <div className="lg:col-span-6 luminous-card rounded-3xl p-5 sm:p-6">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="font-extrabold text-sm text-ink">Học viên nổi bật</h3>
                  <p className="text-xs text-muted">Nhấn vào học viên để mở hồ sơ Radar 360°</p>
                </div>
                <Link to="/admin/users" className="text-xs font-bold text-seal hover:underline">
                  Tất cả
                </Link>
              </div>
              <div className="space-y-2">
                {(stats?.recentUsers || []).map((u) => (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => setInspectUserId(u.id)}
                    className="w-full text-left p-3 rounded-2xl bg-white border border-black/5 hover:border-seal/30 transition flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-lacquer text-white flex items-center justify-center font-bold text-xs shrink-0">
                        {u.name
                          .replace(/\([^)]*\)/g, ' ')
                          .trim()
                          .split(/\s+/)
                          .filter(Boolean)
                          .slice(-2)
                          .map((p) => p[0])
                          .join('')
                          .toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <div className="font-bold text-xs text-ink truncate">{u.name}</div>
                        <div className="text-[11px] text-muted truncate">
                          {u.currentLevel} → {u.targetLevel} · {u.email}
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-[11px] font-bold text-gold">🔥 {u.streak} ngày</div>
                      <div className="text-[10px] font-semibold text-celadon">
                        Mục tiêu {u.dailyGoalPct}%
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </div>

            <div className="lg:col-span-6 ai-border-card rounded-3xl p-5 sm:p-6">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="font-extrabold text-sm text-ink flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-indigo-600" />
                    Dòng sự kiện Qwen AI trực tiếp
                  </h3>
                  <p className="text-xs text-muted">Chấm viết chữ Hán, Check-in &amp; Copilot</p>
                </div>
                <Link to="/admin/ai" className="text-xs font-bold text-indigo-600 hover:underline">
                  Chi tiết
                </Link>
              </div>
              <div className="space-y-2.5">
                {(stats?.recentAiFeed || []).length === 0 ? (
                  <div className="p-6 text-center text-xs text-muted">
                    Chưa có log tương tác AI nào.
                  </div>
                ) : (
                  (stats?.recentAiFeed || []).map((ev) => (
                    <div
                      key={ev.id}
                      className="p-3 rounded-2xl bg-white/90 border border-indigo-100 flex items-start justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-600 font-mono text-[10px] font-bold">
                            {ev.model}
                          </span>
                          <span className="font-bold text-ink truncate">{ev.userName}</span>
                        </div>
                        <div className="font-semibold text-ink">{ev.title}</div>
                        <div className="text-[11px] text-muted truncate">{ev.detail}</div>
                      </div>
                      <span className="text-[10px] font-mono text-muted shrink-0">
                        {formatShortTime(ev.createdAt)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================ */}
      {/* 2. PORCELAIN CONTENT STUDIO                                      */}
      {/* ================================================================ */}
      {section === 'content' && (
        <div className="space-y-5">
          {/* Header Banner */}
          <div className="luminous-card rounded-3xl p-4 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-3 sm:gap-4">
            <div className="min-w-0">
              <div className="text-[10px] font-extrabold uppercase tracking-wider text-gold">
                Trung tâm Học liệu HSK
              </div>
              <h1 className="text-lg sm:text-2xl font-extrabold text-ink leading-snug">
                Kho Học liệu HSK 3.0 ({(vocabCountsByLevel.total ?? vocabTotal).toLocaleString('vi-VN')} từ · {grammarList.length} ngữ pháp)
              </h1>
              <p className="text-[11px] sm:text-xs text-muted mt-0.5">
                Quản lý đồng bộ Từ vựng (thẻ Sứ / Bảng), Ngữ pháp và các bài Nghe – Nói – Đọc – Viết cho Cấp 1–5.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex w-full sm:w-auto p-1 rounded-xl bg-black/[0.04] text-[11px] sm:text-xs font-bold">
                {(
                  [
                    { id: 'vocab', label: 'Từ vựng', icon: BookOpen },
                    { id: 'grammar', label: 'Ngữ pháp', icon: FileText },
                    { id: 'skills', label: 'Kỹ năng', icon: Headphones }
                  ] as const
                ).map((t) => {
                  const Icon = t.icon;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setContentTab(t.id)}
                      className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg whitespace-nowrap transition ${
                        contentTab === t.id ? 'bg-white text-ink shadow-sm' : 'text-muted hover:text-ink'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 text-seal shrink-0" />
                      {t.label}
                    </button>
                  );
                })}
              </div>

              {contentTab === 'vocab' && (
                <button
                  type="button"
                  onClick={openAddVocabDrawer}
                  className="px-3.5 sm:px-4 py-2 rounded-xl seal-stamp text-white text-[11px] sm:text-xs font-bold inline-flex items-center gap-1.5 shadow-sm hover:opacity-95"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Thêm Từ vựng
                </button>
              )}
            </div>
          </div>

          {/* Subtab: VOCABULARY */}
          {contentTab === 'vocab' && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2.5 sm:gap-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(['ALL', 1, 2, 3, 4, 5] as const).map((lv) => {
                    const lvCount =
                      lv === 'ALL' ? vocabCountsByLevel.total : vocabCountsByLevel[String(lv)];
                    const active = vocabHskFilter === lv;
                    return (
                      <button
                        key={lv}
                        type="button"
                        onClick={() => {
                          setVocabHskFilter(lv);
                          setVocabPage(1);
                        }}
                        className={`inline-flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl text-[11px] sm:text-xs font-bold transition ${
                          active
                            ? 'bg-lacquer text-white'
                            : 'bg-white border border-black/10 text-muted hover:text-ink'
                        }`}
                      >
                        <span>{lv === 'ALL' ? 'Tất cả' : `HSK ${lv}`}</span>
                        {typeof lvCount === 'number' && (
                          <span
                            className={`px-1.5 py-0.2 rounded text-[10px] font-mono ${
                              active ? 'bg-white/15 text-white' : 'bg-black/5 text-muted'
                            }`}
                          >
                            {lvCount.toLocaleString('vi-VN')}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-2 w-full sm:w-auto">
                  <div className="relative flex-1 sm:flex-none">
                    <Search className="w-3.5 h-3.5 text-muted absolute left-3 top-3 sm:top-2.5" />
                    <input
                      value={vocabSearch}
                      onChange={(e) => setVocabSearch(e.target.value)}
                      placeholder="Tìm Hán tự, Pinyin, nghĩa..."
                      className="pl-8 pr-3 py-2 rounded-xl border border-black/10 bg-white text-base sm:text-xs w-full sm:w-56 focus:outline-none focus:border-seal font-han"
                    />
                  </div>
                  <div className="inline-flex p-1 rounded-xl bg-white border border-black/10">
                    <button
                      type="button"
                      onClick={() => setVocabViewMode('gallery')}
                      title="Dạng thẻ Sứ"
                      className={`p-1.5 rounded-lg ${
                        vocabViewMode === 'gallery' ? 'bg-lacquer text-white' : 'text-muted'
                      }`}
                    >
                      <LayoutGrid className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setVocabViewMode('table')}
                      title="Dạng bảng"
                      className={`p-1.5 rounded-lg ${
                        vocabViewMode === 'table' ? 'bg-lacquer text-white' : 'text-muted'
                      }`}
                    >
                      <List className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>

              {vocabViewMode === 'gallery' ? (
                <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  {vocabList.map((v) => (
                    <div
                      key={v.id}
                      className="luminous-card rounded-3xl p-4 mizige-faint flex flex-col justify-between gap-3 hover:border-gold/50 transition"
                    >
                      <div className="flex items-center justify-between">
                        <span className="px-2 py-0.5 rounded-md bg-seal-soft text-seal text-[10px] font-extrabold">
                          HSK {v.hskLevel}
                        </span>
                        <span className="text-[10px] font-bold text-muted">{v.topic}</span>
                      </div>

                      <div className="text-center py-1">
                        <div className="font-serifhan text-4xl font-bold text-ink">{v.hanzi}</div>
                        <div className="font-pinyin text-xs font-bold text-celadon mt-1">{v.pinyin}</div>
                        <div className="text-xs font-extrabold text-ink mt-1">{v.meaning}</div>
                      </div>

                      <div className="flex items-center justify-between pt-2 border-t border-black/5">
                        <button
                          type="button"
                          onClick={() => speakChinese(v.hanzi)}
                          className="p-1.5 rounded-lg bg-white border border-black/10 text-muted hover:text-celadon"
                          title="Phát âm chuẩn"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                        </button>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingVocab(v);
                              setVocabDrawerOpen(true);
                            }}
                            className="p-1.5 rounded-lg bg-white border border-black/10 text-muted hover:text-ink"
                            title="Chỉnh sửa"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteVocab(v)}
                            className="p-1.5 rounded-lg bg-white border border-black/10 text-muted hover:text-seal"
                            title="Xóa từ"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="luminous-card rounded-3xl overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-xuan border-b border-black/5 text-[11px] uppercase text-muted">
                        <tr>
                          <th className="px-4 py-3">Chữ Hán</th>
                          <th className="px-4 py-3">Pinyin</th>
                          <th className="px-4 py-3">Nghĩa tiếng Việt</th>
                          <th className="px-4 py-3">Cấp độ</th>
                          <th className="px-4 py-3">Chủ đề</th>
                          <th className="px-4 py-3 text-right">Thao tác</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-black/5 bg-white">
                        {vocabList.map((v) => (
                          <tr key={v.id} className="hover:bg-xuan/60">
                            <td className="px-4 py-3 font-han text-base font-bold text-ink">
                              {v.hanzi}
                            </td>
                            <td className="px-4 py-3 font-pinyin text-celadon font-semibold">
                              {v.pinyin}
                            </td>
                            <td className="px-4 py-3 font-semibold text-ink">{v.meaning}</td>
                            <td className="px-4 py-3">
                              <span className="px-2 py-0.5 rounded bg-seal-soft text-seal font-bold text-[10px]">
                                HSK {v.hskLevel}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-muted">{v.topic}</td>
                            <td className="px-4 py-3 text-right space-x-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingVocab(v);
                                  setVocabDrawerOpen(true);
                                }}
                                className="px-2.5 py-1 rounded-lg border border-black/10 font-bold hover:border-ink"
                              >
                                Sửa
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteVocab(v)}
                                className="px-2.5 py-1 rounded-lg bg-seal-soft text-seal font-bold hover:bg-seal hover:text-white"
                              >
                                Xóa
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Admin Vocab Pagination Bar */}
              <div className="luminous-card rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-muted">
                <span>
                  Trang <b className="text-ink">{vocabPage}</b> / {vocabTotalPages} · Hiển thị{' '}
                  <b className="text-ink">{vocabList.length}</b> /{' '}
                  <b className="text-ink">{vocabTotal.toLocaleString('vi-VN')}</b> từ vựng
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={vocabPage <= 1}
                    onClick={() => setVocabPage((p) => Math.max(1, p - 1))}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white border border-black/10 text-ink disabled:opacity-40 hover:border-seal"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" /> Trước
                  </button>
                  <button
                    type="button"
                    disabled={vocabPage >= vocabTotalPages}
                    onClick={() => setVocabPage((p) => Math.min(vocabTotalPages, p + 1))}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white border border-black/10 text-ink disabled:opacity-40 hover:border-seal"
                  >
                    Sau <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Subtab: GRAMMAR */}
          {contentTab === 'grammar' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(['ALL', 1, 2, 3, 4, 5] as const).map((lv) => {
                    const cnt = lv === 'ALL' ? grammarList.length : grammarCountsByLevel[lv] || 0;
                    const active = grammarHskFilter === lv;
                    return (
                      <button
                        key={String(lv)}
                        type="button"
                        onClick={() => {
                          setGrammarHskFilter(lv);
                          setGrammarPage(1);
                        }}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                          active
                            ? 'bg-lacquer text-white'
                            : 'bg-white border border-black/10 text-muted hover:text-ink'
                        }`}
                      >
                        <span>{lv === 'ALL' ? 'Tất cả HSK' : `HSK ${lv}`}</span>
                        <span
                          className={`px-1.5 py-0.2 rounded text-[10px] font-mono ${
                            active ? 'bg-white/15 text-white' : 'bg-black/5 text-muted'
                          }`}
                        >
                          {cnt}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="relative w-full sm:w-auto">
                  <Search className="w-3.5 h-3.5 text-muted absolute left-3 top-3 sm:top-2.5" />
                  <input
                    value={grammarSearch}
                    onChange={(e) => {
                      setGrammarSearch(e.target.value);
                      setGrammarPage(1);
                    }}
                    placeholder="Tìm tên chủ điểm, công thức..."
                    className="pl-8 pr-3 py-2 rounded-xl border border-black/10 bg-white text-base sm:text-xs w-full sm:w-60 focus:outline-none focus:border-seal font-han"
                  />
                </div>
              </div>

              <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
                {pagedGrammar.map((g) => (
                  <div key={g.id} className="luminous-card rounded-3xl p-5 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="px-2.5 py-0.5 rounded-lg bg-gold-soft gold-hairline text-gold text-[10px] font-extrabold">
                        HSK {g.hskLevel}
                      </span>
                      <span className="text-[11px] font-bold text-muted">
                        {g.learnersCount} học viên đã học
                      </span>
                    </div>
                    <h3 className="font-extrabold text-sm text-ink font-han">
                      {g.title.replace(/^HSK\s*\d+\s*[·\-–—:]\s*/i, '')}
                    </h3>
                    <div className="px-3 py-2 rounded-xl bg-xuan border border-black/5 text-xs text-seal font-bold font-han">
                      {g.formula}
                    </div>
                    <p className="text-xs text-muted leading-relaxed line-clamp-3">{g.summary}</p>
                    <div className="pt-2 border-t border-black/5 flex items-center justify-between text-[11px] font-bold text-celadon">
                      <span>{g.examplesCount} ví dụ</span>
                      <span>{g.quizzesCount} bài tập trắc nghiệm</span>
                    </div>
                  </div>
                ))}
              </div>

              <div className="luminous-card rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-muted">
                <span>
                  Trang <b className="text-ink">{grammarPage}</b> / {grammarTotalPages} · Hiển thị{' '}
                  <b className="text-ink">{pagedGrammar.length}</b> /{' '}
                  <b className="text-ink">{filteredGrammar.length}</b> chủ điểm ngữ pháp
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={grammarPage <= 1}
                    onClick={() => setGrammarPage((p) => Math.max(1, p - 1))}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white border border-black/10 text-ink disabled:opacity-40 hover:border-seal"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" /> Trước
                  </button>
                  <button
                    type="button"
                    disabled={grammarPage >= grammarTotalPages}
                    onClick={() => setGrammarPage((p) => Math.min(grammarTotalPages, p + 1))}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white border border-black/10 text-ink disabled:opacity-40 hover:border-seal"
                  >
                    Sau <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Subtab: SKILLS (Nghe - Nói HSK 3.0 - Đọc - Viết) */}
          {contentTab === 'skills' && skillsSummary && (
            <div className="grid md:grid-cols-2 xl:grid-cols-4 gap-4">
              <div className="luminous-card rounded-3xl p-4 sm:p-5 space-y-3 min-w-0">
                <div className="flex items-center gap-2 font-extrabold text-sm text-ink">
                  <Headphones className="w-4 h-4 text-celadon shrink-0" />
                  Nghe hiểu ({skillsSummary.listening.length})
                </div>
                <div className="max-h-[480px] overflow-y-auto pr-1 space-y-2">
                  {skillsSummary.listening.map((l) => (
                    <div key={l.id} className="p-3 rounded-2xl bg-white border border-black/5 text-xs space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-ink truncate font-han">{l.title}</span>
                        <span className="text-[10px] font-bold text-celadon shrink-0">HSK {l.hskLevel}</span>
                      </div>
                      {l.pinyin && (
                        <div className="font-pinyin text-[11px] text-seal line-clamp-1">{l.pinyin}</div>
                      )}
                      <div className="text-[11px] text-muted line-clamp-2">{l.translation}</div>
                      <div className="text-[10px] tabular-nums text-muted">{l.questionsCount} câu hỏi</div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="luminous-card rounded-3xl p-4 sm:p-5 space-y-3 min-w-0">
                <div className="flex items-center gap-2 font-extrabold text-sm text-ink">
                  <Mic className="w-4 h-4 text-indigo-600 shrink-0" />
                  Luyện Nói 3.0 ({(skillsSummary.speaking || []).length})
                </div>
                <div className="max-h-[480px] overflow-y-auto pr-1 space-y-2">
                  {(skillsSummary.speaking || []).map((s) => (
                    <div key={s.id} className="p-3 rounded-2xl bg-white border border-black/5 text-xs space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-ink truncate">{s.title}</span>
                        <span className="text-[10px] font-bold text-indigo-600 shrink-0">HSK {s.hskLevel}</span>
                      </div>
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="font-han text-[11px] text-ink truncate">{s.promptHanzi}</span>
                        <button
                          type="button"
                          onClick={() => speakChinese(s.promptHanzi)}
                          className="p-1 rounded-lg bg-celadon-soft text-celadon shrink-0"
                          title="Nghe đọc mẫu"
                        >
                          <Volume2 className="w-3 h-3" />
                        </button>
                      </div>
                      <div className="text-[10px] text-muted truncate">{s.taskType}</div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="luminous-card rounded-3xl p-4 sm:p-5 space-y-3 min-w-0">
                <div className="flex items-center gap-2 font-extrabold text-sm text-ink">
                  <BookOpen className="w-4 h-4 text-gold shrink-0" />
                  Đọc hiểu ({skillsSummary.reading.length})
                </div>
                <div className="max-h-[480px] overflow-y-auto pr-1 space-y-2">
                  {skillsSummary.reading.map((r) => (
                    <div key={r.id} className="p-3 rounded-2xl bg-white border border-black/5 text-xs space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-ink truncate font-han">{r.title}</span>
                        <span className="text-[10px] font-bold text-gold shrink-0">HSK {r.hskLevel}</span>
                      </div>
                      <div className="text-[11px] text-muted">
                        {r.paragraphsCount} đoạn văn · {r.questionsCount} câu trắc nghiệm
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="luminous-card rounded-3xl p-4 sm:p-5 space-y-3 min-w-0">
                <div className="flex items-center gap-2 font-extrabold text-sm text-ink">
                  <PenTool className="w-4 h-4 text-seal shrink-0" />
                  Luyện Viết AI ({skillsSummary.writing.length})
                </div>
                <div className="max-h-[480px] overflow-y-auto pr-1 space-y-2">
                  {skillsSummary.writing.map((w) => (
                    <div key={w.id} className="p-3 rounded-2xl bg-white border border-black/5 text-xs space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-ink truncate font-han">{w.title}</span>
                        <span className="text-[10px] font-bold text-seal shrink-0">HSK {w.hskLevel}</span>
                      </div>
                      <div className="text-[11px] text-muted line-clamp-2 font-han">{w.instruction}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ================================================================ */}
      {/* 3. HSK EXAMS & SPLIT QUESTION EDITOR                             */}
      {/* ================================================================ */}
      {section === 'exams' &&
        (editingExamId ? (
          <AdminExamSplitEditor
            examId={editingExamId}
            onBack={() => setEditingExamId(null)}
            onQuestionsChanged={() => {
              void Promise.all([loadExams(), loadStats()]);
            }}
            notify={notify}
          />
        ) : (
          <div className="space-y-5">
            <div className="luminous-card rounded-3xl p-4 sm:p-6 flex flex-wrap items-center justify-between gap-3 sm:gap-4">
              <div className="min-w-0">
                <div className="text-[10px] font-extrabold uppercase tracking-wider text-seal">
                  Ngân hàng Đề thi thử mô phỏng HSK 3.0 (Cấp 1–5)
                </div>
                <h1 className="text-lg sm:text-2xl font-extrabold text-ink leading-snug">
                  Quản lý Bộ đề ({exams.length} đề · {totalExamQuestions.toLocaleString('vi-VN')} câu hỏi)
                </h1>
                <p className="text-[11px] sm:text-xs text-muted mt-0.5">
                  Tạo đề mới, theo dõi lượt làm bài và biên soạn câu hỏi Nghe – Đọc – Viết – Nói.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowExamModal(true)}
                className="px-3.5 sm:px-4 py-2 sm:py-2.5 rounded-xl seal-stamp text-white text-[11px] sm:text-xs font-bold inline-flex items-center gap-1.5 shadow-sm hover:opacity-95"
              >
                <Plus className="w-4 h-4" />
                Tạo bộ đề HSK mới
              </button>
            </div>

            {/* HSK 1-5 Level Filter + Search */}
            <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2.5 sm:gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {(['ALL', 1, 2, 3, 4, 5] as const).map((lv) => {
                  const cnt = lv === 'ALL' ? exams.length : examCountsByLevel[lv] || 0;
                  const active = examHskFilter === lv;
                  return (
                    <button
                      key={String(lv)}
                      type="button"
                      onClick={() => setExamHskFilter(lv)}
                      className={`inline-flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl text-[11px] sm:text-xs font-bold transition ${
                        active
                          ? 'bg-lacquer text-white'
                          : 'bg-white border border-black/10 text-muted hover:text-ink'
                      }`}
                    >
                      <span>{lv === 'ALL' ? 'Tất cả' : `HSK ${lv}`}</span>
                      <span
                        className={`px-1.5 py-0.2 rounded text-[10px] font-mono ${
                          active ? 'bg-white/15 text-white' : 'bg-black/5 text-muted'
                        }`}
                      >
                        {cnt}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="relative w-full sm:w-auto">
                <Search className="w-3.5 h-3.5 text-muted absolute left-3 top-3 sm:top-2.5" />
                <input
                  value={examSearch}
                  onChange={(e) => setExamSearch(e.target.value)}
                  placeholder="Tìm bộ đề mô phỏng (Cấp 1–5, Bộ 01...)"
                  className="pl-8 pr-3 py-2 rounded-xl border border-black/10 bg-white text-base sm:text-xs w-full sm:w-60 focus:outline-none focus:border-seal"
                />
              </div>
            </div>

            <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">
              {filteredExams.map((ex) => {
                const readiness = Math.min(100, Math.round((ex.questionCount / 10) * 100));
                return (
                  <div
                    key={ex.id}
                    className="luminous-card rounded-3xl p-5 flex flex-col justify-between gap-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1.5">
                        <span className="inline-block px-2.5 py-0.5 rounded-lg bg-gold-soft gold-hairline text-gold text-[10px] font-extrabold">
                          HSK {ex.level} · {ex.durationMin} phút
                        </span>
                        <h3 className="font-extrabold text-base text-ink leading-snug">{ex.title}</h3>
                        <p className="text-xs text-muted line-clamp-2">{ex.description}</p>
                      </div>
                      <ProgressRingSvg
                        pct={readiness}
                        valueLabel={`${ex.questionCount}`}
                        subLabel="Câu hỏi"
                        color="#D1342F"
                        track="rgba(20,22,31,0.08)"
                        textColor="#14161F"
                      />
                    </div>

                    <div className="pt-3 border-t border-black/5 flex items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-muted">{ex.attemptCount} lượt thi</span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setEditingExamId(ex.id)}
                          className="px-3 py-1.5 rounded-xl bg-lacquer text-white font-bold hover:opacity-90 transition"
                        >
                          Mở Split Editor
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteExam(ex)}
                          className="p-2 rounded-xl bg-seal-soft text-seal hover:bg-seal hover:text-white transition"
                          title="Xóa đề thi"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}

      {/* ================================================================ */}
      {/* 4. USERS 360° & RBAC                                             */}
      {/* ================================================================ */}
      {section === 'users' && (
        <div className="space-y-5">
          <div className="luminous-card rounded-3xl p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <div className="text-[10px] font-extrabold uppercase tracking-wider text-celadon">
                Học viên 360° &amp; Phân quyền RBAC
              </div>
              <h1 className="text-xl sm:text-2xl font-extrabold text-ink">
                Danh sách Tài khoản ({users.length})
              </h1>
              <p className="text-xs text-muted mt-0.5">
                Thêm, sửa, khóa/mở khóa hoặc xóa tài khoản học viên và xem hồ sơ 360° chi tiết.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 w-full lg:w-auto">
              <div className="relative flex-1 sm:flex-none">
                <Search className="w-3.5 h-3.5 text-muted absolute left-3 top-3 sm:top-2.5" />
                <input
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Tìm tên, email, HSK..."
                  className="pl-8 pr-3 py-2 rounded-xl border border-black/10 bg-white text-base sm:text-xs w-full sm:w-52 focus:outline-none focus:border-seal"
                />
              </div>
              <div className="inline-flex p-1 rounded-xl bg-black/[0.04] text-[11px] sm:text-xs font-bold">
                {(
                  [
                    { id: 'ALL', label: 'Tất cả' },
                    { id: 'LEARNER', label: 'Học viên' },
                    { id: 'ADMIN', label: 'Admin' },
                    { id: 'LOCKED', label: 'Khóa' }
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setUserFilter(f.id)}
                    className={`flex-1 sm:flex-none px-2.5 sm:px-3 py-1.5 rounded-lg whitespace-nowrap transition ${
                      userFilter === f.id ? 'bg-white text-ink shadow-sm' : 'text-muted hover:text-ink'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditingUser(null);
                  setUserDrawerOpen(true);
                }}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl seal-stamp text-white text-xs font-bold shadow-sm hover:opacity-95 transition whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" /> Thêm học viên
              </button>
            </div>
          </div>

          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredUsers.map((u) => (
              <div
                key={u.id}
                className="luminous-card rounded-3xl p-5 flex flex-col justify-between gap-4 hover:border-seal/30 transition"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-11 h-11 rounded-2xl flex items-center justify-center text-white font-extrabold text-xs shrink-0 ${
                        u.role === 'ADMIN' ? 'seal-stamp' : 'bg-lacquer'
                      }`}
                    >
                      {u.name
                        .replace(/\([^)]*\)/g, ' ')
                        .trim()
                        .split(/\s+/)
                        .filter(Boolean)
                        .slice(-2)
                        .map((p) => p[0])
                        .join('')
                        .toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <div className="font-extrabold text-sm text-ink truncate">{u.name}</div>
                      <div className="text-[11px] text-muted truncate">{u.email}</div>
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold shrink-0 ${
                      u.role === 'ADMIN'
                        ? 'bg-gold-soft text-gold gold-hairline'
                        : 'bg-celadon-soft text-celadon'
                    }`}
                  >
                    {u.role}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 text-center text-[11px] bg-xuan rounded-2xl p-2.5 border border-black/5">
                  <div>
                    <div className="font-extrabold text-ink">{u.currentLevel}</div>
                    <div className="text-[10px] text-muted">Hiện tại</div>
                  </div>
                  <div>
                    <div className="font-extrabold text-gold">🔥 {u.streak}</div>
                    <div className="text-[10px] text-muted">Streak</div>
                  </div>
                  <div>
                    <div className="font-extrabold text-celadon">{u.dailyGoalPct}%</div>
                    <div className="text-[10px] text-muted">Mục tiêu</div>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-1.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setInspectUserId(u.id)}
                    className="flex-1 py-2 rounded-xl bg-lacquer text-white font-bold hover:opacity-90 transition"
                  >
                    Xem hồ sơ 360°
                  </button>
                  {u.role !== 'ADMIN' && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingUser(u);
                          setUserDrawerOpen(true);
                        }}
                        className="p-2 rounded-xl border bg-white border-black/10 text-muted hover:text-ink hover:border-ink transition"
                        title="Sửa tài khoản học viên"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleQuickToggleActive(u)}
                        className={`p-2 rounded-xl border transition ${
                          u.isActive
                            ? 'bg-white border-black/10 text-muted hover:text-amber-700 hover:border-amber-400'
                            : 'bg-amber-50 border-amber-300 text-amber-700'
                        }`}
                        title={u.isActive ? 'Khóa tài khoản' : 'Mở khóa tài khoản'}
                      >
                        {u.isActive ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeletingUser(u)}
                        className="p-2 rounded-xl border bg-white border-black/10 text-muted hover:text-seal hover:border-seal hover:bg-seal-soft/60 transition"
                        title="Xóa tài khoản học viên"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ================================================================ */}
      {/* 5. QWEN AI TELEMETRY & PROMPT TESTER                             */}
      {/* ================================================================ */}
      {section === 'ai' && (
        <div className="space-y-5">
          {/* AI Aura Header */}
          <div className="ai-aura text-white rounded-[28px] p-6 sm:p-7 flex flex-col lg:flex-row lg:items-center justify-between gap-5 shadow-xl">
            <div className="space-y-2 max-w-xl">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/15 text-[11px] font-bold">
                <Sparkles className="w-3.5 h-3.5" />
                Qwen AI Telemetry &amp; Adapter Diagnostics
              </div>
              <h1 className="text-xl sm:text-2xl font-extrabold">
                Giám sát Gia sư AI, Vision OCR &amp; Lộ trình Cá nhân hóa
              </h1>
              <p className="text-xs text-indigo-100 leading-relaxed">
                Chế độ hiện tại:{' '}
                <b className="text-white">{aiTelemetry?.config.mode || 'Đang tải...'}</b> · Model:{' '}
                <code className="bg-white/15 px-1.5 py-0.5 rounded font-mono">
                  {aiTelemetry?.config.model || 'qwen3.8-flash'}
                </code>{' '}
                · Vision:{' '}
                <code className="bg-white/15 px-1.5 py-0.5 rounded font-mono">
                  {aiTelemetry?.config.visionModel || 'qwen3.8-flash'}
                </code>
              </p>
            </div>
            <button
              type="button"
              onClick={() => loadAiTelemetry()}
              className="px-4 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold inline-flex items-center gap-1.5 self-start lg:self-center"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Làm mới Telemetry
            </button>
          </div>

          {/* 4 AI Metric Cards */}
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { lb: 'Tổng lượt gọi AI', val: aiTelemetry?.totals.totalCalls ?? 0, sub: 'Tất cả kênh' },
              { lb: 'Gia sư Copilot Chat', val: aiTelemetry?.totals.chatCount ?? 0, sub: 'SSE Streaming' },
              {
                lb: 'Chấm bài Viết & Vẽ',
                val: aiTelemetry?.totals.writingCount ?? 0,
                sub: `${aiTelemetry?.totals.visionWritingCount ?? 0} viết tay Canvas`
              },
              {
                lb: 'Hồ sơ Năng lực AI',
                val: aiTelemetry?.totals.profilesCount ?? 0,
                sub: `${aiTelemetry?.totals.analyzedTurns ?? 0} lượt phân tích · TB HSK ${aiTelemetry?.totals.avgEstimatedHsk ?? 0}`
              }
            ].map((m) => (
              <div key={m.lb} className="ai-border-card rounded-3xl p-5">
                <div className="text-[11px] font-bold text-muted">{m.lb}</div>
                <div className="text-2xl font-extrabold font-mono text-ink mt-1 tabular-nums">
                  {m.val}
                </div>
                <div className="text-[11px] font-semibold text-indigo-600 mt-1">{m.sub}</div>
              </div>
            ))}
          </div>

          {/* Prompt Tester + Adapter Info */}
          <div className="grid lg:grid-cols-12 gap-5">
            <form
              onSubmit={handleRunAiTest}
              className="lg:col-span-7 ai-border-card rounded-3xl p-5 sm:p-6 space-y-4 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="font-extrabold text-sm text-ink flex items-center gap-1.5">
                    <Cpu className="w-4 h-4 text-indigo-600 shrink-0" />
                    Kiểm thử Prompt AI trực tiếp
                  </h3>
                  <p className="text-[11px] text-muted">
                    Gửi yêu cầu thật qua <code className="font-mono">POST /api/admin/ai-test</code> để kiểm tra độ trễ &amp; Scope Guard.
                  </p>
                </div>
                <select
                  value={aiTestLevel}
                  onChange={(e) => setAiTestLevel(e.target.value)}
                  className="px-2.5 sm:px-3 py-1.5 rounded-xl border border-black/10 bg-white text-[11px] sm:text-xs font-bold shrink-0"
                >
                  <option value="Mới bắt đầu">Mới bắt đầu</option>
                  <option value="HSK 1">HSK 1</option>
                  <option value="HSK 2">HSK 2</option>
                  <option value="HSK 3">HSK 3</option>
                  <option value="HSK 4">HSK 4</option>
                  <option value="HSK 5">HSK 5</option>
                </select>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  value={aiTestPrompt}
                  onChange={(e) => setAiTestPrompt(e.target.value)}
                  placeholder="Nhập câu hỏi tiếng Trung hoặc ngữ pháp muốn test..."
                  className="flex-1 min-w-0 px-3.5 sm:px-4 py-2.5 rounded-xl border border-black/10 bg-white text-base sm:text-xs focus:outline-none focus:border-indigo-500 font-medium font-han"
                />
                <button
                  type="submit"
                  disabled={aiTesting}
                  className="px-4 py-2.5 rounded-xl ai-aura text-white font-bold shadow-sm hover:opacity-95 disabled:opacity-60 shrink-0"
                >
                  {aiTesting ? 'Đang chạy...' : 'Chạy thử AI'}
                </button>
              </div>

              {aiTestResult && (
                <div className="p-4 rounded-2xl bg-xuan border border-indigo-200 space-y-2 fade-in">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="px-2 py-0.5 rounded-md bg-indigo-100 text-indigo-700 font-mono text-[10px] font-bold">
                      {aiTestResult.modelUsed}
                    </span>
                    <span className="font-mono text-[10px] font-bold text-celadon">
                      Latency: {aiTestResult.latencyMs}ms
                    </span>
                  </div>
                  <div className="font-han text-lg font-bold text-ink">{aiTestResult.hanzi}</div>
                  <div className="font-pinyin text-[11px] text-celadon font-semibold">
                    {aiTestResult.pinyin}
                  </div>
                  <p className="text-xs text-ink leading-relaxed">{aiTestResult.reply}</p>
                </div>
              )}
            </form>

            <div className="lg:col-span-5 luminous-card rounded-3xl p-5 sm:p-6 space-y-3 text-xs">
              <h3 className="font-extrabold text-sm text-ink flex items-center gap-1.5">
                <Activity className="w-4 h-4 text-celadon" />
                Thông số Endpoint AI
              </h3>
              <div className="space-y-2">
                <div className="p-3 rounded-2xl bg-white border border-black/5">
                  <div className="text-[10px] font-bold text-muted">Base URL</div>
                  <div className="font-mono text-[11px] font-semibold text-ink break-all mt-0.5">
                    {aiTelemetry?.config.baseUrl}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="p-3 rounded-2xl bg-white border border-black/5">
                    <div className="text-[10px] font-bold text-muted">Text Model</div>
                    <div className="font-mono font-bold text-ink mt-0.5">
                      {aiTelemetry?.config.model}
                    </div>
                  </div>
                  <div className="p-3 rounded-2xl bg-white border border-black/5">
                    <div className="text-[10px] font-bold text-muted">Vision OCR</div>
                    <div className="font-mono font-bold text-ink mt-0.5">
                      {aiTelemetry?.config.visionModel}
                    </div>
                  </div>
                </div>
                <div className="p-3 rounded-2xl bg-white border border-black/5 space-y-1">
                  <div className="text-[10px] font-bold text-muted">Chính sách Role &amp; Tiết kiệm Token</div>
                  <div className="text-[11px] font-semibold text-ink">
                    {aiTelemetry?.config.rolesCount ?? 11} Role tách biệt · Đánh giá 8 kênh + Từ điển Hán-Việt (Nói &amp; Vẽ) · Ngữ cảnh {aiTelemetry?.config.historyWindow ?? 6} tin
                  </div>
                  <div className="text-[10px] text-celadon font-bold">
                    🔊 {aiTelemetry?.config.ttsEngine || 'Studio Neural TTS (Xiaoxiao / Yunxi + MP3 Cache)'}
                  </div>
                  {aiTelemetry?.config.dictionaryStats && (
                    <div className="text-[10px] text-indigo-600 font-bold tabular-nums">
                      📖 Từ điển song ngữ Trung ↔ Việt: {(aiTelemetry.config.dictionaryStats.offlineWordsCount ?? 94386).toLocaleString('vi-VN')} mục từ ({(aiTelemetry.config.dictionaryStats.offlineCharsCount ?? 3800).toLocaleString('vi-VN')} chữ chiết tự) nạp sẵn 0 token · {(aiTelemetry.config.dictionaryStats.cachedWordsCount + (aiTelemetry.config.dictionaryStats.viZhCachedCount ?? 0)).toLocaleString('vi-VN')} cache AI · {aiTelemetry.config.dictionaryStats.zeroTokenLookups ?? 0}/{aiTelemetry.config.dictionaryStats.totalLookups} lượt tra 0 token
                    </div>
                  )}
                </div>
                <div className="p-3 rounded-2xl bg-celadon-soft text-celadon font-bold flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  {aiTelemetry?.config.hasApiKey
                    ? `Đã kết nối ${aiTelemetry.config.mode} (${aiTelemetry.config.model}) trực tiếp.`
                    : 'Chưa cấu hình AI_API_KEY trong server/.env.'}
                </div>
              </div>
            </div>
          </div>

          {/* Top Recurring System-Wide Errors Aggregated by AI Profiler */}
          {aiTelemetry?.topSystemErrors && aiTelemetry.topSystemErrors.length > 0 && (
            <div className="luminous-card rounded-3xl p-5 sm:p-6 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-extrabold text-sm text-ink">
                    Top lỗi sai &amp; điểm yếu phổ biến toàn hệ thống (tổng hợp từ luyện tập, thi HSK &amp; hỏi đáp AI)
                  </h3>
                  <p className="text-[11px] text-muted">
                    Giúp giảng viên nhận diện nhanh điểm ngữ pháp &amp; kỹ năng học viên hay yếu nhất để bổ sung bài giảng &amp; đề luyện.
                  </p>
                </div>
                <span className="px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700 text-[10px] font-extrabold tabular-nums">
                  {aiTelemetry.totals.profilesCount ?? 0} hồ sơ · TB HSK {aiTelemetry.totals.avgEstimatedHsk ?? 0}
                </span>
              </div>
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {aiTelemetry.topSystemErrors.map((err) => (
                  <div key={err.code} className="p-3.5 rounded-2xl bg-white border border-seal/15 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-extrabold text-ink leading-snug">{err.topic}</span>
                      <span className="px-2 py-0.5 rounded-full bg-seal-soft text-seal text-[10px] font-extrabold shrink-0 tabular-nums">
                        {err.totalOccurrences} lượt
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-muted">
                      <span>
                        Phân loại: <b className="font-han text-seal">{err.grammarKeyword || (err.code.startsWith('exam_') || err.code.startsWith('skill_') ? 'Kỹ năng HSK' : 'Tổng hợp')}</b>
                      </span>
                      <span className="font-bold text-celadon tabular-nums">{err.affectedLearners} học viên</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Real AI Logs Table */}
          <div className="luminous-card rounded-3xl overflow-hidden">
            <div className="px-5 py-4 border-b border-black/5 flex items-center justify-between">
              <h3 className="font-extrabold text-sm text-ink">Nhật ký Phiên gọi Qwen AI gần nhất</h3>
              <span className="text-xs font-bold text-muted">
                {aiTelemetry?.logs.length ?? 0} bản ghi
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-xuan border-b border-black/5 text-[11px] uppercase text-muted">
                  <tr>
                    <th className="px-4 py-3">Kênh AI</th>
                    <th className="px-4 py-3">Học viên</th>
                    <th className="px-4 py-3">Nội dung đầu vào</th>
                    <th className="px-4 py-3">Kết quả</th>
                    <th className="px-4 py-3">Thời gian</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-black/5 bg-white">
                  {(aiTelemetry?.logs || []).map((log) => (
                    <tr key={log.id} className="hover:bg-xuan/60">
                      <td className="px-4 py-3">
                        <div className="font-bold text-ink">{log.channel}</div>
                        <div className="font-mono text-[10px] text-indigo-600">{log.model}</div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-bold text-ink">{log.userName}</div>
                        <div className="text-[10px] text-muted">{log.userLevel}</div>
                      </td>
                      <td className="px-4 py-3 font-han max-w-xs truncate text-ink">
                        {log.promptPreview}
                      </td>
                      <td className="px-4 py-3 text-celadon font-semibold">{log.resultSummary}</td>
                      <td className="px-4 py-3 font-mono text-[11px] text-muted">
                        {formatShortTime(log.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================ */}
      {/* 6. SETTINGS & SECURITY                                           */}
      {/* ================================================================ */}
      {section === 'settings' && (
        <div className="space-y-5">
          <div className="luminous-card rounded-3xl p-5 sm:p-6">
            <div className="text-[10px] font-extrabold uppercase tracking-wider text-gold">
              Cấu hình Hệ thống &amp; Bảo mật Tách biệt
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-ink mt-1">
              Kiến trúc Bảo mật Cổng Quản trị &amp; Hạ tầng PostgreSQL
            </h1>
            <p className="text-xs text-muted mt-1">
              Xác nhận trạng thái phân tách hoàn toàn giữa Cổng Học viên và Cổng Quản trị viên.
            </p>
          </div>

          <div className="grid md:grid-cols-3 gap-5 text-xs">
            <div className="luminous-card rounded-3xl p-5 space-y-3">
              <div className="w-10 h-10 rounded-2xl seal-stamp text-white flex items-center justify-center">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <h3 className="font-extrabold text-sm text-ink">Phân tách RBAC Nghiêm ngặt</h3>
              <ul className="space-y-2 text-muted leading-relaxed">
                <li>
                  • Cổng đăng nhập riêng: <code className="font-mono text-seal">/admin/login</code>
                </li>
                <li>
                  • Endpoint xác thực riêng: <code className="font-mono text-ink">POST /api/admin/auth/login</code>
                </li>
                <li>
                  • Tài khoản <code className="font-mono">LEARNER</code> bị chặn với HTTP 403.
                </li>
              </ul>
            </div>

            <div className="luminous-card rounded-3xl p-5 space-y-3">
              <div className="w-10 h-10 rounded-2xl bg-celadon text-white flex items-center justify-center">
                <Database className="w-5 h-5" />
              </div>
              <h3 className="font-extrabold text-sm text-ink">PostgreSQL 16 + Prisma ORM</h3>
              <ul className="space-y-2 text-muted leading-relaxed">
                <li>• Tổng tài khoản: <b className="text-ink">{stats?.usersCount ?? '--'}</b></li>
                <li>• Từ vựng &amp; Ngữ pháp: <b className="text-ink">{stats?.vocabCount ?? '--'}</b> từ / <b className="text-ink">{stats?.grammarCount ?? '--'}</b> bài</li>
                <li>• Kho 4 Kỹ năng (Nghe–Nói–Đọc–Viết): <b className="text-ink">{stats?.skillsCount?.toLocaleString('vi-VN') ?? '--'}</b> bài</li>
                <li>• Từ điển song ngữ ngoại tuyến: <b className="text-ink">{(stats?.dictionaryStats?.offlineWordsCount ?? 94386).toLocaleString('vi-VN')}</b> mục từ / <b className="text-ink">{(stats?.dictionaryStats?.offlineCharsCount ?? 3800).toLocaleString('vi-VN')}</b> chữ (0 token)</li>
                <li>• Bộ đề HSK &amp; Bài thi: <b className="text-ink">{stats?.examsCount ?? '--'}</b> đề / <b className="text-ink">{stats?.examAttemptsCount ?? '--'}</b> lượt thi</li>
              </ul>
              <button
                type="button"
                disabled={syncingCaches}
                onClick={handleSyncAllCaches}
                className="w-full py-2 px-3 rounded-xl bg-celadon-soft text-celadon border border-celadon/25 hover:bg-celadon hover:text-white font-bold transition disabled:opacity-50"
              >
                {syncingCaches ? 'Đang đồng bộ bộ đệm...' : '🔄 Đồng bộ bộ đệm dữ liệu ngay'}
              </button>
            </div>

            <div className="luminous-card rounded-3xl p-5 space-y-3">
              <div className="w-10 h-10 rounded-2xl bg-lacquer text-white flex items-center justify-center">
                <Globe className="w-5 h-5 text-amber-300" />
              </div>
              <h3 className="font-extrabold text-sm text-ink">Cloudflare Tunnel &amp; Studio Audio</h3>
              <ul className="space-y-2 text-muted leading-relaxed">
                <li>• Express Production (<code className="font-mono">:4000</code>) phục vụ trực tiếp Frontend + API qua Cloudflare Tunnel.</li>
                <li>• Giọng đọc Studio Neural TTS (<code className="font-mono">/api/tts</code>) kèm bộ đệm MP3 cục bộ.</li>
                <li>• Cookie phiên HttpOnly JWT bảo vệ bởi middleware <code className="font-mono">requireAdmin</code>.</li>
                <li className="inline-flex items-center gap-1.5 text-celadon font-bold pt-1">
                  <Server className="w-3.5 h-3.5" /> Trạng thái: Sẵn sàng vận hành
                </li>
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================ */}
      {/* CREATE EXAM MODAL                                                */}
      {/* ================================================================ */}
      {showExamModal && (
        <AdminCreateExamModal
          onClose={() => setShowExamModal(false)}
          onCreated={async () => {
            await Promise.all([loadExams(), loadStats()]);
          }}
          notify={notify}
        />
      )}

      {/* Slide-over Drawers */}
      {vocabDrawerOpen && (
        <VocabStudioDrawer
          editingItem={editingVocab}
          onClose={() => {
            setVocabDrawerOpen(false);
            setEditingVocab(null);
          }}
          onSaved={async () => {
            await Promise.all([loadContent(), loadStats()]);
          }}
          notify={notify}
        />
      )}

      {inspectUserId && (
        <User360Drawer
          userId={inspectUserId}
          onClose={() => setInspectUserId(null)}
          onUpdated={async () => {
            if (section === 'users') await loadUsers();
            await loadStats();
          }}
          onEditUser={(u) => {
            setEditingUser(u);
            setUserDrawerOpen(true);
          }}
          onDeleteUser={(u) => setDeletingUser(u)}
          notify={notify}
        />
      )}

      {userDrawerOpen && (
        <LearnerAccountDrawer
          editingUser={editingUser}
          onClose={() => {
            setUserDrawerOpen(false);
            setEditingUser(null);
          }}
          onSaved={async () => {
            await Promise.all([loadUsers(), loadStats()]);
          }}
          notify={notify}
        />
      )}

      {deletingUser && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget && !deletingBusy) setDeletingUser(null);
          }}
          className="fixed inset-0 z-50 bg-lacquer/50 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md bg-white rounded-3xl p-6 shadow-2xl border border-black/10 space-y-4 fade-in text-xs">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-seal-soft text-seal flex items-center justify-center shrink-0">
                  <Trash2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-ink">Xóa tài khoản học viên?</h3>
                  <p className="text-[11px] text-muted">Thao tác này không thể hoàn tác.</p>
                </div>
              </div>
              <button
                type="button"
                disabled={deletingBusy}
                onClick={() => setDeletingUser(null)}
                className="p-1.5 rounded-xl bg-xuan text-muted hover:text-ink"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 rounded-2xl bg-xuan border border-black/5 space-y-1">
              <div className="font-extrabold text-sm text-ink">{deletingUser.name}</div>
              <div className="text-muted">{deletingUser.email}</div>
              <div className="text-[11px] text-seal font-semibold pt-1">
                Toàn bộ tiến độ học, lộ trình AI, lịch sử thi thử và trò chuyện AI của học viên này sẽ bị xóa vĩnh viễn.
              </div>
            </div>

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                disabled={deletingBusy}
                onClick={() => setDeletingUser(null)}
                className="flex-1 py-2.5 rounded-xl bg-xuan border border-black/10 font-bold text-ink hover:bg-black/5"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={deletingBusy}
                onClick={handleConfirmDeleteUser}
                className="flex-1 py-2.5 rounded-xl bg-seal text-white font-bold shadow-md hover:opacity-95 disabled:opacity-60"
              >
                {deletingBusy ? 'Đang xóa...' : 'Xác nhận xóa vĩnh viễn'}
              </button>
            </div>
          </div>
        </div>
      )}
    </AdminLayout>
  );
}

export default AdminPortalPage;
