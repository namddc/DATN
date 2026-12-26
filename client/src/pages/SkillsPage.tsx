import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Grid,
  Headphones,
  Keyboard,
  Mic,
  MicOff,
  Pause,
  PenTool,
  Play,
  Sparkles,
  Volume2,
  Wand2
} from 'lucide-react';
import { HandwritingPad } from '../components/HandwritingPad';
import { Layout } from '../components/Layout';
import { ProgressRingSvg, ShanShuiSvg } from '../components/ShanShuiSvg';
import { StrokePracticePad } from '../components/StrokePracticePad';
import { useApp } from '../context/AppContext';
import { apiFetch, apiFetchCached, getCachedApi } from '../lib/api';
import {
  ChineseRecognitionHandle,
  isSpeechRecognitionSupported,
  speakChinese,
  startChineseRecognition,
  stopChineseAudio
} from '../lib/speech';

const HSK_META: Array<{
  level: number;
  tag: string;
  subtitle: string;
  desc: string;
  handwriteNote: string;
  badgeCls: string;
}> = [
  {
    level: 1,
    tag: 'Sơ cấp 1 · 300 từ',
    subtitle: 'Giao tiếp căn bản & nhận diện mặt chữ',
    desc: 'Nghe và đọc câu đơn ngắn gọn có Pinyin hỗ trợ, tập làm quen nét chữ cơ bản.',
    handwriteNote: '100 chữ làm quen',
    badgeCls: 'bg-celadon-soft text-celadon'
  },
  {
    level: 2,
    tag: 'Sơ cấp 2 · 500 từ',
    subtitle: 'Hội thoại đời sống & tập viết từ vựng',
    desc: 'Luyện hội thoại ngắn hằng ngày, bắt đầu ghép câu và tập viết chữ theo Pinyin.',
    handwriteNote: '100 chữ tập viết',
    badgeCls: 'bg-gold-soft text-gold'
  },
  {
    level: 3,
    tag: 'Trung cấp 1 · 1.000 từ',
    subtitle: 'Giao tiếp đa chủ đề & phản xạ Nói',
    desc: 'Mở rộng đoạn hội thoại học tập – công việc, luyện trả lời miệng và viết đoạn ngắn.',
    handwriteNote: '250 chữ tích lũy',
    badgeCls: 'bg-seal-soft text-seal'
  },
  {
    level: 4,
    tag: 'Trung cấp 2 · 2.000 từ',
    subtitle: 'Thảo luận mạch lạc & viết đoạn ≥80 chữ',
    desc: 'Đọc hiểu bài dài, trình bày quan điểm cá nhân bằng lời nói và bài viết hoàn chỉnh.',
    handwriteNote: '400 chữ tích lũy',
    badgeCls: 'bg-indigo-50 text-indigo-700'
  },
  {
    level: 5,
    tag: 'Cao cấp · 3.600 từ',
    subtitle: 'Đọc báo, nghị luận & phản biện',
    desc: 'Phân tích văn bản báo chí, viết bài luận theo chủ đề và thuyết trình tự nhiên.',
    handwriteNote: '550 chữ tích lũy',
    badgeCls: 'bg-lacquer text-amber-300'
  }
];

type SourceFilter = 'ALL' | 'LESSON' | 'EXAM';

function detectUserHsk(currentLevel?: string): number | null {
  const m = (currentLevel || '').match(/HSK\s*([1-5])/i);
  return m ? Number(m[1]) : null;
}

function matchesSourceFilter(title: string, filter: SourceFilter): boolean {
  if (filter === 'ALL') return true;
  const isExam = title.startsWith('[Đề thi');
  return filter === 'EXAM' ? isExam : !isExam;
}

interface SplitSentenceItem {
  speaker: string | null;
  voice: 'female' | 'male';
  hanzi: string;
  pinyin: string;
  vi: string;
}

function splitListeningSentences(audioText: string, pinyin: string, translation: string): SplitSentenceItem[] {
  const cleanText = (audioText || '').trim();
  if (!cleanText) return [];

  const speakerRe = /^(男|女|甲|乙|问|答|A|B|医生|病人|服务员|顾客|老师|学生)\s*[:：]\s*/i;
  let hanziParts = cleanText
    .split(/\r?\n+/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (hanziParts.length === 1) {
    if (/(?:男|女|A|B|甲|乙)\s*[:：]/.test(hanziParts[0])) {
      hanziParts = hanziParts[0]
        .split(/(?=(?:男|女|A|B|甲|乙|问|答)\s*[:：])/)
        .map((s) => s.trim())
        .filter(Boolean);
    } else {
      const bySentence = hanziParts[0].match(/[^。？！]+[。？！]?/g);
      if (bySentence && bySentence.length > 1) {
        hanziParts = bySentence.map((s) => s.trim()).filter(Boolean);
      }
    }
  }

  const splitAux = (raw: string): string[] => {
    const t = (raw || '').trim();
    if (!t) return [];
    const byLine = t.split(/\r?\n+/).map((s) => s.trim()).filter(Boolean);
    if (byLine.length >= hanziParts.length) return byLine;
    const byPunct = t.match(/[^.?!。？！]+[.?!。？！]?/g);
    return byPunct ? byPunct.map((s) => s.trim()).filter(Boolean) : [t];
  };

  const pyParts = splitAux(pinyin);
  const viParts = splitAux(translation);

  return hanziParts.map((raw, idx) => {
    const m = raw.match(speakerRe);
    const label = m ? m[1] : null;
    const voice: 'female' | 'male' =
      label && /^(男|A|甲|爸爸|哥哥)$/i.test(label)
        ? 'male'
        : label && /^(女|B|乙|妈妈|姐姐)$/i.test(label)
        ? 'female'
        : idx % 2 === 0
        ? 'female'
        : 'male';

    return {
      speaker: label,
      voice,
      hanzi: raw,
      pinyin: pyParts[idx] || '',
      vi: viParts[idx] || ''
    };
  });
}

const WRITING_CONNECTORS: Record<number, Array<{ hanzi: string; hint: string }>> = {
  1: [
    { hanzi: '我叫…', hint: 'Tôi tên là' },
    { hanzi: '我喜欢…', hint: 'Tôi thích' },
    { hanzi: '今天天气很好。', hint: 'Hôm nay thời tiết đẹp' },
    { hanzi: '我很开心。', hint: 'Tôi rất vui' }
  ],
  2: [
    { hanzi: '因为…所以…', hint: 'Bởi vì… nên…' },
    { hanzi: '我觉得…', hint: 'Tôi thấy…' },
    { hanzi: '每天我都…', hint: 'Mỗi ngày tôi đều…' },
    { hanzi: '周末我打算…', hint: 'Cuối tuần tôi dự định…' }
  ],
  3: [
    { hanzi: '虽然…但是…', hint: 'Tuy… nhưng…' },
    { hanzi: '先…然后…', hint: 'Trước tiên… sau đó…' },
    { hanzi: '除了…以外，还…', hint: 'Ngoài… ra còn…' },
    { hanzi: '对我来说…', hint: 'Đối với tôi…' }
  ],
  4: [
    { hanzi: '不仅…而且…', hint: 'Không chỉ… mà còn…' },
    { hanzi: '一方面…另一方面…', hint: 'Một mặt… mặt khác…' },
    { hanzi: '无论…都…', hint: 'Bất luận… đều…' },
    { hanzi: '总之，我认为…', hint: 'Tóm lại, tôi cho rằng…' }
  ],
  5: [
    { hanzi: '随着…的发展，…', hint: 'Cùng với sự phát triển của…' },
    { hanzi: '不可否认的是…', hint: 'Không thể phủ nhận là…' },
    { hanzi: '综上所述，…', hint: 'Tóm lại những điều trên…' },
    { hanzi: '与其…不如…', hint: 'Thà… còn hơn…' }
  ]
};

export function SkillsPage() {
  const { user, notify, refreshStreak, askCopilot } = useApp();
  const [searchParams] = useSearchParams();
  const initialHskParam = Number(searchParams.get('hsk'));
  const initialTabParam = searchParams.get('tab');
  const validTabs = ['listening', 'reading', 'speaking', 'writing', 'stroke'] as const;
  const parsedInitialTab = validTabs.includes(initialTabParam as any)
    ? (initialTabParam as 'listening' | 'reading' | 'speaking' | 'writing' | 'stroke')
    : 'listening';

  const [selectedHsk, setSelectedHsk] = useState<number | null>(
    initialHskParam >= 1 && initialHskParam <= 5 ? initialHskParam : null
  );
  const [tab, setTab] = useState<'listening' | 'reading' | 'speaking' | 'writing' | 'stroke'>(parsedInitialTab);

  useEffect(() => {
    const hskQ = Number(searchParams.get('hsk'));
    const tabQ = searchParams.get('tab');
    if (hskQ >= 1 && hskQ <= 5) setSelectedHsk(hskQ);
    if (tabQ && validTabs.includes(tabQ as any)) {
      setTab(tabQ as 'listening' | 'reading' | 'speaking' | 'writing' | 'stroke');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);
  const initialSummary = getCachedApi<{
    counts: Record<number, { listening: number; reading: number; speaking: number; writing: number }>;
  }>('/skills/summary')?.counts ?? null;

  const [summaryCounts, setSummaryCounts] = useState<
    Record<number, { listening: number; reading: number; speaking: number; writing: number }> | null
  >(initialSummary);
  const [loading, setLoading] = useState(!initialSummary);
  const [levelLoading, setLevelLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Per-level datasets (loaded on demand when user picks HSK 1-5)
  const [listenList, setListenList] = useState<any[]>(() =>
    selectedHsk ? getCachedApi<{ exercises: any[] }>(`/skills/listening?hsk=${selectedHsk}`)?.exercises ?? [] : []
  );
  const [readingList, setReadingList] = useState<any[]>(() =>
    selectedHsk ? getCachedApi<{ exercises: any[] }>(`/skills/reading?hsk=${selectedHsk}`)?.exercises ?? [] : []
  );
  const [speakingList, setSpeakingList] = useState<any[]>(() =>
    selectedHsk ? getCachedApi<{ exercises: any[] }>(`/skills/speaking?hsk=${selectedHsk}`)?.exercises ?? [] : []
  );
  const [prompts, setPrompts] = useState<any[]>(() =>
    selectedHsk ? getCachedApi<{ prompts: any[]; submissions: any[] }>(`/skills/writing?hsk=${selectedHsk}`)?.prompts ?? [] : []
  );

  // Per-tab source filters
  const [listenSource, setListenSource] = useState<SourceFilter>('ALL');
  const [readSource, setReadSource] = useState<SourceFilter>('ALL');
  const [writeSource, setWriteSource] = useState<SourceFilter>('ALL');

  // Active item states
  const [selectedListenId, setSelectedListenId] = useState<number | undefined>(undefined);
  const [listenSpeed, setListenSpeed] = useState<'0.65x' | '0.8x' | '1x' | '1.2x'>('0.8x');
  const [playing, setPlaying] = useState(false);
  const [activeSentenceIdx, setActiveSentenceIdx] = useState<number | null>(null);
  const [transcriptLevel, setTranscriptLevel] = useState<'hidden' | 'study' | 'full'>('study');
  const [listenPicked, setListenPicked] = useState<Record<number, number>>({});
  const [savedListenIds, setSavedListenIds] = useState<Record<number, { score: number; total: number }>>({});

  const [selectedReadId, setSelectedReadId] = useState<number | undefined>(undefined);
  const [lookupWord, setLookupWord] = useState<any>(null);
  const [lookupLoading, setLookupLoading] = useState(false);
  const [readingPlaying, setReadingPlaying] = useState(false);
  const [readPicked, setReadPicked] = useState<Record<number, number>>({});
  const [savedReadIds, setSavedReadIds] = useState<Record<number, { score: number; total: number }>>({});

  const [selectedSpeakId, setSelectedSpeakId] = useState<number | undefined>(undefined);
  const [speakTranscript, setSpeakTranscript] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [speakGrading, setSpeakGrading] = useState(false);
  const [speakResult, setSpeakResult] = useState<any>(null);
  const recHandleRef = useRef<ChineseRecognitionHandle | null>(null);

  const [selectedPromptId, setSelectedPromptId] = useState<number | undefined>(undefined);
  const [inputMode, setInputMode] = useState<'keyboard' | 'handwrite'>('keyboard');
  const [handwriteMode, setHandwriteMode] = useState<'char' | 'freeboard'>('char');
  const [writingText, setWritingText] = useState('');
  const [handwriteImage, setHandwriteImage] = useState<string | undefined>(undefined);
  const [grading, setGrading] = useState(false);
  const [gradeResult, setGradeResult] = useState<any>(null);

  const loadSummary = async (force = false) => {
    setLoadError(null);
    if (!summaryCounts) setLoading(true);
    try {
      const res = await apiFetchCached<{
        counts: Record<number, { listening: number; reading: number; speaking: number; writing: number }>;
      }>('/skills/summary', { ttlMs: 60_000, force });
      setSummaryCounts(res.counts);
    } catch (e: any) {
      const msg = e?.message || 'Không thể tải danh mục bài luyện kỹ năng.';
      setLoadError(msg);
      if (!summaryCounts) notify(msg, 'warn');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadSummary(Boolean(initialSummary));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadSkillsForLevel = async (lv: number, force = false) => {
    const lPath = `/skills/listening?hsk=${lv}`;
    const rPath = `/skills/reading?hsk=${lv}`;
    const sPath = `/skills/speaking?hsk=${lv}`;
    const wPath = `/skills/writing?hsk=${lv}`;

    const cL = getCachedApi<{ exercises: any[] }>(lPath)?.exercises;
    const cR = getCachedApi<{ exercises: any[] }>(rPath)?.exercises;
    const cS = getCachedApi<{ exercises: any[] }>(sPath)?.exercises;
    const cW = getCachedApi<{ prompts: any[] }>(wPath)?.prompts;

    if (cL) setListenList(cL);
    if (cR) setReadingList(cR);
    if (cS) setSpeakingList(cS);
    if (cW) setPrompts(cW);

    const hasCached = Boolean(cL || cR || cS || cW);
    if (!hasCached) setLevelLoading(true);

    let firstError: string | null = null;
    await Promise.allSettled([
      apiFetchCached<{ exercises: any[] }>(lPath, { ttlMs: 120_000, force })
        .then((l) => {
          setListenList(l.exercises);
          setLevelLoading(false);
        })
        .catch((e: any) => {
          firstError = firstError || e?.message || 'Không thể tải dữ liệu Nghe.';
        }),
      apiFetchCached<{ exercises: any[] }>(rPath, { ttlMs: 120_000, force })
        .then((r) => {
          setReadingList(r.exercises);
          setLevelLoading(false);
        })
        .catch((e: any) => {
          firstError = firstError || e?.message || 'Không thể tải dữ liệu Đọc.';
        }),
      apiFetchCached<{ exercises: any[] }>(sPath, { ttlMs: 120_000, force })
        .then((s) => {
          setSpeakingList(s.exercises);
          setLevelLoading(false);
        })
        .catch((e: any) => {
          firstError = firstError || e?.message || 'Không thể tải dữ liệu Nói.';
        }),
      apiFetchCached<{ prompts: any[]; submissions: any[] }>(wPath, { ttlMs: 120_000, force })
        .then((w) => {
          setPrompts(w.prompts);
          setLevelLoading(false);
        })
        .catch((e: any) => {
          firstError = firstError || e?.message || 'Không thể tải dữ liệu Viết.';
        })
    ]);

    setLevelLoading(false);
    if (firstError && !hasCached) {
      notify(firstError, 'warn');
    }
  };

  useEffect(() => {
    if (selectedHsk !== null) {
      void loadSkillsForLevel(selectedHsk, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedHsk]);

  const listenSeqRef = useRef(0);

  const stopSpeech = () => {
    listenSeqRef.current += 1;
    setPlaying(false);
    setReadingPlaying(false);
    setActiveSentenceIdx(null);
    stopChineseAudio();
  };

  useEffect(() => {
    return () => {
      listenSeqRef.current += 1;
      stopChineseAudio();
    };
  }, []);

  const speedToRate = (sp: '0.65x' | '0.8x' | '1x' | '1.2x') => {
    if (sp === '0.65x') return 0.65;
    if (sp === '0.8x') return 0.8;
    if (sp === '1.2x') return 1.2;
    return 1;
  };

  const playSentencesSequentially = (
    sentences: SplitSentenceItem[],
    startIdx: number,
    speed: '0.65x' | '0.8x' | '1x' | '1.2x'
  ) => {
    if (!sentences.length) return;
    listenSeqRef.current += 1;
    const seq = listenSeqRef.current;
    const rate = speedToRate(speed);
    setPlaying(true);

    const step = (idx: number) => {
      if (seq !== listenSeqRef.current) return;
      if (idx >= sentences.length) {
        setPlaying(false);
        setActiveSentenceIdx(null);
        return;
      }
      setActiveSentenceIdx(idx);
      const cur = sentences[idx];
      speakChinese(cur.hanzi, rate, {
        voice: cur.voice,
        onEnd: () => {
          if (seq !== listenSeqRef.current) return;
          step(idx + 1);
        }
      });
    };

    step(Math.max(0, startIdx));
  };

  const playSingleSentence = (
    sent: SplitSentenceItem,
    sIdx: number,
    speed: '0.65x' | '0.8x' | '1x' | '1.2x'
  ) => {
    listenSeqRef.current += 1;
    const seq = listenSeqRef.current;
    setPlaying(false);
    setActiveSentenceIdx(sIdx);
    speakChinese(sent.hanzi, speedToRate(speed), {
      voice: sent.voice,
      onEnd: () => {
        if (seq === listenSeqRef.current) {
          setActiveSentenceIdx(null);
        }
      }
    });
  };

  const handleLookupAnyToken = async (token: { hanzi: string; pinyin?: string; lookup?: any }) => {
    const cleanHanzi = (token.hanzi || '').replace(/[，。？！、；：“”‘’（）().,?!\s]/g, '');
    if (!cleanHanzi) return;
    if (token.lookup) {
      setLookupWord({ hanzi: token.hanzi, pinyin: token.pinyin, ...token.lookup });
      return;
    }
    setLookupLoading(true);
    try {
      const res = await apiFetch<{ word: any }>(`/vocab/lookup?q=${encodeURIComponent(cleanHanzi)}`);
      if (res.word) {
        setLookupWord({
          hanzi: res.word.hanzi,
          pinyin: res.word.pinyin || token.pinyin || '',
          pos: `${res.word.pos} · HSK ${res.word.hskLevel}`,
          mean: res.word.meaning,
          exampleHanzi: res.word.exampleHanzi,
          exampleVi: res.word.exampleVi
        });
      } else {
        setLookupWord({
          hanzi: cleanHanzi,
          pinyin: token.pinyin || '',
          pos: 'Từ trong bài đọc',
          mean: 'Bấm "Hỏi AI từ này" bên dưới để xem giải thích chi tiết & cách dùng.'
        });
      }
    } catch {
      setLookupWord({
        hanzi: cleanHanzi,
        pinyin: token.pinyin || '',
        pos: 'Từ trong bài đọc',
        mean: 'Bấm "Hỏi AI từ này" để tra nghĩa nhanh.'
      });
    } finally {
      setLookupLoading(false);
    }
  };

  const levelListeningAll = useMemo(
    () => (selectedHsk ? listenList.filter((x) => x.hskLevel === selectedHsk) : []),
    [listenList, selectedHsk]
  );
  const levelReadingAll = useMemo(
    () => (selectedHsk ? readingList.filter((x) => x.hskLevel === selectedHsk) : []),
    [readingList, selectedHsk]
  );
  const levelPromptsAll = useMemo(
    () => (selectedHsk ? prompts.filter((x) => x.hskLevel === selectedHsk) : []),
    [prompts, selectedHsk]
  );
  const levelSpeaking = useMemo(
    () => (selectedHsk ? speakingList.filter((x) => x.hskLevel === selectedHsk) : []),
    [speakingList, selectedHsk]
  );

  const levelListening = useMemo(
    () => levelListeningAll.filter((x) => matchesSourceFilter(x.title || '', listenSource)),
    [levelListeningAll, listenSource]
  );
  const levelReading = useMemo(
    () => levelReadingAll.filter((x) => matchesSourceFilter(x.title || '', readSource)),
    [levelReadingAll, readSource]
  );
  const levelPrompts = useMemo(
    () => levelPromptsAll.filter((x) => matchesSourceFilter(x.title || '', writeSource)),
    [levelPromptsAll, writeSource]
  );

  // Sync selected exercises & reset interactive states when changing HSK level
  useEffect(() => {
    if (!selectedHsk) return;
    stopSpeech();
    setListenSource('ALL');
    setReadSource('ALL');
    setWriteSource('ALL');
    setListenSpeed(selectedHsk <= 2 ? '0.8x' : '1x');
    setTranscriptLevel(selectedHsk <= 2 ? 'study' : 'hidden');
    setListenPicked({});
    setReadPicked({});
    setLookupWord(null);
    setGradeResult(null);
    setSpeakResult(null);
    setSpeakTranscript('');
    recHandleRef.current?.stop();
    setIsRecording(false);

    if (levelListeningAll[0]) setSelectedListenId(levelListeningAll[0].id);
    if (levelReadingAll[0]) setSelectedReadId(levelReadingAll[0].id);
    if (levelSpeaking[0]) setSelectedSpeakId(levelSpeaking[0].id);
    if (levelPromptsAll[0]) {
      setSelectedPromptId(levelPromptsAll[0].id);
      setWritingText(levelPromptsAll[0].sampleHint || '');
    } else {
      setWritingText('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedHsk, listenList.length, readingList.length, speakingList.length, prompts.length]);

  const listenEx =
    levelListening.find((l) => l.id === selectedListenId) || levelListening[0];
  const listenIdx = listenEx ? levelListening.findIndex((l) => l.id === listenEx.id) : 0;

  const readEx =
    levelReading.find((r) => r.id === selectedReadId) || levelReading[0];
  const readIdx = readEx ? levelReading.findIndex((r) => r.id === readEx.id) : 0;

  const activePrompt =
    levelPrompts.find((p) => p.id === selectedPromptId) || levelPrompts[0];
  const promptIdx = activePrompt ? levelPrompts.findIndex((p) => p.id === activePrompt.id) : 0;

  const speakEx =
    levelSpeaking.find((s) => s.id === selectedSpeakId) || levelSpeaking[0];
  const speakIdx = speakEx ? levelSpeaking.findIndex((s) => s.id === speakEx.id) : 0;

  const selectListenByIndex = (idx: number) => {
    const target = levelListening[idx];
    if (!target) return;
    stopSpeech();
    setSelectedListenId(target.id);
    setListenPicked({});
  };

  const selectReadByIndex = (idx: number) => {
    const target = levelReading[idx];
    if (!target) return;
    stopSpeech();
    setSelectedReadId(target.id);
    setLookupWord(null);
    setReadPicked({});
  };

  const selectPromptByIndex = (idx: number) => {
    const target = levelPrompts[idx];
    if (!target) return;
    setSelectedPromptId(target.id);
    setGradeResult(null);
    setWritingText(target.sampleHint || '');
  };

  const selectSpeakByIndex = (idx: number) => {
    const target = levelSpeaking[idx];
    if (!target) return;
    recHandleRef.current?.stop();
    setIsRecording(false);
    setSelectedSpeakId(target.id);
    setSpeakResult(null);
    setSpeakTranscript('');
  };

  const toggleRecording = () => {
    if (isRecording) {
      recHandleRef.current?.stop();
      setIsRecording(false);
      return;
    }
    if (!isSpeechRecognitionSupported()) {
      notify('Trình duyệt chưa hỗ trợ thu âm trực tiếp (hãy dùng Chrome/Edge hoặc nhập chữ Hán vào ô bên dưới).', 'warn');
      return;
    }
    setIsRecording(true);
    recHandleRef.current = startChineseRecognition({
      onInterim: (txt) => setSpeakTranscript(txt),
      onFinal: (txt) => setSpeakTranscript(txt),
      onError: (msg) => {
        notify(msg, 'warn');
        setIsRecording(false);
      },
      onEnd: () => setIsRecording(false)
    });
  };

  const handleGradeSpeaking = async () => {
    if (!speakTranscript.trim()) {
      notify('Hãy bấm Micro nói hoặc nhập câu tiếng Trung trước khi chấm điểm.', 'warn');
      return;
    }
    setSpeakGrading(true);
    try {
      const res = await apiFetch<{
        graded: any;
        roadmapAdjusted?: { action: 'created' | 'updated' | 'completed'; title: string } | null;
      }>('/skills/speaking/grade', {
        method: 'POST',
        body: JSON.stringify({
          exerciseId: speakEx?.id,
          hskLevel: selectedHsk || 2,
          transcript: speakTranscript
        })
      });
      setSpeakResult(res.graded);
      notify('AI đã hoàn tất đánh giá phần Luyện Nói HSK 3.0!', 'ai');
      if (res.roadmapAdjusted) {
        notify(
          res.roadmapAdjusted.action === 'completed'
            ? `AI đã hoàn thành chặng "${res.roadmapAdjusted.title}" trên Lộ trình!`
            : `AI đã tự động cập nhật Lộ trình: "${res.roadmapAdjusted.title}"`,
          'ai'
        );
      }
      refreshStreak();
    } catch (err: any) {
      notify(err.message || 'Không thể chấm điểm nói.', 'warn');
    } finally {
      setSpeakGrading(false);
    }
  };

  const handlePickListenOption = (qIdx: number, optIdx: number) => {
    if (!listenEx) return;
    const nextPicked = { ...listenPicked, [qIdx]: optIdx };
    setListenPicked(nextPicked);
    const qs = (listenEx.questionsJson as any[]) || [];
    if (qs.length > 0 && Object.keys(nextPicked).length === qs.length && !savedListenIds[listenEx.id]) {
      const score = qs.filter((q, i) => nextPicked[i] === q.answer).length;
      setSavedListenIds((prev) => ({ ...prev, [listenEx.id]: { score, total: qs.length } }));
      apiFetch<{ roadmapAdjusted?: { action: 'created' | 'updated' | 'completed'; title: string } | null }>('/skills/practice/complete', {
        method: 'POST',
        body: JSON.stringify({
          kind: 'listening',
          title: listenEx.title,
          hskLevel: listenEx.hskLevel,
          score,
          total: qs.length
        })
      })
        .then((res) => {
          notify(`Đã lưu kết quả Nghe (${score}/${qs.length} đúng) & cập nhật Radar!`, 'success');
          if (res?.roadmapAdjusted) {
            notify(
              res.roadmapAdjusted.action === 'completed'
                ? `AI đã hoàn thành chặng "${res.roadmapAdjusted.title}" trên Lộ trình!`
                : `AI đã tự động chèn chặng ôn tập vào Lộ trình: "${res.roadmapAdjusted.title}"`,
              'ai'
            );
          }
          refreshStreak();
        })
        .catch(() => undefined);
    }
  };

  const handlePickReadOption = (qIdx: number, optIdx: number) => {
    if (!readEx) return;
    const nextPicked = { ...readPicked, [qIdx]: optIdx };
    setReadPicked(nextPicked);
    const qs = (readEx.questionsJson as any[]) || [];
    if (qs.length > 0 && Object.keys(nextPicked).length === qs.length && !savedReadIds[readEx.id]) {
      const score = qs.filter((q, i) => nextPicked[i] === q.answer).length;
      setSavedReadIds((prev) => ({ ...prev, [readEx.id]: { score, total: qs.length } }));
      apiFetch<{ roadmapAdjusted?: { action: 'created' | 'updated' | 'completed'; title: string } | null }>('/skills/practice/complete', {
        method: 'POST',
        body: JSON.stringify({
          kind: 'reading',
          title: readEx.title,
          hskLevel: readEx.hskLevel,
          score,
          total: qs.length
        })
      })
        .then((res) => {
          notify(`Đã lưu kết quả Đọc (${score}/${qs.length} đúng) & cập nhật Radar!`, 'success');
          if (res?.roadmapAdjusted) {
            notify(
              res.roadmapAdjusted.action === 'completed'
                ? `AI đã hoàn thành chặng "${res.roadmapAdjusted.title}" trên Lộ trình!`
                : `AI đã tự động chèn chặng ôn tập vào Lộ trình: "${res.roadmapAdjusted.title}"`,
              'ai'
            );
          }
          refreshStreak();
        })
        .catch(() => undefined);
    }
  };

  const handleSelectHsk = (lv: number) => {
    setSelectedHsk(lv);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleGrade = async () => {
    setGrading(true);
    try {
      const res = await apiFetch<{
        graded: any;
        roadmapAdjusted?: { action: 'created' | 'updated' | 'completed'; title: string } | null;
      }>('/skills/writing/grade', {
        method: 'POST',
        body: JSON.stringify({
          promptId: activePrompt?.id,
          inputMode,
          content: writingText,
          imageBase64:
            inputMode === 'handwrite' && handwriteMode === 'freeboard' ? handwriteImage : undefined
        })
      });
      setGradeResult(res.graded);
      notify('AI đã hoàn tất chấm & lưu kết quả bài viết!', 'ai');
      if (res.roadmapAdjusted) {
        notify(
          res.roadmapAdjusted.action === 'completed'
            ? `AI đã hoàn thành chặng "${res.roadmapAdjusted.title}" trên Lộ trình!`
            : `AI đã tự động điều chỉnh Lộ trình học: "${res.roadmapAdjusted.title}"`,
          'ai'
        );
      }
      refreshStreak();
    } catch (err: any) {
      notify(err.message || 'Không thể chấm bài viết', 'warn');
    } finally {
      setGrading(false);
    }
  };

  const tabs = [
    { id: 'listening', label: `Nghe (${levelListeningAll.length})`, icon: Headphones },
    { id: 'reading', label: `Đọc (${levelReadingAll.length})`, icon: BookOpen },
    { id: 'speaking', label: `Nói (${levelSpeaking.length})`, icon: Mic },
    { id: 'writing', label: `Viết (${levelPromptsAll.length})`, icon: PenTool },
    { id: 'stroke', label: 'Tập viết nét', icon: Grid }
  ] as const;

  const wave = [22, 48, 72, 34, 88, 62, 42, 92, 52, 76, 32, 66, 84, 44, 58, 72, 36, 62, 42, 26];
  const recommendedHsk = detectUserHsk(user?.currentLevel);

  // ============================================================================
  // BƯỚC 1: MÀN HÌNH CHỌN CẤP ĐỘ HSK (HSK 1 -> HSK 5)
  // ============================================================================
  if (selectedHsk === null) {
    return (
      <Layout>
        <div className="space-y-4 sm:space-y-6">
          <div className="lacquer-panel text-white rounded-3xl sm:rounded-[28px] p-5 sm:p-8 relative overflow-hidden shadow-xl">
            <div className="absolute inset-x-0 bottom-0 h-32 pointer-events-none">
              <ShanShuiSvg dark />
            </div>
            <div className="relative max-w-2xl space-y-2">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 border border-white/10 text-[11px] font-bold text-amber-300">
                <span className="w-1.5 h-1.5 rounded-full bg-seal animate-pulse" />
                Kỹ năng HSK 1–5 · Nghe – Nói – Đọc – Viết – Tập nét
              </div>
              <h1 className="text-xl sm:text-3xl font-extrabold tracking-tight leading-snug">
                Chọn cấp độ HSK bạn muốn luyện tập
              </h1>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                Luyện <b>Nghe hiểu</b>, <b>Đọc hiểu bấm tra từ</b>, <b>Nói thu âm AI</b>, <b>Viết AI</b> và bộ <b>550 chữ ô 米字格</b> theo chuẩn HSK 3.0.
              </p>
            </div>
          </div>

          {loading && !summaryCounts ? (
            <div className="luminous-card rounded-3xl p-10 text-center text-sm text-muted">
              Đang tải kho bài luyện Kỹ năng HSK 1–5...
            </div>
          ) : loadError && !summaryCounts ? (
            <div className="luminous-card rounded-3xl p-10 text-center space-y-3">
              <div className="text-sm text-muted">{loadError}</div>
              <button
                type="button"
                onClick={() => void loadSummary(true)}
                className="px-4 py-2 rounded-xl bg-lacquer text-white text-xs font-bold shadow-sm hover:opacity-90"
              >
                Thử lại
              </button>
            </div>
          ) : (
            <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-5">
              {HSK_META.map((item) => {
                const sc = summaryCounts?.[item.level];
                const lCount = sc?.listening ?? listenList.filter((x) => x.hskLevel === item.level).length;
                const rCount = sc?.reading ?? readingList.filter((x) => x.hskLevel === item.level).length;
                const sCount = sc?.speaking ?? speakingList.filter((x) => x.hskLevel === item.level).length;
                const wCount = sc?.writing ?? prompts.filter((x) => x.hskLevel === item.level).length;
                const isRecommended = recommendedHsk === item.level;

                return (
                  <button
                    key={item.level}
                    type="button"
                    onClick={() => handleSelectHsk(item.level)}
                    className={`luminous-card rounded-3xl sm:rounded-[26px] p-4 sm:p-6 text-left flex flex-col justify-between gap-3.5 sm:gap-4 transition hover:-translate-y-0.5 hover:border-seal/40 ${
                      isRecommended ? 'ring-2 ring-seal/50 border-seal/30' : ''
                    }`}
                  >
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="px-3 py-1 rounded-lg seal-stamp text-white text-xs font-extrabold">
                          HSK {item.level}
                        </span>
                        <div className="flex items-center gap-1.5">
                          {isRecommended && (
                            <span className="px-2 py-0.5 rounded-md ai-aura text-white text-[10px] font-bold">
                              Gợi ý cho bạn
                            </span>
                          )}
                          <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${item.badgeCls}`}>
                            {item.tag}
                          </span>
                        </div>
                      </div>

                      <div>
                        <h3 className="font-extrabold text-base text-ink">{item.subtitle}</h3>
                        <p className="text-xs text-muted mt-1 leading-relaxed">{item.desc}</p>
                      </div>

                      <div className="grid grid-cols-2 gap-1.5 pt-1 text-[11px] font-semibold text-ink">
                        <div className="px-2.5 py-1.5 rounded-xl bg-xuan border border-black/5">
                          🎧 {lCount} bài Nghe hiểu
                        </div>
                        <div className="px-2.5 py-1.5 rounded-xl bg-xuan border border-black/5">
                          📖 {rCount} bài Đọc hiểu
                        </div>
                        <div className="px-2.5 py-1.5 rounded-xl bg-xuan border border-black/5">
                          🎙️ {sCount} bài Nói 3.0
                        </div>
                        <div className="px-2.5 py-1.5 rounded-xl bg-xuan border border-black/5">
                          ✍️ {wCount} đề Viết · 🀄 {item.handwriteNote}
                        </div>
                      </div>
                    </div>

                    <div className="w-full py-2.5 rounded-xl bg-lacquer text-white text-xs font-bold text-center">
                      Luyện Kỹ năng HSK {item.level}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </Layout>
    );
  }

  // ============================================================================
  // BƯỚC 2: PHÒNG LUYỆN 4 KỸ NĂNG THEO ĐÚNG CẤP HSK ĐÃ CHỌN
  // ============================================================================
  return (
    <Layout>
      {/* Unified Studio Header: Skill Tabs + HSK Level Switcher in ONE bar */}
      <div className="luminous-card rounded-2xl p-2 sm:p-2.5 mb-4 flex flex-col lg:flex-row lg:items-center justify-between gap-2">
        <div className="flex flex-nowrap overflow-x-auto no-scrollbar gap-1">
          {tabs.map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-2 rounded-xl text-[11px] sm:text-xs font-bold whitespace-nowrap shrink-0 transition ${
                  tab === t.id ? 'bg-lacquer text-white shadow-sm' : 'text-muted hover:text-ink hover:bg-xuan'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                {t.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1 pt-2 lg:pt-0 border-t lg:border-t-0 lg:border-l border-black/5 lg:pl-3 shrink-0">
          <div className="grid grid-cols-5 sm:flex items-center gap-1 flex-1 lg:flex-none">
            {[1, 2, 3, 4, 5].map((lv) => (
              <button
                key={lv}
                type="button"
                onClick={() => handleSelectHsk(lv)}
                className={`px-1.5 sm:px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-center whitespace-nowrap transition ${
                  selectedHsk === lv
                    ? 'seal-stamp text-white shadow-sm'
                    : 'bg-xuan text-muted hover:text-ink'
                }`}
              >
                HSK {lv}
              </button>
            ))}
          </div>
        </div>
      </div>

      {levelLoading && tab !== 'stroke' && !listenEx && !readEx && !speakEx && !activePrompt && (
        <div className="luminous-card rounded-3xl p-10 text-center text-sm text-muted mb-4">
          Đang tải kho bài luyện Kỹ năng HSK {selectedHsk}...
        </div>
      )}

      {/* ==================================================================== */}
      {/* TAB 1: NGHE HIỂU THEO HSK                                            */}
      {/* ==================================================================== */}
      {tab === 'listening' && listenEx && (
        <div className="space-y-4">
          {/* Compact Listening Lesson Navigator */}
          <div className="luminous-card rounded-2xl p-2.5 sm:p-3 sm:px-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3">
            <div className="inline-flex w-full sm:w-auto p-1 rounded-xl bg-xuan border border-black/5 text-[10px] sm:text-[11px] font-bold">
              {(
                [
                  { id: 'ALL', label: 'Tất cả' },
                  { id: 'LESSON', label: 'Bài học' },
                  { id: 'EXAM', label: 'Đề thi HSK' }
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setListenSource(f.id)}
                  className={`flex-1 sm:flex-none px-2 sm:px-2.5 py-1.5 sm:py-1 rounded-lg text-center whitespace-nowrap transition ${
                    listenSource === f.id ? 'bg-lacquer text-white' : 'text-muted hover:text-ink'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="flex w-full sm:w-auto sm:flex-1 min-w-0 items-center sm:justify-end gap-1.5 sm:gap-2">
              <button
                type="button"
                disabled={listenIdx <= 0}
                onClick={() => selectListenByIndex(listenIdx - 1)}
                className="p-1.5 sm:p-2 rounded-xl bg-white border border-black/10 text-ink disabled:opacity-40 hover:border-seal shrink-0"
                title="Bài trước"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <select
                value={listenEx.id}
                onChange={(e) => {
                  const foundIdx = levelListening.findIndex((x) => x.id === Number(e.target.value));
                  if (foundIdx >= 0) selectListenByIndex(foundIdx);
                }}
                className="flex-1 min-w-0 w-full sm:max-w-md px-2 sm:px-3 py-2 sm:py-1.5 rounded-xl bg-white border border-black/10 text-[11px] sm:text-xs font-bold text-ink truncate focus:outline-none focus:border-seal"
              >
                {levelListening.map((ex, i) => (
                  <option key={ex.id} value={ex.id}>
                    Bài {i + 1}/{levelListening.length}: {ex.title}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={listenIdx >= levelListening.length - 1}
                onClick={() => selectListenByIndex(listenIdx + 1)}
                className="p-1.5 sm:p-2 rounded-xl bg-white border border-black/10 text-ink disabled:opacity-40 hover:border-seal shrink-0"
                title="Bài tiếp"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="grid lg:grid-cols-12 gap-4 sm:gap-6">
            <div className="lg:col-span-6 luminous-card rounded-3xl p-4 sm:p-6 space-y-4 sm:space-y-5 min-w-0">
              {(() => {
                const listenSentences = splitListeningSentences(
                  listenEx.audioText,
                  listenEx.pinyin,
                  listenEx.translation
                );
                const handleSpeedSelect = (sp: '0.65x' | '0.8x' | '1x' | '1.2x') => {
                  setListenSpeed(sp);
                  if (playing) {
                    playSentencesSequentially(listenSentences, activeSentenceIdx ?? 0, sp);
                  } else if (activeSentenceIdx !== null && listenSentences[activeSentenceIdx]) {
                    playSingleSentence(listenSentences[activeSentenceIdx], activeSentenceIdx, sp);
                  }
                };
                return (
                  <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="px-2 sm:px-2.5 py-1 rounded-lg bg-gold-soft gold-hairline text-gold text-[11px] sm:text-xs font-bold whitespace-nowrap">
                  Tốc độ nghe
                </span>
                <div className="flex flex-wrap gap-1">
                  {(
                    [
                      { id: '0.65x', label: '0.65x' },
                      { id: '0.8x', label: '0.8x' },
                      { id: '1x', label: '1x' },
                      { id: '1.2x', label: '1.2x' }
                    ] as const
                  ).map((sp) => (
                    <button
                      key={sp.id}
                      type="button"
                      onClick={() => handleSpeedSelect(sp.id)}
                      className={`px-2 py-1 rounded-lg text-[10px] sm:text-[11px] font-mono font-bold transition ${
                        listenSpeed === sp.id ? 'bg-lacquer text-white shadow-sm' : 'bg-xuan text-muted hover:text-ink'
                      }`}
                    >
                      {sp.label}
                    </button>
                  ))}
                </div>
              </div>

              {listenEx.audioUrl && (
                <div className="p-3 rounded-2xl bg-xuan border border-black/5 space-y-1.5">
                  <div className="text-[11px] font-bold text-celadon">
                    Bản ghi âm gốc của bài nghe:
                  </div>
                  <audio controls preload="none" src={listenEx.audioUrl} className="w-full h-9" />
                </div>
              )}

              <div className="p-4 sm:p-5 rounded-2xl lacquer-panel text-white space-y-3">
                <div className="flex items-center gap-3.5">
                  <button
                    type="button"
                    onClick={() => {
                      if (playing) {
                        stopSpeech();
                        return;
                      }
                      playSentencesSequentially(listenSentences, 0, listenSpeed);
                    }}
                    className="w-12 h-12 rounded-2xl seal-stamp text-white flex items-center justify-center shrink-0 shadow-lg"
                  >
                    {playing ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5" />}
                  </button>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-bold truncate">{listenEx.title}</div>
                    <div className="text-[11px] text-amber-300/90 mt-0.5">
                      {playing
                        ? `Đang phát câu ${(activeSentenceIdx ?? 0) + 1}/${listenSentences.length} · Tốc độ ${listenSpeed}`
                        : `Giọng đọc tự nhiên · Tốc độ ${listenSpeed} (tự phân giọng Nam/Nữ nếu là hội thoại)`}
                    </div>
                    <div className="flex items-end gap-1 h-7 mt-2">
                      {wave.map((h, i) => (
                        <div
                          key={i}
                          className={`flex-1 rounded-full transition-all ${
                            playing ? 'bg-amber-400 animate-pulse' : 'bg-white/25'
                          }`}
                          style={{ height: `${h}%` }}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {/* 3-Tier Beginner Listening Support Switcher */}
              <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-xuan border border-black/5">
                {(
                  [
                    { id: 'hidden', label: 'Tự nghe' },
                    { id: 'study', label: 'Từng câu' },
                    { id: 'full', label: 'Song ngữ' }
                  ] as const
                ).map((lv) => (
                  <button
                    key={lv.id}
                    type="button"
                    onClick={() => setTranscriptLevel(lv.id)}
                    className={`py-2 px-1.5 sm:px-2 rounded-lg text-[10px] sm:text-[11px] font-bold whitespace-nowrap transition ${
                      transcriptLevel === lv.id
                        ? 'bg-white text-seal shadow-sm'
                        : 'text-muted hover:text-ink'
                    }`}
                  >
                    {lv.label}
                  </button>
                ))}
              </div>

              {transcriptLevel === 'hidden' ? (
                <div className="p-3.5 rounded-2xl bg-xuan border border-dashed border-black/15 text-xs text-muted flex items-center justify-between gap-2">
                  <span>Đang ẩn lời thoại để luyện phản xạ nghe. Nếu nghe chưa rõ, hãy chọn tốc độ chậm hơn hoặc bật <b>Từng câu</b>.</span>
                </div>
              ) : (
                <div className="space-y-2 fade-in">
                  {listenSentences.map((sent, sIdx) => {
                    const isActiveSent = activeSentenceIdx === sIdx;
                    return (
                      <div
                        key={sIdx}
                        className={`p-3 rounded-2xl border transition space-y-1 ${
                          isActiveSent
                            ? 'bg-seal-soft/50 border-seal/40 shadow-sm'
                            : 'bg-xuan border-black/5'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1 space-y-0.5">
                            {sent.speaker && (
                              <span
                                className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-extrabold mb-0.5 ${
                                  sent.voice === 'male'
                                    ? 'bg-indigo-100 text-indigo-700'
                                    : 'bg-rose-100 text-rose-700'
                                }`}
                              >
                                {sent.speaker}
                              </span>
                            )}
                            <div className="font-han text-sm font-bold text-ink leading-relaxed">
                              {sent.hanzi}
                            </div>
                            {sent.pinyin && (
                              <div className="pinyin-text text-[11px] text-seal font-medium leading-relaxed">
                                {sent.pinyin}
                              </div>
                            )}
                            {transcriptLevel === 'full' && sent.vi && (
                              <div className="text-xs text-muted leading-relaxed pt-0.5">
                                {sent.vi}
                              </div>
                            )}
                          </div>
                          <button
                            type="button"
                            title={isActiveSent ? 'Dừng phát' : `Nghe câu này ở tốc độ ${listenSpeed}`}
                            onClick={() => {
                              if (isActiveSent) {
                                stopSpeech();
                                return;
                              }
                              playSingleSentence(sent, sIdx, listenSpeed);
                            }}
                            className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition ${
                              isActiveSent
                                ? 'bg-seal border-seal text-white shadow-sm'
                                : 'bg-white border-black/10 text-celadon hover:border-celadon'
                            }`}
                          >
                            {isActiveSent ? (
                              <>
                                <Pause className="w-3.5 h-3.5" /> Dừng
                              </>
                            ) : (
                              <>
                                <Volume2 className="w-3.5 h-3.5" /> Nghe · {listenSpeed}
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    );
                  })}

                  {transcriptLevel === 'full' && (
                    <div className="pt-1 flex justify-end">
                      <button
                        type="button"
                        onClick={() =>
                          askCopilot(`Giải thích ngắn gọn các từ khóa và ngữ pháp trong bài nghe này: "${listenEx.audioText.slice(0, 260)}"`)
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-50 text-indigo-700 text-[11px] font-bold hover:bg-indigo-100"
                      >
                        <Sparkles className="w-3.5 h-3.5" /> Hỏi AI giải thích đoạn thoại này
                      </button>
                    </div>
                  )}
                </div>
              )}
                  </>
                );
              })()}
            </div>

            <div className="lg:col-span-6 luminous-card rounded-3xl p-4 sm:p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-extrabold text-ink">Câu hỏi nghe hiểu</h3>
                {savedListenIds[listenEx.id] && (
                  <span className="px-2.5 py-1 rounded-lg bg-celadon-soft text-celadon text-[11px] font-bold">
                    ✓ Đã lưu: {savedListenIds[listenEx.id].score}/{savedListenIds[listenEx.id].total} đúng
                  </span>
                )}
              </div>
              {(listenEx.questionsJson as any[]).map((q, idx) => {
                const chosen = listenPicked[idx];
                return (
                  <div key={idx} className="p-4 rounded-2xl bg-xuan border border-black/5">
                    <div className="text-xs font-bold text-ink mb-2.5 font-han whitespace-pre-line">
                      {q.q}
                    </div>
                    <div className="space-y-2">
                      {q.options.map((o: string, oIdx: number) => {
                        let cls = 'bg-white border-black/10 hover:border-seal';
                        if (chosen !== undefined) {
                          if (oIdx === q.answer)
                            cls = 'bg-celadon-soft border-celadon text-celadon font-bold';
                          else if (oIdx === chosen) cls = 'bg-seal-soft border-seal text-seal';
                        }
                        return (
                          <button
                            key={oIdx}
                            type="button"
                            onClick={() => handlePickListenOption(idx, oIdx)}
                            className={`w-full min-h-[44px] text-left px-3.5 py-2.5 rounded-xl border text-xs font-han ${cls}`}
                          >
                            {o}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* TAB 2: ĐỌC HIỂU + TRA TỪ TRỰC TIẾP THEO HSK                          */}
      {/* ==================================================================== */}
      {tab === 'reading' && readEx && (
        <div className="space-y-4">
          {/* Compact Reading Lesson Navigator */}
          <div className="luminous-card rounded-2xl p-2.5 sm:p-3 sm:px-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3">
            <div className="inline-flex w-full sm:w-auto p-1 rounded-xl bg-xuan border border-black/5 text-[10px] sm:text-[11px] font-bold">
              {(
                [
                  { id: 'ALL', label: 'Tất cả' },
                  { id: 'LESSON', label: 'Bài học' },
                  { id: 'EXAM', label: 'Đề thi HSK' }
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setReadSource(f.id)}
                  className={`flex-1 sm:flex-none px-2 sm:px-2.5 py-1.5 sm:py-1 rounded-lg text-center whitespace-nowrap transition ${
                    readSource === f.id ? 'bg-lacquer text-white' : 'text-muted hover:text-ink'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="flex w-full sm:w-auto sm:flex-1 min-w-0 items-center sm:justify-end gap-1.5 sm:gap-2">
              <button
                type="button"
                disabled={readIdx <= 0}
                onClick={() => selectReadByIndex(readIdx - 1)}
                className="p-1.5 sm:p-2 rounded-xl bg-white border border-black/10 text-ink disabled:opacity-40 hover:border-celadon shrink-0"
                title="Bài trước"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <select
                value={readEx.id}
                onChange={(e) => {
                  const foundIdx = levelReading.findIndex((x) => x.id === Number(e.target.value));
                  if (foundIdx >= 0) selectReadByIndex(foundIdx);
                }}
                className="flex-1 min-w-0 w-full sm:max-w-md px-2 sm:px-3 py-2 sm:py-1.5 rounded-xl bg-white border border-black/10 text-[11px] sm:text-xs font-bold text-ink truncate focus:outline-none focus:border-celadon"
              >
                {levelReading.map((ex, i) => (
                  <option key={ex.id} value={ex.id}>
                    Bài {i + 1}/{levelReading.length}: {ex.title}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={readIdx >= levelReading.length - 1}
                onClick={() => selectReadByIndex(readIdx + 1)}
                className="p-1.5 sm:p-2 rounded-xl bg-white border border-black/10 text-ink disabled:opacity-40 hover:border-celadon shrink-0"
                title="Bài tiếp"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="grid lg:grid-cols-12 gap-4 sm:gap-6 items-start">
            <div className="lg:col-span-7 luminous-card rounded-3xl p-4 sm:p-6 space-y-4 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="px-2.5 py-0.5 rounded-md bg-celadon-soft text-celadon text-[11px] font-bold">
                    HSK {readEx.hskLevel}
                  </span>
                  <h3 className="text-lg font-extrabold text-ink mt-1">{readEx.title}</h3>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      if (readingPlaying) {
                        stopSpeech();
                        return;
                      }
                      const fullText = (readEx.paragraphsJson as any[])
                        .map((p) => (p.tokens || []).map((t: any) => t.hanzi).join(''))
                        .join(' ');
                      setReadingPlaying(true);
                      speakChinese(fullText, 0.8, {
                        onEnd: () => setReadingPlaying(false)
                      });
                    }}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                      readingPlaying
                        ? 'bg-seal text-white'
                        : 'bg-celadon-soft text-celadon hover:opacity-90'
                    }`}
                  >
                    {readingPlaying ? <Pause className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                    {readingPlaying ? 'Dừng đọc' : 'Nghe bài đọc (0.8x)'}
                  </button>
                  <span className="text-[11px] text-muted bg-xuan px-2.5 py-1.5 rounded-xl border border-black/5">
                    Bấm bất kỳ từ nào để tra nghĩa
                  </span>
                </div>
              </div>

              <div className="space-y-4 leading-loose text-lg font-han bg-white p-4 sm:p-5 rounded-2xl gold-hairline">
                {(readEx.paragraphsJson as any[]).map((p, pIdx) => {
                  const paraText = (p.tokens || []).map((t: any) => t.hanzi).join('');
                  return (
                    <div key={pIdx} className="space-y-1.5 pb-3 last:pb-0 border-b last:border-b-0 border-black/5">
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() => speakChinese(paraText, 0.85)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-xuan hover:bg-celadon-soft text-[10px] font-sans font-bold text-muted hover:text-celadon transition"
                        >
                          <Volume2 className="w-3 h-3" /> Nghe đoạn {pIdx + 1}
                        </button>
                      </div>
                      <p className="flex flex-wrap items-end gap-y-2">
                        {p.tokens.map((t: any, tIdx: number) => {
                          const isPunct = /^[，。？！、；：“”‘’（）().,?!\s]+$/.test(t.hanzi || '');
                          if (isPunct) {
                            return (
                              <span key={tIdx} className="inline-flex flex-col items-center mx-0.5">
                                <span>{t.hanzi}</span>
                              </span>
                            );
                          }
                          return (
                            <button
                              key={tIdx}
                              type="button"
                              onClick={() => handleLookupAnyToken(t)}
                              className={`pinyin-scope inline-flex flex-col items-center mx-0.5 px-1 rounded-lg transition ${
                                t.lookup
                                  ? 'hover:bg-seal-soft border-b border-dashed border-seal/60'
                                  : 'hover:bg-gold-soft/70'
                              }`}
                            >
                              <span
                                className={`pinyin-text font-pinyin text-[10px] leading-none ${
                                  t.lookup ? 'text-seal' : 'text-muted'
                                }`}
                              >
                                {t.pinyin}
                              </span>
                              <span>{t.hanzi}</span>
                            </button>
                          );
                        })}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="lg:col-span-5 space-y-4">
              {(lookupWord || lookupLoading) && (
                <div className="luminous-card rounded-3xl p-5 gold-hairline space-y-2.5 fade-in">
                  {lookupLoading ? (
                    <div className="text-xs text-muted">Đang tra từ điển HSK...</div>
                  ) : (
                    <>
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-serifhan text-2xl font-bold text-ink">
                            {lookupWord.hanzi}
                          </span>
                          <span className="font-pinyin text-xs font-bold text-seal truncate">{lookupWord.pinyin}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            speakChinese(lookupWord.hanzi, 0.85);
                            notify(`Đang phát âm: "${lookupWord.hanzi}"`, 'success');
                          }}
                          className="p-2 rounded-xl bg-celadon-soft text-celadon shrink-0"
                        >
                          <Volume2 className="w-4 h-4" />
                        </button>
                      </div>
                      <div className="text-xs text-ink">
                        <span className="text-muted">({lookupWord.pos})</span> <b>{lookupWord.mean}</b>
                      </div>
                      {lookupWord.exampleHanzi && (
                        <div className="p-2.5 rounded-xl bg-xuan text-xs space-y-0.5">
                          <div className="font-han font-semibold text-ink">{lookupWord.exampleHanzi}</div>
                          {lookupWord.exampleVi && <div className="text-[11px] text-muted">{lookupWord.exampleVi}</div>}
                        </div>
                      )}
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          to={`/dictionary?q=${encodeURIComponent(lookupWord.hanzi)}`}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-celadon-soft text-celadon text-[11px] font-bold hover:bg-celadon hover:text-white transition"
                        >
                          Xem chiết tự &amp; nét viết
                        </Link>
                        <button
                          type="button"
                          onClick={() => askCopilot(`Giải thích cách dùng từ "${lookupWord.hanzi}" kèm 1 ví dụ ngắn.`)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-50 text-indigo-700 text-[11px] font-bold hover:bg-indigo-100"
                        >
                          <Sparkles className="w-3.5 h-3.5" /> Hỏi AI từ này
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )}

              <div className="luminous-card rounded-3xl p-4 sm:p-6 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-extrabold text-ink">Câu hỏi đọc hiểu</h3>
                  {savedReadIds[readEx.id] && (
                    <span className="px-2.5 py-1 rounded-lg bg-celadon-soft text-celadon text-[11px] font-bold">
                      ✓ Đã lưu: {savedReadIds[readEx.id].score}/{savedReadIds[readEx.id].total} đúng
                    </span>
                  )}
                </div>
                {(readEx.questionsJson as any[]).map((q, idx) => {
                  const chosen = readPicked[idx];
                  return (
                    <div key={idx} className="p-4 rounded-2xl bg-xuan border border-black/5">
                      <div className="text-xs font-bold text-ink mb-2.5 font-han whitespace-pre-line">
                        {q.q}
                      </div>
                      <div className="space-y-2">
                        {q.options.map((o: string, oIdx: number) => {
                          let cls = 'bg-white border-black/10 hover:border-seal';
                          if (chosen !== undefined) {
                            if (oIdx === q.answer)
                              cls = 'bg-celadon-soft border-celadon text-celadon font-bold';
                            else if (oIdx === chosen) cls = 'bg-seal-soft border-seal text-seal';
                          }
                          return (
                            <button
                              key={oIdx}
                              type="button"
                              onClick={() => handlePickReadOption(idx, oIdx)}
                              className={`w-full min-h-[44px] text-left px-3.5 py-2.5 sm:py-2 rounded-xl border text-xs font-han ${cls}`}
                            >
                              {o}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* TAB 3: LUYỆN NÓI CHUẨN HSK 3.0 (SPEAKING + MICRO + AI CHẤM)          */}
      {/* ==================================================================== */}
      {tab === 'speaking' && speakEx && (
        <div className="space-y-4">
          <div className="luminous-card rounded-2xl p-2.5 sm:p-3 sm:px-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3">
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              <span className="px-2 sm:px-2.5 py-1 rounded-lg ai-aura text-white text-[10px] sm:text-[11px] font-bold whitespace-nowrap">
                {speakEx.taskType}
              </span>
            </div>

            <div className="flex w-full sm:w-auto sm:flex-1 min-w-0 items-center sm:justify-end gap-1.5 sm:gap-2">
              <button
                type="button"
                disabled={speakIdx <= 0}
                onClick={() => selectSpeakByIndex(speakIdx - 1)}
                className="p-1.5 sm:p-2 rounded-xl bg-white border border-black/10 text-ink disabled:opacity-40 hover:border-seal shrink-0"
                title="Bài trước"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <select
                value={speakEx.id}
                onChange={(e) => {
                  const foundIdx = levelSpeaking.findIndex((x) => x.id === Number(e.target.value));
                  if (foundIdx >= 0) selectSpeakByIndex(foundIdx);
                }}
                className="flex-1 min-w-0 w-full sm:max-w-md px-2 sm:px-3 py-2 sm:py-1.5 rounded-xl bg-white border border-black/10 text-[11px] sm:text-xs font-bold text-ink truncate focus:outline-none focus:border-seal"
              >
                {levelSpeaking.map((s, i) => (
                  <option key={s.id} value={s.id}>
                    Bài {i + 1}/{levelSpeaking.length}: {s.title}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={speakIdx >= levelSpeaking.length - 1}
                onClick={() => selectSpeakByIndex(speakIdx + 1)}
                className="p-1.5 sm:p-2 rounded-xl bg-white border border-black/10 text-ink disabled:opacity-40 hover:border-seal shrink-0"
                title="Bài tiếp"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="grid lg:grid-cols-12 gap-4 sm:gap-6 items-start">
            <div className="lg:col-span-6 luminous-card rounded-3xl sm:rounded-[28px] p-4 sm:p-6 space-y-4 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-muted">
                  {speakEx.sampleAnswer?.trim() === speakEx.promptHanzi?.trim()
                    ? 'Câu cần đọc chuẩn thanh điệu'
                    : 'Đề bài hội thoại'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    speakChinese(speakEx.sampleAnswer || speakEx.promptHanzi, 0.85);
                    notify('Đang phát mẫu phát âm...', 'success');
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-celadon-soft text-celadon text-xs font-bold hover:opacity-90"
                >
                  <Volume2 className="w-3.5 h-3.5" /> Nghe đọc mẫu
                </button>
              </div>

              <div className="pinyin-scope p-4 rounded-2xl bg-xuan border border-black/5 space-y-1.5">
                <div className="font-han text-lg font-extrabold text-ink leading-relaxed">
                  {speakEx.promptHanzi}
                </div>
                {speakEx.promptPinyin && (
                  <div className="pinyin-text text-xs text-seal font-semibold">
                    {speakEx.promptPinyin}
                  </div>
                )}
                <div className="text-xs text-muted">{speakEx.promptVi}</div>
              </div>

              <div className="p-3 rounded-xl bg-gold-soft/60 border border-gold/25 text-xs text-ink">
                <b>Mẹo luyện nói:</b> {speakEx.tips}
              </div>

              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={toggleRecording}
                    className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold shadow-sm transition ${
                      isRecording
                        ? 'bg-seal text-white animate-pulse'
                        : 'bg-lacquer text-white hover:opacity-90'
                    }`}
                  >
                    {isRecording ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4 text-amber-300" />}
                    {isRecording ? 'Đang nghe giọng nói (Bấm dừng)...' : 'Bấm để thu âm trả lời'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSpeakTranscript(speakEx.sampleAnswer)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-black/10 text-[11px] font-bold text-muted hover:text-ink"
                  >
                    <Wand2 className="w-3 h-3" /> Điền mẫu để thử
                  </button>
                </div>

                <textarea
                  rows={4}
                  value={speakTranscript}
                  onChange={(e) => setSpeakTranscript(e.target.value)}
                  placeholder='Nhấn "Bấm để thu âm trả lời" để thu giọng nói tiếng Trung, hoặc gõ trực tiếp tại đây...'
                  className="w-full p-4 rounded-2xl border border-black/10 bg-white font-han text-base focus:outline-none focus:border-seal"
                />

                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={speakGrading}
                    onClick={handleGradeSpeaking}
                    className="w-full sm:w-auto min-h-[44px] justify-center px-4 py-2.5 rounded-xl ai-aura text-white text-xs font-bold shadow-md inline-flex items-center gap-2 disabled:opacity-60"
                  >
                    <Sparkles className="w-4 h-4" />
                    {speakGrading ? 'AI đang chấm...' : 'Chấm điểm Nói AI'}
                  </button>
                </div>
              </div>
            </div>

            <div className="lg:col-span-6 ai-border-card rounded-3xl sm:rounded-[28px] p-4 sm:p-6">
              {speakResult ? (
                <div className="space-y-4 fade-in">
                  <div className="flex items-center justify-between pb-3 border-b border-black/5">
                    <div>
                      <div className="text-sm font-extrabold text-ink">Kết quả đánh giá phát âm AI</div>
                      <div className="text-[11px] text-muted">
                        {speakResult.isFallback ? 'Đánh giá nhanh theo từ khóa' : 'Chấm điểm bởi Gia sư AI'}
                      </div>
                    </div>
                    <ProgressRingSvg
                      pct={speakResult.scoreOverall * 10}
                      valueLabel={String(speakResult.scoreOverall)}
                      subLabel="/ 10 điểm"
                      color="#0D9488"
                      track="rgba(13,148,136,0.14)"
                      textColor="#14161F"
                    />
                  </div>

                  <div className="grid grid-cols-3 gap-2.5 text-center">
                    <div className="p-3 rounded-2xl bg-xuan">
                      <div className="text-[11px] text-muted">Phát âm</div>
                      <div className="font-mono font-extrabold text-base text-ink">
                        {speakResult.scorePronunciation}
                      </div>
                    </div>
                    <div className="p-3 rounded-2xl bg-xuan">
                      <div className="text-[11px] text-muted">Lưu loát</div>
                      <div className="font-mono font-extrabold text-base text-ink">
                        {speakResult.scoreFluency}
                      </div>
                    </div>
                    <div className="p-3 rounded-2xl bg-xuan">
                      <div className="text-[11px] text-muted">Ngữ pháp</div>
                      <div className="font-mono font-extrabold text-base text-ink">
                        {speakResult.scoreGrammar}
                      </div>
                    </div>
                  </div>

                  <div className="p-4 rounded-2xl bg-white border border-black/10 text-xs text-ink leading-relaxed">
                    <b>Nhận xét:</b> {speakResult.feedback}
                  </div>

                  <div className="pinyin-scope p-4 rounded-2xl bg-celadon-soft/70 border border-celadon/25 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-extrabold text-celadon">Câu trả lời gợi ý tự nhiên hơn:</span>
                      <button
                        type="button"
                        onClick={() => speakChinese(speakResult.improvedAnswer, 0.85)}
                        className="inline-flex items-center gap-1 text-celadon font-bold"
                      >
                        <Volume2 className="w-3.5 h-3.5" /> Nghe
                      </button>
                    </div>
                    <div className="font-han text-sm text-ink font-semibold">{speakResult.improvedAnswer}</div>
                    {speakResult.improvedPinyin && (
                      <div className="pinyin-text text-seal font-medium">{speakResult.improvedPinyin}</div>
                    )}
                    <div className="text-muted">{speakEx.sampleVi}</div>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      askCopilot(
                        `Nhận xét chi tiết và sửa cách diễn đạt câu Nói HSK ${speakEx.hskLevel}: "${speakTranscript}" (Đề bài: "${speakEx.promptHanzi}")`
                      )
                    }
                    className="w-full py-2.5 rounded-xl bg-white border border-black/10 hover:border-seal text-xs font-bold text-indigo-600 flex items-center justify-center gap-1.5"
                  >
                    <Sparkles className="w-3.5 h-3.5" /> Hỏi sâu hơn với AI Copilot
                  </button>
                </div>
              ) : (
                <div className="min-h-[280px] flex flex-col items-center justify-center text-center p-5 space-y-3">
                  <div className="w-12 h-12 rounded-full ai-aura text-white flex items-center justify-center shadow-lg">
                    <Mic className="w-5 h-5" />
                  </div>
                  <div className="text-sm font-extrabold text-ink">
                    Sẵn sàng chấm phát âm AI
                  </div>
                  <p className="text-xs text-muted max-w-xs leading-relaxed">
                    1. Bấm <b>"Nghe đọc mẫu"</b> để nắm thanh điệu.<br />
                    2. Bấm <b>"Bấm để thu âm trả lời"</b> và đọc to.<br />
                    3. Chọn <b>"Chấm điểm Nói AI"</b> để xem điểm Phát âm, Lưu loát &amp; Ngữ pháp.
                  </p>
                  {speakEx.sampleAnswer &&
                    speakEx.sampleAnswer.trim() !== speakEx.promptHanzi?.trim() && (
                      <div className="pinyin-scope w-full text-left p-3.5 rounded-2xl bg-xuan border border-black/5 text-xs space-y-1">
                        <div className="font-bold text-gold">Gợi ý câu trả lời tham khảo:</div>
                        <div className="font-han font-semibold text-ink">{speakEx.sampleAnswer}</div>
                        {speakEx.samplePinyin && (
                          <div className="pinyin-text text-seal">{speakEx.samplePinyin}</div>
                        )}
                        <div className="text-muted">{speakEx.sampleVi}</div>
                      </div>
                    )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* TAB 4: VIẾT & AI CHẤM BÀI THEO HSK                                   */}
      {/* ==================================================================== */}
      {tab === 'writing' && (
        <div className="space-y-4">
          {/* Compact Writing Prompt Navigator */}
          <div className="luminous-card rounded-2xl p-2.5 sm:p-3 sm:px-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3">
            <div className="inline-flex w-full sm:w-auto p-1 rounded-xl bg-xuan border border-black/5 text-[10px] sm:text-[11px] font-bold">
              {(
                [
                  { id: 'ALL', label: 'Tất cả' },
                  { id: 'LESSON', label: 'Bài học' },
                  { id: 'EXAM', label: 'Đề thi HSK' }
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setWriteSource(f.id)}
                  className={`flex-1 sm:flex-none px-2 sm:px-2.5 py-1.5 sm:py-1 rounded-lg text-center whitespace-nowrap transition ${
                    writeSource === f.id ? 'bg-lacquer text-white' : 'text-muted hover:text-ink'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            {activePrompt && (
              <div className="flex w-full sm:w-auto sm:flex-1 min-w-0 items-center sm:justify-end gap-1.5 sm:gap-2">
                <button
                  type="button"
                  disabled={promptIdx <= 0}
                  onClick={() => selectPromptByIndex(promptIdx - 1)}
                  className="p-1.5 sm:p-2 rounded-xl bg-white border border-black/10 text-ink disabled:opacity-40 hover:border-seal shrink-0"
                  title="Đề trước"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <select
                  value={activePrompt.id}
                  onChange={(e) => {
                    const foundIdx = levelPrompts.findIndex(
                      (p) => p.id === Number(e.target.value)
                    );
                    if (foundIdx >= 0) selectPromptByIndex(foundIdx);
                  }}
                  className="flex-1 min-w-0 w-full sm:max-w-md px-2 sm:px-3 py-2 sm:py-1.5 rounded-xl bg-white border border-black/10 text-[11px] sm:text-xs font-bold text-ink truncate focus:outline-none focus:border-seal"
                >
                  {levelPrompts.map((p, i) => (
                    <option key={p.id} value={p.id}>
                      Đề {i + 1}/{levelPrompts.length}: {p.title}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={promptIdx >= levelPrompts.length - 1}
                  onClick={() => selectPromptByIndex(promptIdx + 1)}
                  className="p-1.5 sm:p-2 rounded-xl bg-white border border-black/10 text-ink disabled:opacity-40 hover:border-seal shrink-0"
                  title="Đề tiếp"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>

          <div className="grid lg:grid-cols-12 gap-4 sm:gap-6 items-start">
            <div className="lg:col-span-6 luminous-card rounded-3xl sm:rounded-[28px] p-4 sm:p-6 space-y-4 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="px-2.5 py-1 rounded-md ai-aura text-white text-[10px] font-bold uppercase">
                  Đề viết HSK {activePrompt?.hskLevel || selectedHsk}
                </span>
                {activePrompt?.sampleHint && (
                  <button
                    type="button"
                    onClick={() => setWritingText(activePrompt.sampleHint)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-gold-soft text-gold text-[11px] font-bold hover:opacity-85"
                  >
                    <Wand2 className="w-3 h-3" /> Dùng bài mẫu
                  </button>
                )}
              </div>

              <h3 className="text-sm sm:text-base font-extrabold text-ink leading-snug font-han break-words">
                {activePrompt?.instruction || 'Viết đoạn văn tiếng Trung theo chủ đề.'}
              </h3>

              <div className="flex p-1 bg-xuan rounded-xl border border-black/5 gap-1">
                <button
                  type="button"
                  onClick={() => setInputMode('keyboard')}
                  className={`flex-1 py-2 px-2 sm:px-3 rounded-lg text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 sm:gap-1.5 transition ${
                    inputMode === 'keyboard'
                      ? 'bg-white text-ink shadow-sm'
                      : 'text-muted hover:text-ink'
                  }`}
                >
                  <Keyboard className="w-3.5 h-3.5 shrink-0" />
                  <span className="sm:hidden">Bấm máy</span>
                  <span className="hidden sm:inline">Bấm máy (Bàn phím)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setInputMode('handwrite')}
                  className={`flex-1 py-2 px-2 sm:px-3 rounded-lg text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 sm:gap-1.5 transition ${
                    inputMode === 'handwrite'
                      ? 'bg-white text-seal shadow-sm'
                      : 'text-muted hover:text-ink'
                  }`}
                >
                  <PenTool className="w-3.5 h-3.5 shrink-0" />
                  <span className="sm:hidden">Vẽ tay</span>
                  <span className="hidden sm:inline">Vẽ trực tiếp trên máy</span>
                </button>
              </div>

              {inputMode === 'keyboard' ? (
                <textarea
                  rows={7}
                  value={writingText}
                  onChange={(e) => setWritingText(e.target.value)}
                  className="w-full p-4 rounded-2xl border border-black/10 bg-white font-han text-base focus:outline-none focus:border-seal"
                />
              ) : (
                <div className="space-y-3 fade-in">
                  <div className="p-3 rounded-2xl bg-xuan border border-black/5">
                    <div className="flex items-center justify-between text-[11px] text-muted mb-1.5">
                      <span>Bài viết hiện tại (sửa hoặc ghép chữ vừa vẽ):</span>
                      <div className="flex gap-1">
                        <button
                          type="button"
                          onClick={() => setWritingText((t) => `${t}，`)}
                          className="px-2 py-0.5 rounded bg-white border border-black/10 font-han"
                        >
                          ，
                        </button>
                        <button
                          type="button"
                          onClick={() => setWritingText((t) => `${t}。`)}
                          className="px-2 py-0.5 rounded bg-white border border-black/10 font-han"
                        >
                          。
                        </button>
                        <button
                          type="button"
                          onClick={() => setWritingText((t) => t.slice(0, -1))}
                          className="px-2 py-0.5 rounded bg-white border border-black/10 hover:text-seal"
                        >
                          ⌫
                        </button>
                      </div>
                    </div>
                    <textarea
                      rows={2}
                      value={writingText}
                      onChange={(e) => setWritingText(e.target.value)}
                      className="w-full p-2.5 rounded-xl border border-black/10 bg-white font-han text-sm focus:outline-none focus:border-seal"
                    />
                  </div>

                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => setHandwriteMode('char')}
                      className={`flex-1 sm:flex-none px-2.5 py-2 sm:py-1.5 rounded-lg text-[11px] font-bold text-center ${
                        handwriteMode === 'char'
                          ? 'bg-seal-soft text-seal border border-seal/30'
                          : 'bg-white border border-black/10 text-muted'
                      }`}
                    >
                      <span className="sm:hidden">Vẽ từng chữ</span>
                      <span className="hidden sm:inline">Vẽ từng chữ (Nhận diện)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setHandwriteMode('freeboard')}
                      className={`flex-1 sm:flex-none px-2.5 py-2 sm:py-1.5 rounded-lg text-[11px] font-bold text-center ${
                        handwriteMode === 'freeboard'
                          ? 'bg-seal-soft text-seal border border-seal/30'
                          : 'bg-white border border-black/10 text-muted'
                      }`}
                    >
                      <span className="sm:hidden">Bảng vẽ tự do (AI)</span>
                      <span className="hidden sm:inline">Bảng vẽ tự do (AI nhận diện chữ viết tay)</span>
                    </button>
                  </div>

                  <HandwritingPad
                    mode={handwriteMode}
                    onInsertChar={(ch) => setWritingText((t) => `${t}${ch}`)}
                    onImageChange={setHandwriteImage}
                  />
                </div>
              )}

              {/* Starter sentence connectors for beginners */}
              <div className="space-y-1.5">
                <div className="text-[11px] font-bold text-muted">Gợi ý khung câu mở đầu (bấm để chèn nhanh):</div>
                <div className="flex flex-wrap gap-1.5">
                  {(WRITING_CONNECTORS[activePrompt?.hskLevel || selectedHsk || 2] || WRITING_CONNECTORS[2]).map((c) => (
                    <button
                      key={c.hanzi}
                      type="button"
                      onClick={() => setWritingText((t) => (t ? `${t}${t.endsWith('。') ? '' : ' '}${c.hanzi.replace(/…/g, '')}` : c.hanzi.replace(/…/g, '')))}
                      className="px-2.5 py-1 rounded-lg bg-xuan border border-black/10 hover:border-seal text-[11px] text-ink transition"
                      title={c.hint}
                    >
                      <span className="font-han font-bold">{c.hanzi}</span>{' '}
                      <span className="text-muted text-[10px]">({c.hint})</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs text-muted">
                    Độ dài: <b>{writingText.length}</b> ký tự
                  </span>
                  {writingText.trim().length > 0 && (
                    <button
                      type="button"
                      onClick={() => speakChinese(writingText, 0.85)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-celadon-soft text-celadon text-[11px] font-bold hover:opacity-90"
                    >
                      <Volume2 className="w-3.5 h-3.5" /> Nghe bài mình viết
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  disabled={grading}
                  onClick={handleGrade}
                  className="w-full sm:w-auto min-h-[44px] justify-center px-4 py-2.5 rounded-xl ai-aura text-white text-xs font-bold shadow-md flex items-center gap-2 disabled:opacity-60"
                >
                  <Sparkles className="w-4 h-4" />{' '}
                  {grading ? 'AI đang chấm...' : 'Nộp bài để AI chấm & sửa lỗi'}
                </button>
              </div>
            </div>

            <div className="lg:col-span-6 ai-border-card rounded-3xl sm:rounded-[28px] p-4 sm:p-6">
              {gradeResult ? (
                <div className="space-y-4 fade-in">
                  <div className="flex items-center justify-between pb-3 border-b border-black/5">
                    <div>
                      <div className="text-sm font-extrabold text-ink">Bảng điểm chấm viết AI</div>
                      <div className="text-[11px] text-muted">
                        {gradeResult.isFallback
                          ? 'Đánh giá nhanh tự động'
                          : 'Chấm điểm bởi Gia sư AI'}
                      </div>
                    </div>
                    <ProgressRingSvg
                      pct={gradeResult.scoreOverall * 10}
                      valueLabel={String(gradeResult.scoreOverall)}
                      subLabel="/ 10 điểm"
                      color="#0D9488"
                      track="rgba(13,148,136,0.14)"
                      textColor="#14161F"
                    />
                  </div>

                  <div className="grid grid-cols-3 gap-2.5 text-center">
                    <div className="p-3 rounded-2xl bg-xuan">
                      <div className="text-[11px] text-muted">Ngữ pháp</div>
                      <div className="font-mono font-extrabold text-base text-ink">
                        {gradeResult.scoreGrammar}
                      </div>
                    </div>
                    <div className="p-3 rounded-2xl bg-xuan">
                      <div className="text-[11px] text-muted">Từ vựng</div>
                      <div className="font-mono font-extrabold text-base text-ink">
                        {gradeResult.scoreVocab}
                      </div>
                    </div>
                    <div className="p-3 rounded-2xl bg-xuan">
                      <div className="text-[11px] text-muted">Mạch lạc</div>
                      <div className="font-mono font-extrabold text-base text-ink">
                        {gradeResult.scoreCoherence}
                      </div>
                    </div>
                  </div>

                  {gradeResult.errors?.length > 0 && (
                    <div className="p-4 rounded-2xl bg-seal-soft/70 border border-seal/20 space-y-2 text-xs">
                      <div className="font-extrabold text-seal">Góp ý sửa lỗi:</div>
                      {gradeResult.errors.map((er: any, idx: number) => (
                        <div key={idx} className="space-y-0.5">
                          <div>
                            ❌ <span className="font-han line-through">{er.original}</span> → ✅{' '}
                            <span className="font-han font-bold text-celadon">{er.corrected}</span>
                          </div>
                          <div className="text-muted">{er.explain}</div>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="p-4 rounded-2xl bg-celadon-soft/70 border border-celadon/25 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-extrabold text-celadon">Phiên bản gợi ý tự nhiên hơn:</span>
                      <button
                        type="button"
                        onClick={() => speakChinese(gradeResult.improvedVersion, 0.85)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-celadon/30 text-celadon text-[11px] font-bold hover:bg-celadon hover:text-white transition"
                      >
                        <Volume2 className="w-3.5 h-3.5" /> Nghe bài mẫu
                      </button>
                    </div>
                    <div className="font-han text-sm text-ink font-semibold leading-relaxed">
                      {gradeResult.improvedVersion}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="min-h-[300px] flex flex-col items-center justify-center text-center p-6">
                  <div className="w-14 h-14 rounded-full ai-aura text-white flex items-center justify-center mb-3 shadow-lg">
                    <Sparkles className="w-6 h-6" />
                  </div>
                  <div className="text-sm font-extrabold text-ink mb-1">
                    AI Sẵn sàng chấm bài HSK {selectedHsk}
                  </div>
                  <p className="text-xs text-muted max-w-xs">
                    Gõ phím hoặc vẽ trực tiếp bên trái rồi bấm{' '}
                    <b>"Nộp bài để AI chấm &amp; sửa lỗi"</b> để nhận phân tích chi tiết và lưu vào lịch sử học tập.
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* TAB 4: TẬP VIẾT NÉT (米字格) THEO HSK                                 */}
      {/* ==================================================================== */}
      {tab === 'stroke' && <StrokePracticePad hskLevel={selectedHsk} />}
    </Layout>
  );
}
