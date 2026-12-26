import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Award,
  LayoutDashboard,
  Layers,
  LogOut,
  Menu,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Users,
  X
} from 'lucide-react';
import { useApp } from '../context/AppContext';

export type AdminSection = 'overview' | 'content' | 'exams' | 'users' | 'ai' | 'settings';

const NAV_PILLS: Array<{
  id: AdminSection;
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  ai?: boolean;
}> = [
  { id: 'overview', to: '/admin', label: 'Tổng quan', icon: LayoutDashboard },
  { id: 'content', to: '/admin/content', label: 'Học liệu', icon: Layers },
  { id: 'exams', to: '/admin/exams', label: 'Đề HSK', icon: Award },
  { id: 'users', to: '/admin/users', label: 'Học viên', icon: Users },
  { id: 'ai', to: '/admin/ai', label: 'AI & TTS', icon: Sparkles, ai: true },
  { id: 'settings', to: '/admin/settings', label: 'Hệ thống', icon: SlidersHorizontal }
];

export default function AdminLayout({
  activeSection,
  children
}: {
  activeSection: AdminSection;
  onQuickAddVocab?: () => void;
  children: React.ReactNode;
}) {
  const { user, logout } = useApp();
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAccountOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const adminNameParts = (user?.name || 'Admin')
    .replace(/\([^)]*\)/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const initials =
    adminNameParts
      .slice(-2)
      .map((part) => part[0]?.toUpperCase() || '')
      .join('')
      .slice(0, 2) || 'AD';

  const handleLogout = async () => {
    await logout();
    navigate('/admin/login');
  };

  return (
    <div className="xuan-canvas min-h-screen text-ink flex flex-col selection:bg-seal-soft selection:text-seal">
      {/* Floating Top Pill Admin Shell (NO Left Sidebar) */}
      <div className="relative pt-3 lg:pt-0 lg:sticky lg:top-3 z-30 px-4 sm:px-6">
        <header className="max-w-7xl mx-auto luminous-card rounded-2xl px-3 sm:px-4 h-14 flex items-center justify-between gap-2">
          {/* Brand + Imperial Gold Admin Badge */}
          <Link to="/admin" className="flex items-center gap-2.5 text-left shrink-0">
            <div className="w-8 h-8 rounded-lg seal-stamp text-white flex items-center justify-center font-serifhan font-bold text-base">
              汉
            </div>
            <div className="hidden sm:flex items-center gap-2">
              <span className="font-extrabold text-sm text-ink">
                Hanyu<span className="text-seal">AI</span>
              </span>
              <span className="px-2 py-0.5 rounded-md bg-gold-soft gold-hairline text-gold text-[10px] font-extrabold tracking-wide">
                ADMIN · <span className="font-han">御览台</span>
              </span>
            </div>
          </Link>

          {/* Center Admin Nav Pills */}
          <nav className="hidden lg:flex items-center gap-1 p-1 rounded-xl bg-black/[0.035]">
            {NAV_PILLS.map((pill) => {
              const Icon = pill.icon;
              const active = activeSection === pill.id;
              return (
                <Link
                  key={pill.id}
                  to={pill.to}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                    active
                      ? pill.ai
                        ? 'ai-aura text-white shadow-sm'
                        : 'bg-white text-ink shadow-sm'
                      : 'text-muted hover:text-ink'
                  }`}
                >
                  <Icon className={`w-3.5 h-3.5 ${active && !pill.ai ? 'text-seal' : ''}`} />
                  <span>{pill.label}</span>
                </Link>
              );
            })}
          </nav>

          {/* Right Controls */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-celadon-soft text-celadon text-[11px] font-extrabold">
              <span className="w-1.5 h-1.5 rounded-full bg-celadon animate-pulse" />
              DB Online
            </span>

            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setAccountOpen((v) => !v);
                }}
                title={`Quản trị viên (${user?.name || 'Admin'})`}
                aria-label="Mở menu tài khoản quản trị"
                aria-expanded={accountOpen}
                className={`inline-flex items-center gap-2 p-1 xl:pl-1 xl:pr-3 h-9 rounded-full border transition shadow-[0_1px_2px_rgba(20,22,31,0.05)] ${
                  accountOpen
                    ? 'bg-white border-seal/40 ring-2 ring-seal/15'
                    : 'bg-white/90 hover:bg-white border-gold/35 hover:border-gold/60'
                }`}
              >
                <span className="relative w-7 h-7 rounded-full seal-stamp text-white text-[10px] font-extrabold flex items-center justify-center shrink-0">
                  {initials}
                  <span className="absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full bg-celadon ring-2 ring-white" />
                </span>
                <span className="hidden xl:inline text-xs font-extrabold text-ink">
                  Admin
                </span>
              </button>

              {accountOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setAccountOpen(false)} />
                  <div className="absolute right-0 mt-2 w-64 bg-white rounded-2xl p-3 shadow-2xl border border-black/10 z-50 space-y-2.5 fade-in">
                    <div className="flex items-center gap-2.5 px-1 pb-2.5 border-b border-black/5">
                      <div className="w-10 h-10 rounded-full seal-stamp text-white text-xs font-extrabold flex items-center justify-center shrink-0 shadow-sm">
                        {initials}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-extrabold text-ink truncate">
                          {user?.name || 'Quản trị viên'}
                        </div>
                        <div className="text-[10px] text-muted truncate">
                          Tài khoản: {user?.email || 'admin'}
                        </div>
                        <div className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-gold-soft gold-hairline text-gold text-[10px] font-extrabold">
                          <ShieldCheck className="w-3 h-3" />
                          ADMIN · Quản trị duy nhất
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={async () => {
                        setAccountOpen(false);
                        await handleLogout();
                      }}
                      className="w-full flex items-center gap-2 px-3 py-2 rounded-xl bg-white border border-black/10 hover:border-seal hover:text-seal text-xs font-bold text-muted transition text-left"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      Đăng xuất Quản trị
                    </button>
                  </div>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="lg:hidden p-2 rounded-xl border border-black/10 bg-white"
              aria-label="Mở menu quản trị"
            >
              {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </header>

        {/* Mobile Nav Dropdown */}
        {mobileMenuOpen && (
          <div className="lg:hidden max-w-7xl mx-auto mt-2 luminous-card rounded-2xl p-2 grid grid-cols-2 gap-1.5 fade-in">
            {NAV_PILLS.map((pill) => {
              const Icon = pill.icon;
              const active = activeSection === pill.id;
              return (
                <Link
                  key={pill.id}
                  to={pill.to}
                  onClick={() => setMobileMenuOpen(false)}
                  className={`flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-bold ${
                    active ? 'bg-lacquer text-white' : 'bg-xuan text-ink'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{pill.label}</span>
                </Link>
              );
            })}
          </div>
        )}
      </div>

      <main className="flex-1 min-w-0 max-w-7xl w-full mx-auto px-3 sm:px-6 pt-4 sm:pt-6 pb-24 lg:pb-16 fade-in">
        {children}
      </main>

      {/* Mobile Admin Bottom Tab Bar (< lg) */}
      <nav
        aria-label="Điều hướng quản trị di động"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur-xl border-t border-black/10 shadow-[0_-8px_24px_-12px_rgba(20,22,31,0.18)] safe-bottom"
      >
        <div className="max-w-lg mx-auto grid grid-cols-5 px-1.5 pt-1.5">
          {NAV_PILLS.slice(0, 5).map((pill) => {
            const Icon = pill.icon;
            const active = activeSection === pill.id;
            return (
              <Link
                key={pill.id}
                to={pill.to}
                onClick={() => setMobileMenuOpen(false)}
                className={`flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl transition min-h-[52px] ${
                  active
                    ? pill.ai
                      ? 'text-indigo-600'
                      : 'text-seal'
                    : 'text-muted hover:text-ink'
                }`}
              >
                <span
                  className={`w-8 h-7 rounded-xl flex items-center justify-center transition ${
                    active
                      ? pill.ai
                        ? 'ai-aura text-white shadow-sm'
                        : 'bg-seal-soft text-seal'
                      : ''
                  }`}
                >
                  <Icon className="w-4 h-4" />
                </span>
                <span className="text-[10px] font-bold leading-none">{pill.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
