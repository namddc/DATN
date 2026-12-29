import { useEffect, useRef, useState } from 'react';
import HanziWriter from 'hanzi-writer';
import { Eye, EyeOff, PenTool, Play, RotateCcw, Volume2 } from 'lucide-react';
import { speakChinese } from '../lib/speech';

interface CharacterStrokeData {
  strokes: string[];
  radStrokes?: number[];
}

/**
 * Fix hanzi-writer@3.x SPA/URL bug: hanzi-writer writes `clip-path="url(https://...#mask-N)"`,
 * which breaks in Chrome whenever the URL has percent-encoded CJK query params (?q=%E5%B7%A5)
 * or changes via React Router pushState — causing the 200px animation mask strokes to render
 * completely unclipped as giant fat black blobs. Rewriting to local `url(#mask-N)` fixes it permanently.
 */
function fixSvgClipPaths(root: HTMLElement | null) {
  if (!root) return;
  const nodes = root.querySelectorAll('[clip-path]');
  nodes.forEach((el) => {
    const val = el.getAttribute('clip-path') || '';
    const match = val.match(/#(mask-[^)"'\s]+)/);
    if (match && val !== `url(#${match[1]})`) {
      el.setAttribute('clip-path', `url(#${match[1]})`);
    }
  });
}

export function StrokeStepStrip({
  char,
  onStrokeCountLoaded
}: {
  char: string;
  onStrokeCountLoaded?: (count: number) => void;
}) {
  const [charData, setCharData] = useState<CharacterStrokeData | null>(null);
  const [activeStepIdx, setActiveStepIdx] = useState<number | null>(null);

  useEffect(() => {
    if (!char || !/^[\u4e00-\u9fff]$/.test(char)) {
      setCharData(null);
      return;
    }
    let cancelled = false;
    setActiveStepIdx(null);
    HanziWriter.loadCharacterData(char)
      .then((data: any) => {
        if (!cancelled && data && Array.isArray(data.strokes)) {
          setCharData({ strokes: data.strokes, radStrokes: data.radStrokes });
          onStrokeCountLoaded?.(data.strokes.length);
        }
      })
      .catch(() => {
        if (!cancelled) setCharData(null);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [char]);

  if (!charData || charData.strokes.length === 0) return null;

  return (
    <div className="space-y-2 pt-3 border-t border-black/5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <span className="font-extrabold text-ink">
          Thứ tự từng nét viết chữ "<span className="font-serifhan text-seal">{char}</span>" ({charData.strokes.length} nét chuẩn)
        </span>
        <span className="text-[10px] font-semibold text-seal">Nét đỏ = nét đang thêm ở bước đó</span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {charData.strokes.map((_, stepIdx) => {
          const isSelected = activeStepIdx === stepIdx;
          return (
            <button
              key={stepIdx}
              type="button"
              onClick={() => setActiveStepIdx(stepIdx)}
              title={`Bước ${stepIdx + 1}/${charData.strokes.length}`}
              className={`relative w-12 h-12 rounded-xl border bg-white p-1 transition flex items-center justify-center ${
                isSelected
                  ? 'border-seal ring-2 ring-seal/20 bg-seal-soft/30'
                  : 'border-black/10 hover:border-seal/60'
              }`}
            >
              <span className="absolute top-0.5 left-1 text-[8px] font-extrabold text-muted tabular-nums">
                {stepIdx + 1}
              </span>
              <svg viewBox="0 0 1024 1024" className="w-full h-full">
                <line x1="0" y1="512" x2="1024" y2="512" stroke="#F1F5F9" strokeWidth="18" strokeDasharray="36 28" />
                <line x1="512" y1="0" x2="512" y2="1024" stroke="#F1F5F9" strokeWidth="18" strokeDasharray="36 28" />
                <g transform="scale(1, -1) translate(0, -900)">
                  {charData.strokes.map((d, idx) => (
                    <path
                      key={idx}
                      d={d}
                      fill={idx < stepIdx ? '#1E293B' : idx === stepIdx ? '#D1342F' : '#E2E8F0'}
                    />
                  ))}
                </g>
              </svg>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function DictionaryStrokeWidget({
  char,
  compact = false,
  onStrokeCountLoaded
}: {
  char: string;
  compact?: boolean;
  onStrokeCountLoaded?: (count: number) => void;
}) {
  const targetRef = useRef<HTMLDivElement | null>(null);
  const writerRef = useRef<HanziWriter | null>(null);

  const [charData, setCharData] = useState<CharacterStrokeData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadErr, setLoadErr] = useState(false);
  const [showOutline, setShowOutline] = useState(true);
  const [quizActive, setQuizActive] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string>('');
  const [activeStepIdx, setActiveStepIdx] = useState<number | null>(null);

  const canvasSize = compact ? 188 : 244;
  const innerSvgSize = canvasSize - 4; // Account for border-2 (2px each side) so SVG sits 100% centered without clipping

  useEffect(() => {
    if (!char || !/^[\u4e00-\u9fff]$/.test(char)) {
      setCharData(null);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setLoadErr(false);
    setQuizActive(false);
    setStatusMsg('');
    setActiveStepIdx(null);

    HanziWriter.loadCharacterData(char)
      .then((data: any) => {
        if (cancelled) return;
        if (data && Array.isArray(data.strokes)) {
          setCharData({ strokes: data.strokes, radStrokes: data.radStrokes });
          onStrokeCountLoaded?.(data.strokes.length);
        } else {
          setCharData(null);
          setLoadErr(true);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setCharData(null);
          setLoadErr(true);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [char]);

  useEffect(() => {
    const container = targetRef.current;
    if (!container || !char || !/^[\u4e00-\u9fff]$/.test(char)) return;
    container.innerHTML = '';

    const observer = new MutationObserver(() => fixSvgClipPaths(container));
    observer.observe(container, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['clip-path']
    });

    const writer = HanziWriter.create(container, char, {
      width: innerSvgSize,
      height: innerSvgSize,
      padding: compact ? 22 : 28,
      strokeAnimationSpeed: 1.15,
      delayBetweenStrokes: 180,
      strokeColor: '#14161F',
      radicalColor: '#D1342F',
      outlineColor: '#E2E8F0',
      drawingColor: '#D1342F',
      drawingWidth: 16,
      showOutline,
      showCharacter: true,
      onLoadCharDataSuccess: () => {
        requestAnimationFrame(() => fixSvgClipPaths(container));
      }
    });
    writerRef.current = writer;
    fixSvgClipPaths(container);

    return () => {
      observer.disconnect();
      writerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [char, innerSvgSize, compact]);

  useEffect(() => {
    if (!writerRef.current) return;
    if (showOutline) writerRef.current.showOutline();
    else writerRef.current.hideOutline();
  }, [showOutline]);

  const handleAnimate = () => {
    setQuizActive(false);
    setStatusMsg(`Đang viết mẫu thứ tự nét chữ "${char}"...`);
    writerRef.current?.animateCharacter({
      onComplete: () => {
        setStatusMsg(`Hoàn tất ${charData?.strokes.length || ''} nét chuẩn của "${char}".`);
      }
    });
  };

  const handleQuiz = () => {
    setQuizActive(true);
    setStatusMsg(`Hãy vẽ từng nét chữ "${char}" trực tiếp lên ô 米字格!`);
    writerRef.current?.quiz({
      showHintAfterMisses: 2,
      highlightOnComplete: true,
      onCorrectStroke: (data) => {
        setStatusMsg(`Chuẩn nét ${data.strokeNum + 1}/${charData?.strokes.length || '?'}!`);
      },
      onMistake: () => {
        setStatusMsg('Chưa đúng thứ tự/hướng nét — thử lại theo nét gợi ý nhé!');
      },
      onComplete: (summary) => {
        setQuizActive(false);
        setStatusMsg(
          summary.totalMistakes === 0
            ? `Xuất sắc! Viết chuẩn chữ "${char}" không sai nét nào.`
            : `Hoàn thành chữ "${char}" (sai ${summary.totalMistakes} lần).`
        );
      }
    });
  };

  const handleReset = () => {
    setQuizActive(false);
    setStatusMsg('');
    writerRef.current?.cancelQuiz();
    writerRef.current?.showCharacter();
  };

  return (
    <div className="space-y-3.5">
      <div className="flex flex-col items-center gap-3">
        <div
          className="relative border-2 border-seal/45 rounded-2xl overflow-hidden shadow-inner flex items-center justify-center touch-canvas bg-[#FFFDF9]"
          style={{ width: canvasSize, height: canvasSize }}
        >
          {/* Crisp vector 米字格 (Mi-zi-ge) calligraphy guidelines */}
          <svg
            aria-hidden="true"
            viewBox="0 0 100 100"
            className="pointer-events-none absolute inset-0 w-full h-full"
          >
            <line x1="0" y1="0" x2="100" y2="100" stroke="#D1342F" strokeOpacity="0.14" strokeWidth="0.6" strokeDasharray="3 3" />
            <line x1="100" y1="0" x2="0" y2="100" stroke="#D1342F" strokeOpacity="0.14" strokeWidth="0.6" strokeDasharray="3 3" />
            <line x1="50" y1="0" x2="50" y2="100" stroke="#D1342F" strokeOpacity="0.24" strokeWidth="0.7" strokeDasharray="3 2.5" />
            <line x1="0" y1="50" x2="100" y2="50" stroke="#D1342F" strokeOpacity="0.24" strokeWidth="0.7" strokeDasharray="3 2.5" />
          </svg>
          {loadErr ? (
            <div lang="zh-CN" className="relative z-10 font-serifhan text-7xl text-ink select-none">{char}</div>
          ) : (
            <div ref={targetRef} style={{ width: innerSvgSize, height: innerSvgSize }} className="relative z-10 touch-canvas" />
          )}
          {charData && (
            <span className="pointer-events-none absolute top-1.5 right-1.5 z-20 px-1.5 py-0.5 rounded-md bg-white/90 border border-black/10 text-[10px] font-extrabold text-ink tabular-nums shadow-sm">
              {charData.strokes.length} nét
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-center gap-1.5">
          <button
            type="button"
            onClick={handleAnimate}
            disabled={loadErr || loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-lacquer text-white text-[11px] font-bold hover:opacity-90 disabled:opacity-40 transition"
          >
            <Play className="w-3 h-3" /> Viết mẫu
          </button>
          <button
            type="button"
            onClick={handleQuiz}
            disabled={loadErr || loading}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-bold transition disabled:opacity-40 ${
              quizActive ? 'seal-stamp text-white shadow-sm' : 'bg-seal-soft text-seal hover:bg-seal hover:text-white'
            }`}
          >
            <PenTool className="w-3 h-3" /> {quizActive ? 'Đang tập viết...' : 'Tập viết'}
          </button>
          <button
            type="button"
            onClick={() => setShowOutline((v) => !v)}
            title={showOutline ? 'Ẩn nét mờ' : 'Hiện nét mờ'}
            className="p-1.5 rounded-xl bg-white border border-black/10 text-muted hover:text-ink transition"
          >
            {showOutline ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={handleReset}
            title="Đặt lại"
            className="p-1.5 rounded-xl bg-white border border-black/10 text-muted hover:text-ink transition"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => speakChinese(char, 0.85)}
            title={`Phát âm "${char}"`}
            className="p-1.5 rounded-xl bg-celadon-soft text-celadon hover:bg-celadon hover:text-white transition"
          >
            <Volume2 className="w-3.5 h-3.5" />
          </button>
        </div>

        {statusMsg && (
          <div className="w-full px-3 py-2 rounded-xl bg-xuan border border-black/5 text-[11px] font-semibold text-ink text-center">
            {statusMsg}
          </div>
        )}
      </div>

      {/* Hanzii-style Horizontal Step-by-Step Stroke Order Diagram */}
      {!compact && charData && charData.strokes.length > 0 && (
        <div className="space-y-2 pt-2 border-t border-black/5">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-extrabold text-ink">
              Thứ tự từng nét viết ({charData.strokes.length} nét chuẩn)
            </span>
            <span className="text-[10px] font-semibold text-seal">Nét đỏ = nét mới viết</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {charData.strokes.map((_, stepIdx) => {
              const isSelected = activeStepIdx === stepIdx;
              return (
                <button
                  key={stepIdx}
                  type="button"
                  onClick={() => {
                    setActiveStepIdx(stepIdx);
                    writerRef.current?.animateStroke(stepIdx);
                  }}
                  title={`Nét số ${stepIdx + 1} — bấm để xem nét này`}
                  className={`relative w-12 h-12 rounded-xl border bg-white p-1 transition flex items-center justify-center ${
                    isSelected
                      ? 'border-seal ring-2 ring-seal/20 bg-seal-soft/30'
                      : 'border-black/10 hover:border-seal/60'
                  }`}
                >
                  <span className="absolute top-0.5 left-1 text-[8px] font-extrabold text-muted tabular-nums">
                    {stepIdx + 1}
                  </span>
                  <svg viewBox="0 0 1024 1024" className="w-full h-full">
                    <line x1="0" y1="512" x2="1024" y2="512" stroke="#F1F5F9" strokeWidth="18" strokeDasharray="36 28" />
                    <line x1="512" y1="0" x2="512" y2="1024" stroke="#F1F5F9" strokeWidth="18" strokeDasharray="36 28" />
                    <g transform="scale(1, -1) translate(0, -900)">
                      {charData.strokes.map((d, idx) => (
                        <path
                          key={idx}
                          d={d}
                          fill={idx < stepIdx ? '#1E293B' : idx === stepIdx ? '#D1342F' : '#E2E8F0'}
                        />
                      ))}
                    </g>
                  </svg>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
