import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Award, BookOpen, Compass, Layers, LogOut, PenTool, Route, Search, Sparkles, User, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { prefetchRoute } from '../App';
import { HeaderMenuKind, PinyinControl, StreakControl } from './HeaderControls';

export function Layout({
  children,
  hideMobileHeader = false
}: {
  children: React.ReactNode;
  hideMobileHeader?: boolean;
}) {
  const { user, pinyinMode, logout, updateProfile, notify } = useApp();
  const [openMenu, setOpenMenu] = useState<HeaderMenuKind>(null);
  const [accountOpen, setAccountOpen] = useState(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [profileName, setProfileName] = useState('');
  const [profileCurrent, setProfileCurrent] = useState('HSK 1');
  const [profileTarget, setProfileTarget] = useState('HSK 2');
  const [savingProfile, setSavingProfile] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  const openProfileEditor = () => {
    setProfileName(user?.name || '');
    setProfileCurrent(user?.currentLevel || 'HSK 1');
    setProfileTarget(user?.targetLevel || 'HSK 2');
    setAccountOpen(false);
    setProfileModalOpen(true);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profileName.trim()) return;
    setSavingProfile(true);
    try {
      await updateProfile({
        name: profileName.trim(),
        currentLevel: profileCurrent,
        targetLevel: profileTarget
      });
      notify('Đã cập nhật hồ sơ & mục tiêu HSK!', 'success');
      setProfileModalOpen(false);
    } catch (err: any) {
      notify(err.message || 'Không thể cập nhật hồ sơ.', 'warn');
    } finally {
      setSavingProfile(false);
    }
  };

  const navPills = [
    { path: '/dashboard', label: 'Tổng quan', icon: Compass },
    { path: '/roadmap', label: 'Lộ trình AI', icon: Route },
    { path: '/dictionary', label: 'Tra từ', icon: Search },
    { path: '/vocab', label: 'Từ vựng', icon: Layers },
    { path: '/grammar', label: 'Ngữ pháp', icon: BookOpen },
    { path: '/skills', label: 'Kỹ năng', icon: PenTool },
    { path: '/hsk', label: 'Thi HSK', icon: Award },
    { path: '/ai-tutor', label: 'AI Gia sư', icon: Sparkles, ai: true }
  ];

  const bottomNavPills = [
    { path: '/dashboard', label: 'Tổng quan', icon: Compass },
    { path: '/roadmap', label: 'Lộ trình', icon: Route },
    { path: '/dictionary', label: 'Tra từ', icon: Search },
    { path: '/vocab', label: 'Từ vựng', icon: Layers },
    { path: '/skills', label: 'Kỹ năng', icon: PenTool },
    { path: '/ai-tutor', label: 'AI Gia sư', icon: Sparkles, ai: true }
  ];

  const nameParts = (user?.name || 'Học viên').trim().split(/\s+/).filter(Boolean);
  const initials = nameParts
    .slice(-2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('') || 'HV';
  const shortName = nameParts[nameParts.length - 1] || 'Tài khoản';

  return (
    <div className={`flex-1 flex flex-col ${pinyinMode === 'hide' ? 'pinyin-hidden' : ''}`}>
      <div className={`${hideMobileHeader ? 'hidden lg:block' : ''} relative pt-3 lg:pt-0 lg:sticky lg:top-3 z-30 px-4 sm:px-6`}>
        <header className="max-w-7xl mx-auto luminous-card rounded-2xl px-3 sm:px-4 h-14 flex items-center justify-between gap-2">
          <Link to="/" className="flex items-center gap-2.5 text-left shrink-0">
            <div className="w-8 h-8 rounded-lg seal-stamp text-white flex items-center justify-center font-serifhan font-bold text-base">汉</div>
            <div className="hidden sm:block">
              <div className="font-extrabold text-sm text-ink leading-none">
                Hanyu<span className="text-seal">AI</span>
              </div>
              <div className="text-[10px] font-han text-muted mt-0.5">汉语智学</div>
            </div>
          </Link>

          <nav className="hidden lg:flex items-center gap-0.5 xl:gap-1 p-1 rounded-xl bg-black/[0.035]">
            {navPills.map((p) => {
              const Icon = p.icon;
              const active =
                location.pathname === p.path ||
                (p.path === '/dictionary' && location.pathname.startsWith('/dictionary'));
              return (
                <Link
                  key={p.path}
                  to={p.path}
                  onMouseEnter={() => prefetchRoute(p.path)}
                  onFocus={() => prefetchRoute(p.path)}
                  className={`inline-flex items-center gap-1.5 px-2 xl:px-2.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition ${
                    active ? (p.ai ? 'ai-aura text-white shadow-sm' : 'bg-white text-ink shadow-sm') : 'text-muted hover:text-ink'
                  }`}
                >
                  <Icon className={`w-3.5 h-3.5 ${active && !p.ai ? 'text-seal' : ''}`} />
                  <span>{p.label}</span>
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <PinyinControl
              open={openMenu === 'pinyin'}
              onToggle={() => {
                setAccountOpen(false);
                setOpenMenu((m) => (m === 'pinyin' ? null : 'pinyin'));
              }}
              onClose={() => setOpenMenu(null)}
            />

            <StreakControl
              open={openMenu === 'streak'}
              onToggle={() => {
                setAccountOpen(false);
                setOpenMenu((m) => (m === 'streak' ? null : 'streak'));
              }}
              onClose={() => setOpenMenu(null)}
            />

            <div className="relative order-3">
              <button
                type="button"
                onClick={() => {
                  setOpenMenu(null);
                  setAccountOpen((v) => !v);
                }}
                title={`${user?.name} — Tài khoản & Hồ sơ`}
                aria-label="Mở menu tài khoản"
                aria-expanded={accountOpen}
                className={`inline-flex items-center gap-2 p-1 xl:pl-1 xl:pr-3 h-9 rounded-full border transition shadow-[0_1px_2px_rgba(20,22,31,0.05)] ${
                  accountOpen
                    ? 'bg-white border-seal/40 ring-2 ring-seal/15'
                    : 'bg-white/90 hover:bg-white border-black/10 hover:border-black/20'
                }`}
              >
                <span className="relative w-7 h-7 rounded-full bg-gradient-to-br from-lacquer to-slate-700 text-white text-[10px] font-extrabold flex items-center justify-center shrink-0">
                  {initials}
                  <span className="absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full bg-celadon ring-2 ring-white" />
                </span>
                <span className="hidden xl:inline text-xs font-bold text-ink max-w-[84px] truncate">
                  {shortName}
                </span>
              </button>

              {accountOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setAccountOpen(false)} />
                  <div className="absolute right-0 mt-2 w-64 luminous-card bg-white rounded-2xl p-3 shadow-2xl border border-black/10 z-50 space-y-2.5 fade-in">
                    <div className="flex items-center gap-2.5 px-1 pb-2.5 border-b border-black/5">
                      <div className="w-10 h-10 rounded-full bg-gradient-to-br from-lacquer to-slate-700 text-white text-xs font-extrabold flex items-center justify-center shrink-0 shadow-sm">
                        {initials}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-extrabold text-ink truncate">{user?.name}</div>
                        <div className="text-[10px] text-muted truncate">{user?.email}</div>
                        <div className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-gold-soft text-gold text-[10px] font-bold">
                          {user?.currentLevel} → {user?.targetLevel}
                        </div>
                      </div>
                    </div>
                    <div className="lg:hidden grid grid-cols-2 gap-1.5">
                      <Link
                        to="/grammar"
                        onClick={() => setAccountOpen(false)}
                        className={`flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-bold transition ${
                          location.pathname === '/grammar'
                            ? 'bg-seal-soft text-seal'
                            : 'bg-xuan hover:bg-seal-soft/60 text-ink'
                        }`}
                      >
                        <BookOpen className="w-3.5 h-3.5 text-seal shrink-0" />
                        <span>Ngữ pháp</span>
                      </Link>
                      <Link
                        to="/hsk"
                        onClick={() => setAccountOpen(false)}
                        className={`flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-bold transition ${
                          location.pathname === '/hsk'
                            ? 'bg-seal-soft text-seal'
                            : 'bg-xuan hover:bg-seal-soft/60 text-ink'
                        }`}
                      >
                        <Award className="w-3.5 h-3.5 text-seal shrink-0" />
                        <span>Thi HSK</span>
                      </Link>
                    </div>
                    <button
                      type="button"
                      onClick={openProfileEditor}
                      className="w-full flex items-center gap-2 px-3 py-2 rounded-xl bg-xuan hover:bg-seal-soft/60 text-xs font-bold text-ink transition text-left"
                    >
                      <User className="w-3.5 h-3.5 text-seal" />
                      Hồ sơ &amp; Mục tiêu HSK
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        setAccountOpen(false);
                        await logout();
                        navigate('/auth');
                      }}
                      className="w-full flex items-center gap-2 px-3 py-2 rounded-xl bg-white border border-black/10 hover:border-seal hover:text-seal text-xs font-bold text-muted transition text-left"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      Đăng xuất
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </header>
      </div>

      <main
        className={`flex-1 min-w-0 max-w-7xl w-full mx-auto fade-in ${
          hideMobileHeader
            ? 'px-0 lg:px-6 pt-0 lg:pt-6 pb-[64px] lg:pb-16'
            : 'px-3 sm:px-6 pt-3 sm:pt-6 pb-24 lg:pb-16'
        }`}
      >
        {children}
      </main>

      {/* Thumb-Zone Mobile Bottom Tab Bar (< lg) */}
      <nav
        aria-label="Điều hướng di động"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur-xl border-t border-black/10 shadow-[0_-8px_24px_-12px_rgba(20,22,31,0.18)] safe-bottom"
      >
        <div className="max-w-lg mx-auto grid grid-cols-6 px-1 pt-1.5">
          {bottomNavPills.map((p) => {
            const Icon = p.icon;
            const active =
              location.pathname === p.path ||
              (p.path === '/dictionary' && location.pathname.startsWith('/dictionary'));
            return (
              <Link
                key={p.path}
                to={p.path}
                onClick={() => {
                  setOpenMenu(null);
                  setAccountOpen(false);
                }}
                className={`flex flex-col items-center justify-center gap-0.5 py-1.5 px-0.5 rounded-xl transition min-h-[52px] min-w-0 ${
                  active
                    ? p.ai
                      ? 'text-indigo-600'
                      : 'text-seal'
                    : 'text-muted hover:text-ink'
                }`}
              >
                <span
                  className={`w-8 h-7 rounded-xl flex items-center justify-center transition ${
                    active
                      ? p.ai
                        ? 'ai-aura text-white shadow-sm'
                        : 'bg-seal-soft text-seal'
                      : ''
                  }`}
                >
                  <Icon className="w-4 h-4" />
                </span>
                <span className="text-[10px] font-bold leading-none whitespace-nowrap truncate max-w-full">
                  {p.label}
                </span>
              </Link>
            );
          })}
        </div>
      </nav>
      {/* Profile & HSK Target Modal */}
      {profileModalOpen && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setProfileModalOpen(false);
          }}
          className="fixed inset-0 z-50 bg-lacquer/50 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleSaveProfile}
            className="w-full max-w-md bg-white rounded-3xl p-5 sm:p-6 shadow-2xl border border-black/10 space-y-4 fade-in"
          >
            <div className="flex items-center justify-between border-b border-black/5 pb-3">
              <div>
                <h3 className="text-base font-extrabold text-ink">Hồ sơ &amp; Mục tiêu học tập</h3>
                <p className="text-[11px] text-muted">Cập nhật trình độ để AI và Lộ trình gợi ý sát hơn</p>
              </div>
              <button
                type="button"
                onClick={() => setProfileModalOpen(false)}
                className="p-1.5 rounded-xl bg-xuan text-muted hover:text-ink"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="font-bold text-ink block mb-1">Họ và tên</label>
                <input
                  required
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-black/10 bg-white text-base sm:text-xs focus:outline-none focus:border-seal"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-ink block mb-1">Trình độ hiện tại</label>
                  <select
                    value={profileCurrent}
                    onChange={(e) => setProfileCurrent(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-black/10 bg-white text-base sm:text-xs font-bold"
                  >
                    <option value="Mới bắt đầu (HSK 0)">Mới bắt đầu (HSK 0)</option>
                    <option value="HSK 1">HSK 1</option>
                    <option value="HSK 2">HSK 2</option>
                    <option value="HSK 3">HSK 3</option>
                    <option value="HSK 4">HSK 4</option>
                    <option value="HSK 5">HSK 5</option>
                  </select>
                </div>
                <div>
                  <label className="font-bold text-ink block mb-1">Mục tiêu HSK</label>
                  <select
                    value={profileTarget}
                    onChange={(e) => setProfileTarget(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-black/10 bg-white text-base sm:text-xs font-bold text-seal"
                  >
                    <option value="HSK 1">HSK 1</option>
                    <option value="HSK 2">HSK 2</option>
                    <option value="HSK 3">HSK 3</option>
                    <option value="HSK 4">HSK 4</option>
                    <option value="HSK 5">HSK 5</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setProfileModalOpen(false)}
                className="px-4 py-2.5 rounded-xl bg-xuan text-ink text-xs font-bold"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={savingProfile}
                className="px-5 py-2.5 rounded-xl seal-stamp text-white text-xs font-bold shadow-md disabled:opacity-60"
              >
                {savingProfile ? 'Đang lưu...' : 'Lưu thay đổi'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
