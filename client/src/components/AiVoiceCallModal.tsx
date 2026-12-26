import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  AudioLines,
  Keyboard,
  Mic,
  MicOff,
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
  replyKind?: 'answer' | 'example' | 'chat';
  replyHanzi: string;
  replyPinyin: string;
  replyVi: string;
  followUpVi?: string;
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
type VoiceGender = 'female' | 'male';

interface DialogueEntry {
  id: string;
  speaker: 'A' | 'B';
  kind?: 'answer' | 'example' | 'chat';
  hanzi?: string;
  pinyin?: string;
  vi?: string;
  followUpVi?: string;
  speakText?: string;
  audioClips?: string[];
  audioGender?: VoiceGender;
  audioRate?: number;
  errors?: VoiceDetectedError[];
  roadmapScreen?: string;
}

const VOICE_GENDER_STORAGE_KEY = 'hanyuai_voice_gender';
const SILENCE_AUTO_SEND_MS = 1450;
const MAX_SILENT_REARMS = 4;

function readStoredVoiceGender(): VoiceGender {
  try {
    return localStorage.getItem(VOICE_GENDER_STORAGE_KEY) === 'male' ? 'male' : 'female';
  } catch {
    return 'female';
  }
}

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
  const [voiceGender, setVoiceGender] = useState<VoiceGender>(readStoredVoiceGender);
  const [speechRate, setSpeechRate] = useState<0.8 | 1>(1);
  const [callSeconds, setCallSeconds] = useState(0);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState('');
  const [turns, setTurns] = useState<DialogueEntry[]>([]);
  const [totalTurns, setTotalTurns] = useState(0);
  const [totalErrors, setTotalErrors] = useState(0);
  const [roadmapUpdated, setRoadmapUpdated] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [typedTurn, setTypedTurn] = useState('');

  const recRef = useRef<ChineseRecognitionHandle | null>(null);
  const openRef = useRef(open);
  const phaseRef = useRef<VoicePhase>('idle');
  const speechRateRef = useRef(speechRate);
  const voiceGenderRef = useRef<VoiceGender>(voiceGender);
  const latestSpokenRef = useRef('');
  const silenceTimerRef = useRef<number | null>(null);
  const resumeTimerRef = useRef<number | null>(null);
  const submittingRef = useRef(false);
  const userPausedRef = useRef(false);
  const silentRearmsRef = useRef(0);
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);

  openRef.current = open;
  phaseRef.current = phase;
  speechRateRef.current = speechRate;
  voiceGenderRef.current = voiceGender;

  const clearTimers = () => {
    if (silenceTimerRef.current) {
      window.clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    if (resumeTimerRef.current) {
      window.clearTimeout(resumeTimerRef.current);
      resumeTimerRef.current = null;
    }
  };

  const stopMic = () => {
    clearTimers();
    recRef.current?.stop();
    recRef.current = null;
  };

  const cleanupAll = () => {
    stopMic();
    stopChineseAudio();
    submittingRef.current = false;
  };

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [turns, liveTranscript, phase]);

  const startHandsFreeListening = () => {
    if (!openRef.current || submittingRef.current) return;
    clearTimers();
    stopChineseAudio();
    stopMic();
    userPausedRef.current = false;

    if (!isSpeechRecognitionSupported()) {
      setPhase('idle');
      setKeyboardOpen(true);
      notify('Trình duyệt chưa hỗ trợ thu âm trực tiếp — bạn có thể nhập nhanh ở ô bên dưới.', 'warn');
      return;
    }

    latestSpokenRef.current = '';
    setLiveTranscript('');
    setPhase('listening');

    const scheduleAutoSend = (spokenNow: string) => {
      if (silenceTimerRef.current) {
        window.clearTimeout(silenceTimerRef.current);
      }
      if (!spokenNow.trim()) return;
      silentRearmsRef.current = 0;
      silenceTimerRef.current = window.setTimeout(() => {
        if (!openRef.current || submittingRef.current || phaseRef.current !== 'listening') return;
        const ready = latestSpokenRef.current.trim();
        if (ready) {
          stopMic();
          void submitUserQuestion(ready);
        }
      }, SILENCE_AUTO_SEND_MS);
    };

    recRef.current = startChineseRecognition({
      lang: 'vi-VN',
      continuous: true,
      onInterim: (txt) => {
        latestSpokenRef.current = txt;
        setLiveTranscript(txt);
        scheduleAutoSend(txt);
      },
      onFinal: (txt) => {
        latestSpokenRef.current = txt;
        setLiveTranscript(txt);
        scheduleAutoSend(txt);
      },
      onError: (msg) => {
        recRef.current = null;
        clearTimers();
        if (!openRef.current) return;
        if (msg.includes('Chưa nghe thấy') || msg.includes('aborted')) {
          return;
        }
        userPausedRef.current = true;
        setPhase('idle');
        notify(msg, 'warn');
      },
      onEnd: () => {
        recRef.current = null;
        clearTimers();
        if (!openRef.current || submittingRef.current) return;
        const leftover = latestSpokenRef.current.trim();
        if (leftover && !userPausedRef.current) {
          void submitUserQuestion(leftover);
          return;
        }
        // Silently re-arm mic while user is reading/thinking so they don't have to click Record each turn
        if (!userPausedRef.current && phaseRef.current === 'listening' && silentRearmsRef.current < MAX_SILENT_REARMS) {
          silentRearmsRef.current += 1;
          resumeTimerRef.current = window.setTimeout(() => {
            if (openRef.current && !submittingRef.current && !userPausedRef.current) {
              startHandsFreeListening();
            }
          }, 260);
          return;
        }
        if (phaseRef.current === 'listening') {
          setPhase('idle');
        }
      }
    });
  };

  const speakTutorAudio = (params: {
    text: string;
    audioClips?: string[];
    rate?: number;
    gender?: VoiceGender;
    mode: 'tutor' | 'chinese';
    listenAfter: boolean;
  }) => {
    if (!openRef.current) return;
    const clean = (params.text || '').trim();
    const clips = params.audioClips || [];
    const targetRate = params.rate ?? speechRateRef.current;
    const targetGender = params.gender ?? voiceGenderRef.current;
    const voiceMode =
      params.mode === 'tutor'
        ? targetGender === 'male'
          ? 'tutor_male'
          : 'tutor_female'
        : targetGender;

    const resumeAfter = () => {
      if (!openRef.current) return;
      if (params.listenAfter && !submittingRef.current && !userPausedRef.current) {
        silentRearmsRef.current = 0;
        resumeTimerRef.current = window.setTimeout(() => {
          if (openRef.current && !submittingRef.current && !userPausedRef.current) {
            startHandsFreeListening();
          }
        }, 350);
      } else {
        setPhase('idle');
      }
    };

    if (!clean && clips.length === 0) {
      resumeAfter();
      return;
    }

    stopMic();
    setAudioBlocked(false);
    setPhase('speaking');

    const callbacks = {
      onStart: () => {
        if (openRef.current) setAudioBlocked(false);
      },
      onEnd: resumeAfter,
      onError: (reason?: string) => {
        if (!openRef.current) return;
        if (reason === 'autoplay_blocked') {
          setAudioBlocked(true);
          setPhase('idle');
          return;
        }
        resumeAfter();
      }
    };

    if (clips.length > 0 && params.mode === 'tutor') {
      playAudioClips(clips, {
        voice: voiceMode,
        fallbackText: clean,
        rate: targetRate,
        ...callbacks
      });
    } else {
      speakChinese(clean, targetRate, {
        voice: voiceMode,
        ...callbacks
      });
    }
  };

  const submitUserQuestion = async (spokenText: string) => {
    const clean = spokenText.trim();
    if (!clean || submittingRef.current) return;
    unlockAudioPlayback();
    submittingRef.current = true;
    userPausedRef.current = false;
    silentRearmsRef.current = 0;
    stopMic();
    stopChineseAudio();

    latestSpokenRef.current = '';
    setLiveTranscript('');
    setTurns((prev) => [
      ...prev.slice(-14),
      { id: `a-${Date.now()}`, speaker: 'A', vi: clean }
    ]);
    setPhase('thinking');

    try {
      const currentGender = voiceGenderRef.current;
      const currentRate = speechRateRef.current;
      const res = await apiFetch<VoiceTurnResponse>('/ai/voice-turn', {
        method: 'POST',
        body: JSON.stringify({
          ...(sessionId ? { sessionId } : {}),
          transcript: clean,
          speechLang: 'vi-VN',
          speechRate: currentRate,
          voiceGender: currentGender
        })
      });

      if (!openRef.current) return;

      const hanziOut = (res.replyHanzi || '').trim();
      const spokenOut = (res.speakText || [res.replyVi, res.followUpVi].filter(Boolean).join(' ') || hanziOut).trim();
      setTotalTurns((n) => n + 1);
      if (res.errors && res.errors.length > 0) {
        setTotalErrors((n) => n + res.errors.length);
      }
      if (res.roadmapAdjusted) {
        setRoadmapUpdated(true);
      }

      setTurns((prev) => [
        ...prev.slice(-14),
        {
          id: `b-${Date.now()}`,
          speaker: 'B',
          kind: res.replyKind || 'answer',
          hanzi: hanziOut || undefined,
          pinyin: res.replyPinyin || undefined,
          vi: res.replyVi || undefined,
          followUpVi: res.followUpVi || undefined,
          speakText: spokenOut || undefined,
          audioClips: res.audioClips,
          audioGender: currentGender,
          audioRate: currentRate,
          errors: res.errors || [],
          roadmapScreen: res.roadmapAdjusted?.targetScreen
        }
      ]);

      onTurnCommitted(res);
      submittingRef.current = false;
      speakTutorAudio({
        text: spokenOut,
        audioClips: res.audioClips,
        rate: currentRate,
        gender: currentGender,
        mode: 'tutor',
        listenAfter: true
      });
    } catch (err: any) {
      submittingRef.current = false;
      setPhase('idle');
      notify(err?.message || 'Kết nối thoại AI tạm gián đoạn.', 'warn');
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

  // Open straight into hands-free listening — no forced greeting audio
  useEffect(() => {
    if (!open) {
      cleanupAll();
      return;
    }

    setCallSeconds(0);
    latestSpokenRef.current = '';
    setLiveTranscript('');
    setTotalTurns(0);
    setTotalErrors(0);
    setRoadmapUpdated(false);
    setKeyboardOpen(false);
    setTypedTurn('');
    setAudioBlocked(false);
    userPausedRef.current = false;
    silentRearmsRef.current = 0;

    setTurns([
      {
        id: 'b-welcome',
        speaker: 'B',
        kind: 'chat',
        followUpVi: 'Chào bạn! Bạn muốn hỏi từ hay câu tiếng Trung nào?'
      }
    ]);
    startHandsFreeListening();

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
    userPausedRef.current = true;
    cleanupAll();
    onClose({
      turnsCount: totalTurns,
      errorsCount: totalErrors,
      roadmapUpdated
    });
  };

  const handlePrimaryButton = () => {
    unlockAudioPlayback();
    if (phase === 'listening') {
      const ready = (latestSpokenRef.current || liveTranscript).trim();
      if (ready) {
        stopMic();
        void submitUserQuestion(ready);
      } else {
        userPausedRef.current = true;
        stopMic();
        setPhase('idle');
      }
    } else if (phase === 'speaking') {
      // Interrupt AI speech & listen immediately
      silentRearmsRef.current = 0;
      startHandsFreeListening();
    } else if (phase === 'idle') {
      silentRearmsRef.current = 0;
      startHandsFreeListening();
    }
  };

  const handleCancelRecording = () => {
    latestSpokenRef.current = '';
    setLiveTranscript('');
    stopMic();
    silentRearmsRef.current = 0;
    startHandsFreeListening();
  };

  if (!open) return null;

  const lastSpokenB = [...turns].reverse().find((t) => t.speaker === 'B' && (t.speakText || t.hanzi));
  const hasLiveWords = Boolean(liveTranscript.trim());

  const phaseLabel =
    phase === 'listening'
      ? hasLiveWords
        ? 'Đang nghe bạn nói · Ngừng nói sẽ tự gửi'
        : 'Đang nghe bạn nói...'
      : phase === 'thinking'
      ? 'Gia sư đang trả lời...'
      : phase === 'speaking'
      ? 'Gia sư đang nói · Chạm vòng tròn để nói xen'
      : 'Mic đang tạm dừng · Chạm micro để tiếp tục';

  return (
    <div className="fixed inset-0 z-50 bg-[#0E111B]/95 backdrop-blur-xl text-white flex flex-col fade-in">
      {/* Ambient Subtle Glow */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div
          className={`absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[320px] h-[320px] sm:w-[420px] sm:h-[420px] rounded-full blur-[110px] transition-all duration-700 ${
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

      {/* Minimal Top Bar */}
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
            onClick={handleToggleVoiceGender}
            title="Chọn giọng đọc tiếng Trung (Nữ: Xiaoxiao · Nam: Yunxi)"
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
            aria-label="Đóng thoại AI"
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-slate-200 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Compact Voice Orb */}
      <div className="relative z-10 px-4 pt-3 pb-2 flex flex-col items-center gap-2.5 shrink-0">
        <button
          type="button"
          disabled={phase === 'thinking'}
          onClick={handlePrimaryButton}
          aria-label={phaseLabel}
          className="relative group focus:outline-none disabled:opacity-60"
        >
          {(phase === 'listening' || phase === 'speaking') && (
            <>
              <span
                className={`absolute -inset-3 rounded-full opacity-35 animate-ping ${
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
            className={`relative w-20 h-20 sm:w-24 sm:h-24 rounded-full flex items-center justify-center shadow-2xl transition-all duration-300 active:scale-95 ${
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
              <div className="flex items-center gap-1 h-9" aria-hidden="true">
                <span className="w-1.5 h-4 rounded-full bg-white voice-bar" style={{ animationDelay: '0ms' }} />
                <span className="w-1.5 h-8 rounded-full bg-white voice-bar" style={{ animationDelay: '120ms' }} />
                <span className="w-1.5 h-6 rounded-full bg-white voice-bar" style={{ animationDelay: '240ms' }} />
                <span className="w-1.5 h-9 rounded-full bg-white voice-bar" style={{ animationDelay: '360ms' }} />
                <span className="w-1.5 h-5 rounded-full bg-white voice-bar" style={{ animationDelay: '480ms' }} />
              </div>
            ) : phase === 'thinking' ? (
              <Sparkles className="w-8 h-8 text-white animate-spin" style={{ animationDuration: '2.6s' }} />
            ) : (
              <AudioLines className="w-9 h-9 text-white/95" />
            )}
          </div>
        </button>

        <div className="text-xs sm:text-sm font-bold text-slate-200 text-center">{phaseLabel}</div>

        {audioBlocked && lastSpokenB && (
          <button
            type="button"
            onClick={() => {
              unlockAudioPlayback();
              speakTutorAudio({
                text: lastSpokenB.speakText || lastSpokenB.hanzi || '',
                audioClips:
                  lastSpokenB.audioGender === voiceGender && lastSpokenB.audioRate === speechRate
                    ? lastSpokenB.audioClips
                    : undefined,
                rate: speechRate,
                gender: voiceGender,
                mode: 'tutor',
                listenAfter: true
              });
            }}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-amber-400 text-lacquer text-xs font-extrabold shadow-lg hover:bg-amber-300 active:scale-95 transition"
          >
            <Volume2 className="w-4 h-4" /> Bấm để bật loa nghe Gia sư nói
          </button>
        )}
      </div>

      {/* Live 2-Side Guided Conversation Stream */}
      <div className="relative z-10 flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-2">
        <div className="max-w-lg mx-auto space-y-3">
          {turns.map((t) =>
            t.speaker === 'A' ? (
              <div key={t.id} className="flex justify-end fade-in">
                <div className="max-w-[82%] rounded-2xl rounded-tr-sm bg-emerald-500/20 border border-emerald-400/35 px-3.5 py-2.5 text-right">
                  <div className="text-[10px] font-bold text-emerald-300/90 mb-0.5">Bạn</div>
                  <div className="font-han text-sm sm:text-[15px] font-semibold text-white leading-snug">
                    {t.vi || t.hanzi}
                  </div>
                </div>
              </div>
            ) : (
              <div key={t.id} className="flex flex-col items-start gap-2 fade-in">
                <div className="max-w-[90%] rounded-2xl rounded-tl-sm bg-white/[0.08] border border-white/12 px-4 py-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] font-bold text-indigo-300">Gia sư AI</span>
                      {t.kind === 'example' && (
                        <span className="px-2 py-0.5 rounded-full bg-amber-400/20 border border-amber-300/35 text-[10px] font-extrabold text-amber-200">
                          Ví dụ
                        </span>
                      )}
                    </div>
                    {t.hanzi && (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            unlockAudioPlayback();
                            speakTutorAudio({
                              text: t.hanzi!,
                              rate: speechRate,
                              gender: voiceGender,
                              mode: 'chinese',
                              listenAfter: false
                            });
                          }}
                          title="Nghe phát âm tiếng Trung chuẩn bản xứ"
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/10 hover:bg-white/20 text-[10px] font-bold text-slate-100 transition"
                        >
                          <Volume2 className="w-3 h-3" /> Nghe
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            unlockAudioPlayback();
                            speakTutorAudio({
                              text: t.hanzi!,
                              rate: 0.7,
                              gender: voiceGender,
                              mode: 'chinese',
                              listenAfter: false
                            });
                          }}
                          title="Nghe tiếng Trung chậm 0.7x"
                          className="px-2 py-0.5 rounded-full bg-white/[0.07] hover:bg-white/15 text-[10px] font-bold text-slate-300 transition"
                        >
                          0.7x
                        </button>
                      </div>
                    )}
                  </div>

                  {t.hanzi && (
                    <div className="font-serifhan text-xl sm:text-2xl font-bold text-white leading-snug">
                      {t.hanzi}
                    </div>
                  )}
                  {t.pinyin && (
                    <div className="text-xs sm:text-[13px] font-semibold text-amber-300">{t.pinyin}</div>
                  )}
                  {t.vi && (
                    <div className="text-xs sm:text-[13px] text-slate-200 leading-relaxed">{t.vi}</div>
                  )}
                  {t.followUpVi && (
                    <div
                      className={`text-xs sm:text-[13px] leading-relaxed ${
                        t.hanzi
                          ? 'pt-1.5 border-t border-white/10 text-indigo-200/95 font-medium'
                          : 'text-slate-100'
                      }`}
                    >
                      {t.followUpVi}
                    </div>
                  )}
                </div>

                {/* Inline Error Coaching Card if learner entered a Chinese sentence with errors */}
                {t.errors && t.errors.length > 0 && (
                  <div className="w-full max-w-[92%] rounded-2xl bg-rose-500/15 border border-rose-400/35 p-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-rose-200">
                        <AlertCircle className="w-3.5 h-3.5 text-rose-300 shrink-0" />
                        <span>Sửa nhẹ câu tiếng Trung</span>
                      </div>
                      {t.roadmapScreen && (
                        <Link
                          to={t.roadmapScreen}
                          onClick={handleEndCall}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/25 border border-emerald-400/40 text-emerald-200 text-[10px] font-extrabold hover:bg-emerald-500/35 transition"
                        >
                          <Route className="w-3 h-3" />
                          <span>Đã cập nhật Lộ trình AI</span>
                        </Link>
                      )}
                    </div>
                    {t.errors.map((err, i) => (
                      <div key={`${err.code}-${i}`} className="p-2 rounded-xl bg-black/25 border border-white/10 space-y-1 text-xs">
                        <div className="flex flex-wrap items-center gap-1.5 font-han">
                          <span className="line-through text-rose-300/90">{err.spoken}</span>
                          <span className="text-slate-400">→</span>
                          <span className="font-bold text-emerald-300">{err.correction}</span>
                          <button
                            type="button"
                            onClick={() => {
                              unlockAudioPlayback();
                              speakTutorAudio({
                                text: err.correction,
                                rate: speechRate,
                                gender: voiceGender,
                                mode: 'chinese',
                                listenAfter: false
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
                        <div className="text-[11px] text-slate-200">{err.explainVi}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )
          )}

          {/* Live interim bubble while user is speaking */}
          {liveTranscript && (
            <div className="flex justify-end fade-in">
              <div className="max-w-[82%] rounded-2xl rounded-tr-sm bg-emerald-500/15 border border-emerald-400/50 border-dashed px-3.5 py-2.5 text-right">
                <div className="text-[10px] font-bold text-emerald-300 mb-0.5">Bạn đang nói...</div>
                <div className="font-han text-sm sm:text-[15px] text-emerald-100 leading-snug">
                  “{liveTranscript}”
                </div>
              </div>
            </div>
          )}

          <div ref={transcriptEndRef} />
        </div>
      </div>

      {/* Optional Quick Keyboard Input */}
      {keyboardOpen && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!typedTurn.trim()) return;
            const text = typedTurn.trim();
            setTypedTurn('');
            void submitUserQuestion(text);
          }}
          className="relative z-10 max-w-lg w-full mx-auto px-4 pb-2 flex items-center gap-2 fade-in"
        >
          <input
            value={typedTurn}
            onChange={(e) => setTypedTurn(e.target.value)}
            placeholder="Nhập câu hỏi tiếng Việt (vd: Ăn cơm là gì? / Có / Không)..."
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

      {/* Minimal Bottom Call Controls Dock */}
      <div className="relative z-10 px-6 pb-6 pt-3 safe-bottom flex items-center justify-center gap-6">
        {phase === 'listening' && hasLiveWords ? (
          <button
            type="button"
            onClick={handleCancelRecording}
            title="Nói lại"
            aria-label="Nói lại"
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
          onClick={handlePrimaryButton}
          title={
            phase === 'listening'
              ? hasLiveWords
                ? 'Gửi ngay'
                : 'Tạm dừng mic'
              : 'Bật mic nghe liên tục'
          }
          aria-label={phase === 'listening' ? (hasLiveWords ? 'Gửi ngay' : 'Tạm dừng mic') : 'Bật mic nghe liên tục'}
          className={`w-16 h-16 rounded-full flex items-center justify-center shadow-xl active:scale-95 transition disabled:opacity-50 ${
            phase === 'listening'
              ? 'bg-emerald-500 hover:bg-emerald-400 text-white ring-4 ring-emerald-400/30'
              : 'bg-white text-lacquer hover:bg-slate-100'
          }`}
        >
          {phase === 'listening' ? (
            hasLiveWords ? (
              <Send className="w-6 h-6 translate-x-0.5" />
            ) : (
              <MicOff className="w-7 h-7" />
            )
          ) : (
            <Mic className="w-7 h-7" />
          )}
        </button>

        <button
          type="button"
          onClick={handleEndCall}
          title="Kết thúc"
          aria-label="Kết thúc"
          className="w-12 h-12 rounded-full bg-seal hover:bg-red-600 text-white flex items-center justify-center shadow-lg active:scale-95 transition"
        >
          <PhoneOff className="w-5 h-5" />
        </button>
      </div>
    </div>
  );
}
