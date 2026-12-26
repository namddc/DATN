export type ChineseVoiceMode =
  | 'female'
  | 'male'
  | 'dialogue'
  | 'vi'
  | 'vi_male'
  | 'bilingual'
  | 'bilingual_male';

export interface SpeakOptions {
  voice?: ChineseVoiceMode;
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (reason?: string) => void;
}

// 1-sample silent WAV used to permanently unlock <audio> playback inside a user click gesture
const SILENT_WAV_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

let sharedAudio: HTMLAudioElement | null = null;
let sharedAudioCtx: AudioContext | null = null;
let activeBufferSources: AudioBufferSourceNode[] = [];
let activeBlobUrls: string[] = [];
let activePlaySeq = 0;

function getOrCreateAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || (window as any).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new Ctx();
  }
  return sharedAudioCtx;
}

function getOrCreateSharedAudio(): HTMLAudioElement | null {
  if (typeof window === 'undefined') return null;
  if (!sharedAudio) {
    const el = new Audio();
    el.preload = 'auto';
    (el as any).playsInline = true;
    el.setAttribute('playsinline', '');
    sharedAudio = el;
  }
  return sharedAudio;
}

function revokeActiveBlobs(): void {
  for (const url of activeBlobUrls) {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // ignore
    }
  }
  activeBlobUrls = [];
}

/**
 * MUST be called synchronously inside a user click/tap handler (e.g. clicking the
 * purple Voice Call button or tapping the Voice Orb). Permanently unlocks both
 * Web Audio API and the shared <audio> element so AI voice replies play aloud
 * immediately even after async fetch() & SpeechRecognition turns.
 */
export function unlockAudioPlayback(): void {
  if (typeof window === 'undefined') return;
  try {
    const ctx = getOrCreateAudioContext();
    if (ctx) {
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => undefined);
      }
      // Schedule a 1-sample silent buffer inside the user gesture to unlock iOS/Chrome WebAudio
      const silentBuf = ctx.createBuffer(1, 1, 22050);
      const src = ctx.createBufferSource();
      src.buffer = silentBuf;
      src.connect(ctx.destination);
      src.start(0);
    }
  } catch {
    // non-fatal
  }

  try {
    const el = getOrCreateSharedAudio();
    if (el && el.paused && !el.src) {
      el.muted = true;
      el.src = SILENT_WAV_URI;
      const p = el.play();
      if (p && typeof p.then === 'function') {
        p.then(() => {
          el.pause();
          el.muted = false;
        }).catch(() => {
          el.muted = false;
        });
      } else {
        el.muted = false;
      }
    }
  } catch {
    // non-fatal
  }
}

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

  for (const src of activeBufferSources) {
    try {
      src.onended = null;
      src.stop();
      src.disconnect();
    } catch {
      // ignore
    }
  }
  activeBufferSources = [];

  if (sharedAudio) {
    try {
      sharedAudio.onplay = null;
      sharedAudio.onended = null;
      sharedAudio.onerror = null;
      sharedAudio.pause();
    } catch {
      // ignore
    }
  }
  revokeActiveBlobs();

  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
}

function base64ToArrayBuffer(b64: string): ArrayBuffer {
  const binary = atob(b64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

async function playBuffersViaWebAudio(
  buffers: ArrayBuffer[],
  seq: number,
  opts?: SpeakOptions
): Promise<boolean> {
  const ctx = getOrCreateAudioContext();
  if (!ctx) return false;
  if (ctx.state === 'suspended') {
    try {
      await ctx.resume();
    } catch {
      return false;
    }
  }
  if (ctx.state !== 'running') return false;

  const decoded: AudioBuffer[] = [];
  for (const raw of buffers) {
    if (seq !== activePlaySeq) return true;
    const audioBuf = await ctx.decodeAudioData(raw.slice(0));
    decoded.push(audioBuf);
  }
  if (decoded.length === 0 || seq !== activePlaySeq) return true;

  let cursor = ctx.currentTime + 0.02;
  const sources: AudioBufferSourceNode[] = [];
  for (const buf of decoded) {
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    src.start(cursor);
    cursor += buf.duration;
    sources.push(src);
  }
  activeBufferSources = sources;
  opts?.onStart?.();

  const last = sources[sources.length - 1];
  last.onended = () => {
    if (seq !== activePlaySeq) return;
    activeBufferSources = [];
    opts?.onEnd?.();
  };
  return true;
}

async function playBuffersViaSharedElement(
  buffers: ArrayBuffer[],
  seq: number,
  opts?: SpeakOptions
): Promise<'ok' | 'autoplay_blocked' | 'failed'> {
  const el = getOrCreateSharedAudio();
  if (!el) return 'failed';

  let started = false;
  for (let i = 0; i < buffers.length; i++) {
    if (seq !== activePlaySeq) return 'ok';
    const blob = new Blob([buffers[i]], { type: 'audio/mpeg' });
    const url = URL.createObjectURL(blob);
    activeBlobUrls.push(url);

    const stepResult = await new Promise<'ok' | 'autoplay_blocked' | 'failed'>((resolve) => {
      el.onplay = () => {
        if (!started && seq === activePlaySeq) {
          started = true;
          opts?.onStart?.();
        }
      };
      el.onended = () => resolve('ok');
      el.onerror = () => resolve('failed');
      el.muted = false;
      el.src = url;
      el.load();
      const p = el.play();
      if (p && typeof p.catch === 'function') {
        p.catch((err: any) => {
          if (err?.name === 'NotAllowedError') {
            resolve('autoplay_blocked');
          } else {
            resolve('failed');
          }
        });
      }
    });

    if (stepResult !== 'ok') {
      revokeActiveBlobs();
      return stepResult;
    }
  }

  revokeActiveBlobs();
  if (seq === activePlaySeq) {
    opts?.onEnd?.();
  }
  return 'ok';
}

function speakBrowserFallback(text: string, rate: number, opts?: SpeakOptions): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    opts?.onError?.('no_tts');
    opts?.onEnd?.();
    return false;
  }
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    const preferVi =
      opts?.voice === 'vi' ||
      opts?.voice === 'vi_male' ||
      ((opts?.voice === 'bilingual' || opts?.voice === 'bilingual_male') &&
        !/^[\u4e00-\u9fff\s，。？！、；：“”‘’]+$/.test(text.trim()));
    u.lang = preferVi ? 'vi-VN' : 'zh-CN';
    u.rate = rate;
    const voices = window.speechSynthesis.getVoices();
    const matched = voices.find((v) => v.lang && v.lang.toLowerCase().startsWith(preferVi ? 'vi' : 'zh'));
    if (matched) u.voice = matched;
    u.onstart = () => opts?.onStart?.();
    u.onend = () => opts?.onEnd?.();
    u.onerror = () => {
      opts?.onError?.('speech_synthesis_failed');
      opts?.onEnd?.();
    };
    window.speechSynthesis.speak(u);
    return true;
  } catch {
    opts?.onError?.('speech_synthesis_failed');
    opts?.onEnd?.();
    return false;
  }
}

/**
 * Plays pre-synthesized base64 MP3 clips (from /api/ai/voice-turn) back-to-back
 * with 0ms gap via unlocked Web Audio API, falling back to persistent <audio>
 * Blob playback or /api/tts fetch if needed.
 */
export function playAudioClips(
  base64Clips: string[],
  opts?: SpeakOptions & { fallbackText?: string; rate?: number }
): boolean {
  if (typeof window === 'undefined') {
    opts?.onEnd?.();
    return false;
  }
  const validClips = (base64Clips || []).filter((c) => typeof c === 'string' && c.length > 40);
  if (validClips.length === 0) {
    if (opts?.fallbackText) {
      return speakChinese(opts.fallbackText, opts.rate ?? 1, {
        voice: opts.voice || 'bilingual',
        onStart: opts.onStart,
        onEnd: opts.onEnd,
        onError: opts.onError
      });
    }
    opts?.onEnd?.();
    return false;
  }

  stopChineseAudio();
  const seq = activePlaySeq;

  void (async () => {
    try {
      const buffers = validClips.map(base64ToArrayBuffer);
      try {
        const playedWebAudio = await playBuffersViaWebAudio(buffers, seq, opts);
        if (playedWebAudio) return;
      } catch {
        // Fall through to persistent HTMLAudioElement
      }
      if (seq !== activePlaySeq) return;

      const elStatus = await playBuffersViaSharedElement(buffers, seq, opts);
      if (elStatus === 'ok' || seq !== activePlaySeq) return;

      if (elStatus === 'autoplay_blocked') {
        opts?.onError?.('autoplay_blocked');
        return;
      }
      if (opts?.fallbackText) {
        speakBrowserFallback(opts.fallbackText, opts.rate ?? 1, opts);
      } else {
        opts?.onError?.('decode_failed');
        opts?.onEnd?.();
      }
    } catch {
      if (seq !== activePlaySeq) return;
      if (opts?.fallbackText) {
        speakBrowserFallback(opts.fallbackText, opts.rate ?? 1, opts);
      } else {
        opts?.onError?.('playback_failed');
        opts?.onEnd?.();
      }
    }
  })();

  return true;
}

/**
 * Plays crystal-clear Neural MP3 from /api/tts using unlocked Web Audio API
 * (with Blob URL persistent <audio> fallback for Safari/iOS/mobile reliability),
 * falling back cleanly to browser speechSynthesis only if offline.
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

  void (async () => {
    try {
      const resp = await fetch(buildTtsUrl(clean, rate, voice));
      if (!resp.ok) throw new Error(`TTS HTTP ${resp.status}`);
      const buf = await resp.arrayBuffer();
      if (seq !== activePlaySeq) return;
      if (buf.byteLength < 100) throw new Error('Empty TTS audio');

      try {
        const playedWebAudio = await playBuffersViaWebAudio([buf], seq, opts);
        if (playedWebAudio) return;
      } catch {
        // Fall through to persistent HTMLAudioElement
      }
      if (seq !== activePlaySeq) return;

      const elStatus = await playBuffersViaSharedElement([buf], seq, opts);
      if (elStatus === 'ok' || seq !== activePlaySeq) return;

      if (elStatus === 'autoplay_blocked') {
        opts?.onError?.('autoplay_blocked');
        return;
      }
      speakBrowserFallback(clean, rate, opts);
    } catch {
      if (seq !== activePlaySeq) return;
      speakBrowserFallback(clean, rate, opts);
    }
  })();

  return true;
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
        ? 'Trình duyệt chưa cấp quyền Micro. Vui lòng cho phép Micro hoặc nhập câu hỏi.'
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
