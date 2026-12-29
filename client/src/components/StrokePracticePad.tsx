import { useEffect, useRef, useState } from 'react';
import HanziWriter from 'hanzi-writer';
import { ChevronLeft, ChevronRight, Volume2 } from 'lucide-react';
import handwrittenData from '../data/hsk30-handwritten.json';
import { speakChinese } from '../lib/speech';
import { useApp } from '../context/AppContext';

const HANDWRITTEN_LEVELS = (handwrittenData as {
  levels: Record<string, string[]>;
  cumulativeTotals: Record<string, number>;
}).levels;

const CUMULATIVE_TOTALS = (handwrittenData as {
  cumulativeTotals: Record<string, number>;
}).cumulativeTotals;

const CHARS_PER_PAGE = 16;

export function StrokePracticePad({ hskLevel = 1 }: { hskLevel?: number }) {
  const { notify } = useApp();
  const levelKey = String(Math.min(5, Math.max(1, hskLevel)));
  const poolChars = HANDWRITTEN_LEVELS[levelKey] || HANDWRITTEN_LEVELS['1'];
  const cumulativeTotal = CUMULATIVE_TOTALS[levelKey] ?? 0;

  const [charPage, setCharPage] = useState(1);
  const [char, setChar] = useState(poolChars[0] || '爱');
  const [customInput, setCustomInput] = useState('');
  const [inkColor, setInkColor] = useState('#14161F');
  const [quizMsg, setQuizMsg] = useState(
    'Bấm "Xem nét mẫu" hoặc "Luyện viết chấm nét" trực tiếp trên ô 米字格.'
  );
  const targetRef = useRef<HTMLDivElement | null>(null);
  const writerRef = useRef<HanziWriter | null>(null);

  useEffect(() => {
    const nextList = HANDWRITTEN_LEVELS[levelKey] || HANDWRITTEN_LEVELS['1'];
    setCharPage(1);
    setChar(nextList[0] || '爱');
    setQuizMsg(
      hskLevel === 1
        ? `HSK 3.0 Cấp 1 chưa bắt buộc thi viết tay (tập làm quen trước 100 chữ Cấp 1–2). Đang chọn chữ "${nextList[0]}".`
        : `Bộ chữ tập viết tham khảo HSK 3.0 Cấp ${hskLevel} (${nextList.length} chữ mới · tích lũy ${cumulativeTotal} chữ).`
    );
  }, [hskLevel, levelKey, cumulativeTotal]);

  useEffect(() => {
    const container = targetRef.current;
    if (!container) return;
    container.innerHTML = '';

    const fixClips = () => {
      container.querySelectorAll('[clip-path]').forEach((el) => {
        const val = el.getAttribute('clip-path') || '';
        const match = val.match(/#(mask-[^)"'\s]+)/);
        if (match && val !== `url(#${match[1]})`) {
          el.setAttribute('clip-path', `url(#${match[1]})`);
        }
      });
    };

    const observer = new MutationObserver(fixClips);
    observer.observe(container, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['clip-path']
    });

    const writer = HanziWriter.create(container, char, {
      width: 256,
      height: 256,
      padding: 26,
      strokeAnimationSpeed: 1,
      delayBetweenStrokes: 200,
      strokeColor: inkColor,
      radicalColor: '#D1342F',
      outlineColor: '#E2E8F0',
      showOutline: true,
      showCharacter: true,
      onLoadCharDataSuccess: () => {
        requestAnimationFrame(fixClips);
      }
    });
    writerRef.current = writer;
    fixClips();

    return () => {
      observer.disconnect();
      writerRef.current = null;
    };
  }, [char, inkColor]);

  const totalCharPages = Math.max(1, Math.ceil(poolChars.length / CHARS_PER_PAGE));
  const pagedChars = poolChars.slice(
    (charPage - 1) * CHARS_PER_PAGE,
    charPage * CHARS_PER_PAGE
  );

  const handleAnimate = () => {
    setQuizMsg(`Đang minh họa thứ tự nét chữ "${char}"...`);
    writerRef.current?.animateCharacter();
  };

  const handleQuiz = () => {
    setQuizMsg(`Hãy viết từng nét chữ "${char}" theo đúng thứ tự trên ô 米字格!`);
    writerRef.current?.quiz({
      onComplete: (summary) => {
        const msg = `Hoàn thành chữ "${char}"! Số lỗi sai: ${summary.totalMistakes}.`;
        setQuizMsg(msg);
        notify(msg, 'success');
      }
    });
  };

  const handleCustomCharSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const match = customInput.trim().match(/[\u4e00-\u9fff]/);
    if (!match) {
      notify('Vui lòng nhập 1 chữ Hán hợp lệ để tập viết nét.', 'warn');
      return;
    }
    setChar(match[0]);
    setCustomInput('');
    setQuizMsg(`Đã nạp chữ "${match[0]}" vào ô luyện viết 米字格.`);
  };

  return (
    <div className="luminous-card rounded-3xl sm:rounded-[28px] p-4 sm:p-8 grid md:grid-cols-12 gap-5 sm:gap-8 items-center">
      <div className="md:col-span-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="text-xs font-bold uppercase tracking-wider text-muted">
            {hskLevel === 1
              ? `Làm quen viết nét sơ cấp (${poolChars.length} chữ)`
              : `Viết tay HSK 3.0 Cấp ${hskLevel} (${poolChars.length} mới · ${cumulativeTotal} tổng)`}
          </div>
          <span className="px-2 py-0.5 rounded-md bg-gold-soft gold-hairline text-gold text-[10px] font-extrabold">
            Bộ {charPage}/{totalCharPages}
          </span>
        </div>

        <div className="grid grid-cols-4 sm:grid-cols-8 gap-2">
          {pagedChars.map((ch) => (
            <button
              key={ch}
              type="button"
              onClick={() => setChar(ch)}
              className={`h-11 rounded-2xl font-serifhan text-xl font-bold border transition ${
                char === ch
                  ? 'seal-stamp text-white border-transparent'
                  : 'border-black/10 bg-white text-ink hover:border-seal'
              }`}
            >
              {ch}
            </button>
          ))}
        </div>

        {totalCharPages > 1 && (
          <div className="flex items-center justify-between text-[11px] font-bold text-muted">
            <button
              type="button"
              disabled={charPage <= 1}
              onClick={() => setCharPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-black/10 text-ink disabled:opacity-40 hover:border-seal"
            >
              <ChevronLeft className="w-3.5 h-3.5" /> Bộ trước
            </button>
            <span>
              Trang {charPage} / {totalCharPages}
            </span>
            <button
              type="button"
              disabled={charPage >= totalCharPages}
              onClick={() => setCharPage((p) => Math.min(totalCharPages, p + 1))}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-black/10 text-ink disabled:opacity-40 hover:border-seal"
            >
              Bộ tiếp <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <form onSubmit={handleCustomCharSubmit} className="flex items-center gap-2">
          <input
            value={customInput}
            onChange={(e) => setCustomInput(e.target.value)}
            maxLength={4}
            placeholder="Hoặc gõ 1 chữ Hán bất kỳ..."
            className="flex-1 px-3 py-2.5 sm:py-2 rounded-xl border border-black/10 bg-white text-base sm:text-xs font-han focus:outline-none focus:border-seal"
          />
          <button
            type="submit"
            className="px-3 py-2 rounded-xl bg-white border border-black/10 text-xs font-bold text-ink hover:border-seal"
          >
            Tập viết
          </button>
        </form>

        <div className="flex items-center gap-3 pt-1">
          <span className="text-xs font-bold text-muted">Mực bút:</span>
          <button
            type="button"
            onClick={() => setInkColor('#14161F')}
            className={`w-6 h-6 rounded-full bg-lacquer ${
              inkColor === '#14161F' ? 'ring-2 ring-offset-2 ring-lacquer' : ''
            }`}
          />
          <button
            type="button"
            onClick={() => setInkColor('#D1342F')}
            className={`w-6 h-6 rounded-full bg-seal ${
              inkColor === '#D1342F' ? 'ring-2 ring-offset-2 ring-seal' : ''
            }`}
          />
        </div>

        <div className="p-3 rounded-xl bg-xuan border border-black/5 text-xs text-ink">{quizMsg}</div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2">
          <button
            type="button"
            onClick={handleAnimate}
            className="min-h-[42px] sm:min-h-0 px-3.5 sm:px-4 py-2 rounded-xl bg-lacquer text-white text-xs font-bold hover:opacity-90"
          >
            Xem nét mẫu
          </button>
          <button
            type="button"
            onClick={handleQuiz}
            className="min-h-[42px] sm:min-h-0 px-3.5 sm:px-4 py-2 rounded-xl seal-stamp text-white text-xs font-bold"
          >
            Luyện viết nét
          </button>
          <button
            type="button"
            onClick={() => {
              speakChinese(char);
              notify(`Phát âm: "${char}"`, 'success');
            }}
            className="col-span-2 sm:col-span-1 min-h-[42px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-celadon-soft text-celadon text-xs font-bold"
          >
            <Volume2 className="w-3.5 h-3.5" /> Phát âm
          </button>
        </div>
      </div>

      <div className="md:col-span-7 flex justify-center">
        <div className="w-[260px] h-[260px] mizige-seal border-2 border-seal/55 rounded-3xl overflow-hidden shadow-lg flex items-center justify-center touch-canvas">
          <div ref={targetRef} className="w-[260px] h-[260px] touch-canvas" />
        </div>
      </div>
    </div>
  );
}
