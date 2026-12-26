import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Search, Sparkles, Volume2 } from 'lucide-react';
import { Layout } from '../components/Layout';
import { useApp } from '../context/AppContext';
import { apiFetch, apiFetchCached, getCachedApi } from '../lib/api';
import { speakChinese } from '../lib/speech';

interface VocabItem {
  id: number;
  hanzi: string;
  pinyin: string;
  meaning: string;
  pos: string;
  hskLevel: number;
  topic: string;
  exampleHanzi: string;
  examplePinyin: string;
  exampleVi: string;
  status: 'new' | 'learning' | 'mastered';
}

interface VocabListResponse {
  items: VocabItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  countsByLevel: Record<string, number>;
  countsByStatus?: Record<'learning' | 'mastered' | 'new', number>;
}

const PAGE_LIMIT = 50;

export function VocabPage() {
  const initialPath = `/vocab?page=1&limit=${PAGE_LIMIT}`;
  const initialVocab = getCachedApi<VocabListResponse>(initialPath);
  const { askCopilot, notify, refreshStreak } = useApp();
  const [items, setItems] = useState<VocabItem[]>(initialVocab?.items ?? []);
  const [hskFilter, setHskFilter] = useState<number | 'ALL'>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'learning' | 'mastered' | 'new'>('ALL');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(initialVocab?.total ?? 0);
  const [totalPages, setTotalPages] = useState(initialVocab?.totalPages ?? 1);
  const [countsByLevel, setCountsByLevel] = useState<Record<string, number>>(initialVocab?.countsByLevel ?? {});
  const [countsByStatus, setCountsByStatus] = useState<Record<'learning' | 'mastered' | 'new', number>>(
    initialVocab?.countsByStatus ?? {
      learning: 0,
      mastered: 0,
      new: 0
    }
  );
  const [loading, setLoading] = useState(false);

  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [mobileTab, setMobileTab] = useState<'card' | 'list'>('card');
  const pendingIndexRef = useRef<'first' | 'last'>('first');
  const touchStartXRef = useRef<number | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams();
    if (hskFilter !== 'ALL') params.set('hsk', String(hskFilter));
    if (statusFilter !== 'ALL') params.set('status', statusFilter);
    if (debouncedSearch.trim()) params.set('search', debouncedSearch.trim());
    params.set('page', String(page));
    params.set('limit', String(PAGE_LIMIT));
    const reqPath = `/vocab?${params.toString()}`;
    const cached = getCachedApi<VocabListResponse>(reqPath);

    if (cached) {
      setItems(cached.items);
      setTotal(cached.total);
      setTotalPages(cached.totalPages || 1);
      setCountsByLevel(cached.countsByLevel || {});
      if (cached.countsByStatus) setCountsByStatus(cached.countsByStatus);
    }

    (async () => {
      if (!cached) setLoading(true);
      try {
        const res = await apiFetchCached<VocabListResponse>(reqPath, { ttlMs: 30_000, force: Boolean(cached) });
        if (!active) return;

        setItems(res.items);
        setTotal(res.total);
        setTotalPages(res.totalPages || 1);
        setCountsByLevel(res.countsByLevel || {});
        if (res.countsByStatus) setCountsByStatus(res.countsByStatus);
        if (!cached) {
          setIndex(
            pendingIndexRef.current === 'last' && res.items.length > 0
              ? res.items.length - 1
              : 0
          );
          pendingIndexRef.current = 'first';
          setFlipped(false);
        }
      } catch (err: any) {
        if (active) notify(err.message || 'Không thể tải danh sách từ vựng.', 'warn');
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [hskFilter, statusFilter, debouncedSearch, page, notify]);

  const card = items[index];
  const globalCardNumber = (page - 1) * PAGE_LIMIT + index + 1;

  const goNextCard = () => {
    if (items.length === 0) return;
    if (index + 1 < items.length) {
      setIndex(index + 1);
      setFlipped(false);
    } else if (page < totalPages) {
      pendingIndexRef.current = 'first';
      setPage((p) => p + 1);
    } else {
      setIndex(0);
      setFlipped(false);
    }
  };

  const goPrevCard = () => {
    if (items.length === 0) return;
    if (index > 0) {
      setIndex(index - 1);
      setFlipped(false);
    } else if (page > 1) {
      pendingIndexRef.current = 'last';
      setPage((p) => p - 1);
    } else {
      setIndex(items.length - 1);
      setFlipped(false);
    }
  };

  const markProgress = async (status: VocabItem['status']) => {
    if (!card) return;
    const prevStatus = card.status;
    await apiFetch(`/vocab/${card.id}/progress`, {
      method: 'POST',
      body: JSON.stringify({ status })
    });
    setItems((prev) => prev.map((it) => (it.id === card.id ? { ...it, status } : it)));
    if (prevStatus !== status) {
      setCountsByStatus((prev) => ({
        ...prev,
        [prevStatus]: Math.max(0, (prev[prevStatus] || 0) - 1),
        [status]: (prev[status] || 0) + 1
      }));
    }
    notify('Đã lưu trạng thái ghi nhớ!', 'success');
    refreshStreak();
    goNextCard();
  };

  const badge = (s: VocabItem['status']) => {
    if (s === 'mastered') {
      return (
        <span className="px-2 py-0.5 rounded-md bg-celadon-soft text-celadon text-[10px] font-bold">
          Đã thuộc
        </span>
      );
    }
    if (s === 'learning') {
      return (
        <span className="px-2 py-0.5 rounded-md bg-gold-soft text-gold text-[10px] font-bold">
          Đang ôn
        </span>
      );
    }
    return (
      <span className="px-2 py-0.5 rounded-md bg-black/5 text-muted text-[10px] font-bold">
        Từ mới
      </span>
    );
  };

  return (
    <Layout>
      {/* Mobile View Switcher (< lg): Flashcard first for 1-hand study */}
      <div className="lg:hidden space-y-2.5 mb-3.5">
        <div className="grid grid-cols-2 gap-1.5 p-1.5 rounded-2xl luminous-card">
          <button
            type="button"
            onClick={() => setMobileTab('card')}
            className={`py-2.5 rounded-xl text-xs font-extrabold transition ${
              mobileTab === 'card' ? 'bg-lacquer text-white shadow-sm' : 'text-muted'
            }`}
          >
            Thẻ sứ (Flashcard)
          </button>
          <button
            type="button"
            onClick={() => setMobileTab('list')}
            className={`py-2.5 rounded-xl text-xs font-extrabold transition ${
              mobileTab === 'list' ? 'bg-lacquer text-white shadow-sm' : 'text-muted'
            }`}
          >
            Danh sách ({total.toLocaleString('vi-VN')})
          </button>
        </div>

        {/* Mobile Quick HSK Filter directly accessible in Flashcard tab */}
        {mobileTab === 'card' && (
          <div className="flex flex-nowrap overflow-x-auto no-scrollbar gap-1.5 pb-0.5">
            {(['ALL', 1, 2, 3, 4, 5] as const).map((lvl) => {
              const active = hskFilter === lvl;
              return (
                <button
                  key={String(lvl)}
                  type="button"
                  onClick={() => {
                    setHskFilter(lvl);
                    setPage(1);
                  }}
                  className={`px-3 py-1.5 rounded-xl text-[11px] font-bold whitespace-nowrap shrink-0 transition ${
                    active
                      ? 'bg-lacquer text-white shadow-sm'
                      : 'bg-white/90 border border-black/10 text-muted'
                  }`}
                >
                  {lvl === 'ALL' ? 'Tất cả' : `HSK ${lvl}`}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="grid lg:grid-cols-12 gap-5 lg:gap-6 items-start">
        {/* Left List Column */}
        <div
          className={`lg:col-span-5 luminous-card rounded-3xl p-4 space-y-3 ${
            mobileTab === 'list' ? 'block' : 'hidden lg:block'
          }`}
        >
          <div className="flex items-center justify-between px-1">
            <span className="text-[10px] font-bold uppercase tracking-widest text-muted">
              Kho từ vựng HSK 1–5
            </span>
            <span className="text-[10px] tabular-nums font-bold text-celadon">
              {total.toLocaleString('vi-VN')} từ
            </span>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setDebouncedSearch(search);
              setPage(1);
            }}
            className="relative"
          >
            <Search className="w-4 h-4 text-muted absolute left-3 top-2.5" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm chữ Hán, Pinyin, nghĩa..."
              className="w-full pl-9 pr-3 py-2.5 sm:py-2 rounded-xl border border-black/10 bg-white text-base sm:text-xs font-han focus:outline-none focus:border-seal"
            />
          </form>

          <div className="flex flex-nowrap overflow-x-auto no-scrollbar sm:flex-wrap gap-1.5 pb-0.5 sm:pb-0">
            {(['ALL', 1, 2, 3, 4, 5] as const).map((lvl) => {
              const lvlCount =
                lvl === 'ALL' ? countsByLevel.total : countsByLevel[String(lvl)];
              const active = hskFilter === lvl;
              return (
                <button
                  key={String(lvl)}
                  type="button"
                  onClick={() => {
                    setHskFilter(lvl);
                    setPage(1);
                  }}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 sm:py-1 rounded-lg text-[11px] font-bold whitespace-nowrap shrink-0 transition ${
                    active ? 'bg-lacquer text-white' : 'bg-xuan text-muted hover:text-ink'
                  }`}
                >
                  <span>{lvl === 'ALL' ? 'Tất cả' : `HSK ${lvl}`}</span>
                  {typeof lvlCount === 'number' && (
                    <span
                      className={`px-1.5 py-0.2 rounded text-[10px] font-mono ${
                        active ? 'bg-white/15 text-white' : 'bg-black/5 text-muted'
                      }`}
                    >
                      {lvlCount.toLocaleString('vi-VN')}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="flex flex-nowrap overflow-x-auto no-scrollbar sm:flex-wrap gap-1.5 pb-0.5 sm:pb-0">
            {(
              [
                { id: 'ALL', label: 'Tất cả', cnt: undefined },
                { id: 'learning', label: 'Cần ôn', cnt: countsByStatus.learning },
                { id: 'mastered', label: 'Đã thuộc', cnt: countsByStatus.mastered },
                { id: 'new', label: 'Từ mới', cnt: countsByStatus.new }
              ] as const
            ).map((st) => {
              const active = statusFilter === st.id;
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => {
                    setStatusFilter(st.id);
                    setPage(1);
                  }}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 sm:py-1 rounded-lg text-[11px] font-bold border whitespace-nowrap shrink-0 transition ${
                    active
                      ? st.id === 'learning'
                        ? 'bg-gold text-white border-gold'
                        : st.id === 'mastered'
                        ? 'bg-celadon text-white border-celadon'
                        : 'bg-seal text-white border-seal'
                      : 'bg-white border-black/10 text-muted hover:text-ink'
                  }`}
                >
                  <span>{st.label}</span>
                  {typeof st.cnt === 'number' && (
                    <span className={`text-[10px] font-mono ${active ? 'opacity-90' : 'text-muted'}`}>
                      ({st.cnt.toLocaleString('vi-VN')})
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="space-y-2 max-h-[430px] overflow-y-auto pr-1">
            {loading && items.length === 0 ? (
              <div className="text-xs text-muted text-center py-8">Đang tải kho từ vựng...</div>
            ) : (
              items.map((v, idx) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => {
                    setIndex(idx);
                    setFlipped(false);
                    setMobileTab('card');
                  }}
                  className={`w-full text-left p-3 rounded-2xl border transition flex items-center justify-between gap-2 ${
                    idx === index
                      ? 'border-seal/40 bg-seal-soft/50 shadow-sm'
                      : 'border-black/5 bg-white/60 hover:bg-white'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-serifhan text-xl font-bold text-ink">{v.hanzi}</span>
                      <span className="pinyin-text text-xs text-seal font-semibold">{v.pinyin}</span>
                      <span className="px-1.5 py-0.5 rounded bg-black/5 text-[9px] font-extrabold text-muted">
                        HSK {v.hskLevel}
                      </span>
                    </div>
                    <div className="text-xs text-muted mt-0.5 truncate">{v.meaning}</div>
                  </div>
                  {badge(v.status)}
                </button>
              ))
            )}
            {!loading && items.length === 0 && (
              <div className="text-xs text-muted text-center py-6">
                Không tìm thấy từ vựng phù hợp.
              </div>
            )}
          </div>

          {/* Pagination Bar */}
          <div className="pt-2 border-t border-black/5 flex items-center justify-between text-[11px] font-bold text-muted">
            <span>
              Trang <b className="text-ink">{page}</b> / {totalPages} ·{' '}
              <b className="text-ink">{total.toLocaleString('vi-VN')}</b> từ
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={page <= 1 || loading}
                onClick={() => {
                  pendingIndexRef.current = 'first';
                  setPage((p) => Math.max(1, p - 1));
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-black/10 text-ink disabled:opacity-40 hover:border-seal"
              >
                <ChevronLeft className="w-3.5 h-3.5" /> Trước
              </button>
              <button
                type="button"
                disabled={page >= totalPages || loading}
                onClick={() => {
                  pendingIndexRef.current = 'first';
                  setPage((p) => Math.min(totalPages, p + 1));
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-black/10 text-ink disabled:opacity-40 hover:border-seal"
              >
                Sau <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Right Flashcard Column */}
        <div
          className={`lg:col-span-7 luminous-card rounded-3xl sm:rounded-[28px] p-4 sm:p-7 ${
            mobileTab === 'card' ? 'block' : 'hidden lg:block'
          }`}
        >
          {card ? (
            <>
              <div className="flex items-center justify-between gap-2 text-[11px] sm:text-xs text-muted mb-3 sm:mb-4">
                <span className="font-bold truncate">
                  Thẻ {globalCardNumber.toLocaleString('vi-VN')}/{total.toLocaleString('vi-VN')} • {card.topic}
                </span>
                <div className="w-20 sm:w-36 h-1.5 bg-black/5 rounded-full overflow-hidden shrink-0">
                  <div
                    className="h-full bg-seal transition-all"
                    style={{
                      width: `${Math.min(
                        100,
                        Math.round((globalCardNumber / Math.max(total, 1)) * 100)
                      )}%`
                    }}
                  />
                </div>
              </div>

              <div
                className="flashcard-scene"
                onTouchStart={(e) => {
                  touchStartXRef.current = e.touches[0]?.clientX ?? null;
                }}
                onTouchEnd={(e) => {
                  if (touchStartXRef.current === null) return;
                  const endX = e.changedTouches[0]?.clientX ?? touchStartXRef.current;
                  const delta = endX - touchStartXRef.current;
                  touchStartXRef.current = null;
                  if (Math.abs(delta) > 52) {
                    if (delta < 0) goNextCard();
                    else goPrevCard();
                  }
                }}
              >
                <div
                  onClick={() => setFlipped((f) => !f)}
                  className={`flashcard-inner cursor-pointer ${flipped ? 'is-flipped' : ''}`}
                >
                  <div className="flashcard-face bg-white gold-hairline rounded-3xl p-4 sm:p-8 flex flex-col justify-between shadow-sm">
                    <div className="flex items-center justify-between gap-2">
                      <span className="px-2 sm:px-2.5 py-1 rounded-md seal-stamp text-white text-[10px] sm:text-[11px] font-bold">
                        HSK {card.hskLevel}
                      </span>
                      {badge(card.status)}
                    </div>
                    <div className="pinyin-scope text-center py-3 sm:py-4 px-2 mizige-faint rounded-2xl my-2">
                      <div
                        className={`font-serifhan font-bold text-ink leading-tight break-words ${
                          card.hanzi.length >= 4
                            ? 'text-3xl sm:text-5xl'
                            : card.hanzi.length === 3
                            ? 'text-4xl sm:text-6xl'
                            : 'text-5xl sm:text-7xl'
                        }`}
                      >
                        {card.hanzi}
                      </div>
                      <div className="pinyin-text text-base sm:text-xl font-bold text-seal mt-2 sm:mt-3 break-words">{card.pinyin}</div>
                      <div className="text-[10px] sm:text-[11px] text-muted mt-1">Chạm để lật thẻ • Vuốt trái/phải đổi thẻ</div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-1.5 sm:gap-2 pt-2.5 sm:pt-3 border-t border-black/5">
                      <div className="flex items-center gap-1 sm:gap-1.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            speakChinese(card.hanzi, 1);
                            notify(`Đang phát âm: "${card.hanzi}"`, 'success');
                          }}
                          className="inline-flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl bg-celadon-soft text-celadon text-[11px] sm:text-xs font-bold"
                        >
                          <Volume2 className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> Nghe
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            speakChinese(card.hanzi, 0.65);
                            notify(`Đang đọc chậm: "${card.hanzi}"`, 'success');
                          }}
                          className="px-2 sm:px-2.5 py-1.5 sm:py-2 rounded-xl bg-gold-soft text-gold text-[11px] sm:text-xs font-bold"
                          title="Đọc chậm cho người mới"
                        >
                          0.65x
                        </button>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Link
                          to={`/dictionary?q=${encodeURIComponent(card.hanzi)}`}
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 sm:py-2 rounded-xl bg-white border border-black/10 hover:border-celadon text-ink text-[11px] sm:text-xs font-bold transition whitespace-nowrap"
                        >
                          <Search className="w-3.5 h-3.5 text-celadon shrink-0" />
                          <span className="sm:hidden">Tra từ</span>
                          <span className="hidden sm:inline">Tra từ điển</span>
                        </Link>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            askCopilot(
                              `Giải thích bộ thủ, cách dùng và mẹo nhớ từ ${card.hanzi} (${card.pinyin})`
                            );
                          }}
                          className="inline-flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3.5 py-1.5 sm:py-2 rounded-xl ai-aura text-white text-[11px] sm:text-xs font-bold shadow-sm whitespace-nowrap"
                        >
                          <Sparkles className="w-3.5 h-3.5 shrink-0" />
                          <span className="sm:hidden">Hỏi AI</span>
                          <span className="hidden sm:inline">Hỏi Trợ lý AI</span>
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="flashcard-face flashcard-back bg-xuan border-2 border-gold/40 rounded-3xl p-4 sm:p-8 flex flex-col justify-between gap-2.5 overflow-y-auto shadow-sm">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] sm:text-xs font-bold text-muted truncate">
                        {card.pos} • HSK {card.hskLevel}
                      </span>
                      {card.exampleHanzi.trim() ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            speakChinese(card.exampleHanzi);
                          }}
                          className="inline-flex items-center gap-1 text-[11px] sm:text-xs font-bold text-celadon shrink-0"
                        >
                          <Volume2 className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> Đọc ví dụ
                        </button>
                      ) : null}
                    </div>

                    <div className="pinyin-scope text-center px-1">
                      <div className="text-xl sm:text-3xl font-extrabold text-ink leading-snug break-words">{card.meaning}</div>
                      <div className="text-xs sm:text-sm font-han text-muted mt-1 break-words">
                        {card.hanzi} • <span className="pinyin-text">{card.pinyin}</span>
                      </div>
                    </div>

                    {card.exampleHanzi.trim() ? (
                      <div className="pinyin-scope bg-white rounded-2xl p-4 gold-hairline">
                        <div className="text-[10px] font-bold uppercase text-gold mb-1">Câu ví dụ</div>
                        <div className="font-han text-base font-bold text-ink">{card.exampleHanzi}</div>
                        {card.examplePinyin.trim() && (
                          <div className="pinyin-text text-xs text-seal font-medium mt-0.5">
                            {card.examplePinyin}
                          </div>
                        )}
                        {card.exampleVi.trim() && (
                          <div className="text-xs text-muted mt-1">{card.exampleVi}</div>
                        )}
                      </div>
                    ) : (
                      <div className="bg-white rounded-2xl p-4 gold-hairline flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="text-xs text-muted">
                          Từ HSK {card.hskLevel} chưa có câu ví dụ mẫu. Nhờ Gia sư AI tạo câu theo ngữ cảnh ngay:
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            askCopilot(
                              `Đặt 2 câu ví dụ đơn giản có Pinyin và dịch tiếng Việt cho từ ${card.hanzi} (${card.pinyin}) — ${card.meaning}`
                            );
                          }}
                          className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl ai-aura text-white text-xs font-bold shadow-sm"
                        >
                          <Sparkles className="w-3.5 h-3.5" /> Nhờ AI Copilot đặt câu ví dụ
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="mt-4 sm:mt-5 space-y-2 sm:space-y-0 sm:flex sm:flex-wrap sm:items-center sm:justify-between gap-2">
                <div className="grid grid-cols-3 gap-2 sm:order-2 sm:flex sm:items-center">
                  <button
                    type="button"
                    onClick={() => markProgress('new')}
                    className="min-h-[44px] sm:min-h-0 px-3 py-2.5 sm:py-2 rounded-xl bg-seal-soft text-seal text-xs font-bold"
                  >
                    Chưa nhớ
                  </button>
                  <button
                    type="button"
                    onClick={() => markProgress('learning')}
                    className="min-h-[44px] sm:min-h-0 px-3 py-2.5 sm:py-2 rounded-xl bg-gold-soft text-gold text-xs font-bold"
                  >
                    Hơi nhớ
                  </button>
                  <button
                    type="button"
                    onClick={() => markProgress('mastered')}
                    className="min-h-[44px] sm:min-h-0 px-3 py-2.5 sm:py-2 rounded-xl bg-celadon text-white text-xs font-bold shadow-sm"
                  >
                    Đã thuộc ✓
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:contents">
                  <button
                    type="button"
                    onClick={goPrevCard}
                    className="min-h-[44px] sm:min-h-0 sm:order-1 px-3.5 py-2.5 sm:py-2 rounded-xl bg-white border border-black/10 text-xs font-bold hover:bg-xuan"
                  >
                    ← Thẻ trước
                  </button>
                  <button
                    type="button"
                    onClick={goNextCard}
                    className="min-h-[44px] sm:min-h-0 sm:order-3 px-3.5 py-2.5 sm:py-2 rounded-xl bg-white border border-black/10 text-xs font-bold hover:bg-xuan"
                  >
                    Thẻ tiếp →
                  </button>
                </div>
              </div>
            </>
          ) : (
            <div className="text-center py-12 text-xs text-muted">
              Chọn từ vựng bên trái để bắt đầu ôn tập.
            </div>
          )}
        </div>
      </div>
    </Layout>
  );
}
