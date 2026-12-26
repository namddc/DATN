import React, { useEffect, useRef, useState } from 'react';
import { apiFetch } from '../lib/api';

interface Stroke {
  width: number;
  pts: Array<{ x: number; y: number }>;
}

const DEFAULT_FALLBACK_CANDIDATES = ['你', '好', '我', '学', '习', '汉', '语', '的'];

export function HandwritingPad({
  mode,
  onInsertChar,
  onImageChange
}: {
  mode: 'char' | 'freeboard';
  onInsertChar: (ch: string) => void;
  onImageChange: (base64: string | undefined) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [brushSize, setBrushSize] = useState(6);
  const [candidates, setCandidates] = useState<string[]>(DEFAULT_FALLBACK_CANDIDATES);
  const [recognizing, setRecognizing] = useState(false);
  const currentStrokeRef = useRef<Stroke | null>(null);
  const recTimerRef = useRef<number | null>(null);

  const width = mode === 'char' ? 220 : 520;
  const height = mode === 'char' ? 220 : 208;

  const scheduleRecognize = (nextStrokes: Stroke[]) => {
    if (mode !== 'char') return;
    if (recTimerRef.current) window.clearTimeout(recTimerRef.current);
    if (!nextStrokes.length) {
      setCandidates(DEFAULT_FALLBACK_CANDIDATES);
      return;
    }
    recTimerRef.current = window.setTimeout(async () => {
      setRecognizing(true);
      try {
        const imageBase64 = canvasRef.current ? canvasRef.current.toDataURL('image/png') : undefined;
        const res = await apiFetch<{ candidates: Array<{ char: string }> }>('/dictionary/handwrite', {
          method: 'POST',
          body: JSON.stringify({
            strokes: nextStrokes.map((s) => ({
              x: s.pts.map((p) => Math.round(p.x)),
              y: s.pts.map((p) => Math.round(p.y))
            })),
            width,
            height,
            imageBase64
          })
        });
        if (res.candidates?.length) {
          setCandidates(res.candidates.map((c) => c.char).slice(0, 8));
        }
      } catch {
        // keep previous candidates
      } finally {
        setRecognizing(false);
      }
    }, 260);
  };

  const redrawAll = (nextStrokes: Stroke[]) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#14161F';
    nextStrokes.forEach((st) => {
      if (!st.pts.length) return;
      ctx.lineWidth = st.width;
      ctx.beginPath();
      ctx.moveTo(st.pts[0].x, st.pts[0].y);
      for (let i = 1; i < st.pts.length; i++) {
        ctx.lineTo(st.pts[i].x, st.pts[i].y);
      }
      ctx.stroke();
    });

    if (mode === 'freeboard') {
      onImageChange(nextStrokes.length > 0 ? canvas.toDataURL('image/png') : undefined);
    } else {
      onImageChange(undefined);
    }
  };

  useEffect(() => {
    setStrokes([]);
    onImageChange(undefined);
    const canvas = canvasRef.current;
    if (canvas) {
      canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  const getPos = (e: React.MouseEvent | React.TouchEvent) => {
    const canvas = canvasRef.current!;
    const r = canvas.getBoundingClientRect();
    const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
    const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY;
    return {
      x: ((clientX - r.left) / r.width) * canvas.width,
      y: ((clientY - r.top) / r.height) * canvas.height
    };
  };

  const handleStart = (e: React.MouseEvent | React.TouchEvent) => {
    const p = getPos(e);
    const st: Stroke = { width: brushSize, pts: [p] };
    currentStrokeRef.current = st;
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    ctx.lineWidth = brushSize;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#14161F';
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
  };

  const handleMove = (e: React.MouseEvent | React.TouchEvent) => {
    if (!currentStrokeRef.current) return;
    const p = getPos(e);
    currentStrokeRef.current.pts.push(p);
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  };

  const handleEnd = () => {
    if (!currentStrokeRef.current) return;
    const next = [...strokes, currentStrokeRef.current];
    currentStrokeRef.current = null;
    setStrokes(next);
    if (mode === 'freeboard' && canvasRef.current) {
      onImageChange(canvasRef.current.toDataURL('image/png'));
    } else {
      scheduleRecognize(next);
    }
  };

  const handleUndo = () => {
    const next = strokes.slice(0, -1);
    setStrokes(next);
    redrawAll(next);
    scheduleRecognize(next);
  };

  const handleClear = () => {
    setStrokes([]);
    redrawAll([]);
    setCandidates(DEFAULT_FALLBACK_CANDIDATES);
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1">
          {[3, 6, 10].map((sz) => (
            <button
              type="button"
              key={sz}
              onClick={() => setBrushSize(sz)}
              title={`Cỡ nét ${sz}px`}
              className={`w-9 h-9 rounded-xl border flex items-center justify-center ${
                brushSize === sz ? 'border-seal bg-seal-soft' : 'border-black/10 bg-white'
              }`}
            >
              <span className="rounded-full bg-lacquer" style={{ width: sz + 2, height: sz + 2 }} />
            </button>
          ))}
        </div>
        <div className="flex gap-1.5">
          <button type="button" onClick={handleUndo} className="px-3 py-2 rounded-xl border border-black/10 bg-white text-xs font-bold hover:bg-xuan">
            Hoàn tác nét
          </button>
          <button type="button" onClick={handleClear} className="px-3 py-2 rounded-xl border border-black/10 bg-white text-xs font-bold hover:bg-xuan">
            Xóa bảng
          </button>
        </div>
      </div>

      {mode === 'char' ? (
        <div className="grid sm:grid-cols-12 gap-3 items-start">
          <div className="sm:col-span-5 flex justify-center">
            <div className="w-52 h-52 sm:w-44 sm:h-44 mizige-seal border-2 border-seal/45 rounded-2xl overflow-hidden shadow-inner touch-canvas">
              <canvas
                ref={canvasRef}
                width={width}
                height={height}
                className="w-full h-full cursor-crosshair touch-canvas"
                onMouseDown={handleStart}
                onMouseMove={handleMove}
                onMouseUp={handleEnd}
                onMouseLeave={handleEnd}
                onTouchStart={handleStart}
                onTouchMove={handleMove}
                onTouchEnd={handleEnd}
              />
            </div>
          </div>
          <div className="sm:col-span-7 space-y-2">
            <div className="text-[11px] font-bold text-muted flex items-center justify-between">
              <span>Chữ Hán nhận diện từ nét vẽ (bấm để chèn vào bài):</span>
              {recognizing && <span className="text-celadon">Đang nhận diện...</span>}
            </div>
            <div className="grid grid-cols-4 gap-2">
              {candidates.map((ch) => (
                <button
                  type="button"
                  key={ch}
                  onClick={() => {
                    onInsertChar(ch);
                    handleClear();
                  }}
                  className="py-2 rounded-xl border border-black/10 bg-white hover:border-seal hover:bg-seal-soft font-serifhan text-xl font-bold text-ink transition"
                >
                  {ch}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-muted">Vẽ trực tiếp bằng chuột hoặc ngón tay vào ô 米字格 bên trái, rồi chọn chữ Hán đúng để ghép thành câu.</p>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <div
            className="w-full h-56 sm:h-52 bg-white border-2 border-dashed border-seal/40 rounded-2xl overflow-hidden shadow-inner touch-canvas"
            style={{ backgroundImage: 'linear-gradient(to bottom, transparent 49px, rgba(20,22,31,0.06) 50px)', backgroundSize: '100% 50px' }}
          >
            <canvas
              ref={canvasRef}
              width={width}
              height={height}
              className="w-full h-full cursor-crosshair touch-canvas"
              onMouseDown={handleStart}
              onMouseMove={handleMove}
              onMouseUp={handleEnd}
              onMouseLeave={handleEnd}
              onTouchStart={handleStart}
              onTouchMove={handleMove}
              onTouchEnd={handleEnd}
            />
          </div>
          <p className="text-[11px] text-muted">Viết tay tự do cả câu trên màn hình; ảnh nét vẽ sẽ được AI nhận diện chữ viết tay và chấm sửa lỗi trực tiếp.</p>
        </div>
      )}
    </div>
  );
}
