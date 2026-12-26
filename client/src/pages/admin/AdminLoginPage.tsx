import React, { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, ShieldCheck } from 'lucide-react';
import { ShanShuiSvg } from '../../components/ShanShuiSvg';
import { useApp } from '../../context/AppContext';

export function AdminLoginPage() {
  const { user, adminLogin } = useApp();
  const navigate = useNavigate();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  if (user?.role === 'ADMIN') {
    return <Navigate to="/admin" replace />;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await adminLogin(username.trim(), password);
      navigate('/admin', { replace: true });
    } catch (err: any) {
      setError(err.message || 'Đăng nhập quản trị thất bại.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="xuan-canvas min-h-screen relative overflow-hidden flex items-center justify-center p-4 sm:p-8 text-ink selection:bg-seal-soft selection:text-seal">
      {/* Subtle Chinese Calligraphy Watermark */}
      <div className="hidden lg:block absolute right-10 top-6 font-serifhan text-[140px] font-extrabold text-ink/[0.025] select-none pointer-events-none leading-none">
        明察秋毫
      </div>

      {/* Shan-Shui Mountain Landscape Backdrop */}
      <div className="absolute inset-x-0 bottom-0 h-44 pointer-events-none">
        <ShanShuiSvg />
      </div>

      <div className="relative max-w-4xl w-full luminous-card rounded-[28px] overflow-hidden grid md:grid-cols-12 fade-in">
        {/* Left Lacquer Study Card */}
        <div className="md:col-span-5 lacquer-panel text-white p-8 flex flex-col justify-between relative overflow-hidden">
          <div className="absolute inset-x-0 bottom-0 h-32 pointer-events-none">
            <ShanShuiSvg dark />
          </div>

          <div className="relative flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl seal-stamp text-white flex items-center justify-center font-serifhan font-bold text-lg">
              汉
            </div>
            <div>
              <div className="font-extrabold text-sm">HanyuAI Admin</div>
              <div className="text-[10px] text-amber-300 font-bold uppercase tracking-widest">
                <span className="font-han">御览台</span> • Quản trị riêng
              </div>
            </div>
          </div>

          <div className="relative my-8 space-y-3">
            <span className="inline-block px-2 py-0.5 rounded seal-stamp text-[10px] font-bold font-han">
              管理后台
            </span>
            <div className="font-serifhan text-3xl font-bold leading-snug">明察秋毫</div>
            <div className="font-pinyin text-xs text-amber-300 font-semibold">Míng chá qiū háo</div>
            <p className="text-xs text-slate-300 leading-relaxed">
              Cổng quản trị tách biệt hoàn toàn khỏi giao diện học viên. Chỉ tài khoản quyền{' '}
              <code className="text-amber-300 font-mono">ADMIN</code> được phép xác thực vào trung tâm điều hành.
            </p>
          </div>

          <div className="relative space-y-1.5 text-[11px] text-slate-300">
            <div className="flex items-center gap-2">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
              PostgreSQL 16 + Prisma ORM
            </div>
            <div className="flex items-center gap-2">
              <span className="w-1.5 h-1.5 rounded-full bg-indigo-400" />
              NoraCI AI (11 Role · Trí nhớ &amp; Từ điển 0 token) · Studio TTS
            </div>
          </div>
        </div>

        {/* Right Frosted Login Form */}
        <div className="md:col-span-7 p-5 sm:p-10 bg-white/90 flex flex-col justify-center">
          <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-seal mb-2">
            <ShieldCheck className="w-3.5 h-3.5" />
            Cổng Quản trị viên
          </div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-ink mb-1">Đăng nhập Admin Studio</h1>
          <p className="text-xs text-muted mb-5 sm:mb-6">
            Tài khoản học viên thông thường sẽ bị từ chối truy cập tại đây.
          </p>

          <form onSubmit={handleSubmit} className="space-y-4 text-xs">
            <div>
              <label className="font-bold text-ink block mb-1.5">Tài khoản Quản trị</label>
              <input
                type="text"
                required
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Nhập tài khoản quản trị"
                className="w-full px-4 py-2.5 rounded-xl border border-black/10 bg-white text-base sm:text-xs focus:outline-none focus:border-seal font-medium"
              />
            </div>

            <div>
              <label className="font-bold text-ink block mb-1.5">Mật khẩu</label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Nhập mật khẩu quản trị"
                  className="w-full px-4 py-2.5 rounded-xl border border-black/10 bg-white text-base sm:text-xs focus:outline-none focus:border-seal font-medium pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-3 top-2.5 text-muted hover:text-ink"
                  aria-label="Hiện hoặc ẩn mật khẩu"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {error && (
              <div className="p-3 rounded-xl bg-seal-soft border border-seal/20 text-seal text-xs font-semibold">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 rounded-xl seal-stamp text-white text-xs font-bold shadow-md hover:opacity-95 transition disabled:opacity-60"
            >
              {submitting ? 'Đang xác thực quyền ADMIN...' : 'Xác thực & Vào Bảng điều khiển'}
            </button>
          </form>

          <div className="mt-6 pt-4 border-t border-black/5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted">
            <Link to="/" className="hover:text-ink font-semibold transition">
              ← Quay về trang chủ
            </Link>
            <span className="font-bold text-celadon">● Cổng quản trị bảo mật</span>
          </div>
        </div>
      </div>
    </div>
  );
}

export default AdminLoginPage;
