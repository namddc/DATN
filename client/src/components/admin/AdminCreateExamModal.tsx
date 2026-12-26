import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  Award,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FileSpreadsheet,
  FileText,
  FileUp,
  Loader2,
  Sparkles,
  Trash2,
  Volume2,
  X
} from 'lucide-react';
import { apiFetch } from '../../lib/api';

export interface CanonicalExamQuestion {
  orderIndex: number;
  part: string;
  questionType: 'choice' | 'writing' | 'speaking';
  prompt: string;
  audioText: string | null;
  audioUrl: string | null;
  imageUrl: string | null;
  pinyin: string | null;
  options: string[];
  optionImages: Array<string | null> | null;
  correctIndex: number;
  answerText: string | null;
  explain: string;
}

interface NormalizedExamPreview {
  title: string;
  level: number;
  durationMin: number;
  description: string;
  questions: CanonicalExamQuestion[];
  availableExams?: Array<{ index: number; title: string; level: number; questionCount: number }>;
  selectedExamIndex?: number;
  report: {
    sourceFormat: string;
    parserUsed: 'structured' | 'text-rules' | 'ai-assisted';
    totalQuestions: number;
    byPart: Record<string, number>;
    appliedFixes: string[];
    warnings: string[];
  };
}

const HSK_STANDARD_DURATION: Record<number, number> = {
  1: 40,
  2: 55,
  3: 95,
  4: 105,
  5: 120,
  6: 135
};

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Không thể đọc dữ liệu file từ máy tính.'));
    reader.readAsDataURL(file);
  });
}

function downloadTemplate(kind: 'txt' | 'csv' | 'json') {
  const filename =
    kind === 'json'
      ? 'mau-bo-de-hsk30.json'
      : kind === 'csv'
      ? 'mau-bo-de-hsk30.csv'
      : 'mau-bo-de-hsk30.txt';

  const content =
    kind === 'json'
      ? JSON.stringify(
          {
            title: 'Đề thi thử mô phỏng HSK 3.0 — Cấp độ 2 (Bộ mẫu)',
            level: 2,
            durationMin: 55,
            description: 'Bộ đề chuẩn HSK 3.0 gồm Nghe hiểu, Đọc hiểu và Viết.',
            questions: [
              {
                part: 'Nghe hiểu',
                questionType: 'choice',
                prompt: '听对话，选择正确答案\n女的周末打算去哪儿？',
                audioText: '男：周末你打算去哪儿？女：我想去图书馆看书。',
                pinyin: 'Nán: Zhōumò nǐ dǎsuàn qù nǎr? Nǚ: Wǒ xiǎng qù túshūguǎn kànshū.',
                options: ['A. 医院', 'B. 图书馆', 'C. 商店', 'D. 学校'],
                correctIndex: 1,
                explain: 'Người nữ nói "我想去图书馆看书" (muốn đi thư viện đọc sách).'
              },
              {
                part: 'Đọc hiểu',
                questionType: 'choice',
                prompt: '他每天早上七点起床，然后去公园跑步。问：他早上做什么？',
                pinyin: 'Tā měitiān zǎoshang qī diǎn qǐchuáng, ránhòu qù gōngyuán pǎobù.',
                options: ['A. 去公司上班', 'B. 在家睡觉', 'C. 去公园跑步', 'D. 去超市买菜'],
                correctIndex: 2,
                explain: 'Đoạn văn nêu rõ "然后去公园跑步" (sau đó đi công viên chạy bộ).'
              },
              {
                part: 'Viết · 看拼音写汉字',
                questionType: 'writing',
                prompt: '请根据拼音写出汉字：我每天早上 hē(   ) 牛奶。',
                answerText: '喝',
                explain: 'Phiên âm "hē" trong "hē niúnǎi" (uống sữa) là chữ 喝.'
              }
            ]
          },
          null,
          2
        )
      : kind === 'csv'
      ? [
          'part,questionType,prompt,pinyin,audioText,optionA,optionB,optionC,optionD,correctIndex,answerText,explain',
          '"Nghe hiểu",choice,"听对话，选择正确答案：女的周末打算去哪儿？","Nán: Zhōumò nǐ dǎsuàn qù nǎr? Nǚ: Wǒ xiǎng qù túshūguǎn kànshū.","男：周末你打算去哪儿？女：我想去图书馆看书。","A. 医院","B. 图书馆","C. 商店","D. 学校",B,"","Người nữ nói muốn đi thư viện đọc sách."',
          '"Đọc hiểu",choice,"他每天早上七点起床，然后去公园跑步。问：他早上做什么？","Tā měitiān zǎoshang qī diǎn qǐchuáng, ránhòu qù gōngyuán pǎobù.","","A. 去公司上班","B. 在家睡觉","C. 去公园跑步","D. 去超市买菜",C,"","Đoạn văn nêu rõ anh ấy đi công viên chạy bộ."',
          '"Viết · 看拼音写汉字",writing,"请根据拼音写出汉字：我每天早上 hē(   ) 牛奶。","","","","","","","",0,"喝","Phiên âm hē là chữ 喝 (uống)."'
        ].join('\n')
      : [
          'Đề thi thử mô phỏng HSK 3.0 — Cấp độ 2 (Bộ mẫu)',
          'Thời lượng: 55 phút',
          '',
          '一、听力 (Nghe hiểu)',
          '1. 听对话，女的周末打算去哪儿？',
          'Audio: 男：周末你打算去哪儿？女：我想去图书馆看书。',
          'A. 医院',
          'B. 图书馆',
          'C. 商店',
          'D. 学校',
          'Đáp án: B',
          'Giải thích: Người nữ nói muốn đi thư viện đọc sách.',
          '',
          '二、阅读 (Đọc hiểu)',
          '2. 他每天早上七点起床，然后去公园跑步。问：他早上做什么？',
          'A. 去公司上班   B. 在家睡觉   C. 去公园跑步   D. 去超市买菜',
          'Đáp án: C',
          'Giải thích: Đoạn văn nêu rõ "然后去公园跑步".',
          '',
          '三、书写 (Viết)',
          '3. 请根据拼音写出汉字：我每天早上 hē(   ) 牛奶。',
          'Đáp án: 喝',
          'Giải thích: hē (uống) viết là 喝.'
        ].join('\n');

  const mime =
    kind === 'json'
      ? 'application/json;charset=utf-8'
      : kind === 'csv'
      ? 'text/csv;charset=utf-8'
      : 'text/plain;charset=utf-8';
  const blob = new Blob(['\uFEFF' + content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function AdminCreateExamModal({
  onClose,
  onCreated,
  notify
}: {
  onClose: () => void;
  onCreated: () => Promise<void> | void;
  notify: (msg: string, type?: 'success' | 'info' | 'warn' | 'ai') => void;
}) {
  const [title, setTitle] = useState('');
  const [level, setLevel] = useState(2);
  const [durationMin, setDurationMin] = useState(55);
  const [description, setDescription] = useState(
    'Đề thi thử mô phỏng theo cấu trúc HSK 3.0 (Nghe - Đọc - Viết - Nói).'
  );

  // Uploaded file & normalized canonical exam state
  const [fileName, setFileName] = useState('');
  const [cachedFileBase64, setCachedFileBase64] = useState('');
  const [preview, setPreview] = useState<NormalizedExamPreview | null>(null);
  const [questions, setQuestions] = useState<CanonicalExamQuestion[]>([]);
  const [showAllQuestions, setShowAllQuestions] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const runServerParse = async (name: string, base64: string, examIndex?: number) => {
    setParsing(true);
    setParseError(null);
    try {
      const res = await apiFetch<{ preview: NormalizedExamPreview }>('/admin/exams/parse-file', {
        method: 'POST',
        body: JSON.stringify({
          fileName: name,
          fileBase64: base64,
          ...(examIndex !== undefined ? { examIndex } : {})
        })
      });
      const p = res.preview;
      setFileName(name);
      setCachedFileBase64(base64);
      setPreview(p);
      setQuestions(p.questions);
      setTitle(p.title);
      setLevel(p.level);
      setDurationMin(p.durationMin);
      setDescription(p.description);
      setShowAllQuestions(false);
    } catch (err: any) {
      setPreview(null);
      setQuestions([]);
      setParseError(err?.message || 'Không thể phân tích và chuẩn hóa file bộ đề này.');
    } finally {
      setParsing(false);
    }
  };

  const handleSelectFile = async (file: File) => {
    setParseError(null);
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    const allowed = ['docx', 'pdf', 'xlsx', 'xls', 'csv', 'json', 'txt', 'md'];
    if (!allowed.includes(ext)) {
      setParseError(
        `Định dạng ".${ext || '?'}" chưa được hỗ trợ. Hãy chọn file Word (.docx), PDF (.pdf), Excel (.xlsx/.xls), CSV, JSON hoặc TXT.`
      );
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setParseError('File vượt quá dung lượng tối đa 10 MB.');
      return;
    }

    try {
      const base64 = await readFileAsBase64(file);
      await runServerParse(file.name, base64);
    } catch (err: any) {
      setParseError(err?.message || 'Không thể đọc file từ máy tính.');
    }
  };

  const handleRemoveQuestion = (idx: number) => {
    setQuestions((prev) =>
      prev.filter((_, i) => i !== idx).map((q, newIdx) => ({ ...q, orderIndex: newIdx + 1 }))
    );
  };

  const handleLevelChange = (nextLv: number) => {
    setLevel(nextLv);
    if (HSK_STANDARD_DURATION[nextLv]) {
      setDurationMin(HSK_STANDARD_DURATION[nextLv]);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (questions.length === 0) {
      notify('Vui lòng chọn file bộ đề từ máy để hệ thống chuẩn hóa trước khi tạo.', 'warn');
      return;
    }
    if (!title.trim() || title.trim().length < 3) {
      notify('Vui lòng nhập tên bộ đề (tối thiểu 3 ký tự).', 'warn');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch<{ exam: any; importedCount: number }>('/admin/exams/import', {
        method: 'POST',
        body: JSON.stringify({
          level: Number(level),
          title: title.trim(),
          durationMin: Number(durationMin) || HSK_STANDARD_DURATION[level] || 55,
          description: description.trim(),
          questions
        })
      });
      notify(
        `Đã chuẩn hóa & tạo bộ đề "${title.trim()}" (${res.importedCount} câu chuẩn HSK 3.0)!`,
        'success'
      );
      await onCreated();
      onClose();
    } catch (err: any) {
      notify(err?.message || 'Không thể lưu bộ đề thi.', 'warn');
    } finally {
      setSubmitting(false);
    }
  };

  const partSummary = questions.reduce<Record<string, number>>((acc, q) => {
    acc[q.part] = (acc[q.part] || 0) + 1;
    return acc;
  }, {});

  const visibleQuestions = showAllQuestions ? questions : questions.slice(0, 4);

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting && !parsing) onClose();
      }}
      className="fixed inset-0 z-50 bg-lacquer/55 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
    >
      <form
        onSubmit={handleSubmit}
        className="bg-white w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-3xl p-5 sm:p-6 space-y-4 text-xs shadow-2xl border border-black/10 fade-in"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="font-extrabold text-base text-ink flex items-center gap-2">
              <Award className="w-4 h-4 text-seal" />
              Tạo Bộ đề HSK mới
            </h3>
            <p className="text-[11px] text-muted mt-0.5">
              Tải bộ đề có sẵn lên — hệ thống tự động đọc &amp; ép về đúng định dạng chuẩn HSK 3.0 đang dùng.
            </p>
          </div>
          <button
            type="button"
            disabled={submitting || parsing}
            onClick={onClose}
            className="p-1.5 rounded-xl hover:bg-black/5 text-muted shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Direct File Upload Dropzone */}
        <input
          ref={fileInputRef}
          type="file"
          accept=".docx,.pdf,.xlsx,.xls,.csv,.json,.txt,.md"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void handleSelectFile(f);
            e.target.value = '';
          }}
        />

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragActive(false);
            const f = e.dataTransfer.files?.[0];
            if (f && !parsing) void handleSelectFile(f);
          }}
          onClick={() => {
            if (!parsing) fileInputRef.current?.click();
          }}
          className={`cursor-pointer rounded-2xl border-2 border-dashed p-5 text-center transition space-y-2 ${
            parsing
              ? 'border-indigo-400 bg-indigo-50/60 cursor-wait'
              : dragActive
              ? 'border-seal bg-seal-soft/50'
              : questions.length > 0
              ? 'border-celadon/50 bg-celadon-soft/25 hover:bg-celadon-soft/35'
              : 'border-black/15 bg-xuan/70 hover:border-seal/50 hover:bg-white'
          }`}
        >
          <div className="w-11 h-11 mx-auto rounded-2xl bg-white border border-black/10 flex items-center justify-center text-seal shadow-sm">
            {parsing ? (
              <Loader2 className="w-5 h-5 text-indigo-600 animate-spin" />
            ) : questions.length > 0 ? (
              <CheckCircle2 className="w-5 h-5 text-celadon" />
            ) : (
              <FileUp className="w-5 h-5" />
            )}
          </div>

          {parsing ? (
            <div className="space-y-1">
              <div className="font-extrabold text-indigo-700 text-xs">
                Đang đọc &amp; ép chuẩn định dạng bộ đề HSK 3.0...
              </div>
              <div className="text-[11px] text-muted">
                Tự tách phần Nghe – Đọc – Viết – Nói, chuẩn hóa đáp án A/B/C/D và Pinyin
              </div>
            </div>
          ) : questions.length > 0 ? (
            <div className="space-y-1">
              <div className="font-extrabold text-ink text-xs">{fileName}</div>
              <div className="text-[11px] text-celadon font-bold">
                Đã ép chuẩn thành công {questions.length} câu hỏi ({preview?.report.sourceFormat}) · Bấm để đổi file khác
              </div>
            </div>
          ) : (
            <div className="space-y-1.5">
              <div className="font-extrabold text-ink text-xs">
                Chọn hoặc kéo thả bộ đề có sẵn từ máy tính
              </div>
              <div className="flex flex-wrap items-center justify-center gap-1 pt-0.5">
                {['Word .docx', 'PDF .pdf', 'Excel .xlsx', 'CSV', 'JSON', 'TXT'].map((fmt) => (
                  <span
                    key={fmt}
                    className="px-2 py-0.5 rounded-md bg-white border border-black/10 text-[10px] font-bold text-ink"
                  >
                    {fmt}
                  </span>
                ))}
              </div>
              <div className="text-[11px] text-muted">
                Tối đa 10 MB · 200 câu hỏi / đề · Tự động chuẩn hóa giống 100% bộ đề mẫu HSK 3.0
              </div>
            </div>
          )}
        </div>

        {/* Multi-Exam Selector (when uploading a combined JSON bank like hsk1-5-exams.json) */}
        {preview?.availableExams && preview.availableExams.length > 1 && (
          <div className="p-3 rounded-2xl bg-indigo-50/70 border border-indigo-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-indigo-800">
              File này chứa {preview.availableExams.length} bộ đề — chọn đề muốn nhập:
            </span>
            <select
              value={preview.selectedExamIndex ?? 0}
              disabled={parsing}
              onChange={(e) => {
                const idx = Number(e.target.value);
                if (cachedFileBase64) void runServerParse(fileName, cachedFileBase64, idx);
              }}
              className="px-3 py-1.5 rounded-xl bg-white border border-indigo-200 text-xs font-bold text-ink focus:outline-none focus:border-indigo-500"
            >
              {preview.availableExams.map((ex) => (
                <option key={ex.index} value={ex.index}>
                  #{ex.index + 1} · HSK {ex.level} ({ex.questionCount} câu) — {ex.title}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Sample Template Downloads */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <span className="text-[11px] text-muted font-semibold">Tải bộ đề mẫu để tham khảo:</span>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => downloadTemplate('txt')}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-xuan border border-black/10 hover:border-indigo-400 text-[11px] font-bold text-ink transition"
            >
              <FileText className="w-3 h-3 text-indigo-600" />
              Mẫu Văn bản
            </button>
            <button
              type="button"
              onClick={() => downloadTemplate('csv')}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-xuan border border-black/10 hover:border-celadon text-[11px] font-bold text-ink transition"
            >
              <FileSpreadsheet className="w-3 h-3 text-celadon" />
              Mẫu Excel/CSV
            </button>
            <button
              type="button"
              onClick={() => downloadTemplate('json')}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-xuan border border-black/10 hover:border-seal text-[11px] font-bold text-ink transition"
            >
              <Download className="w-3 h-3 text-seal" />
              Mẫu JSON
            </button>
          </div>
        </div>

        {/* Parse Error Banner */}
        {parseError && (
          <div className="p-3 rounded-2xl bg-seal-soft border border-seal/30 text-seal text-[11px] font-semibold flex items-start gap-2 fade-in">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{parseError}</span>
          </div>
        )}

        {/* Canonical Normalization Report & Preview */}
        {preview && questions.length > 0 && (
          <div className="p-4 rounded-2xl bg-xuan border border-black/5 space-y-3 fade-in">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-ink">
                <Sparkles className="w-3.5 h-3.5 text-celadon" />
                Kết quả ép chuẩn định dạng HSK 3.0
              </div>
              <span className="px-2 py-0.5 rounded-md bg-white border border-black/10 text-[10px] font-bold text-muted">
                {preview.report.parserUsed === 'ai-assisted'
                  ? 'Phân tích AI + Chuẩn hóa HSK 3.0'
                  : preview.report.parserUsed === 'text-rules'
                  ? 'Tách văn bản + Chuẩn hóa HSK 3.0'
                  : 'Đọc bảng/JSON + Chuẩn hóa HSK 3.0'}
              </span>
            </div>

            {/* Part Breakdown Badges */}
            <div className="flex flex-wrap items-center gap-1.5">
              {Object.entries(partSummary).map(([part, cnt]) => (
                <span
                  key={part}
                  className="px-2.5 py-1 rounded-lg bg-white border border-black/10 text-[11px] font-bold text-ink"
                >
                  {part}: <span className="text-seal">{cnt} câu</span>
                </span>
              ))}
            </div>

            {/* Auto-Normalization Fixes */}
            {preview.report.appliedFixes.length > 0 && (
              <div className="space-y-1 text-[11px] text-celadon font-semibold">
                {preview.report.appliedFixes.map((fix, i) => (
                  <div key={i} className="flex items-start gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{fix}</span>
                  </div>
                ))}
              </div>
            )}

            {/* Warnings if any */}
            {preview.report.warnings.length > 0 && (
              <div className="p-2.5 rounded-xl bg-gold-soft/70 border border-gold/30 text-[11px] text-ink space-y-1">
                {preview.report.warnings.map((w, i) => (
                  <div key={i} className="flex items-start gap-1.5">
                    <AlertCircle className="w-3.5 h-3.5 text-gold shrink-0 mt-0.5" />
                    <span>{w}</span>
                  </div>
                ))}
              </div>
            )}

            {/* Normalized Questions Preview List */}
            <div className="space-y-1.5 pt-2 border-t border-black/5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-wider text-muted">
                  Xem trước câu hỏi đã chuẩn hóa ({questions.length} câu)
                </span>
                {questions.length > 4 && (
                  <button
                    type="button"
                    onClick={() => setShowAllQuestions((v) => !v)}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-seal hover:underline"
                  >
                    {showAllQuestions ? (
                      <>
                        Thu gọn <ChevronUp className="w-3.5 h-3.5" />
                      </>
                    ) : (
                      <>
                        Xem tất cả {questions.length} câu <ChevronDown className="w-3.5 h-3.5" />
                      </>
                    )}
                  </button>
                )}
              </div>

              <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                {visibleQuestions.map((q, idx) => (
                  <div
                    key={`${q.orderIndex}-${idx}`}
                    className="p-2.5 rounded-xl bg-white border border-black/5 text-[11px] flex items-start justify-between gap-2"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="px-1.5 py-0.5 rounded bg-xuan border border-black/5 text-[10px] font-extrabold text-ink">
                          Câu {q.orderIndex}
                        </span>
                        <span className="text-[10px] font-bold text-seal">{q.part}</span>
                        {q.audioText && (
                          <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-celadon">
                            <Volume2 className="w-3 h-3" /> Audio
                          </span>
                        )}
                        {q.questionType === 'choice' && q.options[q.correctIndex] && (
                          <span className="text-[10px] font-bold text-celadon">
                            Đáp án: {q.options[q.correctIndex].slice(0, 24)}
                          </span>
                        )}
                      </div>
                      <div className="font-han text-ink font-semibold line-clamp-2">{q.prompt}</div>
                      {q.pinyin && (
                        <div className="text-[10px] text-muted truncate">{q.pinyin}</div>
                      )}
                    </div>
                    {questions.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveQuestion(idx)}
                        title="Bỏ câu hỏi này"
                        className="p-1 rounded-lg text-muted hover:text-seal hover:bg-seal-soft/70 shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Exam Metadata Fields (Auto-filled from uploaded file, editable before saving) */}
        <div className="space-y-3 pt-1 border-t border-black/5">
          <div>
            <label className="font-bold text-ink block mb-1">Tên bộ đề *</label>
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="VD: Đề thi thử mô phỏng HSK 3.0 — Cấp độ 2 (Bộ 13)"
              className="w-full px-3.5 py-2.5 rounded-xl border border-black/10 bg-white focus:outline-none focus:border-seal"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="font-bold text-ink block mb-1">Cấp độ HSK</label>
              <select
                value={level}
                onChange={(e) => handleLevelChange(Number(e.target.value))}
                className="w-full px-3 py-2.5 rounded-xl border border-black/10 bg-white font-bold"
              >
                {[1, 2, 3, 4, 5, 6].map((lv) => (
                  <option key={lv} value={lv}>
                    HSK {lv}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="font-bold text-ink block mb-1">Thời lượng (phút)</label>
              <input
                type="number"
                min={5}
                max={180}
                value={durationMin}
                onChange={(e) => setDurationMin(Number(e.target.value))}
                className="w-full px-3 py-2.5 rounded-xl border border-black/10 bg-white font-mono font-bold"
              />
            </div>
          </div>

          <div>
            <label className="font-bold text-ink block mb-1">Mô tả bộ đề</label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl border border-black/10 bg-white focus:outline-none focus:border-seal"
            />
          </div>
        </div>

        <div className="flex gap-2 pt-1">
          <button
            type="button"
            disabled={submitting || parsing}
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl bg-xuan border border-black/10 font-bold text-ink"
          >
            Hủy
          </button>
          <button
            type="submit"
            disabled={submitting || parsing || questions.length === 0}
            className="flex-1 py-2.5 rounded-xl seal-stamp text-white font-bold shadow-md hover:opacity-95 disabled:opacity-50"
          >
            {submitting
              ? 'Đang lưu bộ đề...'
              : questions.length > 0
              ? `Tạo bộ đề HSK (${questions.length} câu đã chuẩn hóa)`
              : 'Chọn file bộ đề để tiếp tục'}
          </button>
        </div>
      </form>
    </div>
  );
}
