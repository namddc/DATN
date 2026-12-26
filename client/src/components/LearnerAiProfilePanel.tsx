import { Link } from 'react-router-dom';
import { AlertTriangle, Brain, CheckCircle2, RefreshCw, Sparkles, TrendingUp } from 'lucide-react';

export interface RecurringErrorItem {
  code: string;
  topic: string;
  category: 'grammar' | 'vocab' | 'word_order' | 'usage' | 'tone' | 'listening' | 'reading' | 'exam';
  count: number;
  lastExample: string;
  correction: string;
  grammarKeyword: string;
  grammarLessonId?: number;
  grammarTitle?: string;
  deepLink: string;
  lastSeenAt: string;
}

export interface LexicalStats {
  totalHanziProduced: number;
  uniqueWordsByHsk: Record<string, number>;
  highestHskUsed: number;
  topUsedWords: string[];
}

export interface ScoreHistoryPoint {
  date: string;
  hsk: number;
  score: number;
  source: 'chat' | 'checkin' | 'writing' | 'speaking' | 'exam' | 'grammar' | 'listening' | 'reading' | 'vocab';
  note: string;
}

export interface LearnerAiProfileData {
  estimatedHsk: number;
  levelLabel: string;
  totalAnalyzedTurns: number;
  vocabScore: number;
  grammarScore: number;
  fluencyScore: number;
  naturalnessScore: number;
  lexicalStatsJson: LexicalStats;
  recurringErrorsJson: RecurringErrorItem[];
  strengthsJson: string[];
  focusTopicsJson: Array<{ label: string; reason: string; targetScreen: string; deepLink: string }>;
  memorySummary: string;
  scoreHistoryJson: ScoreHistoryPoint[];
  lastAnalyzedAt?: string | null;
}

function TrendSparkline({ points }: { points: ScoreHistoryPoint[] }) {
  if (!points || points.length < 2) return null;
  const w = 260;
  const h = 64;
  const padX = 12;
  const padY = 10;
  const minS = Math.max(0, Math.min(...points.map((p) => p.score)) - 10);
  const maxS = Math.min(100, Math.max(...points.map((p) => p.score)) + 8);
  const span = Math.max(10, maxS - minS);

  const coords = points.map((p, idx) => {
    const x = padX + (idx / Math.max(1, points.length - 1)) * (w - padX * 2);
    const y = h - padY - ((p.score - minS) / span) * (h - padY * 2);
    return { x, y, p };
  });

  const poly = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const area = `${padX},${h - padY} ${poly} ${coords[coords.length - 1].x.toFixed(1)},${h - padY}`;

  return (
    <div className="p-3 rounded-2xl bg-xuan border border-black/5">
      <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] font-bold text-muted mb-1">
        <span className="inline-flex items-center gap-1 text-ink">
          <TrendingUp className="w-3 h-3 text-celadon" /> Xu hướng năng lực ({points.length} hoạt động gần nhất)
        </span>
        <span className="text-celadon tabular-nums truncate max-w-[180px]" title={points[points.length - 1].note}>
          {points[points.length - 1].note} · {points[points.length - 1].score}/100
        </span>
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-16 overflow-visible">
        <defs>
          <linearGradient id="aiTrendFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#0D9488" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#0D9488" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        <polygon points={area} fill="url(#aiTrendFill)" />
        <polyline fill="none" stroke="#0D9488" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" points={poly} />
        {coords.map((c, i) => (
          <circle key={i} cx={c.x} cy={c.y} r={i === coords.length - 1 ? 3.8 : 2.6} fill={i === coords.length - 1 ? '#4F46E5' : '#0D9488'}>
            <title>{`${c.p.date} · ${c.p.note}: ${c.p.score}/100 (HSK ${c.p.hsk})`}</title>
          </circle>
        ))}
      </svg>
    </div>
  );
}

export function LearnerAiProfilePanel({
  profile,
  compact = false,
  analyzing = false,
  onAnalyzeNow,
  onDismissError
}: {
  profile: LearnerAiProfileData;
  compact?: boolean;
  analyzing?: boolean;
  onAnalyzeNow?: () => void;
  onDismissError?: (code: string) => void;
}) {
  const axes = [
    { label: 'Từ vựng thực dùng', val: profile.vocabScore, color: 'bg-celadon' },
    { label: 'Độ chính xác ngữ pháp', val: profile.grammarScore, color: 'bg-seal' },
    { label: 'Phản xạ & Lưu loát', val: profile.fluencyScore, color: 'bg-indigo-600' },
    { label: 'Độ tự nhiên diễn đạt', val: profile.naturalnessScore, color: 'bg-gold' }
  ];

  const lex = profile.lexicalStatsJson || {
    totalHanziProduced: 0,
    uniqueWordsByHsk: { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 },
    highestHskUsed: 1,
    topUsedWords: []
  };

  return (
    <div className={`${compact ? 'luminous-card rounded-3xl p-4 space-y-3.5' : 'ai-border-card rounded-[28px] p-5 sm:p-6 mb-6 space-y-5'}`}>
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className={`${compact ? 'w-9 h-9 rounded-xl' : 'w-11 h-11 rounded-2xl'} ai-aura text-white flex items-center justify-center shrink-0 shadow-md`}>
            <Brain className={compact ? 'w-4 h-4' : 'w-5 h-5'} />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <h3 className={`${compact ? 'text-xs' : 'text-sm sm:text-base'} font-extrabold text-ink`}>
                {compact ? 'Hồ sơ Năng lực AI (Toàn diện 8 kênh)' : 'Đánh giá năng lực học tập toàn diện'}
              </h3>
              <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200/80 text-[10px] font-extrabold tabular-nums">
                {profile.levelLabel}
              </span>
            </div>
            <p className="text-[11px] text-muted mt-0.5 leading-relaxed">
              {compact ? (
                <>
                  AI tự động tổng hợp từ <b className="text-ink tabular-nums">{profile.totalAnalyzedTurns}</b> hoạt động luyện tập, thi thử HSK, ngữ pháp, viết/nói &amp; hỏi đáp Gia sư — tự ghi nhớ điểm yếu cho các buổi học sau.
                </>
              ) : (
                'Tự động cập nhật xuyên suốt quá trình luyện tập, làm bài thi thử HSK, ngữ pháp và hỏi đáp cùng Gia sư AI.'
              )}
            </p>
          </div>
        </div>

        {onAnalyzeNow && (
          <button
            type="button"
            disabled={analyzing}
            onClick={onAnalyzeNow}
            className="px-3.5 py-2 rounded-xl bg-white border border-indigo-200 hover:border-indigo-500 text-indigo-700 text-xs font-bold inline-flex items-center justify-center gap-1.5 shrink-0 transition disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${analyzing ? 'animate-spin' : ''}`} />
            {analyzing ? 'Đang phân tích...' : 'Phân tích lại từ hội thoại'}
          </button>
        )}
      </div>

      {/* 4 Competency Bars + Lexical & Trend */}
      <div className={`grid ${compact ? 'grid-cols-1 gap-3' : 'lg:grid-cols-12 gap-5'} items-start`}>
        <div className={compact ? 'space-y-2.5' : 'lg:col-span-6 space-y-3'}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {axes.map((a) => (
              <div key={a.label} className="p-3 rounded-2xl bg-xuan border border-black/5 space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-bold text-ink truncate">{a.label}</span>
                  <span className="font-extrabold text-ink tabular-nums">{a.val}/100</span>
                </div>
                <div className="h-2 rounded-full bg-black/5 overflow-hidden">
                  <div className={`h-full rounded-full ${a.color} transition-all duration-500`} style={{ width: `${a.val}%` }} />
                </div>
              </div>
            ))}
          </div>

          {/* Objective HSK Lexical Production Stats */}
          <div className="p-3 rounded-2xl bg-white border border-black/5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="font-extrabold text-ink">Vốn từ HSK 3.0 đã tích lũy &amp; thực dùng</span>
              <span className="text-[10px] font-bold text-celadon tabular-nums">
                {lex.totalHanziProduced} chữ Hán · Cao nhất HSK {lex.highestHskUsed}
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(['1', '2', '3', '4', '5'] as const).map((lv) => (
                <span
                  key={lv}
                  className="px-2 py-0.5 rounded-lg bg-xuan border border-black/5 text-[10px] font-bold text-ink tabular-nums"
                >
                  HSK {lv}: <b className="text-seal">{lex.uniqueWordsByHsk?.[lv] ?? 0}</b> từ
                </span>
              ))}
            </div>
            {lex.topUsedWords && lex.topUsedWords.length > 0 && (
              <div className="flex flex-wrap items-center gap-1 pt-0.5">
                <span className="text-[10px] text-muted font-semibold mr-1">Từ hay dùng:</span>
                {lex.topUsedWords.slice(0, 6).map((w) => (
                  <span key={w} className="px-2 py-0.5 rounded-md bg-celadon-soft/80 text-celadon font-han text-[11px] font-bold">
                    {w}
                  </span>
                ))}
              </div>
            )}
          </div>

          <TrendSparkline points={profile.scoreHistoryJson} />
        </div>

        {/* Right: Recurring Errors + Memory Summary */}
        <div className={compact ? 'space-y-3' : 'lg:col-span-6 space-y-3'}>
          <div className="p-3.5 rounded-2xl bg-indigo-50/70 border border-indigo-200/70 space-y-2">
            <div className="text-[11px] font-extrabold text-indigo-700 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              {compact ? 'Trí nhớ AI đang lưu cho các buổi học tới' : 'Nhận xét tổng quan & gợi ý trọng tâm'}
            </div>
            <p className="text-xs text-ink leading-relaxed">
              {profile.memorySummary || 'Hãy nhắn vài câu tiếng Trung với AI Gia sư hoặc hoàn thành Check-in hôm nay để AI xây dựng bộ nhớ năng lực riêng cho bạn.'}
            </p>
            {profile.strengthsJson && profile.strengthsJson.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {profile.strengthsJson.slice(0, 3).map((s, i) => (
                  <span key={i} className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white border border-celadon/30 text-[10px] font-bold text-celadon">
                    <CheckCircle2 className="w-3 h-3 shrink-0" /> {s}
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between px-0.5">
              <span className="text-[11px] font-extrabold text-ink flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-seal" />
                {compact ? `Lỗi lặp lại AI phát hiện (${profile.recurringErrorsJson.length})` : `Điểm cần ôn thêm (${profile.recurringErrorsJson.length})`}
              </span>
              {profile.recurringErrorsJson.length > 0 && (
                <span className="text-[10px] font-semibold text-muted">
                  {compact ? 'Tự động liên kết bài ôn' : 'Bấm để mở đúng bài ôn tập'}
                </span>
              )}
            </div>

            {profile.recurringErrorsJson.length === 0 ? (
              <div className="p-3.5 rounded-2xl bg-celadon-soft/60 border border-celadon/25 text-xs text-celadon font-semibold">
                Tuyệt vời! Chưa phát hiện điểm yếu hay lỗi ngữ pháp lặp lại nào qua các hoạt động gần đây.
              </div>
            ) : (
              <div className="space-y-2">
                {profile.recurringErrorsJson.slice(0, compact ? 3 : 4).map((err) => (
                  <div key={err.code} className="p-3 rounded-2xl bg-white border border-seal/20 space-y-1.5 shadow-sm">
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-extrabold text-ink leading-snug">{err.topic}</span>
                      <span className="px-2 py-0.5 rounded-full bg-seal-soft text-seal text-[10px] font-extrabold shrink-0 tabular-nums">
                        ×{err.count} lần
                      </span>
                    </div>
                    {(err.lastExample || err.correction) && (
                      <div className="text-[11px] font-han space-y-0.5 bg-xuan rounded-xl px-2.5 py-1.5 border border-black/5">
                        {err.lastExample && (
                          <div className="text-seal line-through decoration-seal/60">✗ {err.lastExample}</div>
                        )}
                        {err.correction && <div className="text-celadon font-bold">✓ {err.correction}</div>}
                      </div>
                    )}
                    {!compact && (
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                        <Link
                          to={err.deepLink || '/grammar'}
                          className="text-[11px] font-extrabold text-indigo-600 hover:underline inline-flex items-center gap-1"
                        >
                          {(err.deepLink || '').startsWith('/skills')
                            ? 'Vào phòng luyện kỹ năng'
                            : (err.deepLink || '').startsWith('/exam')
                            ? 'Mở phòng thi thử HSK'
                            : (err.deepLink || '').startsWith('/vocab')
                            ? 'Mở kho từ vựng'
                            : err.grammarTitle
                            ? `Ôn ngay: ${err.grammarTitle}`
                            : 'Mở bài ngữ pháp liên quan'}
                        </Link>
                        {onDismissError && (
                          <button
                            type="button"
                            onClick={() => onDismissError(err.code)}
                            className="px-2 py-0.5 rounded-lg bg-celadon-soft/80 hover:bg-celadon text-celadon hover:text-white text-[10px] font-bold transition"
                          >
                            ✓ Đã nắm vững
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
