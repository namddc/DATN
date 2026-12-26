import React, { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { ClipboardCheck, Eye, EyeOff, Sparkles } from 'lucide-react';
import { PlacementResult, PlacementTestModal } from '../components/PlacementTestModal';
import { ShanShuiSvg } from '../components/ShanShuiSvg';
import { useApp } from '../context/AppContext';

export function AuthPage() {
  const { user, login, register, notify } = useApp();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = searchParams.get('mode') === 'register' ? 'register' : 'login';
  const [tab, setTab] = useState<'login' | 'register'>(initialTab);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [currentLevel, setCurrentLevel] = useState('Mới bắt đầu (HSK 0)');
  const [targetLevel, setTargetLevel] = useState<string | undefined>(undefined);
  const [placementOpen, setPlacementOpen] = useState(false);
  const [placementResult, setPlacementResult] = useState<PlacementResult | null>(null);
  const [placementAnswers, setPlacementAnswers] = useState<number[] | undefined>(undefined);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const mode = searchParams.get('mode');
    if (mode === 'register' && tab !== 'register') setTab('register');
    if (mode === 'login' && tab !== 'login') setTab('login');
  }, [searchParams, tab]);

  if (user) {
    return <Navigate to={user.role === 'ADMIN' ? '/admin' : '/dashboard'} replace />;
  }

  const switchTab = (next: 'login' | 'register') => {
    setTab(next);
    setPassword('');
    setSearchParams(next === 'register' ? { mode: 'register' } : {}, { replace: true });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const u =
        tab === 'login'
          ? await login(email.trim(), password)
          : await register({
              email: email.trim(),
              password,
              name: name.trim() || 'Học viên mới',
              currentLevel,
              targetLevel,
              placementAnswers
            });
      notify(
        tab === 'register' && placementResult
          ? `Chào ${u.name}! AI đã thiết lập lộ trình ${placementResult.detectedLevel} → ${placementResult.targetLevel} cho bạn.`
          : `Xin chào ${u.name}!`,
        tab === 'register' && placementResult ? 'ai' : 'success'
      );
      navigate(tab === 'register' && placementResult ? '/roadmap' : '/dashboard');
    } catch (err: any) {
      notify(err.message || (tab === 'login' ? 'Đăng nhập thất bại' : 'Đăng ký thất bại'), 'warn');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 sm:p-8">
      <div className="max-w-4xl w-full luminous-card rounded-[28px] overflow-hidden grid md:grid-cols-12">
        <div className="md:col-span-5 lacquer-panel text-white p-8 flex flex-col justify-between relative overflow-hidden">
          <div className="absolute inset-x-0 bottom-0 h-32 pointer-events-none">
            <ShanShuiSvg dark />
          </div>
          <Link to="/" className="relative flex items-center gap-2.5 text-left">
            <div className="w-8 h-8 rounded-lg seal-stamp text-white flex items-center justify-center font-serifhan font-bold">汉</div>
            <span className="font-extrabold text-base">HanyuAI</span>
          </Link>
          <div className="relative my-8 space-y-3">
            <div className="inline-block px-2 py-0.5 rounded seal-stamp text-[10px] font-bold">THƯ PHÒNG</div>
            <div className="font-serifhan text-3xl font-bold leading-snug">学而不思则罔</div>
            <div className="font-pinyin text-xs text-amber-300 font-semibold">Xué ér bù sī zé wǎng</div>
            <p className="text-xs text-slate-300 leading-relaxed">
              "Học mà không suy nghĩ thì mù mờ" — Kết hợp rèn luyện chủ động và Gia sư AI để hiểu sâu tiếng Trung.
            </p>
          </div>
          <div className="relative text-[11px] text-slate-400">HanyuAI · <span className="font-han">汉语智学</span></div>
        </div>

        <div className="md:col-span-7 p-6 sm:p-9 bg-white/90">
          <div className="flex p-1 bg-xuan rounded-xl mb-6 border border-black/5">
            <button
              type="button"
              onClick={() => switchTab('login')}
              className={`flex-1 py-2 rounded-lg text-xs font-bold transition ${tab === 'login' ? 'bg-white text-ink shadow-sm' : 'text-muted'}`}
            >
              Đăng nhập
            </button>
            <button
              type="button"
              onClick={() => switchTab('register')}
              className={`flex-1 py-2 rounded-lg text-xs font-bold transition ${tab === 'register' ? 'bg-white text-ink shadow-sm' : 'text-muted'}`}
            >
              Đăng ký
            </button>
          </div>

          <h2 className="text-xl font-extrabold text-ink mb-1">{tab === 'login' ? 'Đăng nhập để bắt đầu học' : 'Tạo tài khoản học viên'}</h2>
          <p className="text-xs text-muted mb-5">
            {tab === 'login'
              ? 'Đăng nhập bằng tài khoản của bạn để tiếp tục lộ trình và đồng bộ tiến độ.'
              : 'Đăng ký miễn phí để lưu lộ trình HSK, từ vựng, điểm thi thử và trò chuyện cùng AI.'}
          </p>

          <form onSubmit={handleSubmit} className="space-y-3.5">
            {tab === 'register' && (
              <>
                <div>
                  <label className="text-xs font-bold block mb-1">Họ và tên</label>
                  <input
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Nguyễn Văn A"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-black/10 text-base sm:text-xs focus:outline-none focus:border-seal"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold block mb-1">Trình độ hiện tại (AI tạo lộ trình phù hợp)</label>
                  <select
                    value={currentLevel}
                    onChange={(e) => {
                      setCurrentLevel(e.target.value);
                      setTargetLevel(undefined);
                      setPlacementResult(null);
                      setPlacementAnswers(undefined);
                    }}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-black/10 text-base sm:text-xs bg-white focus:outline-none focus:border-seal"
                  >
                    <option value="Mới bắt đầu (HSK 0)">Mới bắt đầu (Chưa biết tiếng Trung)</option>
                    <option value="HSK 1">Sơ cấp 1 (HSK 1)</option>
                    <option value="HSK 2">Sơ cấp 2 (HSK 2)</option>
                    <option value="HSK 3">Trung cấp 1 (HSK 3)</option>
                    <option value="HSK 4">Trung cấp 2 (HSK 4)</option>
                    <option value="HSK 5">Cao cấp (HSK 5)</option>
                  </select>

                  <div className="mt-2 p-3 rounded-xl bg-indigo-50/80 border border-indigo-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="text-[11px] text-ink leading-snug">
                      {placementResult ? (
                        <span className="font-bold text-celadon">
                          ✓ Kết quả test: {placementResult.detectedLevel} ({placementResult.score}/{placementResult.total} câu) → Mục tiêu {placementResult.targetLevel}
                        </span>
                      ) : (
                        <span>
                          <b>Chưa chắc trình độ?</b> Làm bài test đầu vào 8 câu (1 phút) để AI chẩn đoán chính xác.
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setPlacementOpen(true)}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg ai-aura text-white text-[11px] font-bold shrink-0 shadow-sm hover:opacity-95"
                    >
                      {placementResult ? <Sparkles className="w-3.5 h-3.5" /> : <ClipboardCheck className="w-3.5 h-3.5" />}
                      {placementResult ? 'Làm lại test' : 'Test đầu vào 8 câu'}
                    </button>
                  </div>
                </div>
              </>
            )}
            <div>
              <label className="text-xs font-bold block mb-1">Email</label>
              <input
                required
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="ban@example.com"
                className="w-full px-3.5 py-2.5 rounded-xl border border-black/10 text-base sm:text-xs focus:outline-none focus:border-seal"
              />
            </div>
            <div>
              <label className="text-xs font-bold block mb-1">Mật khẩu</label>
              <div className="relative">
                <input
                  required
                  type={showPassword ? 'text' : 'password'}
                  minLength={tab === 'register' ? 6 : 1}
                  autoComplete={tab === 'login' ? 'current-password' : 'new-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={tab === 'register' ? 'Tối thiểu 6 ký tự' : 'Nhập mật khẩu'}
                  className="w-full px-3.5 py-2.5 pr-10 rounded-xl border border-black/10 text-base sm:text-xs focus:outline-none focus:border-seal"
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
            <button disabled={loading} type="submit" className="w-full py-2.5 rounded-xl seal-stamp text-white font-bold text-xs shadow-md disabled:opacity-60">
              {loading ? 'Đang xử lý...' : tab === 'login' ? 'Đăng nhập vào Studio' : 'Hoàn tất đăng ký'}
            </button>
          </form>

          <div className="mt-5 pt-4 border-t border-black/5 text-center text-xs text-muted">
            {tab === 'login' ? (
              <>
                Chưa có tài khoản học?{' '}
                <button type="button" onClick={() => switchTab('register')} className="font-bold text-seal hover:underline">
                  Đăng ký ngay
                </button>
              </>
            ) : (
              <>
                Đã có tài khoản?{' '}
                <button type="button" onClick={() => switchTab('login')} className="font-bold text-seal hover:underline">
                  Đăng nhập
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      <PlacementTestModal
        open={placementOpen}
        mode="register"
        onClose={() => setPlacementOpen(false)}
        onComplete={({ result, answers }) => {
          setCurrentLevel(result.detectedLevel);
          setTargetLevel(result.targetLevel);
          setPlacementResult(result);
          setPlacementAnswers(answers);
          notify(`AI xác định trình độ ${result.detectedLevel} (${result.score}/${result.total} câu). Hãy bấm Hoàn tất đăng ký!`, 'ai');
        }}
      />
    </div>
  );
}
