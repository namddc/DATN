import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Award, Bot, CheckCircle2, Headphones, PenTool, Radar, Search, Volume2 } from 'lucide-react';
import { ProgressRingSvg, ShanShuiSvg } from '../components/ShanShuiSvg';
import { apiFetchCached } from '../lib/api';
import { speakChinese } from '../lib/speech';
import { useApp } from '../context/AppContext';

interface PublicStats {
  vocabCount: number;
  grammarCount: number;
  examsCount: number;
  questionsCount: number;
  skillsCount: number;
  bilingualWordsCount: number;
  offlineCharsCount: number;
}

export function LandingPage() {
  const { user, notify } = useApp();
  const [publicStats, setPublicStats] = useState<PublicStats>({
    vocabCount: 3654,
    grammarCount: 414,
    examsCount: 60,
    questionsCount: 3924,
    skillsCount: 1047,
    bilingualWordsCount: 94386,
    offlineCharsCount: 3800
  });

  useEffect(() => {
    let active = true;
    apiFetchCached<{ stats: PublicStats }>('/stats/public', { ttlMs: 60_000 })
      .then((res) => {
        if (active && res?.stats) setPublicStats(res.stats);
      })
      .catch(() => {
        // keep defaults silently
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="min-h-screen flex flex-col">
      <div className="sticky top-3 z-30 px-4 sm:px-6">
        <nav className="max-w-7xl mx-auto luminous-card rounded-2xl px-4 sm:px-5 py-2.5 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg seal-stamp text-white flex items-center justify-center font-serifhan font-bold text-base">汉</div>
            <span className="font-extrabold text-base text-ink">
              Hanyu<span className="text-seal">AI</span>
            </span>
            <span className="hidden sm:inline text-xs font-han text-muted border-l border-black/10 pl-2.5">汉语智学</span>
          </div>
          <div className="hidden md:flex items-center gap-6 text-xs font-bold text-muted">
            <a href="#features" className="hover:text-ink transition">
              Hệ sinh thái
            </a>
            <a href="#roadmap" className="hover:text-ink transition">
              Lộ trình HSK
            </a>
            <Link to="/dictionary" className="hover:text-celadon transition">
              Từ điển Nói &amp; Vẽ
            </Link>
            <Link to="/skills" className="hover:text-seal transition">
              Viết tay &amp; AI
            </Link>
            <Link to="/ai-tutor" className="hover:text-indigo-600 transition">
              AI Gia sư
            </Link>
          </div>
          <div className="flex items-center gap-2">
            {user ? (
              <Link to="/dashboard" className="px-4 py-2 rounded-xl text-xs font-bold bg-lacquer text-white hover:bg-slate-800 shadow-md transition">
                Vào Studio học
              </Link>
            ) : (
              <>
                <Link to="/auth" className="px-3.5 py-2 rounded-xl text-xs font-bold text-ink hover:bg-black/5 transition">
                  Đăng nhập
                </Link>
                <Link to="/auth?mode=register" className="px-4 py-2 rounded-xl text-xs font-bold bg-lacquer text-white hover:bg-slate-800 shadow-md transition">
                  Đăng ký học
                </Link>
              </>
            )}
          </div>
        </nav>
      </div>

      <section className="relative overflow-hidden pt-10 lg:pt-14 pb-20">
        <div className="hidden lg:block absolute right-8 top-4 font-serifhan text-[150px] font-extrabold text-ink/[0.025] select-none pointer-events-none leading-none">
          学海无涯
        </div>
        <div className="absolute inset-x-0 bottom-0 h-44 pointer-events-none">
          <ShanShuiSvg />
        </div>

        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 grid lg:grid-cols-12 gap-12 items-center">
          <div className="lg:col-span-6 space-y-6">
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/80 gold-hairline text-xs font-bold text-gold shadow-sm">
              <span className="w-2 h-2 rounded-full bg-seal" />
              Nền tảng tự học tiếng Trung thông minh · HSK 1–5
            </div>

            <h1 className="text-4xl sm:text-5xl lg:text-[54px] font-extrabold text-ink leading-[1.1] tracking-tight">
              Tinh hoa chữ Hán gặp gỡ <span className="seal-text-grad">Trí tuệ Nhân tạo</span>
            </h1>

            <p className="text-sm sm:text-base text-muted leading-relaxed max-w-xl">
              Trải nghiệm học tiếng Trung toàn diện từ <b>Từ điển Hán-Việt (Gõ, Nói &amp; Vẽ chữ Hán)</b>, Flashcard 3D, Ngữ pháp, 4 Kỹ năng Nghe–Nói–Đọc–Viết đến Thi thử HSK và <b>AI ghi nhớ năng lực</b> điều chỉnh lộ trình từng ngày.
            </p>

            <div className="flex flex-wrap gap-3 pt-1">
              <Link
                to={user ? '/dashboard' : '/auth?mode=register'}
                className="px-6 py-3.5 rounded-2xl seal-stamp text-white font-bold text-sm hover:opacity-95 transition flex items-center gap-2"
              >
                {user ? 'Vào Studio học' : 'Đăng ký bắt đầu học'} <ArrowRight className="w-4 h-4" />
              </Link>
              <Link
                to={user ? '/roadmap' : '/auth'}
                className="px-5 py-3.5 rounded-2xl luminous-card text-ink font-bold text-sm hover:bg-white transition flex items-center gap-2"
              >
                <PenTool className="w-4 h-4 text-seal" /> Lộ trình AI cá nhân hóa
              </Link>
            </div>

            <div className="pt-3 flex flex-wrap gap-6 text-xs font-semibold text-muted">
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-celadon" /> Lộ trình HSK 1 → 5
              </span>
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-celadon" /> Bấm máy hoặc Vẽ tay trực tiếp
              </span>
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-celadon" /> Đồng bộ tiến độ cá nhân
              </span>
            </div>
          </div>

          <div className="lg:col-span-6 relative">
            <div className="luminous-card gold-hairline rounded-[28px] p-6 sm:p-7 relative float-slow">
              <div className="flex items-center justify-between mb-4">
                <span className="px-2.5 py-1 rounded-md seal-stamp text-white text-[11px] font-bold">HSK 3</span>
                <button
                  onClick={() => {
                    speakChinese('梦');
                    notify('Đang phát âm: "梦 (mèng)"', 'success');
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-celadon-soft text-celadon text-xs font-bold"
                >
                  <Volume2 className="w-3.5 h-3.5" /> <span className="font-pinyin">mèng</span>
                </button>
              </div>
              <div className="py-6 rounded-2xl mizige-faint border border-black/5 text-center mb-4">
                <div className="font-serifhan text-8xl font-bold text-ink leading-none">梦</div>
                <div className="text-sm font-bold text-seal mt-3"><span className="font-pinyin">mèng</span> • Giấc mơ, ước mơ</div>
              </div>
              <div className="ai-border-card rounded-2xl p-4 flex items-start gap-3">
                <div className="w-8 h-8 rounded-full ai-aura text-white flex items-center justify-center shrink-0">
                  <Bot className="w-4 h-4" />
                </div>
                <div className="text-xs text-ink leading-relaxed">
                  <b>AI Mẹo nhớ bộ thủ:</b> Phía trên là rừng cây <b className="font-han">林</b> (<span className="font-pinyin font-bold">lín</span>), phía dưới là buổi tối <b className="font-han">夕</b> (<span className="font-pinyin font-bold">xī</span>) — nằm trong rừng vào buổi tối dễ mơ thấy <i>giấc mơ</i>!
                </div>
              </div>
            </div>

            <div className="hidden sm:flex absolute -bottom-5 -left-5 luminous-card rounded-2xl p-3.5 items-center gap-3 shadow-xl">
              <ProgressRingSvg pct={78} valueLabel="78%" subLabel="Mục tiêu" color="#0D9488" track="rgba(13,148,136,0.15)" textColor="#14161F" />
              <div className="pr-2">
                <div className="text-xs font-extrabold text-ink">Tiến độ hôm nay</div>
                <div className="text-[11px] text-muted">12 ngày liên tiếp 🔥</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section id="features" className="max-w-7xl mx-auto px-4 sm:px-6 py-10 w-full">
        <div className="grid md:grid-cols-12 gap-5">
          <div className="md:col-span-7 ai-border-card rounded-3xl p-6 sm:p-7 flex flex-col justify-between">
            <div className="flex items-start justify-between gap-4">
              <div>
                <span className="px-2.5 py-1 rounded-full ai-aura text-white text-[10px] font-bold tracking-wider uppercase">Trợ lý học tập AI</span>
                <h3 className="text-xl font-extrabold text-ink mt-2.5">AI Gia sư ghi nhớ năng lực &amp; Lộ trình cá nhân hóa</h3>
                <p className="text-xs text-muted mt-1.5 leading-relaxed max-w-lg">
                  AI tự động tổng hợp điểm mạnh, lỗi ngữ pháp lặp lại và kỹ năng yếu xuyên suốt <b>luyện tập, thi thử HSK, ngữ pháp &amp; hỏi đáp hằng ngày</b> để cá nhân hóa lộ trình riêng cho từng học viên.
                </p>
              </div>
              <div className="w-11 h-11 rounded-2xl ai-aura text-white flex items-center justify-center shrink-0 shadow-md">
                <Bot className="w-5 h-5" />
              </div>
            </div>
            <div className="mt-5 pt-4 border-t border-black/5 flex items-center justify-between text-xs">
              <span className="text-muted">Hỏi nhanh AI ngay tại bài học không cần chuyển trang</span>
              <Link to="/ai-tutor" className="font-extrabold text-indigo-600 hover:underline">
                Trải nghiệm AI Gia sư
              </Link>
            </div>
          </div>

          <div className="md:col-span-5 luminous-card rounded-3xl p-6 sm:p-7 flex flex-col justify-between">
            <div>
              <div className="w-10 h-10 rounded-xl bg-celadon-soft text-celadon flex items-center justify-center mb-3">
                <Search className="w-5 h-5" />
              </div>
              <h3 className="text-lg font-extrabold text-ink">Từ điển song ngữ Trung ↔ Việt (Gõ, Nói &amp; Vẽ tay)</h3>
              <p className="text-xs text-muted mt-1.5 leading-relaxed">
                Tra cứu 2 chiều hơn {publicStats.bilingualWordsCount.toLocaleString('vi-VN')} mục từ (gồm {publicStats.vocabCount.toLocaleString('vi-VN')} từ HSK 3.0) bằng chữ Hán, Pinyin, tiếng Việt, giọng nói hoặc vẽ tay — kèm âm Hán-Việt, bộ thủ, chiết tự và sơ đồ thứ tự từng nét chuẩn.
              </p>
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-4 text-xs font-extrabold">
              <Link to="/dictionary" className="text-celadon hover:underline">
                Mở Từ điển Hán-Việt
              </Link>
              <Link to="/vocab" className="text-seal hover:underline">
                Studio Từ vựng 3D
              </Link>
            </div>
          </div>

          <div className="md:col-span-4 luminous-card rounded-3xl p-5">
            <div className="w-9 h-9 rounded-xl bg-celadon-soft text-celadon flex items-center justify-center mb-3">
              <Headphones className="w-4 h-4" />
            </div>
            <h4 className="font-extrabold text-sm text-ink">Nghe – Nói – Đọc – Viết &amp; Tập viết nét</h4>
            <p className="text-xs text-muted mt-1">Trình nghe chỉnh tốc độ, luyện nói thu âm, đọc hiểu tra từ tại chỗ và tập viết từng nét trên ô <span className="font-han">米字格</span>.</p>
          </div>

          <div className="md:col-span-4 luminous-card rounded-3xl p-5">
            <div className="w-9 h-9 rounded-xl bg-gold-soft text-gold flex items-center justify-center mb-3">
              <Award className="w-4 h-4" />
            </div>
            <h4 className="font-extrabold text-sm text-ink">Phòng thi thử HSK mô phỏng</h4>
            <p className="text-xs text-muted mt-1">Đồng hồ đếm ngược, bảng nhảy nhanh câu hỏi, chấm điểm tự động và giải thích đáp án.</p>
          </div>

          <div className="md:col-span-4 luminous-card rounded-3xl p-5">
            <div className="w-9 h-9 rounded-xl bg-black/5 text-ink flex items-center justify-center mb-3">
              <Radar className="w-4 h-4" />
            </div>
            <h4 className="font-extrabold text-sm text-ink">Đo lường Radar 5 kỹ năng</h4>
            <p className="text-xs text-muted mt-1">Theo dõi tiến độ học tập theo thời gian thực và gợi ý bài ôn tập phù hợp.</p>
          </div>
        </div>
      </section>

      <section id="roadmap" className="max-w-7xl mx-auto px-4 sm:px-6 pb-20 w-full">
        <div className="luminous-card rounded-3xl p-6 sm:p-8">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">
            <div>
              <h2 className="text-lg font-extrabold text-ink">Lộ trình luyện thi theo khung HSK 3.0 · Cấp 1 → 5</h2>
              <p className="text-xs text-muted">
                Tổng hợp học liệu chuẩn HSK 3.0 gồm {publicStats.examsCount.toLocaleString('vi-VN')} đề thi thử mô phỏng ({publicStats.questionsCount.toLocaleString('vi-VN')} câu hỏi), {publicStats.vocabCount.toLocaleString('vi-VN')} từ vựng, {publicStats.grammarCount.toLocaleString('vi-VN')} bài ngữ pháp, {publicStats.skillsCount.toLocaleString('vi-VN')} bài luyện 4 kỹ năng &amp; 550 chữ tập viết cho Cấp 1–5; định hướng mở rộng Cấp 6.
              </p>
            </div>
            <Link to="/hsk" className="px-4 py-2 rounded-xl bg-lacquer text-white text-xs font-bold self-start">
              Vào phòng thi thử HSK
            </Link>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {[
              { l: 'HSK 1', w: '300 từ', d: 'Giao tiếp & 246 chữ đọc', ok: true },
              { l: 'HSK 2', w: '500 từ', d: 'Đời sống & 100 chữ viết', ok: true },
              { l: 'HSK 3', w: '1.000 từ', d: 'Học tập · Viết & Nói 3.0', ok: true },
              { l: 'HSK 4', w: '2.000 từ', d: 'Thảo luận · Viết & Nói 3.0', ok: true },
              { l: 'HSK 5', w: '3.600 từ', d: 'Đọc báo · Luận & Nói 3.0', ok: true },
              { l: 'HSK 6', w: '5.400+ từ', d: 'Thành thạo bản xứ', ok: false }
            ].map((h) => (
              <div key={h.l} className={`p-3.5 rounded-2xl border ${h.ok ? 'border-celadon/30 bg-celadon-soft/60' : 'border-black/5 bg-white/60'}`}>
                <div className="flex items-center justify-between mb-1">
                  <span className={`font-extrabold text-sm ${h.ok ? 'text-celadon' : 'text-ink'}`}>{h.l}</span>
                  {h.ok ? <span className="px-1.5 py-0.5 rounded bg-celadon text-white text-[9px] font-bold">Sẵn sàng</span> : <span className="text-[10px] text-muted">Khung</span>}
                </div>
                <div className="text-xs font-bold tabular-nums text-ink">{h.w}</div>
                <div className="text-[11px] text-muted mt-0.5">{h.d}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <footer className="mt-auto border-t border-black/5 bg-white/60 backdrop-blur py-5 text-center text-xs text-muted">
        © 2026 HanyuAI · <span className="font-han">汉语智学</span> — Nền tảng tự học tiếng Trung tích hợp AI
      </footer>
    </div>
  );
}
