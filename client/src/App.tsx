import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { CopilotDrawer } from './components/CopilotDrawer';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AppProvider, useApp } from './context/AppContext';
import { apiFetchCached } from './lib/api';
import { LandingPage } from './pages/LandingPage';

const loadAuthPage = () => import('./pages/AuthPage');
const loadDashboardPage = () => import('./pages/DashboardPage');
const loadRoadmapPage = () => import('./pages/RoadmapPage');
const loadVocabPage = () => import('./pages/VocabPage');
const loadDictionaryPage = () => import('./pages/DictionaryPage');
const loadGrammarPage = () => import('./pages/GrammarPage');
const loadSkillsPage = () => import('./pages/SkillsPage');
const loadHskExamPage = () => import('./pages/HskExamPage');
const loadAiTutorPage = () => import('./pages/AiTutorPage');
const loadAdminLoginPage = () => import('./pages/admin/AdminLoginPage');
const loadAdminPortalPage = () => import('./pages/admin/AdminPortalPage');

const AuthPage = lazy(() => loadAuthPage().then((m) => ({ default: m.AuthPage })));
const DashboardPage = lazy(() => loadDashboardPage().then((m) => ({ default: m.DashboardPage })));
const RoadmapPage = lazy(() => loadRoadmapPage().then((m) => ({ default: m.RoadmapPage })));
const VocabPage = lazy(() => loadVocabPage().then((m) => ({ default: m.VocabPage })));
const DictionaryPage = lazy(() => loadDictionaryPage().then((m) => ({ default: m.DictionaryPage })));
const GrammarPage = lazy(() => loadGrammarPage().then((m) => ({ default: m.GrammarPage })));
const SkillsPage = lazy(() => loadSkillsPage().then((m) => ({ default: m.SkillsPage })));
const HskExamPage = lazy(() => loadHskExamPage().then((m) => ({ default: m.HskExamPage })));
const AiTutorPage = lazy(() => loadAiTutorPage().then((m) => ({ default: m.AiTutorPage })));
const AdminLoginPage = lazy(() => loadAdminLoginPage().then((m) => ({ default: m.AdminLoginPage })));
const AdminPortalPage = lazy(() => loadAdminPortalPage().then((m) => ({ default: m.AdminPortalPage })));

const prefetchedRoutes = new Set<string>();
export function prefetchRoute(path: string): void {
  if (prefetchedRoutes.has(path)) return;
  prefetchedRoutes.add(path);

  if (path === '/dashboard') {
    void loadDashboardPage();
    void apiFetchCached('/dashboard').catch(() => {});
  } else if (path === '/roadmap') {
    void loadRoadmapPage();
    void apiFetchCached('/roadmap').catch(() => {});
  } else if (path === '/dictionary') {
    void loadDictionaryPage();
  } else if (path === '/vocab') {
    void loadVocabPage();
    void apiFetchCached('/vocab?page=1&limit=24').catch(() => {});
  } else if (path === '/grammar') {
    void loadGrammarPage();
    void apiFetchCached('/grammar', { ttlMs: 300_000 }).catch(() => {});
  } else if (path === '/skills') {
    void loadSkillsPage();
    void apiFetchCached('/skills/summary', { ttlMs: 300_000 }).catch(() => {});
  } else if (path === '/hsk') {
    void loadHskExamPage();
    void apiFetchCached('/exams', { ttlMs: 180_000 }).catch(() => {});
  } else if (path === '/ai-tutor') {
    void loadAiTutorPage();
    void apiFetchCached('/ai/sessions?includeLatest=1').catch(() => {});
  }
}

function PageLoader() {
  return (
    <div className="min-h-screen flex items-center justify-center p-6">
      <div className="luminous-card rounded-2xl px-5 py-3.5 flex items-center gap-3 text-xs font-bold text-muted">
        <span className="w-2.5 h-2.5 rounded-full bg-seal animate-pulse" />
        Đang mở trang học...
      </div>
    </div>
  );
}

function NotFoundPage() {
  return (
    <div className="min-h-screen flex items-center justify-center p-6">
      <div className="max-w-md w-full luminous-card rounded-3xl p-8 text-center space-y-4">
        <div className="font-mono text-4xl font-extrabold text-seal">404</div>
        <h1 className="text-lg font-extrabold text-ink">Không tìm thấy trang này</h1>
        <p className="text-xs text-muted">Đường dẫn bạn truy cập không tồn tại hoặc đã thay đổi.</p>
        <Link to="/" className="inline-block px-5 py-2.5 rounded-xl bg-lacquer text-white text-xs font-bold">
          Quay về Trang chủ
        </Link>
      </div>
    </div>
  );
}

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, authLoading } = useApp();
  if (authLoading) {
    return <PageLoader />;
  }
  if (!user) return <Navigate to="/auth" replace />;
  return <>{children}</>;
}

function AdminRoute({ children }: { children: React.ReactNode }) {
  const { user, authLoading } = useApp();
  if (authLoading) {
    return <div className="min-h-screen lacquer-panel flex items-center justify-center text-sm font-semibold text-white">Đang xác thực Admin Console...</div>;
  }
  if (!user || user.role !== 'ADMIN') return <Navigate to="/admin/login" replace />;
  return <>{children}</>;
}

function AppRoutes() {
  const location = useLocation();
  const isAdminPath = location.pathname.startsWith('/admin');

  return (
    <Suspense fallback={<PageLoader />}>
      <Routes>
        {/* Learner & Public Portal */}
        <Route path="/" element={<LandingPage />} />
        <Route path="/auth" element={<AuthPage />} />
        <Route path="/dashboard" element={<ProtectedRoute><DashboardPage /></ProtectedRoute>} />
        <Route path="/roadmap" element={<ProtectedRoute><RoadmapPage /></ProtectedRoute>} />
        <Route path="/vocab" element={<ProtectedRoute><VocabPage /></ProtectedRoute>} />
        <Route path="/dictionary" element={<ProtectedRoute><DictionaryPage /></ProtectedRoute>} />
        <Route path="/dictionary/:word" element={<ProtectedRoute><DictionaryPage /></ProtectedRoute>} />
        <Route path="/grammar" element={<ProtectedRoute><GrammarPage /></ProtectedRoute>} />
        <Route path="/skills" element={<ProtectedRoute><SkillsPage /></ProtectedRoute>} />
        <Route path="/hsk" element={<ProtectedRoute><HskExamPage /></ProtectedRoute>} />
        <Route path="/ai-tutor" element={<ProtectedRoute><AiTutorPage /></ProtectedRoute>} />

        {/* Dedicated Admin Portal (Completely Separate) */}
        <Route path="/admin/login" element={<AdminLoginPage />} />
        <Route path="/admin" element={<AdminRoute><AdminPortalPage section="overview" /></AdminRoute>} />
        <Route path="/admin/content" element={<AdminRoute><AdminPortalPage section="content" /></AdminRoute>} />
        <Route path="/admin/vocab" element={<AdminRoute><AdminPortalPage section="content" /></AdminRoute>} />
        <Route path="/admin/exams" element={<AdminRoute><AdminPortalPage section="exams" /></AdminRoute>} />
        <Route path="/admin/users" element={<AdminRoute><AdminPortalPage section="users" /></AdminRoute>} />
        <Route path="/admin/ai" element={<AdminRoute><AdminPortalPage section="ai" /></AdminRoute>} />
        <Route path="/admin/settings" element={<AdminRoute><AdminPortalPage section="settings" /></AdminRoute>} />

        <Route path="*" element={<NotFoundPage />} />
      </Routes>
      {!isAdminPath && <CopilotDrawer />}
    </Suspense>
  );
}

export function App() {
  return (
    <ErrorBoundary>
      <BrowserRouter>
        <AppProvider>
          <AppRoutes />
        </AppProvider>
      </BrowserRouter>
    </ErrorBoundary>
  );
}
export default App;
