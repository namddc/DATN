import React, { useEffect, useRef, useState } from 'react';
import { Loader2, Mic, MicOff, PenLine, RotateCcw, Search, Sparkles, Trash2, X } from 'lucide-react';
import { apiFetch } from '../lib/api';
import {
  ChineseRecognitionHandle,
  isSpeechRecognitionSupported,
  startChineseRecognition
} from '../lib/speech';

export type DictDirection = 'zh-vi' | 'vi-zh';
export type DictDirectionParam = 'auto' | DictDirection;

export interface SuggestItem {
  id: number;
  hanzi: string;
  pinyin: string;
  meaning: string;
  pos: string;
  hskLevel: number;
  topic: string;
  matchedVi?: string;
  nuanceVi?: string;
  source?: 'hsk' | 'dict' | 'curated';
  direction?: DictDirection;
}

interface StrokeTrace {
  x: number[];
  y: number[];
  width: number;
}

interface HandwriteCandidate {
  char: string;
  pinyin: string;
  meaning?: string;
  hskLevel?: number;
}

export function DictionarySearchBar({
  value,
  onChange,
  onSearch,
  loading = false,
  onNotify
}: {
  value: string;
  onChange: (val: string) => void;
  onSearch: (query: string, dirOverride?: DictDirectionParam) => void;
  loading?: boolean;
  onNotify?: (msg: string, tone?: 'success' | 'warn' | 'ai') => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Autocomplete
  const [suggestions, setSuggestions] = useState<SuggestItem[]>([]);
  const [detectedDir, setDetectedDir] = useState<DictDirection>('zh-vi');
  const [showSuggest, setShowSuggest] = useState(false);
  const [activeIdx, setActiveIdx] = useState(-1);

  // Voice search state
  const [voicePanelOpen, setVoicePanelOpen] = useState(false);
  const [voiceLang, setVoiceLang] = useState<'zh-CN' | 'vi-VN'>('zh-CN');
  const [listening, setListening] = useState(false);
  const [interimText, setInterimText] = useState('');
  const recRef = useRef<ChineseRecognitionHandle | null>(null);

  // Handwriting pad state
  const [drawOpen, setDrawOpen] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const strokesRef = useRef<StrokeTrace[]>([]);
  const activeStrokeRef = useRef<StrokeTrace | null>(null);
  const [strokeCount, setStrokeCount] = useState(0);
  const [recognizing, setRecognizing] = useState(false);
  const [candidates, setCandidates] = useState<HandwriteCandidate[]>([]);
  const [autoSearchOnPick, setAutoSearchOnPick] = useState(false);
  const recognizeTimerRef = useRef<number | null>(null);
  const pickedInDrawSessionRef = useRef(false);

  // Close dropdown on outside click
  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setShowSuggest(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  // Cleanup speech recognition & debounce on unmount
  useEffect(() => {
    return () => {
      recRef.current?.stop();
      if (recognizeTimerRef.current) window.clearTimeout(recognizeTimerRef.current);
    };
  }, []);

  // Debounced live autocomplete against 94,000+ bidirectional bilingual DB (0 tokens)
  useEffect(() => {
    const q = value.trim();
    if (!q) {
      setSuggestions([]);
      setActiveIdx(-1);
      return;
    }
    const timer = window.setTimeout(async () => {
      try {
        const res = await apiFetch<{ suggestions: SuggestItem[]; detectedDirection?: DictDirection }>(
          `/dictionary/suggest?q=${encodeURIComponent(q)}&limit=8&dir=auto`
        );
        setSuggestions(res.suggestions || []);
        if (res.detectedDirection) setDetectedDir(res.detectedDirection);
        setActiveIdx(-1);
      } catch {
        // ignore transient errors
      }
    }, 150);
    return () => window.clearTimeout(timer);
  }, [value]);

  const submitQuery = (raw: string, dirOverride?: DictDirectionParam) => {
    const q = raw.trim();
    if (!q) return;
    setShowSuggest(false);
    setDrawOpen(false);
    stopListening();
    setVoicePanelOpen(false);
    onChange(q);
    onSearch(q, dirOverride);
  };

  // --- Voice Search ---
  const stopListening = () => {
    recRef.current?.stop();
    recRef.current = null;
    setListening(false);
  };

  const beginListening = (lang: 'zh-CN' | 'vi-VN') => {
    if (!isSpeechRecognitionSupported()) {
      onNotify?.('Trình duyệt này chưa hỗ trợ thu âm giọng nói. Hãy dùng Chrome/Edge hoặc dùng nút Vẽ chữ Hán!', 'warn');
      return;
    }
    stopListening();
    setDrawOpen(false);
    setShowSuggest(false);
    setVoicePanelOpen(true);
    setInterimText('');
    setListening(true);

    let committed = false;
    recRef.current = startChineseRecognition({
      lang,
      onInterim: (txt) => {
        const clean = txt.replace(/[。？！.,?!\s]+$/g, '').trim();
        setInterimText(clean);
      },
      onFinal: (txt) => {
        const clean = txt.replace(/[。？！.,?!]+$/g, '').trim();
        if (!clean || committed) return;
        committed = true;
        setInterimText(clean);
        onChange(clean);
        stopListening();
        setVoicePanelOpen(false);
        onSearch(clean);
      },
      onError: (msg) => {
        setListening(false);
        onNotify?.(msg, 'warn');
      },
      onEnd: () => {
        setListening(false);
      }
    });
  };

  const handleToggleVoice = () => {
    if (listening) {
      stopListening();
      return;
    }
    beginListening(voiceLang);
  };

  // --- Real Handwriting Recognition Canvas ---
  const CANVAS_SIZE = 280;

  const redrawCanvas = (list: StrokeTrace[]) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#14161F';

    for (const st of list) {
      if (!st.x.length) continue;
      ctx.lineWidth = st.width;
      ctx.beginPath();
      ctx.moveTo(st.x[0], st.y[0]);
      if (st.x.length === 1) {
        ctx.lineTo(st.x[0] + 0.5, st.y[0] + 0.5);
      } else {
        for (let i = 1; i < st.x.length; i++) {
          ctx.lineTo(st.x[i], st.y[i]);
        }
      }
      ctx.stroke();
    }
  };

  const runHandwriteRecognition = async (list: StrokeTrace[]) => {
    if (!list.length) {
      setCandidates([]);
      return;
    }
    setRecognizing(true);
    try {
      const imageBase64 = canvasRef.current ? canvasRef.current.toDataURL('image/png') : undefined;
      const res = await apiFetch<{ candidates: HandwriteCandidate[]; engine: string }>('/dictionary/handwrite', {
        method: 'POST',
        body: JSON.stringify({
          strokes: list.map((s) => ({ x: s.x, y: s.y })),
          width: CANVAS_SIZE,
          height: CANVAS_SIZE,
          imageBase64
        })
      });
      setCandidates(res.candidates || []);
    } catch {
      // ignore
    } finally {
      setRecognizing(false);
    }
  };

  const scheduleRecognize = (list: StrokeTrace[]) => {
    if (recognizeTimerRef.current) window.clearTimeout(recognizeTimerRef.current);
    if (!list.length) {
      setCandidates([]);
      return;
    }
    recognizeTimerRef.current = window.setTimeout(() => {
      void runHandwriteRecognition(list);
    }, 240);
  };

  const getPointerPos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = getPointerPos(e);
    const stroke: StrokeTrace = { x: [p.x], y: [p.y], width: 7 };
    activeStrokeRef.current = stroke;

    const ctx = canvasRef.current?.getContext('2d');
    if (ctx) {
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#14161F';
      ctx.lineWidth = stroke.width;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x + 0.5, p.y + 0.5);
      ctx.stroke();
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!activeStrokeRef.current) return;
    e.preventDefault();
    const p = getPointerPos(e);
    const st = activeStrokeRef.current;
    const lastX = st.x[st.x.length - 1];
    const lastY = st.y[st.y.length - 1];
    if (Math.hypot(p.x - lastX, p.y - lastY) < 2) return;

    st.x.push(p.x);
    st.y.push(p.y);
    const ctx = canvasRef.current?.getContext('2d');
    if (ctx) {
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
    }
  };

  const handlePointerUp = () => {
    if (!activeStrokeRef.current) return;
    const next = [...strokesRef.current, activeStrokeRef.current];
    activeStrokeRef.current = null;
    strokesRef.current = next;
    setStrokeCount(next.length);
    scheduleRecognize(next);
  };

  const handleUndoStroke = () => {
    const next = strokesRef.current.slice(0, -1);
    strokesRef.current = next;
    setStrokeCount(next.length);
    redrawCanvas(next);
    scheduleRecognize(next);
  };

  const handleClearCanvas = () => {
    if (recognizeTimerRef.current) window.clearTimeout(recognizeTimerRef.current);
    strokesRef.current = [];
    activeStrokeRef.current = null;
    setStrokeCount(0);
    setCandidates([]);
    redrawCanvas([]);
  };

  const handlePickCandidate = (ch: string) => {
    handleClearCanvas();
    if (autoSearchOnPick) {
      pickedInDrawSessionRef.current = false;
      submitQuery(ch);
    } else {
      const nextVal = pickedInDrawSessionRef.current ? `${value}${ch}` : ch;
      pickedInDrawSessionRef.current = true;
      onChange(nextVal);
      setShowSuggest(true);
      inputRef.current?.focus();
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' && suggestions.length > 0) {
      e.preventDefault();
      setShowSuggest(true);
      setActiveIdx((idx) => (idx + 1) % suggestions.length);
    } else if (e.key === 'ArrowUp' && suggestions.length > 0) {
      e.preventDefault();
      setActiveIdx((idx) => (idx <= 0 ? suggestions.length - 1 : idx - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (showSuggest && activeIdx >= 0 && suggestions[activeIdx]) {
        const picked = suggestions[activeIdx];
        submitQuery(picked.hanzi, 'zh-vi');
      } else {
        submitQuery(value);
      }
    } else if (e.key === 'Escape') {
      setShowSuggest(false);
    }
  };

  return (
    <div ref={containerRef} className="relative w-full space-y-2.5">
      {/* Hanzii-style Bidirectional Pill Search Bar (Always Auto Trung ↔ Việt) */}
      <div className="relative">
      <div
        className={`flex items-center gap-1.5 sm:gap-2 px-3.5 sm:px-4 h-12 sm:h-14 rounded-full bg-white border-2 transition shadow-sm ${
          drawOpen || listening
            ? 'border-celadon ring-4 ring-celadon/10'
            : 'border-sky-200/90 hover:border-sky-400/80 focus-within:border-celadon focus-within:ring-4 focus-within:ring-celadon/10'
        }`}
      >
        <button
          type="button"
          onClick={() => submitQuery(value)}
          aria-label="Tra cứu"
          className="text-muted hover:text-ink transition p-1 shrink-0"
        >
          {loading ? (
            <Loader2 className="w-5 h-5 text-celadon animate-spin" />
          ) : (
            <Search className="w-5 h-5 text-ink/75" />
          )}
        </button>

        <input
          ref={inputRef}
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
            setShowSuggest(true);
          }}
          onFocus={() => {
            if (value.trim()) setShowSuggest(true);
          }}
          onKeyDown={handleKeyDown}
          placeholder="Nhập chữ Hán, Pinyin hoặc tiếng Việt (Trung ↔ Việt)..."
          className="flex-1 min-w-0 bg-transparent text-base sm:text-sm font-medium font-han text-ink placeholder:text-muted/70 focus:outline-none"
        />

        {value && (
          <button
            type="button"
            onClick={() => {
              onChange('');
              setSuggestions([]);
              inputRef.current?.focus();
            }}
            title="Xóa từ khóa"
            className="p-1.5 rounded-full text-muted hover:text-ink hover:bg-black/5 transition shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        )}

        <div className="h-6 w-px bg-black/10 mx-0.5 shrink-0" />

        {/* Voice Search Button (Mic) */}
        <button
          type="button"
          onClick={handleToggleVoice}
          title="Tra từ bằng giọng nói (Tiếng Trung / Tiếng Việt)"
          aria-label="Tra từ bằng giọng nói"
          className={`p-2 sm:p-2.5 rounded-full transition shrink-0 ${
            listening || voicePanelOpen
              ? 'bg-seal text-white shadow-md animate-pulse'
              : 'text-ink/80 hover:bg-seal-soft hover:text-seal'
          }`}
        >
          {listening ? <MicOff className="w-4 h-4 sm:w-[18px] sm:h-[18px]" /> : <Mic className="w-4 h-4 sm:w-[18px] sm:h-[18px]" />}
        </button>

        {/* Handwriting Draw Button (Pen) */}
        <button
          type="button"
          onClick={() => {
            stopListening();
            setVoicePanelOpen(false);
            setShowSuggest(false);
            pickedInDrawSessionRef.current = false;
            setDrawOpen((v) => !v);
          }}
          title="Vẽ chữ Hán bằng tay để nhận diện & tra cứu"
          aria-label="Vẽ chữ Hán bằng tay"
          className={`p-2 sm:p-2.5 rounded-full transition shrink-0 ${
            drawOpen
              ? 'bg-lacquer text-white shadow-md'
              : 'text-ink/80 hover:bg-celadon-soft hover:text-celadon'
          }`}
        >
          <PenLine className="w-4 h-4 sm:w-[18px] sm:h-[18px]" />
        </button>

        <button
          type="button"
          onClick={() => submitQuery(value)}
          disabled={!value.trim() || loading}
          className="hidden sm:inline-flex items-center px-4 h-9 rounded-full seal-stamp text-white text-xs font-bold hover:opacity-95 disabled:opacity-40 transition shrink-0"
        >
          Tra cứu
        </button>
      </div>

      {/* Autocomplete Suggestions Dropdown (Bidirectional Trung ↔ Việt) */}
      {showSuggest && suggestions.length > 0 && !drawOpen && (
        <div className="absolute left-0 right-0 top-[54px] sm:top-[62px] z-50 bg-white rounded-3xl border border-black/10 shadow-2xl overflow-hidden fade-in">
          <div className="divide-y divide-black/5 max-h-80 overflow-y-auto">
            {suggestions.map((item, idx) => (
              <button
                key={`${item.hanzi}-${item.id}-${idx}`}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  submitQuery(item.hanzi, 'zh-vi');
                }}
                className={`w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left transition ${
                  idx === activeIdx ? 'bg-celadon-soft/60' : 'hover:bg-xuan'
                }`}
              >
                {detectedDir === 'vi-zh' ? (
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="text-xs font-extrabold text-ink shrink-0 max-w-[160px] sm:max-w-[220px] truncate">
                      {item.matchedVi || item.meaning}
                    </span>
                    <span className="text-muted text-xs shrink-0">→</span>
                    <span className="font-han text-base sm:text-lg font-bold text-seal shrink-0">{item.hanzi}</span>
                    <span className="font-pinyin text-xs font-semibold text-celadon shrink-0">{item.pinyin}</span>
                    {item.nuanceVi && (
                      <span className="hidden md:inline text-[11px] text-muted truncate">· {item.nuanceVi}</span>
                    )}
                  </div>
                ) : (
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="font-han text-lg font-bold text-ink shrink-0">{item.hanzi}</span>
                    <span className="font-pinyin text-xs font-semibold text-celadon shrink-0">{item.pinyin}</span>
                    <span className="text-xs text-muted truncate">{item.meaning}</span>
                  </div>
                )}
                {item.hskLevel > 0 ? (
                  <span className="px-2 py-0.5 rounded-md bg-seal-soft text-seal text-[10px] font-extrabold shrink-0">
                    {item.hskLevel >= 7 ? 'HSK 7–9' : `HSK ${item.hskLevel}`}
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded-md bg-xuan border border-black/10 text-muted text-[10px] font-bold shrink-0">
                    Từ điển
                  </span>
                )}
              </button>
            ))}
          </div>
          <div className="px-4 py-2 bg-xuan/80 border-t border-black/5 flex items-center justify-between text-[11px]">
            <span className="text-muted">
              Nhấn <b className="text-ink">Enter</b> để{' '}
              {detectedDir === 'vi-zh'
                ? 'xem đầy đủ các cách dịch Việt → Trung'
                : 'tra sâu bằng từ điển Hán–Việt'}
            </span>
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                submitQuery(value);
              }}
              className="font-extrabold text-celadon hover:underline"
            >
              Tra "{value.trim()}"
            </button>
          </div>
        </div>
      )}
      </div>

      {/* Voice Search Listening Panel */}
      {voicePanelOpen && (
        <div className="luminous-card bg-white rounded-3xl p-4 sm:p-5 border border-seal/25 shadow-lg fade-in space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className={`w-9 h-9 rounded-full flex items-center justify-center ${listening ? 'bg-seal text-white animate-pulse' : 'bg-xuan text-muted'}`}>
                <Mic className="w-4 h-4" />
              </div>
              <div>
                <div className="text-xs font-extrabold text-ink">
                  {listening
                    ? `Đang nghe (${voiceLang === 'zh-CN' ? 'Tiếng Trung' : 'Tiếng Việt'})... Hãy nói từ cần tra`
                    : 'Chế độ tra từ bằng giọng nói'}
                </div>
                <div className="text-[11px] text-muted">
                  Ví dụ: nói <span className="font-han font-bold text-ink">"你好"</span>,{' '}
                  <span className="font-han font-bold text-ink">"图书馆"</span> hoặc nói nghĩa tiếng Việt.
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <div className="inline-flex p-0.5 rounded-xl bg-xuan border border-black/10 text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => {
                    setVoiceLang('zh-CN');
                    beginListening('zh-CN');
                  }}
                  className={`px-2.5 py-1 rounded-lg transition ${
                    voiceLang === 'zh-CN' ? 'bg-lacquer text-white' : 'text-muted hover:text-ink'
                  }`}
                >
                  Tiếng Trung
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setVoiceLang('vi-VN');
                    beginListening('vi-VN');
                  }}
                  className={`px-2.5 py-1 rounded-lg transition ${
                    voiceLang === 'vi-VN' ? 'bg-lacquer text-white' : 'text-muted hover:text-ink'
                  }`}
                >
                  Tiếng Việt
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  stopListening();
                  setVoicePanelOpen(false);
                }}
                className="p-1.5 rounded-xl bg-xuan text-muted hover:text-ink"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl bg-xuan border border-black/5">
            <span className="text-sm font-han font-bold text-ink">
              {interimText || (listening ? 'Đang chờ giọng nói của bạn...' : 'Bấm Micro để nói lại')}
            </span>
            <div className="flex items-center gap-2">
              {!listening && (
                <button
                  type="button"
                  onClick={() => beginListening(voiceLang)}
                  className="px-3 py-1 rounded-xl bg-seal text-white text-[11px] font-bold"
                >
                  Nói lại
                </button>
              )}
              {interimText && (
                <button
                  type="button"
                  onClick={() => submitQuery(interimText)}
                  className="px-3 py-1 rounded-xl bg-celadon text-white text-[11px] font-bold"
                >
                  Tra ngay
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Hanzii-style Inline Handwriting Recognition Pad */}
      {drawOpen && (
        <div className="luminous-card bg-white rounded-3xl p-4 sm:p-5 border border-celadon/30 shadow-xl fade-in space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <PenLine className="w-4 h-4 text-celadon" />
              <span className="text-xs font-extrabold text-ink">
                Vẽ chữ Hán để tra cứu (nhận diện tự động không cần đúng thứ tự nét)
              </span>
            </div>
            <div className="flex items-center gap-2">
              <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-muted cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={autoSearchOnPick}
                  onChange={(e) => setAutoSearchOnPick(e.target.checked)}
                  className="accent-celadon rounded"
                />
                Chọn chữ là tra ngay
              </label>
              <button
                type="button"
                onClick={() => setDrawOpen(false)}
                className="p-1.5 rounded-xl bg-xuan text-muted hover:text-ink"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="grid md:grid-cols-12 gap-4 items-start">
            {/* Drawing Canvas */}
            <div className="md:col-span-5 flex flex-col items-center gap-2.5">
              <div className="relative w-full max-w-[260px] aspect-square mizige-seal border-2 border-celadon/45 rounded-2xl overflow-hidden shadow-inner bg-white touch-canvas">
                <canvas
                  ref={canvasRef}
                  width={CANVAS_SIZE}
                  height={CANVAS_SIZE}
                  className="w-full h-full cursor-crosshair touch-canvas"
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                />
                {strokeCount === 0 && (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs font-semibold text-muted/55 select-none">
                    Vẽ chữ Hán vào ô này...
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleUndoStroke}
                  disabled={strokeCount === 0}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white border border-black/10 text-xs font-bold text-ink hover:border-ink disabled:opacity-40 transition"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Hoàn tác
                </button>
                <button
                  type="button"
                  onClick={handleClearCanvas}
                  disabled={strokeCount === 0}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white border border-black/10 text-xs font-bold text-seal hover:border-seal disabled:opacity-40 transition"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Xóa nét
                </button>
              </div>
            </div>

            {/* Real Recognized Candidates */}
            <div className="md:col-span-7 space-y-2.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-bold text-muted flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-celadon" />
                  Chữ Hán nhận diện được {autoSearchOnPick ? '(bấm để tra ngay)' : '(bấm để ghép vào ô tìm kiếm)'}:
                </span>
                {recognizing && (
                  <span className="inline-flex items-center gap-1 font-bold text-celadon">
                    <Loader2 className="w-3 h-3 animate-spin" /> Đang nhận diện...
                  </span>
                )}
              </div>

              {candidates.length === 0 ? (
                <div className="p-5 rounded-2xl bg-xuan border border-dashed border-black/10 text-center text-xs text-muted space-y-1">
                  <div className="font-bold text-ink">Hãy vẽ 1 chữ Hán bằng chuột hoặc ngón tay ở ô bên trái</div>
                  <div>Ví dụ vẽ chữ <span className="font-han font-bold text-seal">人</span>, <span className="font-han font-bold text-seal">你</span>, <span className="font-han font-bold text-seal">好</span>, <span className="font-han font-bold text-seal">学</span> — hệ thống sẽ gợi ý ngay các chữ giống nhất.</div>
                </div>
              ) : (
                <div className="grid grid-cols-5 gap-2">
                  {candidates.map((cand) => (
                    <button
                      key={cand.char}
                      type="button"
                      onClick={() => handlePickCandidate(cand.char)}
                      title={cand.meaning ? `${cand.char} (${cand.pinyin}): ${cand.meaning}` : `${cand.char} (${cand.pinyin})`}
                      className="group p-2 rounded-2xl border border-black/10 bg-white hover:border-celadon hover:bg-celadon-soft/50 transition flex flex-col items-center justify-center gap-0.5 shadow-sm"
                    >
                      <span className="font-serifhan text-2xl sm:text-3xl font-bold text-ink group-hover:text-celadon leading-tight">
                        {cand.char}
                      </span>
                      <span className="font-pinyin text-[10px] font-semibold text-muted group-hover:text-ink truncate max-w-full">
                        {cand.pinyin}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {value.trim() && (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-black/5">
                  <div className="text-xs text-muted">
                    Đang ghép: <b className="font-han text-base text-ink ml-1">{value}</b>
                  </div>
                  <button
                    type="button"
                    onClick={() => submitQuery(value)}
                    className="px-4 py-2 rounded-xl seal-stamp text-white text-xs font-bold shadow-sm hover:opacity-95"
                  >
                    Tra từ "{value.trim()}"
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
