import React, { useEffect, useState } from 'react';
import { ArrowLeft, CheckCircle2, Plus, Trash2 } from 'lucide-react';
import { apiFetch } from '../../lib/api';

interface ExamQuestion {
  id: number;
  orderIndex: number;
  part: string;
  questionType?: string;
  prompt: string;
  audioText?: string | null;
  pinyin?: string | null;
  optionsJson: string[];
  correctIndex: number;
  answerText?: string | null;
  explain: string;
}

interface ExamMeta {
  id: number;
  level: number;
  title: string;
  durationMin: number;
  description: string;
}

export default function AdminExamSplitEditor({
  examId,
  onBack,
  onQuestionsChanged,
  notify
}: {
  examId: number;
  onBack: () => void;
  onQuestionsChanged: () => Promise<void> | void;
  notify: (msg: string, type?: 'info' | 'success' | 'ai' | 'warn') => void;
}) {
  const [exam, setExam] = useState<ExamMeta | null>(null);
  const [questions, setQuestions] = useState<ExamQuestion[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);

  const [part, setPart] = useState('Đọc hiểu');
  const [questionType, setQuestionType] = useState<'choice' | 'writing' | 'speaking'>('choice');
  const [prompt, setPrompt] = useState('');
  const [pinyin, setPinyin] = useState('');
  const [audioText, setAudioText] = useState('');
  const [answerText, setAnswerText] = useState('');
  const [opt0, setOpt0] = useState('');
  const [opt1, setOpt1] = useState('');
  const [opt2, setOpt2] = useState('');
  const [opt3, setOpt3] = useState('');
  const [correctIndex, setCorrectIndex] = useState(0);
  const [explain, setExplain] = useState('');
  const [saving, setSaving] = useState(false);

  const loadQuestions = async () => {
    setLoading(true);
    try {
      const data = await apiFetch<{ exam: ExamMeta; questions: ExamQuestion[] }>(
        `/admin/exams/${examId}/questions`
      );
      setExam(data.exam);
      setQuestions(data.questions);
      if (data.questions.length > 0) {
        setSelectedId((prev) =>
          prev && data.questions.some((q) => q.id === prev) ? prev : data.questions[0].id
        );
      } else {
        setSelectedId(null);
      }
    } catch (err: any) {
      notify(err.message || 'Không thể tải danh sách câu hỏi.', 'warn');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadQuestions();
  }, [examId]);

  const selectedQuestion = questions.find((q) => q.id === selectedId) || null;

  const handleAddQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    const options = [opt0, opt1, opt2, opt3].map((o) => o.trim()).filter(Boolean);
    if (!prompt.trim() || (questionType === 'choice' && options.length < 2)) {
      notify(
        questionType === 'choice'
          ? 'Vui lòng nhập nội dung câu hỏi và ít nhất 2 phương án trả lời.'
          : 'Vui lòng nhập đề bài câu hỏi Viết / Nói.',
        'warn'
      );
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch<{ question: ExamQuestion }>(`/admin/exams/${examId}/questions`, {
        method: 'POST',
        body: JSON.stringify({
          part,
          questionType,
          prompt: prompt.trim(),
          pinyin: pinyin.trim() || undefined,
          audioText: audioText.trim() || undefined,
          options: questionType === 'choice' ? options : [],
          correctIndex: questionType === 'choice' ? Math.min(correctIndex, options.length - 1) : 0,
          answerText: questionType !== 'choice' ? answerText.trim() || undefined : undefined,
          explain: explain.trim() || 'Đáp án tham khảo theo cấu trúc đề mô phỏng HSK 3.0.'
        })
      });
      notify(`Đã thêm câu hỏi #${res.question.orderIndex} vào đề thi.`, 'success');
      setPrompt('');
      setPinyin('');
      setAudioText('');
      setAnswerText('');
      setOpt0('');
      setOpt1('');
      setOpt2('');
      setOpt3('');
      setExplain('');
      setCorrectIndex(0);
      await loadQuestions();
      setSelectedId(res.question.id);
      await onQuestionsChanged();
    } catch (err: any) {
      notify(err.message || 'Không thể thêm câu hỏi.', 'warn');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteQuestion = async (qId: number) => {
    try {
      await apiFetch(`/admin/exams/questions/${qId}`, { method: 'DELETE' });
      notify('Đã xóa câu hỏi khỏi đề thi.', 'info');
      await loadQuestions();
      await onQuestionsChanged();
    } catch (err: any) {
      notify(err.message || 'Xóa câu hỏi thất bại.', 'warn');
    }
  };

  return (
    <div className="space-y-4">
      {/* Top Bar */}
      <div className="luminous-card rounded-3xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="px-3 py-2 rounded-xl bg-white border border-black/10 text-xs font-bold text-ink hover:border-seal hover:text-seal inline-flex items-center gap-1.5 transition"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Danh sách đề HSK
          </button>
          <div>
            <div className="text-[10px] font-extrabold uppercase tracking-wider text-gold">
              Split Question Editor · HSK {exam?.level || ''}
            </div>
            <h2 className="font-extrabold text-base sm:text-lg text-ink">
              {exam?.title || 'Đang tải đề thi...'}
            </h2>
          </div>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <span className="px-3 py-1.5 rounded-xl bg-celadon-soft text-celadon font-bold">
            {questions.length} câu hỏi
          </span>
          <span className="px-3 py-1.5 rounded-xl bg-white border border-black/10 font-bold text-muted">
            {exam?.durationMin || 30} phút
          </span>
        </div>
      </div>

      {/* Split 2-Column Editor */}
      <div className="grid lg:grid-cols-12 gap-5">
        {/* Left: Question List & Selected Detail */}
        <div className="lg:col-span-6 space-y-4">
          <div className="luminous-card rounded-3xl p-4 space-y-2.5 max-h-[420px] overflow-y-auto">
            <div className="flex items-center justify-between px-1 mb-1">
              <h3 className="font-extrabold text-xs uppercase tracking-wider text-muted">
                Ngân hàng câu hỏi trong đề
              </h3>
              <span className="text-[11px] font-bold text-ink">{questions.length} câu</span>
            </div>

            {loading ? (
              <div className="p-6 text-center text-xs text-muted">Đang tải câu hỏi...</div>
            ) : questions.length === 0 ? (
              <div className="p-6 text-center text-xs text-muted">
                Đề thi chưa có câu hỏi nào. Hãy tạo câu hỏi đầu tiên ở khung bên phải.
              </div>
            ) : (
              questions.map((q) => {
                const active = q.id === selectedId;
                return (
                  <div
                    key={q.id}
                    onClick={() => setSelectedId(q.id)}
                    className={`p-3.5 rounded-2xl border cursor-pointer transition flex items-start justify-between gap-3 ${
                      active
                        ? 'bg-seal-soft/70 border-seal/40 shadow-sm'
                        : 'bg-white border-black/5 hover:border-black/15'
                    }`}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded-md bg-lacquer text-white tabular-nums text-[10px] font-bold">
                          Câu {q.orderIndex}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-gold-soft text-gold text-[10px] font-bold">
                          {q.part}
                        </span>
                      </div>
                      <p className="text-xs font-bold text-ink line-clamp-2 font-han">{q.prompt}</p>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteQuestion(q.id);
                      }}
                      title="Xóa câu hỏi"
                      className="p-1.5 rounded-lg text-muted hover:text-seal hover:bg-seal-soft transition shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })
            )}
          </div>

          {selectedQuestion && (
            <div className="luminous-card rounded-3xl p-5 space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-extrabold text-seal uppercase tracking-wider text-[10px]">
                  Xem trước câu #{selectedQuestion.orderIndex}
                </span>
                <span className="text-[11px] font-bold text-muted">{selectedQuestion.part}</span>
              </div>
              <div className="font-han font-bold text-sm text-ink">{selectedQuestion.prompt}</div>
              {selectedQuestion.pinyin && (
                <div className="font-pinyin text-[11px] text-celadon">{selectedQuestion.pinyin}</div>
              )}
              {selectedQuestion.questionType && selectedQuestion.questionType !== 'choice' ? (
                <div className="p-3 rounded-xl bg-celadon-soft/70 border border-celadon/25 text-xs">
                  <span className="font-bold text-celadon">
                    {selectedQuestion.questionType === 'speaking' ? 'Câu nói mẫu tham khảo:' : 'Đáp án viết tham khảo:'}
                  </span>{' '}
                  <span className="font-han font-bold text-ink">
                    {selectedQuestion.answerText || '(Chấm linh hoạt theo bài làm học viên)'}
                  </span>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  {(Array.isArray(selectedQuestion.optionsJson) ? selectedQuestion.optionsJson : []).map(
                    (opt, idx) => (
                      <div
                        key={idx}
                        className={`px-3 py-2 rounded-xl border font-medium ${
                          idx === selectedQuestion.correctIndex
                            ? 'bg-celadon-soft border-celadon/40 text-celadon font-bold'
                            : 'bg-white border-black/5 text-ink'
                        }`}
                      >
                        {String.fromCharCode(65 + idx)}. {opt}
                      </div>
                    )
                  )}
                </div>
              )}
              <div className="p-3 rounded-xl bg-xuan border border-black/5 text-[11px] text-muted">
                <b className="text-ink">Giải thích:</b> {selectedQuestion.explain}
              </div>
            </div>
          )}
        </div>

        {/* Right: Add Question Form */}
        <div className="lg:col-span-6">
          <form
            onSubmit={handleAddQuestion}
            className="luminous-card rounded-3xl p-5 sm:p-6 space-y-3.5 text-xs"
          >
            <div className="flex items-center justify-between border-b border-black/5 pb-3">
              <div>
                <div className="text-[10px] font-extrabold uppercase tracking-wider text-celadon">
                  Biên soạn câu hỏi mới
                </div>
                <h3 className="font-extrabold text-base text-ink">Thêm câu hỏi vào đề HSK</h3>
              </div>
              <Plus className="w-4 h-4 text-seal" />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="font-bold text-ink block mb-1">Dạng câu hỏi HSK 3.0</label>
                <select
                  value={questionType}
                  onChange={(e) => {
                    const nextType = e.target.value as 'choice' | 'writing' | 'speaking';
                    setQuestionType(nextType);
                    if (nextType === 'writing') setPart('Viết');
                    else if (nextType === 'speaking') setPart('Nói');
                    else if (part === 'Viết' || part === 'Nói') setPart('Đọc hiểu');
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-black/10 bg-white text-base sm:text-xs font-bold text-seal"
                >
                  <option value="choice">Trắc nghiệm (Nghe / Đọc)</option>
                  <option value="writing">Tự luận Viết (HSK 2–5)</option>
                  <option value="speaking">Thi Nói thu âm (HSK 3–5)</option>
                </select>
              </div>
              <div>
                <label className="font-bold text-ink block mb-1">Phần thi</label>
                <select
                  value={part}
                  onChange={(e) => setPart(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-black/10 bg-white text-base sm:text-xs font-bold"
                >
                  <option value="Nghe hiểu">Nghe hiểu</option>
                  <option value="Đọc hiểu">Đọc hiểu</option>
                  <option value="Viết">Viết</option>
                  <option value="Nói">Nói</option>
                </select>
              </div>
            </div>

            {questionType === 'choice' && (
              <div>
                <label className="font-bold text-ink block mb-1">Đáp án đúng</label>
                <select
                  value={correctIndex}
                  onChange={(e) => setCorrectIndex(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-black/10 bg-white text-base sm:text-xs font-bold text-celadon"
                >
                  <option value={0}>Đáp án A</option>
                  <option value={1}>Đáp án B</option>
                  <option value={2}>Đáp án C</option>
                  <option value={3}>Đáp án D</option>
                </select>
              </div>
            )}

            <div>
              <label className="font-bold text-ink block mb-1">Nội dung câu hỏi *</label>
              <textarea
                rows={2}
                required
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder={
                  questionType === 'writing'
                    ? 'VD: Sắp xếp từ hoặc viết đoạn ngắn theo chủ đề...'
                    : questionType === 'speaking'
                    ? 'VD: Đọc to câu sau hoặc trả lời câu hỏi bằng tiếng Trung...'
                    : 'VD: 我每天早上七点___起床。'
                }
                className="w-full px-3.5 py-2 rounded-xl border border-black/10 bg-white text-base sm:text-xs focus:outline-none focus:border-seal font-han"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="font-bold text-ink block mb-1">Pinyin gợi ý (tùy chọn)</label>
                <input
                  value={pinyin}
                  onChange={(e) => setPinyin(e.target.value)}
                  placeholder="Wǒ měitiān zǎoshang..."
                  className="w-full px-3 py-2 rounded-xl border border-black/10 bg-white text-base sm:text-xs font-pinyin"
                />
              </div>
              <div>
                <label className="font-bold text-ink block mb-1">Transcript đọc audio (tùy chọn)</label>
                <input
                  value={audioText}
                  onChange={(e) => setAudioText(e.target.value)}
                  placeholder="Câu đọc giọng Studio Neural..."
                  className="w-full px-3 py-2 rounded-xl border border-black/10 bg-white text-base sm:text-xs font-han"
                />
              </div>
            </div>

            {questionType === 'choice' ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  required
                  value={opt0}
                  onChange={(e) => setOpt0(e.target.value)}
                  placeholder="Phương án A *"
                  className="px-3 py-2 rounded-xl border border-black/10 bg-white text-base sm:text-xs font-han"
                />
                <input
                  required
                  value={opt1}
                  onChange={(e) => setOpt1(e.target.value)}
                  placeholder="Phương án B *"
                  className="px-3 py-2 rounded-xl border border-black/10 bg-white text-base sm:text-xs font-han"
                />
                <input
                  value={opt2}
                  onChange={(e) => setOpt2(e.target.value)}
                  placeholder="Phương án C"
                  className="px-3 py-2 rounded-xl border border-black/10 bg-white text-base sm:text-xs font-han"
                />
                <input
                  value={opt3}
                  onChange={(e) => setOpt3(e.target.value)}
                  placeholder="Phương án D"
                  className="px-3 py-2 rounded-xl border border-black/10 bg-white text-base sm:text-xs font-han"
                />
              </div>
            ) : (
              <div>
                <label className="font-bold text-ink block mb-1">
                  {questionType === 'speaking' ? 'Câu trả lời mẫu tham khảo (tiếng Trung)' : 'Đáp án viết chuẩn tham khảo (tiếng Trung)'}
                </label>
                <input
                  value={answerText}
                  onChange={(e) => setAnswerText(e.target.value)}
                  placeholder="VD: 我每天坚持练习听力和口语。"
                  className="w-full px-3.5 py-2 rounded-xl border border-black/10 bg-white text-base sm:text-xs font-han"
                />
              </div>
            )}

            <div>
              <label className="font-bold text-ink block mb-1">Giải thích đáp án</label>
              <input
                value={explain}
                onChange={(e) => setExplain(e.target.value)}
                placeholder="Giải thích ngắn gọn giúp học viên rút kinh nghiệm..."
                className="w-full px-3.5 py-2 rounded-xl border border-black/10 bg-white text-base sm:text-xs font-han"
              />
            </div>

            <button
              type="submit"
              disabled={saving}
              className="w-full py-2.5 rounded-xl seal-stamp text-white font-bold shadow-md hover:opacity-95 disabled:opacity-60 inline-flex items-center justify-center gap-1.5"
            >
              <CheckCircle2 className="w-4 h-4" />
              {saving ? 'Đang lưu câu hỏi...' : 'Lưu câu hỏi vào PostgreSQL'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
