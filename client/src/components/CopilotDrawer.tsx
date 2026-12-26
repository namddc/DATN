import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Sparkles, Volume2, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { speakChinese } from '../lib/speech';

export function CopilotDrawer() {
  const { copilotOpen, setCopilotOpen, copilotMessages, copilotLoading, askCopilot, notify } = useApp();
  const [input, setInput] = useState('');
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const navigate = useNavigate();

  // Lock background body scroll while the drawer is open on mobile so finger swipes always scroll the chat
  useEffect(() => {
    if (!copilotOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [copilotOpen]);

  useEffect(() => {
    if (copilotOpen && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [copilotOpen, copilotMessages, copilotLoading]);

  if (!copilotOpen) return null;

  const handleSpeak = (text: string) => {
    const ok = speakChinese(text);
    notify(ok ? `Đang phát âm: "${text}"` : `Mô phỏng phát âm: "${text}"`, 'success');
  };

  const handleSubmit = () => {
    const clean = input.trim();
    if (!clean || copilotLoading) return;
    askCopilot(clean);
    setInput('');
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-lacquer/45 backdrop-blur-sm flex justify-end overscroll-none"
      onClick={(e) => {
        if (e.target === e.currentTarget) setCopilotOpen(false);
      }}
    >
      <aside className="w-full max-w-md bg-xuan h-[100dvh] max-h-[100dvh] shadow-2xl border-l border-black/10 flex flex-col min-h-0 overflow-hidden slide-in-right">
        <div className="shrink-0 p-3.5 sm:p-4 lacquer-panel text-white flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-full ai-aura flex items-center justify-center shadow-lg shrink-0">
              <Sparkles className="w-4 h-4 text-white" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-extrabold truncate">AI Copilot · <span className="font-han">智学助手</span></div>
              <div className="text-[11px] text-slate-300 truncate">Hỏi nhanh không rời bài học</div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setCopilotOpen(false);
                navigate('/ai-tutor');
              }}
              className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-semibold"
            >
              Mở rộng
            </button>
            <button
              type="button"
              onClick={() => setCopilotOpen(false)}
              aria-label="Đóng AI Copilot"
              className="p-2 rounded-lg hover:bg-white/10 text-slate-200"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div
          ref={scrollRef}
          className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden chat-scroll p-3.5 sm:p-4 space-y-3"
        >
          {copilotMessages.map((m, idx) =>
            m.role === 'user' ? (
              <div key={idx} className="flex justify-end min-w-0">
                <div className="max-w-[88%] min-w-0 bg-lacquer text-white px-3.5 py-2.5 rounded-2xl rounded-tr-sm text-[13px] sm:text-xs leading-relaxed shadow-sm whitespace-pre-wrap chat-bubble-text">
                  {m.text}
                </div>
              </div>
            ) : (
              <div key={idx} className="bg-white border border-black/10 shadow-sm rounded-2xl p-3.5 space-y-2 min-w-0 overflow-hidden">
                {m.hanzi && (
                  <div className="pinyin-scope p-2.5 rounded-xl bg-xuan gold-hairline flex items-start justify-between gap-2 min-w-0">
                    <div className="min-w-0 flex-1">
                      <div className="font-serifhan font-bold text-sm text-ink chat-bubble-text">{m.hanzi}</div>
                      {m.pinyin && <div className="pinyin-text text-[11px] text-seal font-semibold chat-bubble-text">{m.pinyin}</div>}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleSpeak(m.hanzi!)}
                      className="p-1.5 rounded-lg bg-white border border-black/10 text-celadon shrink-0"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
                <div className="text-[13px] sm:text-xs text-ink leading-relaxed whitespace-pre-wrap chat-bubble-text">
                  {m.text}
                </div>
              </div>
            )
          )}
          {copilotLoading && <div className="text-xs text-indigo-600 font-semibold animate-pulse">AI Copilot đang suy nghĩ...</div>}
        </div>

        <div className="shrink-0 p-3 sm:p-3.5 border-t border-black/10 bg-white/95 backdrop-blur space-y-2 safe-bottom">
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
            {['Phân biệt 把 và 被', 'Dịch: Tôi muốn học HSK 3', 'Mẹo nhớ chữ 图书馆'].map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() => askCopilot(chip)}
                className="px-2.5 py-1.5 rounded-full bg-xuan border border-black/10 hover:border-seal hover:text-seal text-[11px] font-semibold font-han whitespace-nowrap shrink-0"
              >
                {chip}
              </button>
            ))}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSubmit();
            }}
            className="flex items-end gap-2 min-w-0"
          >
            <textarea
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSubmit();
                }
              }}
              placeholder="Nhập câu hỏi nhanh..."
              className="flex-1 min-w-0 max-h-24 overflow-y-auto resize-none px-3.5 py-2.5 rounded-xl border border-black/10 bg-white text-base sm:text-xs font-han leading-snug focus:outline-none focus:border-indigo-500"
            />
            <button
              type="submit"
              disabled={copilotLoading}
              className="px-4 min-h-[42px] rounded-xl ai-aura text-white text-xs font-bold shadow-sm disabled:opacity-50 shrink-0"
            >
              Gửi
            </button>
          </form>
        </div>
      </aside>
    </div>
  );
}
