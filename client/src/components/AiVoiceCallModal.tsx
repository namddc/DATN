import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  AudioLines,
  CheckCircle2,
  Keyboard,
  Mic,
  PhoneOff,
  RotateCcw,
  Route,
  Send,
  Sparkles,
  Volume2,
  X
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import {
  ChineseRecognitionHandle,
  isSpeechRecognitionSupported,
  playAudioClips,
  speakChinese,
  startChineseRecognition,
  stopChineseAudio,
  unlockAudioPlayback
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
  audioClips?: string[];
  isChinesePractice?: boolean;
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
type SpeechInputLang = 'vi-VN' | 'zh-CN';
type VoiceGender = 'female' | 'male';

const VOICE_GENDER_STORAGE_KEY = 'hanyuai_voice_gender';

function readStoredVoiceGender(): VoiceGender {
  try {
    return localStorage.getItem(VOICE_GENDER_STORAGE_KEY) === 'male' ? 'male' : 'female';
  } catch {
    return 'female';
  }
}

const QUICK_STARTERS: Array<{ label: string; text: string; lang: SpeechInputLang }> = [
  { label: 'Ăn cơm tiếng Trung là gì?', text: 'Ăn cơm trong tiếng Trung là gì?', lang: 'vi-VN' },
  { label: 'Tôi muốn đi học nói sao?', text: 'Tôi muốn đi học nói tiếng Trung thế nào?', lang: 'vi-VN' },
  { label: 'Luyện nói: 你好，今天天气很好', text: '你好，今天天气很好', lang: 'zh-CN' }
];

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
  const [speechLang, setSpeechLang] = useState<SpeechInputLang>('vi-VN');
  const [voiceGender, setVoiceGender] = useState<VoiceGender>(readStoredVoiceGender);
  const [speechRate, setSpeechRate] = useState<0.8 | 1>(1);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState('');
  const [lastUserSpoken, setLastUserSpoken] = useState('');
  const [lastReply, setLastReply] = useState<{
    hanzi: string;
    pinyin: string;
    vi: string;
    audioClips?: string[];
    audioGender?: VoiceGender;
    audioRate?: number;
    isChinesePractice?: boolean;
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
  const openRef = useRef(open);
  const speechRateRef = useRef(speechRate);
  const speechLangRef = useRef<SpeechInputLang>(speechLang);
  const voiceGenderRef = useRef<VoiceGender>(voiceGender);
  const latestSpokenRef = useRef('');
  const submittingRef = useRef(false);

  openRef.current = open;
  speechRateRef.current = speechRate;
  speechLangRef.current = speechLang;
  voiceGenderRef.current = voiceGender;

  const stopMic = () => {
    recRef.current?.stop();
    recRef.current = null;
  };

  const cleanupAll = () => {
    stopMic();
    stopChineseAudio();
    submittingRef.current = false;
  };

  const playChineseReply = (params: {
    hanzi: string;
    audioClips?: string[];
    rate?: number;
    gender?: VoiceGender;
  }) => {
    if (!openRef.current) return;
    const clean = (params.hanzi || '').trim();
    const clips = params.audioClips || [];
    const targetRate = params.rate ?? speechRateRef.current;
    const targetGender = params.gender ?? voiceGenderRef.current;

    if (!clean && clips.length === 0) {
      setPhase('idle');
      return;
    }

    stopMic();
    setAudioBlocked(false);
    setPhase('speaking');

    const callbacks = {
      onStart: () => {
        if (openRef.current) setAudioBlocked(false);
      },
      onEnd: () => {
        if (openRef.current) setPhase('idle');
      },
      onError: (reason?: string) => {
        if (!openRef.current) return;
        if (reason === 'autoplay_blocked') {
          setAudioBlocked(true);
        }
        setPhase('idle');
      }
    };

    if (clips.length > 0) {
      playAudioClips(clips, {
        voice: targetGender,
        fallbackText: clean,
        rate: targetRate,
        ...callbacks
      });
    } else {
      speakChinese(clean, targetRate, {
        voice: targetGender,
        ...callbacks
      });
    }
  };

  const startRecording = (overrideLang?: SpeechInputLang) => {
    unlockAudioPlayback();
    if (!openRef.current || submittingRef.current) return;
    stopChineseAudio();
    stopMic();

    if (!isSpeechRecognitionSupported()) {
      setPhase('idle');
      setKeyboardOpen(true);
      notify('Trình duyệt chưa hỗ trợ thu âm trực tiếp — bạn hãy nhập câu ở ô bên dưới nhé.', 'warn');
      return;
    }

    const activeLang = overrideLang || speechLangRef.current;
    latestSpokenRef.current = '';
    setLiveTranscript('');
    setPhase('listening');

    recRef.current = startChineseRecognition({
      lang: activeLang,
      // Continuous mode keeps listening cleanly even if you pause 1-2s to think;
      // user taps Send when ready so sentences are NEVER cut off mid-thought.
      continuous: true,
      onInterim: (txt) => {
        latestSpokenRef.current = txt;
        setLiveTranscript(txt);
      },
      onFinal: (txt) => {
        latestSpokenRef.current = txt;
        setLiveTranscript(txt);
      },
      onError: (msg) => {
        recRef.current = null;
        if (!openRef.current) return;
        setPhase('idle');
        if (!msg.includes('Chưa nghe thấy') && !msg.includes('aborted')) {
          notify(msg, 'warn');
        }
      },
      onEnd: () => {
        recRef.current = null;
        if (openRef.current && !submittingRef.current) {
          setPhase('idle');
        }
      }
    });
  };

  const cancelRecording = () => {
    stopMic();
    latestSpokenRef.current = '';
    setLiveTranscript('');
    setPhase('idle');
  };

  const commitRecording = () => {
    unlockAudioPlayback();
    const spoken = (latestSpokenRef.current || liveTranscript).trim();
    stopMic();
    if (!spoken) {
      setPhase('idle');
      notify('Chưa ghi nhận được giọng nói — bạn bấm micro và nói lại nhé.', 'info');
      return;
    }
    void submitSpokenTurn(spoken, speechLangRef.current);
  };

  const submitSpokenTurn = async (spokenText: string, usedLang?: SpeechInputLang) => {
    const clean = spokenText.trim();
    if (!clean || submittingRef.current) return;
    unlockAudioPlayback();
    submittingRef.current = true;
    stopMic();
    stopChineseAudio();

    setLastUserSpoken(clean);
    latestSpokenRef.current = '';
    setLiveTranscript('');
    setPhase('thinking');

    try {
      const currentGender = voiceGenderRef.current;
      const currentRate = speechRateRef.current;
      const res = await apiFetch<VoiceTurnResponse>('/ai/voice-turn', {
        method: 'POST',
        body: JSON.stringify({
          ...(sessionId ? { sessionId } : {}),
          transcript: clean,
          speechLang: usedLang || speechLangRef.current,
          speechRate: currentRate,
          voiceGender: currentGender
        })
      });

      if (!openRef.current) return;

      const hanziOut = (res.replyHanzi || res.speakText || '').trim();
      setTotalTurns((n) => n + 1);
      setLastReply({
        hanzi: hanziOut,
        pinyin: res.replyPinyin,
        vi: res.replyVi,
        audioClips: res.audioClips,
        audioGender: currentGender,
        audioRate: currentRate,
        isChinesePractice: res.isChinesePractice,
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
      playChineseReply({
        hanzi: hanziOut,
        audioClips: res.audioClips,
        rate: currentRate,
        gender: currentGender
      });
    } catch (err: any) {
      submittingRef.current = false;
      setPhase('idle');
      notify(err?.message || 'Kết nối luyện thoại AI tạm gián đoạn.', 'warn');
    }
  };

  const handleSwitchSpeechLang = (nextLang: SpeechInputLang) => {
    unlockAudioPlayback();
    if (nextLang === speechLang) return;
    setSpeechLang(nextLang);
    speechLangRef.current = nextLang;
    if (phase === 'listening') {
      startRecording(nextLang);
    }
  };

  const handleToggleVoiceGender = () => {
    unlockAudioPlayback();
    const next: VoiceGender = voiceGender === 'female' ? 'male' : 'female';
    setVoiceGender(next);
    voiceGenderRef.current = next;
    try {
      localStorage.setItem(VOICE_GENDER_STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  };

  useEffect(() => {
    if (!open) {
      cleanupAll();
      return;
    }

    setPhase('idle');
    latestSpokenRef.current = '';
    setLiveTranscript('');
    setLastUserSpoken('');
    setLastReply(null);
    setActiveErrors([]);
    setRoadmapNotice(null);
    setTotalTurns(0);
    setTotalErrors(0);
    setKeyboardOpen(false);
    setTypedTurn('');
    setAudioBlocked(false);

    return () => {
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

  const handleMainAction = () => {
    if (phase === 'listening') {
      commitRecording();
    } else if (phase === 'speaking') {
      stopChineseAudio();
      startRecording();
    } else if (phase === 'idle') {
      if (liveTranscript.trim()) {
        commitRecording();
      } else {
        startRecording();
      }
    }
  };

  if (!open) return null;

  const hasDraftToSend = Boolean(liveTranscript.trim());

  const phaseLabel =
    phase === 'listening'
      ? hasDraftToSend
        ? 'Đang nghe... Xong câu hãy bấm nút Gửi bên dưới'
        : speechLang === 'vi-VN'
        ? 'Đang nghe câu hỏi tiếng Việt của bạn...'
        : 'Đang nghe câu nói tiếng Trung của bạn...'
      : phase === 'thinking'
      ? 'Gia sư đang phản hồi...'
      : phase === 'speaking'
      ? `Đang phát giọng ${voiceGender === 'male' ? 'Nam (Yunxi)' : 'Nữ (Xiaoxiao)'} chuẩn bản xứ...`
      : hasDraftToSend
      ? 'Bấm Gửi để nhận câu tiếng Trung & nghe phát âm'
      : 'Bấm nút micro bên dưới để nói, xong bấm Gửi';

  return (
    <div className="fixed inset-0 z-50 bg-[#0E111B]/95 backdrop-blur-xl text-white flex flex-col fade-in">
      {/* Subtle Ambient Glow */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div
          className={`absolute top-1/3 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[340px] h-[340px] sm:w-[440px] sm:h-[440px] rounded-full blur-[110px] transition-all duration-700 ${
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

      {/* Top Bar */}
      <div className="relative z-10 px-4 sm:px-6 pt-4 pb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/10 border border-white/10 text-[11px] font-bold">
            <span className="w-2 h-2 rounded-full bg-emerald-400" />
            <span>Luyện thoại AI</span>
          </span>
          <span className="hidden sm:inline-flex px-2.5 py-1 rounded-full bg-white/[0.06] text-[11px] font-semibold text-slate-300">
            {userLevel}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleToggleVoiceGender}
            title="Chọn giọng đọc tiếng Trung chuẩn (Nữ: Xiaoxiao · Nam: Yunxi)"
            className="px-2.5 h-8 rounded-full bg-white/10 hover:bg-white/15 border border-white/10 text-[11px] font-bold transition"
          >
            {voiceGender === 'male' ? 'Giọng Nam' : 'Giọng Nữ'}
          </button>
          <button
            type="button"
            onClick={() => {
              unlockAudioPlayback();
              setSpeechRate((r) => (r === 1 ? 0.8 : 1));
            }}
            title="Chỉnh tốc độ đọc tiếng Trung"
            className="px-2.5 h-8 rounded-full bg-white/10 hover:bg-white/15 border border-white/10 text-[11px] font-bold tabular-nums transition"
          >
            {speechRate === 0.8 ? '0.8x Chậm' : '1.0x'}
          </button>
          <button
            type="button"
            onClick={handleEndCall}
            aria-label="Đóng luyện thoại"
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-slate-200 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Input Language Switcher */}
      <div className="relative z-10 px-4 pt-1 flex justify-center">
        <div className="inline-flex items-center p-1 rounded-full bg-white/[0.08] border border-white/10">
          <button
            type="button"
            onClick={() => handleSwitchSpeechLang('vi-VN')}
            className={`px-3.5 py-1 rounded-full text-xs font-bold transition ${
              speechLang === 'vi-VN'
                ? 'bg-white text-lacquer shadow-sm'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            Hỏi tiếng Việt
          </button>
          <button
            type="button"
            onClick={() => handleSwitchSpeechLang('zh-CN')}
            className={`px-3.5 py-1 rounded-full text-xs font-bold transition ${
              speechLang === 'zh-CN'
                ? 'bg-white text-lacquer shadow-sm'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            Nói tiếng Trung
          </button>
        </div>
      </div>

      {/* Center Stage */}
      <div className="relative z-10 flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-4 flex flex-col items-center justify-center gap-4">
        {/* Compact Voice Orb */}
        <div className="flex flex-col items-center gap-3">
          <button
            type="button"
            disabled={phase === 'thinking'}
            onClick={handleMainAction}
            aria-label={phaseLabel}
            className="relative group focus:outline-none disabled:opacity-60"
          >
            {(phase === 'listening' || phase === 'speaking') && (
              <>
                <span
                  className={`absolute -inset-3.5 rounded-full opacity-35 animate-ping ${
                    phase === 'listening' ? 'bg-emerald-400' : 'bg-indigo-400'
                  }`}
                  style={{ animationDuration: '2.2s' }}
                />
                <span
                  className={`absolute -inset-1.5 rounded-full opacity-40 ${
                    phase === 'listening' ? 'bg-emerald-400/50' : 'bg-indigo-500/50'
                  }`}
                />
              </>
            )}

            <div
              className={`relative w-24 h-24 sm:w-28 sm:h-28 rounded-full flex items-center justify-center shadow-2xl transition-all duration-300 active:scale-95 ${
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
                <div className="flex items-center gap-1.5 h-10" aria-hidden="true">
                  <span className="w-1.5 h-5 rounded-full bg-white voice-bar" style={{ animationDelay: '0ms' }} />
                  <span className="w-1.5 h-9 rounded-full bg-white voice-bar" style={{ animationDelay: '120ms' }} />
                  <span className="w-1.5 h-7 rounded-full bg-white voice-bar" style={{ animationDelay: '240ms' }} />
                  <span className="w-1.5 h-10 rounded-full bg-white voice-bar" style={{ animationDelay: '360ms' }} />
                  <span className="w-1.5 h-6 rounded-full bg-white voice-bar" style={{ animationDelay: '480ms' }} />
                </div>
              ) : phase === 'thinking' ? (
                <Sparkles className="w-9 h-9 text-white animate-spin" style={{ animationDuration: '2.6s' }} />
              ) : (
                <AudioLines className="w-10 h-10 text-white/95" />
              )}
            </div>
          </button>

          <div className="text-center space-y-2 max-w-md mx-auto">
            <div className="text-xs sm:text-sm font-bold text-slate-200">{phaseLabel}</div>

            {audioBlocked && lastReply && (
              <button
                type="button"
                onClick={() => {
                  unlockAudioPlayback();
                  playChineseReply({
                    hanzi: lastReply.hanzi,
                    audioClips:
                      lastReply.audioGender === voiceGender && lastReply.audioRate === speechRate
                        ? lastReply.audioClips
                        : undefined,
                    rate: speechRate,
                    gender: voiceGender
                  });
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-amber-400 text-lacquer text-xs font-extrabold shadow-lg hover:bg-amber-300 active:scale-95 transition"
              >
                <Volume2 className="w-4 h-4" /> Bấm để nghe phát âm tiếng Trung
              </button>
            )}

            {liveTranscript && (
              <div className="px-4 py-2 rounded-2xl bg-emerald-500/15 border border-emerald-400/35 text-sm font-han text-emerald-100">
                “{liveTranscript}”
              </div>
            )}

            {!liveTranscript && lastUserSpoken && (
              <div className="text-xs text-slate-400 font-han">
                Bạn vừa nói: “{lastUserSpoken}”
              </div>
            )}
          </div>
        </div>

        {/* Starter Chips before first turn */}
        {!lastReply && phase === 'idle' && !liveTranscript && (
          <div className="w-full max-w-md space-y-2 text-center fade-in">
            <div className="text-[11px] font-semibold text-slate-400">
              Hoặc chạm thử một câu mẫu để nghe giọng chuẩn ngay:
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {QUICK_STARTERS.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => {
                    setSpeechLang(item.lang);
                    speechLangRef.current = item.lang;
                    void submitSpokenTurn(item.text, item.lang);
                  }}
                  className="px-3.5 py-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.15] border border-white/10 text-xs font-semibold text-slate-100 transition active:scale-95"
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Real-Time Chinese Error Coaching Card + Roadmap Sync Badge */}
        {activeErrors.length > 0 && (
          <div className="w-full max-w-lg rounded-2xl bg-rose-500/15 border border-rose-400/35 p-3.5 sm:p-4 space-y-2.5 fade-in">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-rose-200">
                <AlertCircle className="w-4 h-4 text-rose-300 shrink-0" />
                <span>Gia sư sửa lỗi trực tiếp</span>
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
                      onClick={() => {
                        unlockAudioPlayback();
                        playChineseReply({
                          hanzi: err.correction,
                          rate: speechRate,
                          gender: voiceGender
                        });
                      }}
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

        {/* Positive Praise Pill when learner spoke Chinese accurately */}
        {activeErrors.length === 0 &&
          lastReply?.isChinesePractice &&
          lastReply?.score !== undefined &&
          totalTurns > 0 && (
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-emerald-200 text-xs font-bold fade-in">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>
                {lastReply.strengthNote || 'Phát âm & diễn đạt tự nhiên!'} ({lastReply.score.toFixed(1)}/10)
              </span>
            </div>
          )}

        {/* Clean Native Mandarin Card + Short Vietnamese Meaning */}
        {lastReply && (
          <div className="w-full max-w-lg rounded-2xl bg-white/[0.08] border border-white/15 p-4 sm:p-5 text-center space-y-2 fade-in">
            <div className="font-serifhan text-2xl sm:text-[26px] font-bold text-white leading-snug">
              {lastReply.hanzi}
            </div>
            {lastReply.pinyin && (
              <div className="text-xs sm:text-sm font-semibold text-amber-300">{lastReply.pinyin}</div>
            )}
            {lastReply.vi && (
              <div className="text-xs sm:text-sm text-slate-200 leading-relaxed pt-0.5">
                {lastReply.vi}
              </div>
            )}
            <div className="pt-2 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => {
                  unlockAudioPlayback();
                  playChineseReply({
                    hanzi: lastReply.hanzi,
                    audioClips:
                      lastReply.audioGender === voiceGender && lastReply.audioRate === speechRate
                        ? lastReply.audioClips
                        : undefined,
                    rate: speechRate,
                    gender: voiceGender
                  });
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-indigo-500/30 hover:bg-indigo-500/40 border border-indigo-400/40 text-xs font-bold text-white transition"
              >
                <Volume2 className="w-3.5 h-3.5" /> Nghe lại
              </button>
              <button
                type="button"
                onClick={() => {
                  unlockAudioPlayback();
                  playChineseReply({
                    hanzi: lastReply.hanzi,
                    rate: 0.7,
                    gender: voiceGender
                  });
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-xs font-bold text-slate-100 transition"
              >
                <Volume2 className="w-3.5 h-3.5" /> Nghe chậm 0.7x
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Optional Quick Keyboard Input */}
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
            placeholder="Nhập câu hỏi tiếng Việt hoặc câu tiếng Trung..."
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

      {/* Clean Bottom Controls Dock (Record -> Send, Zero Accidental Cutoffs) */}
      <div className="relative z-10 px-6 pb-6 pt-3 safe-bottom flex items-center justify-center gap-6">
        {phase === 'listening' || hasDraftToSend ? (
          <button
            type="button"
            onClick={cancelRecording}
            title="Hủy & nói lại"
            aria-label="Hủy câu đang thu âm"
            className="w-12 h-12 rounded-full bg-white/10 hover:bg-white/20 border border-white/15 text-white flex items-center justify-center active:scale-95 transition"
          >
            <RotateCcw className="w-5 h-5" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              unlockAudioPlayback();
              setKeyboardOpen((v) => !v);
            }}
            title="Nhập nhanh bằng bàn phím"
            aria-label="Mở bàn phím nhập nhanh"
            className={`w-12 h-12 rounded-full border flex items-center justify-center active:scale-95 transition ${
              keyboardOpen
                ? 'bg-white text-lacquer border-white'
                : 'bg-white/10 border-white/15 text-white hover:bg-white/20'
            }`}
          >
            <Keyboard className="w-5 h-5" />
          </button>
        )}

        <button
          type="button"
          disabled={phase === 'thinking'}
          onClick={handleMainAction}
          title={phase === 'listening' || hasDraftToSend ? 'Gửi câu nói' : 'Bấm để nói'}
          aria-label={phase === 'listening' || hasDraftToSend ? 'Gửi câu nói' : 'Bấm để nói'}
          className={`w-16 h-16 rounded-full flex items-center justify-center shadow-xl active:scale-95 transition disabled:opacity-50 ${
            phase === 'listening' || hasDraftToSend
              ? 'bg-emerald-500 hover:bg-emerald-400 text-white ring-4 ring-emerald-400/30'
              : 'bg-white text-lacquer hover:bg-slate-100'
          }`}
        >
          {phase === 'listening' || hasDraftToSend ? (
            <Send className="w-6 h-6 translate-x-0.5" />
          ) : (
            <Mic className="w-7 h-7" />
          )}
        </button>

        <button
          type="button"
          onClick={handleEndCall}
          title="Đóng luyện thoại"
          aria-label="Đóng luyện thoại"
          className="w-12 h-12 rounded-full bg-seal hover:bg-red-600 text-white flex items-center justify-center shadow-lg active:scale-95 transition"
        >
          <PhoneOff className="w-5 h-5" />
        </button>
      </div>
    </div>
  );
}
