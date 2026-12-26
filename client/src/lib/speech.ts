export type ChineseVoiceMode = 'female' | 'male' | 'dialogue' | 'vi' | 'bilingual';

export interface SpeakOptions {
  voice?: ChineseVoiceMode;
  onStart?: () => void;
  onEnd?: () => void;
  onError?: () => void;
}

let activeAudio: HTMLAudioElement | null = null;
let activePlaySeq = 0;

export function buildTtsUrl(text: string, rate = 1, voice: ChineseVoiceMode = 'female'): string {
  const params = new URLSearchParams({
    text: text.trim().slice(0, 650),
    rate: String(rate),
    voice
  });
  return `/api/tts?${params.toString()}`;
}

export function stopChineseAudio(): void {
  activePlaySeq += 1;
  if (activeAudio) {
    try {
      activeAudio.pause();
      activeAudio.currentTime = 0;
      activeAudio.src = '';
    } catch {
      // ignore
    }
    activeAudio = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
}

function speakBrowserFallback(text: string, rate: number, opts?: SpeakOptions): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    opts?.onError?.();
    opts?.onEnd?.();
    return false;
  }
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    const preferVi =
      opts?.voice === 'vi' ||
      (opts?.voice === 'bilingual' && !/^[\u4e00-\u9fff\s，。？！、；：“”‘’]+$/.test(text.trim()));
    u.lang = preferVi ? 'vi-VN' : 'zh-CN';
    u.rate = rate;
    const voices = window.speechSynthesis.getVoices();
    const matched = voices.find((v) => v.lang && v.lang.toLowerCase().startsWith(preferVi ? 'vi' : 'zh'));
    if (matched) u.voice = matched;
    u.onstart = () => opts?.onStart?.();
    u.onend = () => opts?.onEnd?.();
    u.onerror = () => {
      opts?.onError?.();
      opts?.onEnd?.();
    };
    window.speechSynthesis.speak(u);
    return true;
  } catch {
    opts?.onError?.();
    opts?.onEnd?.();
    return false;
  }
}

/**
 * Plays crystal-clear Studio Neural Chinese MP3 from /api/tts (supports male/female
 * dialogue voices & natural slow speed for beginners), falling back cleanly to
 * browser speechSynthesis if offline/unavailable.
 */
export function speakChinese(text: string, rate = 1, opts?: SpeakOptions): boolean {
  const clean = (text || '').trim();
  if (!clean || typeof window === 'undefined') {
    opts?.onEnd?.();
    return false;
  }

  stopChineseAudio();
  const seq = activePlaySeq;
  const voice: ChineseVoiceMode = opts?.voice || 'female';

  try {
    const audio = new Audio(buildTtsUrl(clean, rate, voice));
    activeAudio = audio;

    audio.onplay = () => {
      if (seq === activePlaySeq) opts?.onStart?.();
    };
    audio.onended = () => {
      if (seq === activePlaySeq) {
        activeAudio = null;
        opts?.onEnd?.();
      }
    };
    audio.onerror = () => {
      if (seq !== activePlaySeq) return;
      activeAudio = null;
      speakBrowserFallback(clean, rate, opts);
    };

    const playPromise = audio.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        if (seq !== activePlaySeq) return;
        activeAudio = null;
        speakBrowserFallback(clean, rate, opts);
      });
    }
    return true;
  } catch {
    return speakBrowserFallback(clean, rate, opts);
  }
}

export function isSpeechRecognitionSupported(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as any;
  return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
}

export interface ChineseRecognitionHandle {
  stop: () => void;
}

export function startChineseRecognition(callbacks: {
  lang?: 'zh-CN' | 'vi-VN';
  continuous?: boolean;
  onInterim?: (text: string) => void;
  onFinal: (text: string) => void;
  onError?: (message: string) => void;
  onEnd?: () => void;
}): ChineseRecognitionHandle | null {
  if (typeof window === 'undefined') return null;
  const w = window as any;
  const Rec = w.SpeechRecognition || w.webkitSpeechRecognition;
  if (!Rec) {
    callbacks.onError?.('Trình duyệt không hỗ trợ thu âm trực tiếp. Hãy dùng Chrome/Edge hoặc nhập/vẽ chữ Hán.');
    return null;
  }

  const rec = new Rec();
  rec.lang = callbacks.lang || 'zh-CN';
  rec.interimResults = true;
  rec.continuous = Boolean(callbacks.continuous);
  rec.maxAlternatives = 1;

  rec.onresult = (event: any) => {
    let finalAcc = '';
    let interimAcc = '';
    for (let i = 0; i < event.results.length; i++) {
      const chunk = event.results[i]?.[0]?.transcript || '';
      if (event.results[i].isFinal) {
        finalAcc += chunk;
      } else {
        interimAcc += chunk;
      }
    }
    const combined = (finalAcc + interimAcc).trim();
    if (combined) callbacks.onInterim?.(combined);
    if (finalAcc.trim()) callbacks.onFinal(finalAcc.trim());
  };

  rec.onerror = (event: any) => {
    const code = event?.error || 'unknown';
    const msg =
      code === 'not-allowed'
        ? 'Trình duyệt chưa cấp quyền Micro. Vui lòng cho phép Micro hoặc nhập câu tiếng Trung.'
        : code === 'no-speech'
        ? 'Chưa nghe thấy giọng nói, hãy thử nói lại rõ hơn.'
        : `Lỗi nhận diện giọng nói (${code}).`;
    callbacks.onError?.(msg);
  };

  rec.onend = () => {
    callbacks.onEnd?.();
  };

  rec.start();
  return {
    stop: () => {
      try {
        rec.stop();
      } catch {
        // ignore
      }
    }
  };
}
