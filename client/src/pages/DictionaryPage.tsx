import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowLeftRight,
  BookOpen,
  BookmarkCheck,
  BookmarkPlus,
  Check,
  Clock,
  Copy,
  FileText,
  Grid,
  History,
  Info,
  Layers,
  Loader2,
  Sparkles,
  Volume2
} from 'lucide-react';
import {
  DictDirection,
  DictDirectionParam,
  DictionarySearchBar,
  SuggestItem
} from '../components/DictionarySearchBar';
import { DictionaryStrokeWidget, StrokeStepStrip } from '../components/DictionaryStrokeWidget';
import { Layout } from '../components/Layout';
import { useApp } from '../context/AppContext';
import { apiFetch } from '../lib/api';
import { speakChinese } from '../lib/speech';

interface SenseDef {
  meaningVi: string;
  exampleHanzi?: string;
  examplePinyin?: string;
  exampleVi?: string;
}

interface SenseGroup {
  pos: string;
  definitions: SenseDef[];
}

interface CharBreakdown {
  char: string;
  traditional: string;
  pinyin: string;
  hanViet: string;
  radical: string;
  radicalMeaning: string;
  structure: string;
  components: string[];
  meaningVi: string;
  mnemonic: string;
  strokeHint?: string;
}

interface GrammarMatch {
  id: number;
  hskLevel: number;
  title: string;
  formula: string;
  explanation: string;
  examples: Array<{ hanzi?: string; pinyin?: string; vi?: string }>;
  deepLink: string;
}

interface DictionaryEntry {
  query: string;
  word: string;
  traditional: string;
  pinyin: string;
  hanViet: string;
  wordType: string;
  popularity: string;
  summaryVi: string;
  hskLevel: number | null;
  topic: string | null;
  vocabId: number | null;
  userVocabStatus: 'new' | 'learning' | 'mastered' | null;
  senses: SenseGroup[];
  synonyms: string[];
  antonyms: string[];
  collocations: Array<{ hanzi: string; pinyin: string; meaningVi: string }>;
  usageNote: string;
  characters: CharBreakdown[];
  examples: Array<{ hanzi: string; pinyin: string; vi: string; source?: string }>;
  compounds: SuggestItem[];
  grammars: GrammarMatch[];
  relatedMatches: SuggestItem[];
  fromCache: boolean;
  isAiEnriched: boolean;
  canEnrichAi?: boolean;
}

interface ViToZhEquivalentItem {
  hanzi: string;
  traditional: string;
  pinyin: string;
  hanViet: string;
  pos: string;
  hskLevel: number | null;
  vocabId: number | null;
  userVocabStatus: 'new' | 'learning' | 'mastered' | null;
  register: string;
  meaningVi: string;
  nuanceVi: string;
  matchType: 'curated' | 'exact' | 'phrase' | 'ai';
  example?: {
    hanzi: string;
    pinyin: string;
    vi: string;
    source?: string;
  };
}

interface ViToZhLookupResponse {
  query: string;
  queryType: 'word' | 'phrase' | 'idiom' | 'sentence';
  summaryVi: string;
  usageNote: string;
  equivalents: ViToZhEquivalentItem[];
  relatedPhrases: Array<{
    vi: string;
    hanzi: string;
    pinyin: string;
    meaning: string;
    hskLevel: number | null;
  }>;
  examples: Array<{ hanzi: string; pinyin: string; vi: string; source?: string }>;
  source: 'offline' | 'ai-cached' | 'ai-live';
  fromCache: boolean;
  isAiEnriched: boolean;
  canEnrichAi: boolean;
  offlineDictSize: number;
}

interface BidirectionalLookupResponse {
  direction: DictDirection;
  canSwitchDirection: boolean;
  entry: DictionaryEntry | null;
  viZh: ViToZhLookupResponse | null;
}

interface HistoryRecord {
  q: string;
  dir: DictDirection;
}

type DictTab = 'word' | 'hanzi' | 'examples' | 'grammar';

const HISTORY_KEY = 'hanyuai_dict_history_v1';

function loadHistory(): HistoryRecord[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(arr)) return [];
    return arr
      .map((x): HistoryRecord | null => {
        if (typeof x === 'string' && x.trim()) {
          return { q: x.trim(), dir: /[\u4e00-\u9fff]/.test(x) ? 'zh-vi' : 'vi-zh' };
        }
        if (x && typeof x.q === 'string' && x.q.trim()) {
          return { q: x.q.trim(), dir: x.dir === 'vi-zh' ? 'vi-zh' : 'zh-vi' };
        }
        return null;
      })
      .filter((x): x is HistoryRecord => Boolean(x))
      .slice(0, 12);
  } catch {
    return [];
  }
}

function saveHistory(q: string, dir: DictDirection): HistoryRecord[] {
  const prev = loadHistory();
  const next = [{ q, dir }, ...prev.filter((x) => !(x.q === q && x.dir === dir))].slice(0, 12);
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

function HighlightedChinese({
  sentence,
  target,
  onPickWord
}: {
  sentence: string;
  target: string;
  onPickWord: (w: string) => void;
}) {
  if (!target || !sentence.includes(target)) {
    return <span className="font-han">{sentence}</span>;
  }
  const parts = sentence.split(target);
  return (
    <span className="font-han">
      {parts.map((part, idx) => (
        <span key={idx}>
          {part}
          {idx < parts.length - 1 && (
            <button
              type="button"
              onClick={() => onPickWord(target)}
              className="text-seal font-extrabold underline decoration-seal/40 underline-offset-2 hover:bg-seal-soft/70 rounded px-0.5 transition"
            >
              {target}
            </button>
          )}
        </span>
      ))}
    </span>
  );
}

export function DictionaryPage() {
  const { notify, askCopilot, refreshStreak } = useApp();
  const navigate = useNavigate();
  const params = useParams<{ word?: string }>();
  const [searchParams] = useSearchParams();

  const urlQuery = (params.word || searchParams.get('q') || '').trim();
  const urlDirRaw = searchParams.get('dir');
  const urlDir: DictDirectionParam =
    urlDirRaw === 'zh-vi' || urlDirRaw === 'vi-zh' ? urlDirRaw : 'auto';

  const [queryInput, setQueryInput] = useState(urlQuery);
  const [resolvedDirection, setResolvedDirection] = useState<DictDirection>('zh-vi');
  const [canSwitchDirection, setCanSwitchDirection] = useState(false);
  const [entry, setEntry] = useState<DictionaryEntry | null>(null);
  const [viZh, setViZh] = useState<ViToZhLookupResponse | null>(null);
  const [backViQuery, setBackViQuery] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [enriching, setEnriching] = useState(false);
  const [tab, setTab] = useState<DictTab>('word');
  const [selectedCharIdx, setSelectedCharIdx] = useState(0);
  const [viPreviewCharIdx, setViPreviewCharIdx] = useState(0);
  const [strokeCounts, setStrokeCounts] = useState<Record<string, number>>({});
  const [history, setHistory] = useState<HistoryRecord[]>(() => loadHistory());
  const [copiedWord, setCopiedWord] = useState<string | null>(null);
  const [savingVocabId, setSavingVocabId] = useState<number | null>(null);
  const [voiceGender, setVoiceGender] = useState<'female' | 'male'>(() => {
    try {
      return localStorage.getItem('hanyuai_voice_gender') === 'male' ? 'male' : 'female';
    } catch {
      return 'female';
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem('hanyuai_voice_gender', voiceGender);
    } catch {
      // ignore
    }
  }, [voiceGender]);
  const lookupSeqRef = useRef(0);
  const lastProgrammaticUrlRef = useRef<string | null>(null);

  const performLookup = async (
    rawQ: string,
    syncUrl = true,
    dirOverride?: DictDirectionParam,
    opts?: { preserveBackVi?: boolean; targetTab?: DictTab; scrollToTop?: boolean }
  ) => {
    const q = rawQ.trim();
    if (!q) return;
    const effectiveDir: DictDirectionParam = dirOverride ?? 'auto';
    const seq = ++lookupSeqRef.current;
    setQueryInput(q);
    if (!opts?.preserveBackVi) {
      setBackViQuery(null);
    }
    setTab(opts?.targetTab ?? 'word');
    if (opts?.scrollToTop !== false && typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    if (syncUrl) {
      lastProgrammaticUrlRef.current = `${effectiveDir}:${q}`;
      const dirPart = effectiveDir !== 'auto' ? `&dir=${encodeURIComponent(effectiveDir)}` : '';
      navigate(`/dictionary?q=${encodeURIComponent(q)}${dirPart}`, { replace: false });
    }
    setLoading(true);
    setEnriching(false);
    setSelectedCharIdx(0);
    setViPreviewCharIdx(0);
    try {
      const res = await apiFetch<BidirectionalLookupResponse>(
        `/dictionary/lookup?q=${encodeURIComponent(q)}&dir=${encodeURIComponent(effectiveDir)}`
      );
      if (seq !== lookupSeqRef.current) return;
      const resDir: DictDirection = res.direction || (res.viZh ? 'vi-zh' : 'zh-vi');
      setResolvedDirection(resDir);
      setCanSwitchDirection(Boolean(res.canSwitchDirection));
      if (resDir === 'vi-zh' && res.viZh) {
        setViZh(res.viZh);
        setEntry(null);
        setHistory(saveHistory(res.viZh.query, 'vi-zh'));
      } else if (res.entry) {
        setEntry(res.entry);
        setViZh(null);
        setHistory(saveHistory(res.entry.word, 'zh-vi'));
      }
    } catch (err: any) {
      if (seq === lookupSeqRef.current) {
        notify(err.message || 'Không thể tra cứu từ này, vui lòng thử lại.', 'warn');
      }
    } finally {
      if (seq === lookupSeqRef.current) setLoading(false);
    }
  };

  const handleOpenHanziFromVi = (hanzi: string) => {
    const prevVi = viZh?.query || null;
    setBackViQuery(prevVi);
    void performLookup(hanzi, true, 'zh-vi', {
      preserveBackVi: true,
      targetTab: 'hanzi',
      scrollToTop: true
    });
  };

  const handleEnrichAi = async () => {
    if (enriching) return;
    const seq = lookupSeqRef.current;
    if (resolvedDirection === 'vi-zh' && viZh) {
      setEnriching(true);
      try {
        const res = await apiFetch<BidirectionalLookupResponse>(
          `/dictionary/lookup?q=${encodeURIComponent(viZh.query)}&dir=vi-zh&ai=1`
        );
        if (seq === lookupSeqRef.current && res.viZh) {
          setViZh(res.viZh);
          notify(`Đã phân biệt ngữ cảnh & bổ sung ví dụ AI cho "${res.viZh.query}"!`, 'ai');
        }
      } catch (err: any) {
        notify(err.message || 'Không thể phân tích sâu lúc này, thử lại sau nhé.', 'warn');
      } finally {
        if (seq === lookupSeqRef.current) setEnriching(false);
      }
      return;
    }
    if (!entry) return;
    setEnriching(true);
    try {
      const res = await apiFetch<BidirectionalLookupResponse>(
        `/dictionary/lookup?q=${encodeURIComponent(entry.word)}&dir=zh-vi&ai=1`
      );
      if (seq === lookupSeqRef.current && res.entry) {
        setEntry(res.entry);
        notify(`Đã mở rộng đồng/trái nghĩa & phân tích sâu cho "${res.entry.word}"!`, 'ai');
      }
    } catch (err: any) {
      notify(err.message || 'Không thể phân tích sâu lúc này, thử lại sau nhé.', 'warn');
    } finally {
      if (seq === lookupSeqRef.current) setEnriching(false);
    }
  };

  useEffect(() => {
    if (!urlQuery) {
      lastProgrammaticUrlRef.current = null;
      setEntry(null);
      setViZh(null);
      setQueryInput('');
      setBackViQuery(null);
      return;
    }
    const urlKey = `${urlDir}:${urlQuery}`;
    if (lastProgrammaticUrlRef.current === urlKey) {
      lastProgrammaticUrlRef.current = null;
      return;
    }
    const alreadyShowingZh =
      entry && (entry.query === urlQuery || entry.word === urlQuery) && (urlDir === 'auto' || urlDir === 'zh-vi');
    const alreadyShowingVi =
      viZh && viZh.query === urlQuery && (urlDir === 'auto' || urlDir === 'vi-zh');
    if (!alreadyShowingZh && !alreadyShowingVi) {
      void performLookup(urlQuery, false, urlDir, { scrollToTop: false });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlQuery, urlDir]);

  const handleCopy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedWord(text);
      notify(`Đã sao chép "${text}"`, 'success');
      window.setTimeout(() => setCopiedWord((prev) => (prev === text ? null : prev)), 1500);
    } catch {
      notify('Không thể sao chép tự động.', 'warn');
    }
  };

  const handleToggleVocabStatus = async (vocabId: number | null, wordLabel: string, nextStatus: 'learning' | 'mastered') => {
    if (!vocabId) return;
    setSavingVocabId(vocabId);
    try {
      await apiFetch(`/vocab/${vocabId}/progress`, {
        method: 'POST',
        body: JSON.stringify({ status: nextStatus })
      });
      setEntry((prev) => (prev && prev.vocabId === vocabId ? { ...prev, userVocabStatus: nextStatus } : prev));
      setViZh((prev) =>
        prev
          ? {
              ...prev,
              equivalents: prev.equivalents.map((eq) =>
                eq.vocabId === vocabId ? { ...eq, userVocabStatus: nextStatus } : eq
              )
            }
          : prev
      );
      notify(
        nextStatus === 'mastered'
          ? `Đã đánh dấu "${wordLabel}" là Đã thuộc!`
          : `Đã lưu "${wordLabel}" vào sổ Đang ôn Flashcard!`,
        'success'
      );
      void refreshStreak();
    } catch (err: any) {
      notify(err.message || 'Không thể cập nhật trạng thái từ vựng.', 'warn');
    } finally {
      setSavingVocabId(null);
    }
  };

  const activeCharObj = entry?.characters[selectedCharIdx] || entry?.characters[0] || null;
  const activeChar = activeCharObj?.char || (entry?.word.match(/[\u4e00-\u9fff]/)?.[0] ?? '');

  // Characters of top #1 Chinese translation in Việt -> Trung mode for instant stroke preview sidebar
  const topViHanzi = viZh?.equivalents[0]?.hanzi || '';
  const topViChars = Array.from(new Set(topViHanzi.match(/[\u4e00-\u9fff]/g) || [])).slice(0, 6);
  const activeViPreviewChar = topViChars[viPreviewCharIdx] || topViChars[0] || '';

  return (
    <Layout>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-5 pb-12 space-y-5 fade-in">
        {/* Top Bidirectional Hanzii Search Bar (Always Auto Trung ↔ Việt) */}
        <div className="luminous-card relative z-20 rounded-[28px] p-4 sm:p-5 space-y-3">
          <DictionarySearchBar
            value={queryInput}
            onChange={setQueryInput}
            onSearch={(q, dirOverride) => void performLookup(q, true, dirOverride)}
            loading={loading}
            onNotify={notify}
          />

          {/* Compact History strip */}
          {history.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] px-1">
              <span className="inline-flex items-center gap-1 font-bold text-muted mr-1">
                <History className="w-3 h-3" /> Tra gần đây:
              </span>
              {history.slice(0, 8).map((item) => {
                const isActive =
                  (item.dir === 'vi-zh' && viZh?.query === item.q) ||
                  (item.dir === 'zh-vi' && entry?.word === item.q);
                return (
                  <button
                    key={`${item.dir}:${item.q}`}
                    type="button"
                    onClick={() => void performLookup(item.q, true, item.dir)}
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border font-han font-bold transition ${
                      isActive
                        ? 'bg-lacquer text-white border-transparent'
                        : 'bg-white border-black/10 text-ink hover:border-seal'
                    }`}
                  >
                    <span
                      className={`text-[9px] font-extrabold ${
                        isActive
                          ? 'text-amber-300'
                          : item.dir === 'vi-zh'
                          ? 'text-celadon'
                          : 'text-seal'
                      }`}
                    >
                      {item.dir === 'vi-zh' ? 'V→T' : 'T→V'}
                    </span>
                    <span>{item.q}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Breadcrumb back to Việt -> Trung when inspecting a Chinese equivalent's full details */}
        {entry && backViQuery && (
          <div className="flex items-center justify-between gap-2 px-1">
            <button
              type="button"
              onClick={() => void performLookup(backViQuery, true, 'vi-zh')}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-celadon-soft text-celadon border border-celadon/25 hover:bg-celadon hover:text-white text-xs font-extrabold transition shadow-sm"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Quay lại kết quả Việt → Trung cho "{backViQuery}"
            </button>
          </div>
        )}

        {/* Cross-direction switch hint for Latin / Pinyin / Vietnamese ambiguous queries */}
        {!loading && (entry || viZh) && canSwitchDirection && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-2xl bg-white/80 border border-black/10 text-xs">
            <span className="text-muted">
              Đang tra theo chiều{' '}
              <b className={resolvedDirection === 'vi-zh' ? 'text-celadon' : 'text-seal'}>
                {resolvedDirection === 'vi-zh' ? 'Việt → Trung' : 'Trung → Việt'}
              </b>{' '}
              cho "<b className="text-ink font-han">{viZh?.query || entry?.query}</b>"
            </span>
            <button
              type="button"
              onClick={() =>
                void performLookup(
                  viZh?.query || entry?.query || queryInput,
                  true,
                  resolvedDirection === 'vi-zh' ? 'zh-vi' : 'vi-zh'
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-xuan border border-black/10 hover:border-celadon text-ink hover:text-celadon font-bold transition"
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
              Chuyển sang {resolvedDirection === 'vi-zh' ? 'Trung → Việt (Pinyin)' : 'Việt → Trung'}
            </button>
          </div>
        )}

        {/* Disambiguation chips when query matched multiple HSK words (Trung -> Việt Pinyin lookup) */}
        {entry && entry.relatedMatches.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 px-1 text-xs">
            <span className="font-bold text-muted">Từ khớp với "{entry.query}":</span>
            {entry.relatedMatches.map((m) => (
              <button
                key={`${m.hanzi}-${m.id}`}
                type="button"
                onClick={() => void performLookup(m.hanzi, true, 'zh-vi')}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white border border-black/10 hover:border-seal text-ink transition shadow-sm"
              >
                <span className="font-han font-bold">{m.hanzi}</span>
                <span className="font-pinyin text-[11px] text-celadon font-semibold">{m.pinyin}</span>
                <span className="text-[11px] text-muted truncate max-w-[120px]">{m.meaning}</span>
              </button>
            ))}
          </div>
        )}

        {/* Loading State */}
        {loading && !entry && !viZh && (
          <div className="luminous-card rounded-3xl p-12 text-center space-y-3">
            <Loader2 className="w-8 h-8 text-celadon animate-spin mx-auto" />
            <div className="text-sm font-bold text-ink">
              Đang tra cứu từ điển song ngữ Trung ↔ Việt...
            </div>
          </div>
        )}

        {/* === DEDICATED VIỆT -> TRUNG RESULT VIEW === */}
        {viZh && (
          <div className={`grid lg:grid-cols-12 gap-5 items-start ${loading ? 'opacity-65 pointer-events-none transition' : ''}`}>
            {/* LEFT 8 COLS: Viet -> Zh Hero + Ranked Chinese Equivalents + Examples */}
            <div className="lg:col-span-8 space-y-4">
              {/* Hero Việt -> Trung Header */}
              <div className="luminous-card rounded-[28px] p-5 sm:p-7 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div className="space-y-2 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="px-2.5 py-0.5 rounded-full bg-celadon text-white text-[11px] font-extrabold">
                        Việt → Trung
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full bg-xuan border border-black/10 text-muted text-[11px] font-bold">
                        {viZh.queryType === 'idiom'
                          ? 'Thành ngữ / Tục ngữ'
                          : viZh.queryType === 'sentence'
                          ? 'Câu giao tiếp'
                          : viZh.queryType === 'phrase'
                          ? 'Cụm từ'
                          : 'Từ vựng'}
                      </span>
                      {viZh.isAiEnriched && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full ai-aura text-white text-[11px] font-extrabold">
                          <Sparkles className="w-3 h-3" /> Phân tích ngữ cảnh AI
                        </span>
                      )}
                    </div>

                    <h2 className="text-2xl sm:text-3xl font-extrabold text-ink tracking-tight">
                      {viZh.query}
                    </h2>
                    <p className="text-xs sm:text-sm text-muted leading-relaxed">{viZh.summaryVi}</p>
                  </div>

                  {/* Right Action Controls: Voice Gender + Optional On-Demand AI Nuance Analysis */}
                  <div className="flex flex-wrap sm:flex-col items-start sm:items-end gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setVoiceGender((g) => (g === 'female' ? 'male' : 'female'))}
                      title="Đổi giọng đọc Nam / Nữ"
                      className="px-3 py-1.5 rounded-xl bg-white border border-black/10 text-xs font-bold text-ink hover:border-ink transition"
                    >
                      {voiceGender === 'female' ? '🔊 Giọng Nữ' : '🔊 Giọng Nam'}
                    </button>
                    {viZh.canEnrichAi && !viZh.isAiEnriched && (
                      <button
                        type="button"
                        disabled={enriching}
                        onClick={() => void handleEnrichAi()}
                        title="Gọi AI phân biệt sắc thái trang trọng/khẩu ngữ và bổ sung ví dụ sát ngữ cảnh nhất"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-50 text-indigo-700 border border-indigo-200/80 hover:bg-indigo-600 hover:text-white text-xs font-bold transition disabled:opacity-50"
                      >
                        {enriching ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5" />
                        )}
                        {enriching ? 'Đang phân tích...' : 'Phân biệt sâu bằng AI'}
                      </button>
                    )}
                  </div>
                </div>

                {viZh.usageNote && (
                  <div className="p-4 rounded-2xl bg-indigo-50/75 border border-indigo-200/80 flex items-start gap-3">
                    <Info className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                    <div className="space-y-0.5 text-xs">
                      <div className="font-extrabold text-indigo-700">Lưu ý chọn từ đúng ngữ cảnh cho người Việt</div>
                      <p className="text-ink leading-relaxed">{viZh.usageNote}</p>
                    </div>
                  </div>
                )}
              </div>

              {/* Ranked Chinese Equivalents Cards */}
              {viZh.equivalents.length === 0 ? (
                <div className="luminous-card rounded-3xl p-8 text-center space-y-3">
                  <div className="text-sm font-extrabold text-ink">
                    Chưa tìm thấy bản dịch sẵn trong kho từ điển cho "{viZh.query}"
                  </div>
                  <p className="text-xs text-muted">
                    Bấm nút bên dưới để nhờ AI dịch chuẩn theo ngữ cảnh tiếng Trung hiện đại và tự động lưu vào kho cho lần sau.
                  </p>
                  <button
                    type="button"
                    disabled={enriching}
                    onClick={() => void handleEnrichAi()}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl ai-aura text-white text-xs font-bold shadow-sm hover:opacity-95 disabled:opacity-50"
                  >
                    {enriching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                    Dịch &amp; phân tích bằng AI
                  </button>
                </div>
              ) : (
                <div className="space-y-3.5">
                  <div className="flex items-center justify-between gap-2 px-1">
                    <h3 className="text-xs sm:text-sm font-extrabold text-ink">
                      Các cách diễn đạt tiếng Trung ({viZh.equivalents.length})
                    </h3>
                    <span className="text-[11px] font-semibold text-muted hidden sm:inline">
                      Bấm vào chữ Hán hoặc nút Chiết tự để xem nét viết &amp; bộ thủ
                    </span>
                  </div>

                  {viZh.equivalents.map((eq, idx) => (
                    <div
                      key={`${eq.hanzi}-${idx}`}
                      className={`luminous-card rounded-3xl p-5 space-y-3.5 transition ${
                        idx === 0 ? 'ring-2 ring-celadon/25 border-celadon/30' : ''
                      }`}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                        <div className="space-y-2 min-w-0">
                          <div className="flex items-start gap-2.5">
                            <span
                              className={`w-6 h-6 mt-1.5 rounded-full text-[11px] font-extrabold flex items-center justify-center shrink-0 tabular-nums ${
                                idx === 0 ? 'bg-celadon text-white' : 'bg-lacquer text-white'
                              }`}
                            >
                              {idx + 1}
                            </span>
                            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1 min-w-0">
                              <button
                                type="button"
                                lang="zh-CN"
                                onClick={() => handleOpenHanziFromVi(eq.hanzi)}
                                className="font-serifhan text-3xl sm:text-4xl font-bold text-ink hover:text-seal transition tracking-wide text-left"
                              >
                                {eq.hanzi}
                              </button>
                              {eq.traditional && eq.traditional !== eq.hanzi && (
                                <span className="px-2 py-0.5 rounded-lg bg-xuan border border-black/10 text-[11px] text-muted">
                                  Phồn:{' '}
                                  <b lang="zh-Hant" className="font-serifhan text-sm text-ink">
                                    {eq.traditional}
                                  </b>
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 pl-8">
                            {idx === 0 && (
                              <span className="px-2.5 py-0.5 rounded-full bg-gold-soft gold-hairline text-gold text-[10px] font-extrabold">
                                Phổ biến nhất
                              </span>
                            )}
                            {eq.pinyin && (
                              <span className="font-pinyin text-sm sm:text-base font-bold text-celadon">
                                [{eq.pinyin}]
                              </span>
                            )}
                            {eq.hanViet && (
                              <span className="px-2 py-0.5 rounded-lg bg-gold-soft gold-hairline text-gold text-[11px] font-extrabold tracking-wide">
                                Hán-Việt: {eq.hanViet}
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 pl-8">
                            {eq.hskLevel && eq.hskLevel > 0 && (
                              <span className="px-2.5 py-0.5 rounded-full bg-seal-soft text-seal text-[10px] font-extrabold">
                                {eq.hskLevel >= 7 ? 'HSK 3.0 · Cấp 7–9' : `HSK 3.0 · Cấp ${eq.hskLevel}`}
                              </span>
                            )}
                            {eq.pos && (
                              <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 text-[10px] font-bold">
                                {eq.pos}
                              </span>
                            )}
                            {eq.register && (
                              <span className="px-2.5 py-0.5 rounded-full bg-xuan border border-black/10 text-muted text-[10px] font-bold">
                                {eq.register}
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Actions per Chinese Equivalent */}
                        <div className="flex flex-wrap items-center gap-1.5 pl-8 sm:pl-0 shrink-0">
                          <button
                            type="button"
                            onClick={() => speakChinese(eq.hanzi, 1, { voice: voiceGender })}
                            title="Nghe phát âm chuẩn"
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-celadon text-white text-[11px] font-bold hover:opacity-95 transition"
                          >
                            <Volume2 className="w-3.5 h-3.5" /> Đọc
                          </button>
                          <button
                            type="button"
                            onClick={() => speakChinese(eq.hanzi, 0.65, { voice: voiceGender })}
                            title="Nghe chậm 0.65x"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-celadon-soft text-celadon text-[11px] font-bold hover:bg-celadon hover:text-white transition"
                          >
                            <Clock className="w-3 h-3" /> Chậm
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCopy(eq.hanzi)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white border border-black/10 text-[11px] font-bold text-ink hover:border-ink transition"
                          >
                            {copiedWord === eq.hanzi ? (
                              <Check className="w-3.5 h-3.5 text-celadon" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                            {copiedWord === eq.hanzi ? 'Đã chép' : 'Chép'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenHanziFromVi(eq.hanzi)}
                            title={`Xem chiết tự & thứ tự nét viết của ${eq.hanzi}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-xuan border border-black/10 text-[11px] font-bold text-ink hover:border-seal hover:text-seal transition"
                          >
                            <Grid className="w-3.5 h-3.5" /> Chiết tự
                          </button>
                          {eq.vocabId && (
                            <button
                              type="button"
                              disabled={savingVocabId === eq.vocabId}
                              onClick={() =>
                                handleToggleVocabStatus(
                                  eq.vocabId,
                                  eq.hanzi,
                                  eq.userVocabStatus === 'mastered' ? 'learning' : 'mastered'
                                )
                              }
                              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-bold transition ${
                                eq.userVocabStatus === 'mastered'
                                  ? 'bg-celadon-soft text-celadon border border-celadon/30'
                                  : 'bg-seal-soft text-seal hover:bg-seal hover:text-white'
                              }`}
                            >
                              {eq.userVocabStatus === 'mastered' ? (
                                <>
                                  <BookmarkCheck className="w-3.5 h-3.5" /> Đã thuộc
                                </>
                              ) : (
                                <>
                                  <BookmarkPlus className="w-3.5 h-3.5" /> Lưu từ
                                </>
                              )}
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Nuance & Full Definitions */}
                      <div className="pl-8 space-y-2">
                        <div className="text-sm font-bold text-ink leading-snug">{eq.nuanceVi}</div>
                        {eq.meaningVi && eq.meaningVi.toLowerCase() !== eq.nuanceVi.toLowerCase() && (
                          <div className="text-xs text-muted leading-relaxed">
                            <span className="font-bold">Nghĩa từ điển:</span> {eq.meaningVi}
                          </div>
                        )}

                        {eq.example && (
                          <div className="p-3 rounded-2xl bg-xuan/90 border border-black/5 flex items-start justify-between gap-3">
                            <div className="space-y-0.5 min-w-0">
                              <div className="text-sm font-bold text-ink">
                                <HighlightedChinese
                                  sentence={eq.example.hanzi}
                                  target={eq.hanzi}
                                  onPickWord={(w) => handleOpenHanziFromVi(w)}
                                />
                              </div>
                              <div className="pinyin-text font-pinyin text-xs text-celadon font-semibold">
                                {eq.example.pinyin}
                              </div>
                              <div className="text-xs text-muted">{eq.example.vi}</div>
                            </div>
                            <button
                              type="button"
                              onClick={() => speakChinese(eq.example!.hanzi, 0.9, { voice: voiceGender })}
                              title="Nghe câu ví dụ"
                              className="p-2 rounded-xl bg-white border border-black/10 text-celadon hover:bg-celadon hover:text-white transition shrink-0"
                            >
                              <Volume2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Extra Bilingual Examples Card */}
              {viZh.examples.length > 0 && (
                <div className="luminous-card rounded-[28px] p-5 sm:p-6 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-extrabold text-ink">
                      Câu ví dụ song ngữ tham khảo ({viZh.examples.length})
                    </h3>
                  </div>
                  <div className="divide-y divide-black/5">
                    {viZh.examples.map((ex, i) => (
                      <div key={i} className="py-3 first:pt-1 last:pb-1 flex items-start justify-between gap-3">
                        <div className="space-y-1 min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="text-[10px] font-extrabold text-muted tabular-nums">#{i + 1}</span>
                            {ex.source && (
                              <span className="px-2 py-0.5 rounded-md bg-xuan border border-black/5 text-[10px] font-bold text-celadon">
                                {ex.source}
                              </span>
                            )}
                          </div>
                          <div className="font-han text-sm sm:text-base font-bold text-ink leading-relaxed">
                            {ex.hanzi}
                          </div>
                          <div className="pinyin-text font-pinyin text-xs font-semibold text-celadon">
                            {ex.pinyin}
                          </div>
                          <div className="text-xs text-muted">{ex.vi}</div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0 pt-3">
                          <button
                            type="button"
                            onClick={() => speakChinese(ex.hanzi, 1, { voice: voiceGender })}
                            title="Nghe chuẩn"
                            className="p-2 rounded-xl bg-celadon-soft text-celadon hover:bg-celadon hover:text-white transition"
                          >
                            <Volume2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => speakChinese(ex.hanzi, 0.7, { voice: voiceGender })}
                            title="Nghe chậm 0.7x"
                            className="px-2 py-1.5 rounded-xl bg-white border border-black/10 text-[10px] font-bold text-muted hover:text-ink transition"
                          >
                            0.7×
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* RIGHT 4 COLS: Quick Stroke Preview of #1 Translation + Related Viet-Zh Phrases + AI Tutor */}
            <div className="lg:col-span-4 space-y-4">
              {activeViPreviewChar && (
                <div className="luminous-card rounded-3xl p-4 sm:p-5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-extrabold text-ink">
                      Cách viết từ đề xuất #1 (<span className="font-han text-seal">{topViHanzi}</span>)
                    </h3>
                  </div>

                  {topViChars.length > 1 && (
                    <div className="flex flex-wrap gap-1.5">
                      {topViChars.map((ch, idx) => (
                        <button
                          key={ch}
                          type="button"
                          onClick={() => setViPreviewCharIdx(idx)}
                          className={`w-9 h-9 rounded-xl font-serifhan text-lg font-bold border transition ${
                            idx === viPreviewCharIdx
                              ? 'seal-stamp text-white border-transparent'
                              : 'bg-white border-black/10 text-ink hover:border-seal'
                          }`}
                        >
                          {ch}
                        </button>
                      ))}
                    </div>
                  )}

                  <DictionaryStrokeWidget
                    char={activeViPreviewChar}
                    compact
                    onStrokeCountLoaded={(cnt) =>
                      setStrokeCounts((prev) => ({ ...prev, [activeViPreviewChar]: cnt }))
                    }
                  />
                </div>
              )}

              {viZh.relatedPhrases.length > 0 && (
                <div className="luminous-card rounded-3xl p-4 sm:p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-extrabold text-ink">Cụm từ Việt – Trung liên quan</h3>
                    <span className="text-[10px] font-bold text-muted">{viZh.relatedPhrases.length} cụm</span>
                  </div>
                  <div className="divide-y divide-black/5 max-h-80 overflow-y-auto pr-1">
                    {viZh.relatedPhrases.map((rp, i) => (
                      <button
                        key={`${rp.hanzi}-${i}`}
                        type="button"
                        onClick={() => handleOpenHanziFromVi(rp.hanzi)}
                        className="w-full py-2.5 flex items-start justify-between gap-2 text-left hover:bg-xuan/70 px-2 rounded-xl transition"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-ink truncate">{rp.vi}</div>
                          <div className="flex items-baseline gap-2 flex-wrap mt-0.5">
                            <span className="font-han text-sm font-bold text-seal">{rp.hanzi}</span>
                            <span className="pinyin-text font-pinyin text-[11px] font-semibold text-celadon">
                              {rp.pinyin}
                            </span>
                          </div>
                        </div>
                        {rp.hskLevel && rp.hskLevel > 0 ? (
                          <span className="px-1.5 py-0.5 rounded bg-seal-soft text-seal text-[9px] font-extrabold shrink-0 mt-0.5">
                            {rp.hskLevel >= 7 ? 'HSK 7–9' : `HSK ${rp.hskLevel}`}
                          </span>
                        ) : null}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="ai-border-card rounded-3xl p-4 space-y-2.5">
                <div className="text-xs font-extrabold text-ink flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-indigo-600" /> Hỏi AI Gia sư đặt câu
                </div>
                <p className="text-[11px] text-muted leading-relaxed">
                  Muốn biết cách nói tự nhiên hơn cho "<b>{viZh.query}</b>" trong giao tiếp thực tế hay phân biệt các từ đồng nghĩa?
                </p>
                <button
                  type="button"
                  onClick={() =>
                    askCopilot(
                      `Cách nói "${viZh.query}" trong tiếng Trung tự nhiên nhất là gì? Hãy phân biệt các từ tương ứng (${viZh.equivalents
                        .slice(0, 3)
                        .map((e) => `${e.hanzi} [${e.pinyin}]`)
                        .join(', ')}) và cho tôi 2 câu ví dụ giao tiếp.`
                    )
                  }
                  className="w-full py-2.5 rounded-xl ai-aura text-white text-xs font-bold shadow-sm hover:opacity-95 transition"
                >
                  Hỏi AI Gia sư về "{viZh.query}"
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Hanzii-style 4-Tab Bar + 2-Column Content */}
        {entry && (
          <div className="space-y-5">
            {/* Hanzii 4 Tabs */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 border-b border-black/10">
              {(
                [
                  { id: 'word', label: 'Từ vựng', icon: BookOpen, count: null },
                  { id: 'hanzi', label: 'Hán tự & Nét viết', icon: Grid, count: entry.characters.length },
                  { id: 'examples', label: 'Ví dụ', icon: FileText, count: entry.examples.length },
                  { id: 'grammar', label: 'Ngữ pháp', icon: Layers, count: entry.grammars.length }
                ] as const
              ).map((t) => {
                const Icon = t.icon;
                const active = tab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTab(t.id)}
                    className={`inline-flex items-center gap-1.5 px-4 py-2.5 rounded-t-2xl text-xs sm:text-sm font-extrabold whitespace-nowrap border-b-2 transition ${
                      active
                        ? 'border-seal text-seal bg-white shadow-sm'
                        : 'border-transparent text-muted hover:text-ink hover:bg-white/60'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{t.label}</span>
                    {t.count !== null && (
                      <span
                        className={`px-1.5 py-0.5 rounded-full text-[10px] tabular-nums ${
                          active ? 'bg-seal-soft text-seal' : 'bg-black/5 text-muted'
                        }`}
                      >
                        {t.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className={`grid lg:grid-cols-12 gap-5 items-start ${loading ? 'opacity-65 pointer-events-none transition' : ''}`}>
              {/* LEFT 8 COLS: Active Tab Detail */}
              <div className="lg:col-span-8 space-y-5">
                {/* === TAB 1: TỪ VỰNG (WORD) === */}
                {tab === 'word' && (
                  <>
                    {/* Hero Word Definition Card (Exact Hanzii Layout) */}
                    <div className="luminous-card rounded-[28px] p-5 sm:p-7 space-y-5">
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b border-black/5">
                        <div className="space-y-2.5 min-w-0">
                          <div className="flex flex-wrap items-baseline gap-3">
                            <h2 lang="zh-CN" className="font-serifhan text-4xl sm:text-5xl font-bold text-ink tracking-wide">
                              {entry.word}
                            </h2>
                            {entry.traditional && entry.traditional !== entry.word && (
                              <span className="px-2.5 py-1 rounded-xl bg-xuan border border-black/10 text-xs font-semibold text-muted">
                                Phồn thể:{' '}
                                <b lang="zh-Hant" className="font-serifhan text-base text-ink ml-0.5">
                                  {entry.traditional}
                                </b>
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            {entry.pinyin && (
                              <span className="font-pinyin text-base sm:text-lg font-bold text-celadon">
                                [{entry.pinyin}]
                              </span>
                            )}
                            {entry.hanViet && (
                              <span className="px-2.5 py-0.5 rounded-lg bg-gold-soft gold-hairline text-gold text-xs font-extrabold tracking-wide">
                                Hán-Việt: {entry.hanViet}
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                            {entry.hskLevel && (
                              <span className="px-2.5 py-0.5 rounded-full bg-seal-soft text-seal text-[11px] font-extrabold">
                                {entry.hskLevel >= 7 ? 'HSK 3.0 · Cấp 7–9' : `HSK 3.0 · Cấp ${entry.hskLevel}`}
                              </span>
                            )}
                            {entry.wordType && (
                              <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 text-[11px] font-bold">
                                {entry.wordType}
                              </span>
                            )}
                            {entry.topic && !/^HSK\s*3\.0/i.test(entry.topic.trim()) && (
                              <span className="px-2.5 py-0.5 rounded-full bg-xuan border border-black/10 text-muted text-[11px] font-bold">
                                {entry.topic}
                              </span>
                            )}
                            {entry.popularity && (
                              <span className="px-2.5 py-0.5 rounded-full bg-celadon-soft text-celadon text-[11px] font-bold">
                                {entry.popularity}
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Right Action Controls (Audio + Copy + Save SRS) */}
                        <div className="flex flex-wrap sm:flex-col items-start sm:items-end gap-2 shrink-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => speakChinese(entry.word, 1, { voice: voiceGender })}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-celadon text-white text-xs font-bold hover:opacity-95 shadow-sm transition"
                            >
                              <Volume2 className="w-4 h-4" /> Đọc chuẩn
                            </button>
                            <button
                              type="button"
                              onClick={() => speakChinese(entry.word, 0.65, { voice: voiceGender })}
                              title="Đọc chậm 0.65x cho người mới học"
                              className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-celadon-soft text-celadon text-xs font-bold hover:bg-celadon hover:text-white transition"
                            >
                              <Clock className="w-3.5 h-3.5" /> Chậm
                            </button>
                            <button
                              type="button"
                              onClick={() => setVoiceGender((g) => (g === 'female' ? 'male' : 'female'))}
                              title="Đổi giọng đọc Nam / Nữ"
                              className="px-2.5 py-2 rounded-xl bg-white border border-black/10 text-xs font-bold text-ink hover:border-ink transition"
                            >
                              {voiceGender === 'female' ? 'Giọng Nữ' : 'Giọng Nam'}
                            </button>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleCopy(entry.word)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white border border-black/10 text-[11px] font-bold text-ink hover:border-ink transition"
                            >
                              {copiedWord === entry.word ? <Check className="w-3.5 h-3.5 text-celadon" /> : <Copy className="w-3.5 h-3.5" />}
                              {copiedWord === entry.word ? 'Đã chép' : 'Sao chép'}
                            </button>
                            {entry.vocabId && (
                              <button
                                type="button"
                                disabled={savingVocabId === entry.vocabId}
                                onClick={() =>
                                  handleToggleVocabStatus(
                                    entry.vocabId,
                                    entry.word,
                                    entry.userVocabStatus === 'mastered' ? 'learning' : 'mastered'
                                  )
                                }
                                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-bold transition ${
                                  entry.userVocabStatus === 'mastered'
                                    ? 'bg-celadon-soft text-celadon border border-celadon/30'
                                    : 'bg-seal-soft text-seal hover:bg-seal hover:text-white'
                                }`}
                              >
                                {entry.userVocabStatus === 'mastered' ? (
                                  <>
                                    <BookmarkCheck className="w-3.5 h-3.5" /> Đã thuộc (SRS)
                                  </>
                                ) : (
                                  <>
                                    <BookmarkPlus className="w-3.5 h-3.5" /> Lưu vào sổ từ
                                  </>
                                )}
                              </button>
                            )}
                            {entry.canEnrichAi && !entry.isAiEnriched && (
                              <button
                                type="button"
                                disabled={enriching}
                                onClick={() => void handleEnrichAi()}
                                title="Bổ sung đồng/trái nghĩa và lưu ý dùng từ cho người Việt"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-indigo-50 text-indigo-700 border border-indigo-200/80 hover:bg-indigo-600 hover:text-white text-[11px] font-bold transition disabled:opacity-50"
                              >
                                {enriching ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Sparkles className="w-3.5 h-3.5" />
                                )}
                                {enriching ? 'Đang phân tích...' : 'Mở rộng AI'}
                              </button>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Meanings grouped by Part of Speech (fallback to summaryVi only when senses empty) */}
                      {entry.senses.length === 0 && (
                        <div className="px-4 py-3 rounded-2xl bg-xuan border border-black/5">
                          <div className="text-sm sm:text-base font-extrabold text-ink">{entry.summaryVi}</div>
                        </div>
                      )}

                      {/* Meanings grouped by Part of Speech (Hanzii core style) */}
                      <div className="space-y-4">
                        {entry.senses.map((group, gIdx) => (
                          <div key={gIdx} className="space-y-2.5">
                            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-seal-soft/80 text-seal text-xs font-extrabold">
                              ◆ {group.pos}
                            </div>
                            <ol className="space-y-3 pl-1">
                              {group.definitions.map((def, dIdx) => (
                                <li key={dIdx} className="space-y-1.5">
                                  <div className="flex items-start gap-2.5">
                                    <span className="w-5 h-5 rounded-full bg-lacquer text-white text-[10px] font-extrabold flex items-center justify-center shrink-0 mt-0.5 tabular-nums">
                                      {dIdx + 1}
                                    </span>
                                    <span className="text-sm font-bold text-ink leading-snug">{def.meaningVi}</span>
                                  </div>
                                  {def.exampleHanzi && (
                                    <div className="ml-7 p-3 rounded-2xl bg-xuan/90 border border-black/5 flex items-start justify-between gap-3">
                                      <div className="space-y-0.5 min-w-0">
                                        <div className="text-sm sm:text-base font-bold text-ink">
                                          <HighlightedChinese
                                            sentence={def.exampleHanzi}
                                            target={entry.word}
                                            onPickWord={(w) => void performLookup(w, true, 'zh-vi')}
                                          />
                                        </div>
                                        {def.examplePinyin && (
                                          <div className="pinyin-text font-pinyin text-xs text-celadon font-semibold">
                                            {def.examplePinyin}
                                          </div>
                                        )}
                                        {def.exampleVi && (
                                          <div className="text-xs text-muted">{def.exampleVi}</div>
                                        )}
                                      </div>
                                      <button
                                        type="button"
                                        onClick={() => speakChinese(def.exampleHanzi!, 0.9, { voice: voiceGender })}
                                        title="Nghe câu ví dụ"
                                        className="p-2 rounded-xl bg-white border border-black/10 text-celadon hover:bg-celadon hover:text-white transition shrink-0"
                                      >
                                        <Volume2 className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  )}
                                </li>
                              ))}
                            </ol>
                          </div>
                        ))}
                      </div>

                      {/* Usage Note for Vietnamese Learners (only shown when AI enriched) */}
                      {entry.usageNote && (
                        <div className="p-4 rounded-2xl bg-indigo-50/70 border border-indigo-200/80 flex items-start gap-3">
                          <Info className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                          <div className="space-y-0.5 text-xs">
                            <div className="font-extrabold text-indigo-700">Lưu ý sử dụng cho người Việt</div>
                            <p className="text-ink leading-relaxed">{entry.usageNote}</p>
                          </div>
                        </div>
                      )}

                      {/* Synonyms & Antonyms */}
                      {(entry.synonyms.length > 0 || entry.antonyms.length > 0) && (
                        <div className="grid sm:grid-cols-2 gap-3 pt-1">
                          {entry.synonyms.length > 0 && (
                            <div className="p-3.5 rounded-2xl bg-xuan border border-black/5 space-y-2">
                              <div className="text-[11px] font-extrabold text-celadon uppercase tracking-wide">
                                Từ đồng nghĩa / gần nghĩa
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {entry.synonyms.map((syn) => (
                                  <button
                                    key={syn}
                                    type="button"
                                    onClick={() => void performLookup(syn, true, 'zh-vi')}
                                    className="px-3 py-1 rounded-xl bg-white border border-black/10 hover:border-celadon font-han text-sm font-bold text-ink transition"
                                  >
                                    {syn}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}
                          {entry.antonyms.length > 0 && (
                            <div className="p-3.5 rounded-2xl bg-xuan border border-black/5 space-y-2">
                              <div className="text-[11px] font-extrabold text-seal uppercase tracking-wide">
                                Từ trái nghĩa
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {entry.antonyms.map((ant) => (
                                  <button
                                    key={ant}
                                    type="button"
                                    onClick={() => void performLookup(ant, true, 'zh-vi')}
                                    className="px-3 py-1 rounded-xl bg-white border border-black/10 hover:border-seal font-han text-sm font-bold text-ink transition"
                                  >
                                    {ant}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Common Collocations */}
                      {entry.collocations.length > 0 && (
                        <div className="space-y-2.5 pt-2 border-t border-black/5">
                          <div className="text-xs font-extrabold text-ink">Cụm từ thường dùng với "{entry.word}"</div>
                          <div className="grid sm:grid-cols-2 gap-2.5">
                            {entry.collocations.map((col, i) => (
                              <div
                                key={`${col.hanzi}-${i}`}
                                className="p-3 rounded-2xl bg-white border border-black/10 hover:border-celadon flex items-center justify-between gap-2 transition"
                              >
                                <button
                                  type="button"
                                  onClick={() => void performLookup(col.hanzi, true, 'zh-vi')}
                                  className="text-left min-w-0 flex-1"
                                >
                                  <div className="flex items-baseline gap-2 flex-wrap">
                                    <span className="font-han text-base font-bold text-ink">{col.hanzi}</span>
                                    <span className="pinyin-text font-pinyin text-[11px] font-semibold text-celadon">
                                      {col.pinyin}
                                    </span>
                                  </div>
                                  <div className="text-xs text-muted truncate mt-0.5">{col.meaningVi}</div>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => speakChinese(col.hanzi, 0.9, { voice: voiceGender })}
                                  className="p-1.5 rounded-lg bg-xuan text-muted hover:text-celadon shrink-0"
                                >
                                  <Volume2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </>
                )}

                {/* === TAB 2: HÁN TỰ & CHIẾT TỰ (HANZI BREAKDOWN + STROKE ORDER) === */}
                {tab === 'hanzi' && (
                  <div className="luminous-card rounded-[28px] p-5 sm:p-7 space-y-6">
                    {/* Multi-character Switcher */}
                    {entry.characters.length > 1 && (
                      <div className="flex flex-wrap items-center gap-2 pb-4 border-b border-black/5">
                        <span className="text-xs font-bold text-muted mr-1">Chọn từng chữ Hán:</span>
                        {entry.characters.map((c, idx) => (
                          <button
                            key={c.char}
                            type="button"
                            onClick={() => setSelectedCharIdx(idx)}
                            className={`px-3.5 py-2 rounded-2xl border flex items-center gap-2 transition ${
                              idx === selectedCharIdx
                                ? 'seal-stamp text-white border-transparent shadow-sm'
                                : 'bg-white border-black/10 text-ink hover:border-seal'
                            }`}
                          >
                            <span className="font-serifhan text-2xl font-bold leading-none">{c.char}</span>
                            <div className="text-left">
                              <div className={`font-pinyin text-[10px] font-bold ${idx === selectedCharIdx ? 'text-white/90' : 'text-celadon'}`}>
                                {c.pinyin}
                              </div>
                              {c.hanViet && (
                                <div className={`text-[9px] font-extrabold ${idx === selectedCharIdx ? 'text-white/80' : 'text-muted'}`}>
                                  {c.hanViet}
                                </div>
                              )}
                            </div>
                          </button>
                        ))}
                      </div>
                    )}

                    {activeCharObj ? (
                      <div className="space-y-6">
                        <div className="grid md:grid-cols-12 gap-6 items-start">
                          {/* Interactive Stroke Canvas */}
                          <div className="md:col-span-5">
                            <DictionaryStrokeWidget
                              char={activeCharObj.char}
                              compact
                              onStrokeCountLoaded={(cnt) =>
                                setStrokeCounts((prev) => ({ ...prev, [activeCharObj.char]: cnt }))
                              }
                            />
                          </div>

                          {/* Hanzii Character Metadata Table */}
                          <div className="md:col-span-7 space-y-3">
                            <div className="flex flex-wrap items-baseline gap-3">
                              <span className="font-serifhan text-4xl font-bold text-ink">{activeCharObj.char}</span>
                              <span className="font-pinyin text-base font-bold text-celadon">[{activeCharObj.pinyin}]</span>
                              {activeCharObj.hanViet && (
                                <span className="px-2.5 py-0.5 rounded-lg bg-gold-soft gold-hairline text-gold text-xs font-extrabold">
                                  Hán-Việt: {activeCharObj.hanViet}
                                </span>
                              )}
                            </div>

                            <div className="grid grid-cols-2 gap-2.5 text-xs">
                              <div className="p-3 rounded-2xl bg-xuan border border-black/5">
                                <div className="text-[10px] font-bold text-muted">Bộ thủ (Radical)</div>
                                <div className="font-extrabold text-ink mt-0.5">
                                  <span className="font-serifhan text-base text-seal mr-1">{activeCharObj.radical || '—'}</span>
                                  <span className="font-semibold text-muted">{activeCharObj.radicalMeaning}</span>
                                </div>
                              </div>
                              <div className="p-3 rounded-2xl bg-xuan border border-black/5">
                                <div className="text-[10px] font-bold text-muted">Số nét viết</div>
                                <div className="font-extrabold text-ink text-sm mt-0.5 tabular-nums">
                                  {strokeCounts[activeCharObj.char] ? `${strokeCounts[activeCharObj.char]} nét` : 'Đang tính...'}
                                </div>
                              </div>
                              <div className="p-3 rounded-2xl bg-xuan border border-black/5">
                                <div className="text-[10px] font-bold text-muted">Kết cấu chữ</div>
                                <div className="font-bold text-ink mt-0.5">{activeCharObj.structure || 'Chữ đơn / Tổ hợp'}</div>
                              </div>
                              <div className="p-3 rounded-2xl bg-xuan border border-black/5">
                                <div className="text-[10px] font-bold text-muted">Phồn thể</div>
                                <div className="font-serifhan text-base font-bold text-ink mt-0.5">
                                  {activeCharObj.traditional || activeCharObj.char}
                                </div>
                              </div>
                            </div>

                            {activeCharObj.meaningVi && (
                              <div className="p-3 rounded-2xl bg-white border border-black/10 text-xs">
                                <span className="font-extrabold text-muted">Nghĩa chữ đơn: </span>
                                <span className="font-bold text-ink">{activeCharObj.meaningVi}</span>
                              </div>
                            )}

                            {activeCharObj.components.length > 0 && (
                              <div className="space-y-1.5">
                                <div className="text-[11px] font-extrabold text-ink">Chiết tự (Thành phần cấu tạo):</div>
                                <div className="flex flex-wrap gap-1.5">
                                  {activeCharObj.components.map((comp, i) => (
                                    <span
                                      key={i}
                                      className="px-2.5 py-1 rounded-xl bg-celadon-soft/80 text-celadon text-xs font-bold font-han"
                                    >
                                      {comp}
                                    </span>
                                  ))}
                                </div>
                              </div>
                            )}

                            {activeCharObj.mnemonic && (
                              <div className="p-3.5 rounded-2xl bg-amber-50/80 border border-amber-200/80 text-xs space-y-1">
                                <div className="font-extrabold text-amber-800">💡 Mẹo nhớ &amp; Cấu tạo chữ Hán</div>
                                <p className="text-ink leading-relaxed">{activeCharObj.mnemonic}</p>
                              </div>
                            )}

                            {activeCharObj.strokeHint && (
                              <div className="p-3 rounded-2xl bg-xuan border border-black/5 text-xs space-y-0.5">
                                <div className="font-extrabold text-celadon">✍️ Mẹo viết nét chuẩn</div>
                                <p className="text-ink leading-relaxed">{activeCharObj.strokeHint}</p>
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Full Hanzii Horizontal Step-by-Step Stroke Strip */}
                        <StrokeStepStrip
                          char={activeCharObj.char}
                          onStrokeCountLoaded={(cnt) =>
                            setStrokeCounts((prev) => ({ ...prev, [activeCharObj.char]: cnt }))
                          }
                        />
                      </div>
                    ) : (
                      <div className="text-center py-8 text-xs text-muted">
                        Không có chữ Hán đơn lẻ để phân tích nét viết cho từ khóa này.
                      </div>
                    )}
                  </div>
                )}

                {/* === TAB 3: VÍ DỤ (EXAMPLES) === */}
                {tab === 'examples' && (
                  <div className="luminous-card rounded-[28px] p-5 sm:p-6 space-y-3.5">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-extrabold text-ink">
                        Câu ví dụ thực tế chứa "<span className="font-han text-seal">{entry.word}</span>"
                      </h3>
                      <span className="text-[11px] font-bold text-muted">{entry.examples.length} câu song ngữ</span>
                    </div>

                    {entry.examples.length === 0 ? (
                      <div className="p-6 rounded-2xl bg-xuan text-center text-xs text-muted">
                        Chưa có câu ví dụ cho từ này. Bạn có thể bấm "Hỏi AI Gia sư" bên phải để tạo câu ví dụ theo cấp HSK của mình.
                      </div>
                    ) : (
                      <div className="divide-y divide-black/5">
                        {entry.examples.map((ex, i) => (
                          <div key={i} className="py-3.5 first:pt-1 last:pb-1 flex items-start justify-between gap-3">
                            <div className="space-y-1 min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                <span className="text-[10px] font-extrabold text-muted tabular-nums">#{i + 1}</span>
                                {ex.source && (
                                  <span className="px-2 py-0.5 rounded-md bg-xuan border border-black/5 text-[10px] font-bold text-celadon">
                                    {ex.source}
                                  </span>
                                )}
                              </div>
                              <div className="text-base font-bold text-ink leading-relaxed">
                                <HighlightedChinese
                                  sentence={ex.hanzi}
                                  target={entry.word}
                                  onPickWord={(w) => void performLookup(w, true, 'zh-vi')}
                                />
                              </div>
                              <div className="pinyin-text font-pinyin text-xs font-semibold text-celadon">
                                {ex.pinyin}
                              </div>
                              <div className="text-xs text-muted">{ex.vi}</div>
                            </div>
                            <div className="flex items-center gap-1 shrink-0 pt-4">
                              <button
                                type="button"
                                onClick={() => speakChinese(ex.hanzi, 1, { voice: voiceGender })}
                                title="Nghe tốc độ chuẩn"
                                className="p-2 rounded-xl bg-celadon-soft text-celadon hover:bg-celadon hover:text-white transition"
                              >
                                <Volume2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => speakChinese(ex.hanzi, 0.7, { voice: voiceGender })}
                                title="Nghe chậm 0.7x"
                                className="px-2 py-1.5 rounded-xl bg-white border border-black/10 text-[10px] font-bold text-muted hover:text-ink transition"
                              >
                                0.7×
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* === TAB 4: NGỮ PHÁP (MATCHING HSK 3.0 GRAMMAR LESSONS) === */}
                {tab === 'grammar' && (
                  <div className="space-y-3.5">
                    {entry.grammars.length === 0 ? (
                      <div className="luminous-card rounded-3xl p-8 text-center space-y-2">
                        <div className="text-sm font-extrabold text-ink">
                          Chưa có điểm ngữ pháp chuyên biệt cho "{entry.word}"
                        </div>
                        <p className="text-xs text-muted">
                          Từ này chủ yếu dùng theo nghĩa từ vựng độc lập. Bạn có thể hỏi AI Gia sư cách đặt câu với "{entry.word}".
                        </p>
                        <button
                          type="button"
                          onClick={() => askCopilot(`Hãy hướng dẫn chi tiết cách dùng ngữ pháp và đặt 3 câu ví dụ với từ "${entry.word}" (${entry.pinyin}).`)}
                          className="mt-2 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl ai-aura text-white text-xs font-bold"
                        >
                          <Sparkles className="w-3.5 h-3.5" /> Hỏi AI cách đặt câu
                        </button>
                      </div>
                    ) : (
                      entry.grammars.map((g) => (
                        <div key={g.id} className="luminous-card rounded-3xl p-5 space-y-3">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="space-y-1">
                              <span className="inline-block px-2 py-0.5 rounded-md bg-seal-soft text-seal text-[10px] font-extrabold">
                                HSK 3.0 · Cấp {g.hskLevel}
                              </span>
                              <h3 className="text-sm sm:text-base font-extrabold text-ink">{g.title}</h3>
                            </div>
                            <Link
                              to={g.deepLink}
                              className="px-3 py-1.5 rounded-xl bg-lacquer text-white text-[11px] font-bold hover:opacity-90 shrink-0"
                            >
                              Học &amp; làm Mini-Quiz
                            </Link>
                          </div>

                          {g.formula && (
                            <div className="px-3.5 py-2.5 rounded-2xl bg-xuan border border-seal/20 font-han text-sm font-bold text-seal">
                              {g.formula}
                            </div>
                          )}

                          <p className="text-xs text-ink leading-relaxed">{g.explanation}</p>

                          {g.examples.length > 0 && (
                            <div className="space-y-2 pt-1">
                              {g.examples.map((ex, idx) => (
                                <div key={idx} className="p-2.5 rounded-xl bg-white border border-black/5 flex items-center justify-between gap-2">
                                  <div className="min-w-0">
                                    <div className="font-han text-sm font-bold text-ink">{ex.hanzi}</div>
                                    {ex.pinyin && <div className="pinyin-text font-pinyin text-[11px] text-celadon">{ex.pinyin}</div>}
                                    {ex.vi && <div className="text-[11px] text-muted">{ex.vi}</div>}
                                  </div>
                                  {ex.hanzi && (
                                    <button
                                      type="button"
                                      onClick={() => speakChinese(ex.hanzi!, 0.9, { voice: voiceGender })}
                                      className="p-1.5 rounded-lg bg-xuan text-celadon hover:bg-celadon hover:text-white shrink-0"
                                    >
                                      <Volume2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>

              {/* RIGHT 4 COLS: Hanzii Sidebar (Never duplicates active tab content!) */}
              <div className="lg:col-span-4 space-y-4">
                {/* Quick Interactive Stroke Order Card — HIDDEN when already on Tab 'hanzi' to avoid duplication! */}
                {activeChar && tab !== 'hanzi' && (
                  <div className="luminous-card rounded-3xl p-4 sm:p-5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-xs font-extrabold text-ink">Cách viết chữ Hán</h3>
                    </div>

                    {entry.characters.length > 1 && (
                      <div className="flex flex-wrap gap-1.5">
                        {entry.characters.map((c, idx) => (
                          <button
                            key={c.char}
                            type="button"
                            onClick={() => setSelectedCharIdx(idx)}
                            className={`w-9 h-9 rounded-xl font-serifhan text-lg font-bold border transition ${
                              idx === selectedCharIdx
                                ? 'seal-stamp text-white border-transparent'
                                : 'bg-white border-black/10 text-ink hover:border-seal'
                            }`}
                          >
                            {c.char}
                          </button>
                        ))}
                      </div>
                    )}

                    <DictionaryStrokeWidget
                      char={activeChar}
                      compact
                      onStrokeCountLoaded={(cnt) =>
                        setStrokeCounts((prev) => ({ ...prev, [activeChar]: cnt }))
                      }
                    />

                    {activeCharObj && (activeCharObj.radical || activeCharObj.hanViet) && (
                      <div className="flex flex-wrap items-center justify-center gap-2 pt-1 text-[11px] text-muted border-t border-black/5">
                        {activeCharObj.hanViet && (
                          <span>
                            Hán-Việt: <b className="text-gold">{activeCharObj.hanViet}</b>
                          </span>
                        )}
                        {activeCharObj.radical && (
                          <span>
                            · Bộ: <b className="font-han text-seal">{activeCharObj.radical}</b> ({activeCharObj.radicalMeaning})
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Compound Words from 3,654 HSK 3.0 DB */}
                {entry.compounds.length > 0 && (
                  <div className="luminous-card rounded-3xl p-4 sm:p-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-extrabold text-ink">
                        Từ ghép HSK chứa "<span className="font-han text-seal">{entry.word}</span>"
                      </h3>
                      <span className="text-[10px] font-bold text-muted">{entry.compounds.length} từ</span>
                    </div>
                    <div className="divide-y divide-black/5 max-h-80 overflow-y-auto pr-1">
                      {entry.compounds.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => void performLookup(c.hanzi, true, 'zh-vi')}
                          className="w-full py-2.5 flex items-start justify-between gap-2 text-left hover:bg-xuan/70 px-2 rounded-xl transition"
                        >
                          <div className="min-w-0">
                            <div className="flex items-baseline gap-2 flex-wrap">
                              <span className="font-han text-sm font-bold text-ink">{c.hanzi}</span>
                              <span className="pinyin-text font-pinyin text-[11px] font-semibold text-celadon">
                                {c.pinyin}
                              </span>
                            </div>
                            <div className="text-[11px] text-muted truncate mt-0.5">{c.meaning}</div>
                          </div>
                          <span className="px-1.5 py-0.5 rounded bg-seal-soft text-seal text-[9px] font-extrabold shrink-0 mt-0.5">
                            HSK {c.hskLevel}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* AI Tutor Quick Action */}
                <div className="ai-border-card rounded-3xl p-4 space-y-2.5">
                  <div className="text-xs font-extrabold text-ink flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-indigo-600" /> Học sâu hơn với AI Gia sư
                  </div>
                  <p className="text-[11px] text-muted leading-relaxed">
                    Cần phân biệt "<span className="font-han font-bold text-ink">{entry.word}</span>" với từ gần nghĩa hoặc tập đặt câu theo đúng trình độ HSK của bạn?
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      askCopilot(
                        `Giải thích sâu cách dùng từ "${entry.word}" (${entry.pinyin} — ${entry.summaryVi}), phân biệt với các từ dễ nhầm và cho tôi 2 bài tập đặt câu ngắn.`
                      )
                    }
                    className="w-full py-2.5 rounded-xl ai-aura text-white text-xs font-bold shadow-sm hover:opacity-95 transition"
                  >
                    Hỏi AI Gia sư về "{entry.word}"
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </Layout>
  );
}
