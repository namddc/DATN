import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  AudioLines,
  CheckCircle2,
  Keyboard,
  Mic,
  MicOff,
  PhoneOff,
  Route,
  Send,
  Sparkles,
  Subtitles,
  Volume2,
  X
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import {
  ChineseRecognitionHandle,
  isSpeechRecognitionSupported,
  speakChinese,
  startChineseRecognition,
  stopChineseAudio
} from '../lib/speech';

export interface VoiceDetectedError {
  code: string;
  topic: string;
  category: 'grammar' | 'vocab' | 'word_order' | 'usage' | 'tone';
  spoken: string;
  correction: string;
  correctionPinyin?: string;
  explainVi: string;
  grammarKeyword: string;
}

export interface VoiceTurnResponse {
  replyHanzi: string;
  replyPinyin: string;
  replyVi: string;
  speakText: string;
  turnScore: number;
  strengthNote: string;
  errors: VoiceDetectedError[];
  roadmapAdjusted: { action: string; title: string; targetScreen: string } | null;
  sessionId?: string;
  sessionTitle?: string;
  savedUserMessage?: any;
  savedAssistantMessage?: any;
  isFallback: boolean;
}

type VoicePhase = 'idle' | 'listening' | 'thinking' | 'speaking';

function formatCallTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function AiVoiceCallModal({
  open,
  sessionId,
  userLevel,
  onClose,
  onTurnCommitted,
  notify
}: {
  open: boolean;
  sessionId: string | null;
  userLevel: string;
  onClose: (summary: { turnsCount: number; errorsCount: number; roadmapUpdated: boolean }) => void;
  onTurnCommitted: (res: VoiceTurnResponse) => void;
  notify: (msg: string, tone?: 'info' | 'success' | 'ai' | 'warn') => void;
}) {
  const [phase, setPhase] = useState<VoicePhase>('idle');
  const [callSeconds, setCallSeconds] = useState(0);
  const [speechRate, setSpeechRate] = useState<0.8 | 1>(1);
  const [showSubtitles, setShowSubtitles] = useState(true);
  const [autoHandsFree, setAutoHandsFree] = useState(true);
  const [liveTranscript, setLiveTranscript] = useState('');
  const [lastUserSpoken, setLastUserSpoken] = useState('');
  const [lastReply, setLastReply] = useState<{
    hanzi: string;
    pinyin: string;
    vi: string;
    score?: number;
    strengthNote?: string;
  } | null>(null);
  const [activeErrors, setActiveErrors] = useState<VoiceDetectedError[]>([]);
  const [roadmapNotice, setRoadmapNotice] = useState<{ title: string; targetScreen: string } | null>(null);
  const [totalTurns, setTotalTurns] = useState(0);
  const [totalErrors, setTotalErrors] = useState(0);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [typedTurn, setTypedTurn] = useState('');

  const recRef = useRef<ChineseRecognitionHandle | null>(null);
  const phaseRef = useRef<VoicePhase>('idle');
  const openRef = useRef(open);
  const autoHandsFreeRef = useRef(autoHandsFree);
  const speechRateRef = useRef(speechRate);
  const resumeTimerRef = useRef<number | null>(null);
  const submittingRef = useRef(false);

  phaseRef.current = phase;
  openRef.current = open;
  autoHandsFreeRef.current = autoHandsFree;
  speechRateRef.current = speechRate;

  const clearTimers = () => {
    if (resumeTimerRef.current) {
      window.clearTimeout(resumeTimerRef.current);
      resumeTimerRef.current = null;
    }
  };

  const stopMic = () => {
    recRef.current?.stop();
    recRef.current = null;
  };

  const cleanupAll = () => {
    clearTimers();
    stopMic();
    stopChineseAudio();
    submittingRef.current = false;
  };

  const startListeningTurn = () => {
    if (!openRef.current || submittingRef.current) return;
    clearTimers();
    stopChineseAudio();
    stopMic();

    if (!isSpeechRecognitionSupported()) {
      setPhase('idle');
      setKeyboardOpen(true);
      notify('Trình duyệt này chưa hỗ trợ Micro trực tiếp — bạn có thể gõ câu tiếng Trung ở ô bên dưới.', 'warn');
      return;
    }

    setLiveTranscript('');
    setPhase('listening');
    let committed = false;

    recRef.current = startChineseRecognition({
      lang: 'zh-CN',
      continuous: false,
      onInterim: (txt) => {
        setLiveTranscript(txt);
      },
      onFinal: (txt) => {
        const clean = txt.trim();
        if (!clean || committed) return;
        committed = true;
        stopMic();
        setLiveTranscript(clean);
        void submitSpokenTurn(clean);
      },
      onError: (msg) => {
        recRef.current = null;
        if (committed || !openRef.current) return;
        setPhase('idle');
        if (!msg.includes('Chưa nghe thấy')) {
          notify(msg, 'warn');
        }
      },
      onEnd: () => {
        recRef.current = null;
        if (!committed && phaseRef.current === 'listening') {
          setPhase('idle');
        }
      }
    });
  };

  const playTutorVoice = (hanziText: string, listenAfter: boolean) => {
    if (!openRef.current) return;
    clearTimers();
    stopMic();
    setPhase('speaking');
    speakChinese(hanziText, speechRateRef.current, {
      onEnd: () => {
        if (!openRef.current) return;
        if (listenAfter && autoHandsFreeRef.current && !submittingRef.current) {
          resumeTimerRef.current = window.setTimeout(() => {
            if (openRef.current && !submittingRef.current) {
              startListeningTurn();
            }
          }, 420);
        } else {
          setPhase('idle');
        }
      },
      onError: () => {
        if (!openRef.current) return;
        setPhase('idle');
      }
    });
  };

  const submitSpokenTurn = async (spokenText: string) => {
    const clean = spokenText.trim();
    if (!clean || submittingRef.current) return;
    submittingRef.current = true;
    clearTimers();
    stopMic();
    stopChineseAudio();

    setLastUserSpoken(clean);
    setLiveTranscript('');
    setPhase('thinking');

    try {
      const res = await apiFetch<VoiceTurnResponse>('/ai/voice-turn', {
        method: 'POST',
        body: JSON.stringify({
          ...(sessionId ? { sessionId } : {}),
          transcript: clean
        })
      });

      if (!openRef.current) return;

      setTotalTurns((n) => n + 1);
      setLastReply({
        hanzi: res.replyHanzi,
        pinyin: res.replyPinyin,
        vi: res.replyVi,
        score: res.turnScore,
        strengthNote: res.strengthNote
      });

      if (res.errors && res.errors.length > 0) {
        setActiveErrors(res.errors);
        setTotalErrors((n) => n + res.errors.length);
      } else {
        setActiveErrors([]);
      }

      if (res.roadmapAdjusted) {
        setRoadmapNotice({
          title: res.roadmapAdjusted.title,
          targetScreen: res.roadmapAdjusted.targetScreen
        });
      }

      onTurnCommitted(res);
      submittingRef.current = false;
      playTutorVoice(res.speakText || res.replyHanzi, true);
    } catch (err: any) {
      submittingRef.current = false;
      setPhase('idle');
      notify(err?.message || 'Kết nối thoại AI tạm gián đoạn.', 'warn');
    }
  };

  // Call session lifecycle
  useEffect(() => {
    if (!open) {
      cleanupAll();
      return;
    }

    setCallSeconds(0);
    setLiveTranscript('');
    setLastUserSpoken('');
    setActiveErrors([]);
    setRoadmapNotice(null);
    setTotalTurns(0);
    setTotalErrors(0);
    setKeyboardOpen(false);
    setTypedTurn('');

    const greeting = {
      hanzi: '你好！我们可以用中文聊天，别紧张，说错了我会帮你改正！',
      pinyin: 'Nǐ hǎo! Wǒmen kěyǐ yòng Zhōngwén liáotiān, bié jǐnzhāng, shuō cuò le wǒ huì bāng nǐ gǎizhèng!',
      vi: 'Chào bạn! Mình cùng nói chuyện tiếng Trung nhé — cứ nói tự nhiên, sai đâu mình sửa giúp và cập nhật vào lộ trình!'
    };
    setLastReply(greeting);
    playTutorVoice(greeting.hanzi, true);

    const timer = window.setInterval(() => {
      setCallSeconds((s) => s + 1);
    }, 1000);

    return () => {
      window.clearInterval(timer);
      cleanupAll();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const handleEndCall = () => {
    cleanupAll();
    onClose({
      turnsCount: totalTurns,
      errorsCount: totalErrors,
      roadmapUpdated: Boolean(roadmapNotice)
    });
  };

  const handleOrbTap = () => {
    if (phase === 'listening') {
      stopMic();
      setPhase('idle');
    } else if (phase === 'speaking') {
      // Interrupt AI & start speaking immediately
      startListeningTurn();
    } else if (phase === 'idle') {
      startListeningTurn();
    }
  };

  if (!open) return null;

  const phaseLabel =
    phase === 'listening'
      ? 'Đang nghe bạn nói...'
      : phase === 'thinking'
      ? 'Gia sư đang phân tích câu nói...'
      : phase === 'speaking'
      ? 'Gia sư đang nói · Chạm để nói xen'
      : 'Chạm vào vòng tròn hoặc micro để nói';

  return (
    <div className="fixed inset-0 z-50 bg-[#0E111B]/95 backdrop-blur-xl text-white flex flex-col fade-in">
      {/* Ambient Subtle Aura */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div
          className={`absolute top-1/3 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[360px] h-[360px] sm:w-[460px] sm:h-[460px] rounded-full blur-[110px] transition-all duration-700 ${
            phase === 'listening'
              ? 'bg-emerald-500/25 scale-110'
              : phase === 'speaking'
              ? 'bg-indigo-500/30 scale-105'
              : phase === 'thinking'
              ? 'bg-violet-500/25 scale-100'
              : 'bg-slate-600/20 scale-95'
          }`}
        />
      </div>

      {/* Top Call Bar */}
      <div className="relative z-10 px-4 sm:px-6 pt-4 pb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/10 border border-white/10 text-[11px] font-bold">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            <span>Thoại AI</span>
            <span className="text-slate-300 tabular-nums">{formatCallTime(callSeconds)}</span>
          </span>
          <span className="hidden sm:inline-flex px-2.5 py-1 rounded-full bg-white/[0.06] text-[11px] font-semibold text-slate-300">
            {userLevel}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setSpeechRate((r) => (r === 1 ? 0.8 : 1))}
            title="Chỉnh tốc độ nói của Gia sư AI"
            className="px-2.5 h-8 rounded-full bg-white/10 hover:bg-white/15 border border-white/10 text-[11px] font-bold tabular-nums transition"
          >
            {speechRate === 0.8 ? '0.8x Chậm' : '1.0x'}
          </button>
          <button
            type="button"
            onClick={() => setShowSubtitles((v) => !v)}
            title={showSubtitles ? 'Ẩn phụ đề' : 'Hiện phụ đề'}
            className={`w-8 h-8 rounded-full border flex items-center justify-center transition ${
              showSubtitles
                ? 'bg-white/15 border-white/25 text-white'
                : 'bg-white/5 border-white/10 text-slate-400'
            }`}
          >
            <Subtitles className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleEndCall}
            aria-label="Đóng chế độ thoại"
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-slate-200 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Center Stage: Living Voice Orb + Live Transcript + Instant Error Coach */}
      <div className="relative z-10 flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-4 flex flex-col items-center justify-center gap-5">
        {/* Interactive Living Voice Orb */}
        <div className="flex flex-col items-center gap-3">
          <button
            type="button"
            onClick={handleOrbTap}
            aria-label={phaseLabel}
            className="relative group focus:outline-none"
          >
            {/* Expanding pulse rings when active */}
            {(phase === 'listening' || phase === 'speaking') && (
              <>
                <span
                  className={`absolute -inset-4 rounded-full opacity-35 animate-ping ${
                    phase === 'listening' ? 'bg-emerald-400' : 'bg-indigo-400'
                  }`}
                  style={{ animationDuration: '2.2s' }}
                />
                <span
                  className={`absolute -inset-2 rounded-full opacity-40 ${
                    phase === 'listening' ? 'bg-emerald-400/50' : 'bg-indigo-500/50'
                  }`}
                />
              </>
            )}

            <div
              className={`relative w-32 h-32 sm:w-36 sm:h-36 rounded-full flex items-center justify-center shadow-2xl transition-all duration-300 active:scale-95 ${
                phase === 'listening'
                  ? 'bg-gradient-to-br from-emerald-400 via-teal-500 to-cyan-600 shadow-emerald-500/40'
                  : phase === 'speaking'
                  ? 'bg-gradient-to-br from-indigo-500 via-violet-500 to-fuchsia-600 shadow-indigo-500/40'
                  : phase === 'thinking'
                  ? 'bg-gradient-to-br from-amber-400 via-indigo-500 to-purple-600 animate-pulse'
                  : 'bg-gradient-to-br from-slate-700 to-slate-800 border border-white/15 hover:from-indigo-600 hover:to-violet-600'
              }`}
            >
              {phase === 'listening' || phase === 'speaking' ? (
                <div className="flex items-center gap-1.5 h-12" aria-hidden="true">
                  <span className="w-1.5 h-6 rounded-full bg-white voice-bar" style={{ animationDelay: '0ms' }} />
                  <span className="w-1.5 h-11 rounded-full bg-white voice-bar" style={{ animationDelay: '120ms' }} />
                  <span className="w-1.5 h-8 rounded-full bg-white voice-bar" style={{ animationDelay: '240ms' }} />
                  <span className="w-1.5 h-12 rounded-full bg-white voice-bar" style={{ animationDelay: '360ms' }} />
                  <span className="w-1.5 h-7 rounded-full bg-white voice-bar" style={{ animationDelay: '480ms' }} />
                </div>
              ) : phase === 'thinking' ? (
                <Sparkles className="w-11 h-11 text-white animate-spin" style={{ animationDuration: '2.8s' }} />
              ) : (
                <AudioLines className="w-12 h-12 text-white/95" />
              )}
            </div>
          </button>

          <div className="text-center space-y-1">
            <div className="text-xs sm:text-sm font-bold text-slate-200">{phaseLabel}</div>
            {liveTranscript && (
              <div className="px-3.5 py-1.5 rounded-full bg-white/10 border border-white/15 text-sm font-han text-emerald-200 max-w-md mx-auto">
                “{liveTranscript}”
              </div>
            )}
            {!liveTranscript && lastUserSpoken && phase === 'thinking' && (
              <div className="text-xs text-slate-400 font-han max-w-md mx-auto">
                Bạn vừa nói: “{lastUserSpoken}”
              </div>
            )}
          </div>
        </div>

        {/* Real-Time Error Coaching Card + Roadmap Sync Badge */}
        {activeErrors.length > 0 && (
          <div className="w-full max-w-lg rounded-2xl bg-rose-500/15 border border-rose-400/35 p-3.5 sm:p-4 space-y-2.5 fade-in">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-rose-200">
                <AlertCircle className="w-4 h-4 text-rose-300 shrink-0" />
                <span>Gia sư bắt lỗi trực tiếp</span>
              </div>
              {roadmapNotice && (
                <Link
                  to={roadmapNotice.targetScreen || '/roadmap'}
                  onClick={handleEndCall}
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-500/25 border border-emerald-400/40 text-emerald-200 text-[10px] font-extrabold hover:bg-emerald-500/35 transition"
                >
                  <Route className="w-3 h-3" />
                  <span>Đã cập nhật Lộ trình AI</span>
                </Link>
              )}
            </div>

            <div className="space-y-2">
              {activeErrors.map((err, i) => (
                <div key={`${err.code}-${i}`} className="p-2.5 rounded-xl bg-black/25 border border-white/10 space-y-1.5 text-xs">
                  <div className="font-bold text-amber-200">{err.topic}</div>
                  <div className="flex flex-wrap items-center gap-1.5 font-han">
                    <span className="line-through text-rose-300/90">{err.spoken}</span>
                    <span className="text-slate-400">→</span>
                    <span className="font-bold text-emerald-300">{err.correction}</span>
                    <button
                      type="button"
                      onClick={() => playTutorVoice(err.correction, false)}
                      title="Nghe cách nói chuẩn"
                      className="ml-auto inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white/10 hover:bg-white/20 text-[10px] font-bold text-white"
                    >
                      <Volume2 className="w-3 h-3" /> Nghe chuẩn
                    </button>
                  </div>
                  {err.correctionPinyin && (
                    <div className="text-[11px] text-amber-200/80">{err.correctionPinyin}</div>
                  )}
                  <div className="text-[11px] text-slate-200 leading-snug">{err.explainVi}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Positive Praise Pill when learner spoke accurately */}
        {activeErrors.length === 0 && lastReply?.score !== undefined && totalTurns > 0 && (
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-emerald-200 text-xs font-bold fade-in">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>
              {lastReply.strengthNote || 'Phát âm & diễn đạt tự nhiên!'} ({lastReply.score.toFixed(1)}/10)
            </span>
          </div>
        )}

        {/* Latest Tutor Spoken Subtitle Card */}
        {showSubtitles && lastReply && (
          <div className="w-full max-w-lg rounded-2xl bg-white/[0.07] border border-white/10 p-4 text-center space-y-1.5">
            <div className="font-serifhan text-lg sm:text-xl font-bold text-white leading-snug">
              {lastReply.hanzi}
            </div>
            {lastReply.pinyin && (
              <div className="text-xs font-semibold text-amber-300">{lastReply.pinyin}</div>
            )}
            {lastReply.vi && (
              <div className="text-xs text-slate-300 leading-relaxed">{lastReply.vi}</div>
            )}
            <div className="pt-1 flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => playTutorVoice(lastReply.hanzi, false)}
                className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-white/10 hover:bg-white/20 text-[11px] font-bold text-slate-100 transition"
              >
                <Volume2 className="w-3.5 h-3.5" /> Nghe lại
              </button>
              <button
                type="button"
                onClick={() => setAutoHandsFree((v) => !v)}
                className={`px-3 py-1 rounded-full text-[11px] font-bold border transition ${
                  autoHandsFree
                    ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                    : 'bg-white/5 border-white/10 text-slate-400'
                }`}
              >
                {autoHandsFree ? 'Tự bật mic: Bật' : 'Tự bật mic: Tắt'}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Optional Quick Text Input inside Voice Call */}
      {keyboardOpen && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!typedTurn.trim()) return;
            const text = typedTurn.trim();
            setTypedTurn('');
            void submitSpokenTurn(text);
          }}
          className="relative z-10 max-w-lg w-full mx-auto px-4 pb-2 flex items-center gap-2 fade-in"
        >
          <input
            value={typedTurn}
            onChange={(e) => setTypedTurn(e.target.value)}
            placeholder="Nhập câu tiếng Trung để luyện thoại..."
            className="flex-1 px-4 py-2.5 rounded-full bg-white/10 border border-white/15 text-base sm:text-sm text-white placeholder:text-slate-400 font-han focus:outline-none focus:border-indigo-400"
          />
          <button
            type="submit"
            disabled={!typedTurn.trim() || phase === 'thinking'}
            className="w-10 h-10 rounded-full ai-aura text-white flex items-center justify-center shrink-0 disabled:opacity-40"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      )}

      {/* Bottom Call Controls Dock */}
      <div className="relative z-10 px-6 pb-6 pt-3 safe-bottom flex items-center justify-center gap-6">
        <button
          type="button"
          onClick={() => setKeyboardOpen((v) => !v)}
          title="Nhập câu bằng bàn phím"
          aria-label="Mở bàn phím nhập nhanh"
          className={`w-12 h-12 rounded-full border flex items-center justify-center active:scale-95 transition ${
            keyboardOpen
              ? 'bg-white text-lacquer border-white'
              : 'bg-white/10 border-white/15 text-white hover:bg-white/20'
          }`}
        >
          <Keyboard className="w-5 h-5" />
        </button>

        <button
          type="button"
          disabled={phase === 'thinking'}
          onClick={handleOrbTap}
          title={phase === 'listening' ? 'Tạm dừng nghe' : 'Nhấn để nói'}
          aria-label={phase === 'listening' ? 'Tạm dừng nghe' : 'Nói'}
          className={`w-16 h-16 rounded-full flex items-center justify-center shadow-xl active:scale-95 transition disabled:opacity-50 ${
            phase === 'listening'
              ? 'bg-emerald-500 text-white ring-4 ring-emerald-400/30'
              : 'bg-white text-lacquer hover:bg-slate-100'
          }`}
        >
          {phase === 'listening' ? <MicOff className="w-7 h-7" /> : <Mic className="w-7 h-7" />}
        </button>

        <button
          type="button"
          onClick={handleEndCall}
          title="Kết thúc cuộc gọi"
          aria-label="Kết thúc cuộc gọi"
          className="w-12 h-12 rounded-full bg-seal hover:bg-red-600 text-white flex items-center justify-center shadow-lg active:scale-95 transition"
        >
          <PhoneOff className="w-5 h-5" />
        </button>
      </div>
    </div>
  );
}
