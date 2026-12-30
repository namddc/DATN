import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  AudioLines,
  BookOpen,
  Camera,
  Check,
  Copy,
  Image as ImageIcon,
  ImagePlus,
  MessageCircle,
  Mic,
  MicOff,
  PanelLeftClose,
  PanelLeftOpen,
  PenTool,
  Plus,
  Sparkles,
  Square,
  Star,
  Trash2,
  Volume2,
  X
} from 'lucide-react';
import { AiVoiceCallModal, VoiceTurnResponse } from '../components/AiVoiceCallModal';
import { Layout } from '../components/Layout';
import { useApp } from '../context/AppContext';
import { apiFetch, apiFetchCached, getCachedApi, invalidateApiCache, streamAiMessage } from '../lib/api';
import {
  ChineseRecognitionHandle,
  isSpeechRecognitionSupported,
  speakChinese,
  startChineseRecognition,
  unlockAudioPlayback
} from '../lib/speech';

interface ChatMsg {
  id: number | string;
  role: string;
  content: string;
  hanzi?: string | null;
  pinyin?: string | null;
  imageUrl?: string | null;
  rating?: number | null;
  feedbackNote?: string | null;
}

const RATING_LABELS: Record<number, string> = {
  1: 'Chưa rõ',
  2: 'Hơi khó hiểu',
  3: 'Tạm ổn',
  4: 'Khá hay',
  5: 'Rất dễ hiểu'
};

const IMPROVEMENT_CHIPS = [
  'Giải thích dễ hiểu hơn',
  'Thêm ví dụ thực tế',
  'Ngắn gọn hơn',
  'Chi tiết hơn'
];

interface AttachedImage {
  dataUrl: string;
  name: string;
  sizeKb: number;
}

const IMAGE_TAG_PREFIX = '[Ảnh đính kèm]';
const MAX_RAW_IMAGE_BYTES = 15 * 1024 * 1024;
const MAX_IMAGE_DIM = 1280;

function formatInlineText(text: string): React.ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, i) =>
    part.startsWith('**') && part.endsWith('**') ? (
      <strong key={i} className="font-bold text-ink">
        {part.slice(2, -2)}
      </strong>
    ) : (
      part
    )
  );
}

function normalizeDisplayText(raw: string): string {
  const trimmed = (raw || '').trim();
  if (/^[\[{]/.test(trimmed) && /[\]}]$/.test(trimmed)) {
    try {
      const parsed = JSON.parse(trimmed);
      const items = Array.isArray(parsed) ? parsed : [parsed];
      const lines = items
        .map((it: any) => {
          if (typeof it === 'string') return it.trim();
          if (!it || typeof it !== 'object') return '';
          const zh = String(it.text || it.hanzi || it.replyHanzi || '').trim();
          const py = String(it.pinyin || it.replyPinyin || '').trim();
          const vi = String(it.vi || it.replyVi || it.meaning || it.reply || '').trim();
          return [zh, py ? `(${py})` : '', vi ? `— ${vi}` : ''].filter(Boolean).join(' ');
        })
        .filter(Boolean);
      if (lines.length > 0) return lines.join('\n');
    } catch {
      // fall through
    }
  }
  return trimmed;
}

function renderRichReply(text: string): React.ReactNode {
  const cleaned = normalizeDisplayText(text).replace(/^#{1,6}\s*/gm, '').trim();
  const lines = cleaned.split(/\r?\n/);

  return (
    <div className="space-y-1.5">
      {lines.map((rawLine, idx) => {
        const line = rawLine.trim();
        if (!line) {
          return <div key={idx} className="h-1" />;
        }

        const bulletMatch = line.match(/^[-•*]\s+(.+)$/);
        if (bulletMatch) {
          return (
            <div key={idx} className="flex items-start gap-2 pl-0.5">
              <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 mt-2 shrink-0" />
              <div className="flex-1 min-w-0">{formatInlineText(bulletMatch[1])}</div>
            </div>
          );
        }

        const numMatch = line.match(/^(\d+)[.)]\s+(.+)$/);
        if (numMatch) {
          return (
            <div key={idx} className="flex items-start gap-2">
              <span className="inline-flex items-center justify-center w-5 h-5 rounded-md bg-xuan border border-black/10 text-[11px] font-extrabold text-indigo-700 mt-0.5 shrink-0 tabular-nums">
                {numMatch[1]}
              </span>
              <div className="flex-1 min-w-0">{formatInlineText(numMatch[2])}</div>
            </div>
          );
        }

        return (
          <p key={idx} className="leading-relaxed">
            {formatInlineText(line)}
          </p>
        );
      })}
    </div>
  );
}

function extractSpeakableChinese(msg: ChatMsg): string | null {
  if (msg.hanzi && /[\u4e00-\u9fff]/.test(msg.hanzi)) {
    const cleanHanzi = msg.hanzi.replace(/[\[\]{}"`*_]+/g, '').trim();
    if (cleanHanzi) return cleanHanzi.slice(0, 120);
  }
  const readable = normalizeDisplayText(msg.content);
  const matches = readable.match(/[\u4e00-\u9fff][^\n()（）【】[\]{}"]*[\u4e00-\u9fff。！？]?/g);
  if (!matches || matches.length === 0) return null;
  const best = matches.find((m) => (m.match(/[\u4e00-\u9fff]/g) || []).length >= 2) || matches[0];
  return best.slice(0, 120);
}

function formatTimer(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function inferVoiceLang(currentInput: string, messages: ChatMsg[]): 'zh-CN' | 'vi-VN' {
  if (/[\u4e00-\u9fff]/.test(currentInput)) return 'zh-CN';
  const recentUsers = messages.filter((m) => m.role === 'user').slice(-2);
  const lastUser = recentUsers[recentUsers.length - 1]?.content || '';
  if (lastUser) {
    const clean = lastUser.replace(/^\[Ảnh đính kèm\]\s*/, '').trim();
    const hanziCount = (clean.match(/[\u4e00-\u9fff]/g) || []).length;
    const nonSpace = clean.replace(/\s+/g, '').length || 1;
    if (hanziCount >= 2 && hanziCount / nonSpace >= 0.35) return 'zh-CN';
    if (/hội thoại|luyện nói|đóng vai|nói tiếng trung|giao tiếp tiếng trung|用中文|聊一聊|练习口语/i.test(clean)) {
      return 'zh-CN';
    }
  }
  return 'vi-VN';
}

async function compressImageFile(file: File): Promise<AttachedImage> {
  if (!/^image\/(png|jpeg|jpg|webp)$/i.test(file.type)) {
    throw new Error('Chỉ hỗ trợ ảnh định dạng PNG, JPG hoặc WebP.');
  }
  if (file.size > MAX_RAW_IMAGE_BYTES) {
    throw new Error('Ảnh quá lớn (tối đa 15 MB).');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Không thể đọc tệp ảnh này.'));
      el.src = objectUrl;
    });

    const scale = Math.min(1, MAX_IMAGE_DIM / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const drawW = Math.max(1, Math.round(img.naturalWidth * scale));
    const drawH = Math.max(1, Math.round(img.naturalHeight * scale));
    const width = Math.max(64, drawW);
    const height = Math.max(64, drawH);

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Trình duyệt không hỗ trợ xử lý ảnh.');
    }
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, Math.floor((width - drawW) / 2), Math.floor((height - drawH) / 2), drawW, drawH);

    let dataUrl = canvas.toDataURL('image/jpeg', 0.82);
    if (dataUrl.length > 1_600_000) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.65);
    }
    if (dataUrl.length > 2_300_000) {
      throw new Error('Ảnh sau nén vẫn quá lớn, vui lòng chọn ảnh nhẹ hơn.');
    }

    const approxKb = Math.max(1, Math.round((dataUrl.length * 0.75) / 1024));
    return {
      dataUrl,
      name: file.name || 'anh-tieng-trung.jpg',
      sizeKb: approxKb
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function AiTutorPage() {
  const initialBootstrap = getCachedApi<{ sessions: any[]; activeSession?: any }>('/ai/sessions?includeLatest=1');
  const initialSessions = initialBootstrap?.sessions ?? getCachedApi<{ sessions: any[] }>('/ai/sessions')?.sessions ?? [];
  const initialActiveId = initialBootstrap?.activeSession?.id ?? initialSessions[0]?.id ?? null;
  const initialMessages =
    initialBootstrap?.activeSession?.messages ??
    (initialActiveId
      ? getCachedApi<{ session: any }>(`/ai/sessions/${initialActiveId}/messages`)?.session?.messages ?? []
      : []);
  const { user, notify } = useApp();
  const [sessions, setSessions] = useState<any[]>(initialSessions);
  const [activeId, setActiveId] = useState<string | null>(initialActiveId);
  const [messages, setMessages] = useState<ChatMsg[]>(initialMessages);
  const [loadingSessions, setLoadingSessions] = useState(initialSessions.length === 0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [creatingSession, setCreatingSession] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileSessionsOpen, setMobileSessionsOpen] = useState(false);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [copiedId, setCopiedId] = useState<string | number | null>(null);
  const [ratingOpenId, setRatingOpenId] = useState<string | number | null>(null);
  const [hoverStar, setHoverStar] = useState<number>(0);
  const [savingRatingId, setSavingRatingId] = useState<string | number | null>(null);

  // Multimodal: Image upload / drag-drop / paste / lightbox
  const [attachedImage, setAttachedImage] = useState<AttachedImage | null>(null);
  const [processingImage, setProcessingImage] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  // Multimodal: Live context-aware Voice Input & Full Voice Call Mode
  const [listening, setListening] = useState(false);
  const [voiceSeconds, setVoiceSeconds] = useState(0);
  const [voiceCallOpen, setVoiceCallOpen] = useState(false);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const stickToBottomRef = useRef(true);
  const abortRef = useRef<AbortController | null>(null);
  const recRef = useRef<ChineseRecognitionHandle | null>(null);
  const voicePrefixRef = useRef('');
  const voiceLatestRef = useRef('');
  const dragDepthRef = useRef(0);

  const shortName = (user?.name || 'bạn').trim().split(/\s+/).slice(-1)[0] || 'bạn';
  const hasUserMessages = messages.some((m) => m.role === 'user');

  const handleRateMessage = async (
    msgId: number | string,
    rating: number,
    feedbackNote?: string | null
  ) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === msgId
          ? {
              ...m,
              rating,
              feedbackNote: feedbackNote !== undefined ? feedbackNote : m.feedbackNote ?? null
            }
          : m
      )
    );

    if (rating >= 4 || feedbackNote) {
      setRatingOpenId(null);
      setHoverStar(0);
    }

    const numericId = typeof msgId === 'number' ? msgId : Number(msgId);
    if (Number.isInteger(numericId) && numericId > 0) {
      setSavingRatingId(msgId);
      try {
        await apiFetch(`/ai/messages/${numericId}/rate`, {
          method: 'POST',
          body: JSON.stringify({
            rating,
            ...(feedbackNote !== undefined ? { feedbackNote } : {})
          })
        });
      } catch {
        // Keep optimistic rating in UI gracefully even if server hasn't restarted yet
      } finally {
        setSavingRatingId(null);
      }
    }

    notify(
      feedbackNote
        ? `Đã ghi nhận đánh giá ${rating}/5 sao (${feedbackNote}) để Gia sư AI cải thiện!`
        : `Cảm ơn bạn đã đánh giá ${rating}/5 sao — Gia sư AI sẽ ghi nhớ để trả lời tốt hơn!`,
      'success'
    );
  };

  const scrollToBottom = (smooth = false) => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
    stickToBottomRef.current = true;
    setShowScrollBottom(false);
  };

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const isNearBottom = distanceFromBottom < 90;
    stickToBottomRef.current = isNearBottom;
    setShowScrollBottom(!isNearBottom);
  };

  // Auto-resize textarea height smoothly
  useEffect(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(144, Math.max(40, ta.scrollHeight))}px`;
  }, [input]);

  // Recording elapsed timer
  useEffect(() => {
    if (!listening) {
      setVoiceSeconds(0);
      return;
    }
    const timer = window.setInterval(() => {
      setVoiceSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [listening]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      recRef.current?.stop();
      abortRef.current?.abort();
    };
  }, []);

  const loadSessions = async (selectId?: string, force = false) => {
    setLoadError(null);
    if (sessions.length === 0) setLoadingSessions(true);
    try {
      const targetHint = selectId || activeId || '';
      const path = `/ai/sessions?includeLatest=1${targetHint ? `&activeId=${encodeURIComponent(targetHint)}` : ''}`;
      const res = await apiFetchCached<{ sessions: any[]; activeSession?: any }>(path, { force });
      const list = res.sessions || [];
      setSessions(list);
      if (res.activeSession) {
        setActiveId(res.activeSession.id);
        setMessages(res.activeSession.messages || []);
      } else {
        const target = selectId || activeId || list[0]?.id;
        if (target) {
          setActiveId(target);
          const detail = await apiFetchCached<{ session: any }>(`/ai/sessions/${target}/messages`, { force });
          setMessages(detail.session.messages || []);
        }
      }
    } catch (err: any) {
      const msg = err?.message || 'Không thể tải danh sách hội thoại AI.';
      setLoadError(msg);
      if (sessions.length > 0) notify(msg, 'warn');
    } finally {
      setLoadingSessions(false);
    }
  };

  useEffect(() => {
    void loadSessions(undefined, initialSessions.length > 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (stickToBottomRef.current) {
      scrollToBottom(false);
    }
  }, [messages]);

  const stopListening = () => {
    recRef.current?.stop();
    recRef.current = null;
    setListening(false);
  };

  const beginListening = () => {
    if (!isSpeechRecognitionSupported()) {
      notify('Trình duyệt hiện tại chưa hỗ trợ thu âm giọng nói. Hãy dùng Chrome hoặc Edge.', 'warn');
      return;
    }
    stopListening();
    const baseText = input.trim();
    voicePrefixRef.current = baseText;
    voiceLatestRef.current = baseText;
    setListening(true);

    const autoLang = inferVoiceLang(baseText, messages);
    recRef.current = startChineseRecognition({
      lang: autoLang,
      continuous: true,
      onInterim: (spoken) => {
        const merged = [voicePrefixRef.current, spoken.trim()].filter(Boolean).join(' ');
        voiceLatestRef.current = merged;
        setInput(merged);
      },
      onFinal: (spoken) => {
        const merged = [voicePrefixRef.current, spoken.trim()].filter(Boolean).join(' ');
        voiceLatestRef.current = merged;
        setInput(merged);
      },
      onError: (msg) => {
        setListening(false);
        recRef.current = null;
        notify(msg, 'warn');
      },
      onEnd: () => {
        setListening(false);
        recRef.current = null;
      }
    });
  };

  const handleToggleVoice = () => {
    if (listening) {
      stopListening();
    } else {
      beginListening();
    }
  };

  const handleAttachFile = async (file?: File | null) => {
    if (!file) return;
    setProcessingImage(true);
    try {
      const processed = await compressImageFile(file);
      setAttachedImage(processed);
      textareaRef.current?.focus();
    } catch (err: any) {
      notify(err?.message || 'Không thể tải ảnh lên.', 'warn');
    } finally {
      setProcessingImage(false);
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          void handleAttachFile(file);
          break;
        }
      }
    }
  };

  const handleDragEnter = (e: React.DragEvent) => {
    if (!Array.from(e.dataTransfer.types).includes('Files')) return;
    e.preventDefault();
    dragDepthRef.current += 1;
    setDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (!Array.from(e.dataTransfer.types).includes('Files')) return;
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setDragOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    dragDepthRef.current = 0;
    setDragOver(false);
    const file = Array.from(e.dataTransfer.files).find((f) => f.type.startsWith('image/'));
    if (file) {
      void handleAttachFile(file);
    } else if (e.dataTransfer.files.length > 0) {
      notify('Vui lòng thả tệp ảnh (PNG, JPG hoặc WebP).', 'warn');
    }
  };

  const handleSelectSession = async (id: string) => {
    if (streaming) handleStop();
    setActiveId(id);
    setMobileSessionsOpen(false);
    setAttachedImage(null);
    stopListening();
    stickToBottomRef.current = true;
    const cachedDetail = getCachedApi<{ session: any }>(`/ai/sessions/${id}/messages`);
    if (cachedDetail?.session?.messages) {
      setMessages(cachedDetail.session.messages);
    }
    try {
      const detail = await apiFetchCached<{ session: any }>(`/ai/sessions/${id}/messages`, { force: Boolean(cachedDetail) });
      setMessages(detail.session.messages || []);
    } catch (err: any) {
      notify(err?.message || 'Không thể tải tin nhắn phiên trò chuyện.', 'warn');
    }
  };

  const handleCreateSession = async () => {
    if (creatingSession) return;
    if (streaming) handleStop();

    // If current conversation is already empty (no user message yet), reuse it instead of creating duplicates
    if (activeId && !hasUserMessages) {
      setMobileSessionsOpen(false);
      textareaRef.current?.focus();
      return;
    }

    // If another empty conversation already exists in the list, jump straight to it
    const existingEmpty = sessions.find(
      (s) => s.hasUserMessages === false || (s.hasUserMessages === undefined && (s._count?.messages ?? 1) <= 1)
    );
    if (existingEmpty) {
      await handleSelectSession(existingEmpty.id);
      textareaRef.current?.focus();
      return;
    }

    setCreatingSession(true);
    try {
      const res = await apiFetch<{ session: any; reused?: boolean }>('/ai/sessions', {
        method: 'POST',
        body: JSON.stringify({ title: 'Hội thoại mới với AI Gia sư', mode: 'qa' })
      });
      setMobileSessionsOpen(false);
      setAttachedImage(null);
      setInput('');
      stopListening();
      await loadSessions(res.session.id, true);
      textareaRef.current?.focus();
    } catch (err: any) {
      notify(err?.message || 'Không thể tạo cuộc trò chuyện mới.', 'warn');
    } finally {
      setCreatingSession(false);
    }
  };

  const handleDeleteSession = async (id: string) => {
    await apiFetch(`/ai/sessions/${id}`, { method: 'DELETE' });
    if (activeId === id) setActiveId(null);
    await loadSessions(undefined, true);
    notify('Đã xóa cuộc trò chuyện.', 'info');
  };

  const handleStop = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStreaming(false);
  };

  const handleCopy = async (id: string | number, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      notify('Không thể sao chép nội dung.', 'warn');
    }
  };

  const handleSend = async (promptText?: string, retryImage?: string) => {
    if (listening) {
      stopListening();
    }
    const clean = (promptText !== undefined ? promptText : input).trim();
    const imgToSend = retryImage !== undefined ? retryImage : attachedImage?.dataUrl;
    if ((!clean && !imgToSend) || !activeId || streaming) return;

    if (promptText === undefined) setInput('');
    if (retryImage === undefined) setAttachedImage(null);
    stickToBottomRef.current = true;

    const controller = new AbortController();
    abortRef.current = controller;

    const tempUserId = `u-${Date.now()}`;
    const tempAiId = `a-${Date.now()}`;
    setMessages((prev) => [
      ...prev,
      {
        id: tempUserId,
        role: 'user',
        content: clean || 'Đọc và giải thích nội dung trong ảnh này giúp mình.',
        imageUrl: imgToSend || null
      },
      { id: tempAiId, role: 'assistant', content: '' }
    ]);
    setStreaming(true);

    try {
      await streamAiMessage(
        activeId,
        clean,
        'qa',
        (delta) => {
          setMessages((prev) => prev.map((m) => (m.id === tempAiId ? { ...m, content: m.content + delta } : m)));
        },
        (done) => {
          setMessages((prev) => prev.map((m) => (m.id === tempAiId ? done.message : m)));
          invalidateApiCache(['/ai/sessions'], false);
          if (done.sessionTitle) {
            setSessions((prev) =>
              prev.map((s) =>
                s.id === activeId
                  ? {
                      ...s,
                      title: done.sessionTitle,
                      hasUserMessages: true,
                      _count: { messages: (s._count?.messages ?? 1) + 2 }
                    }
                  : s
              )
            );
          } else {
            setSessions((prev) =>
              prev.map((s) =>
                s.id === activeId
                  ? { ...s, hasUserMessages: true, _count: { messages: (s._count?.messages ?? 1) + 2 } }
                  : s
              )
            );
          }
        },
        controller.signal,
        imgToSend
      );
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        setMessages((prev) =>
          prev.map((m) => (m.id === tempAiId && !m.content ? { ...m, content: 'Đã dừng phản hồi.' } : m))
        );
      } else {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === tempAiId && !m.content
              ? { ...m, content: 'Kết nối tới Gia sư AI tạm gián đoạn. Bấm biểu tượng thử lại bên dưới nhé.' }
              : m
          )
        );
        notify(err.message || 'Lỗi khi gọi AI Gia sư', 'warn');
      }
    } finally {
      abortRef.current = null;
      setStreaming(false);
    }
  };

  const handleOpenVoiceCall = () => {
    // Synchronously unlock WebAudio & <audio> inside the click gesture so AI speaks aloud immediately
    unlockAudioPlayback();
    if (streaming) handleStop();
    if (listening) stopListening();
    setVoiceCallOpen(true);
  };

  const handleVoiceTurnCommitted = (res: VoiceTurnResponse) => {
    const appended: ChatMsg[] = [];
    if (res.savedUserMessage) appended.push(res.savedUserMessage);
    if (res.savedAssistantMessage) appended.push(res.savedAssistantMessage);
    if (appended.length > 0) {
      setMessages((prev) => [...prev, ...appended]);
    }
    if (res.sessionId) {
      setSessions((prev) =>
        prev.map((s) =>
          s.id === res.sessionId
            ? {
                ...s,
                ...(res.sessionTitle ? { title: res.sessionTitle } : {}),
                hasUserMessages: true,
                _count: { messages: (s._count?.messages ?? 1) + appended.length }
              }
            : s
        )
      );
    }
  };

  const starterCards = [
    {
      icon: BookOpen,
      iconCls: 'bg-celadon-soft text-celadon',
      shortTitle: 'Ngữ pháp & từ',
      title: 'Phân biệt từ & ngữ pháp',
      desc: 'Phân biệt 想, 要 và 想要 kèm ví dụ',
      onClick: () => void handleSend('Phân biệt 想, 要 và 想要 kèm ví dụ dễ nhớ')
    },
    {
      icon: PenTool,
      iconCls: 'bg-seal-soft text-seal',
      shortTitle: 'Sửa câu',
      title: 'Sửa câu tiếng Trung',
      desc: 'Sửa câu: 我把作业没做完',
      onClick: () => void handleSend('Sửa giúp mình câu này: 我把作业没做完')
    },
    {
      icon: MessageCircle,
      iconCls: 'bg-indigo-50 text-indigo-600',
      shortTitle: 'Hội thoại',
      title: 'Luyện hội thoại thực tế',
      desc: 'Đóng vai gọi đồ uống tiếng Trung',
      onClick: () => void handleSend('Hãy đóng vai nhân viên quán cà phê và trò chuyện bằng tiếng Trung với mình nhé!')
    },
    {
      icon: ImagePlus,
      iconCls: 'bg-gold-soft text-gold',
      shortTitle: 'Hỏi bằng ảnh',
      title: 'Hỏi bằng ảnh bài tập',
      desc: 'Ảnh sách, đề HSK hoặc chữ viết tay',
      onClick: () => fileInputRef.current?.click()
    }
  ];

  const imageQuickChips = [
    'Dịch & giải thích ảnh này',
    'Giải bài tập trong ảnh',
    'Chấm & sửa chữ viết trong ảnh'
  ];

  const canSend = Boolean((input.trim() || attachedImage) && !streaming && !processingImage);

  return (
    <Layout hideMobileHeader>
      <div className="lg:-mb-10 bg-white lg:bg-white/95 lg:border border-black/10 lg:shadow-[0_14px_45px_-20px_rgba(20,22,31,0.18)] rounded-none lg:rounded-[28px] overflow-hidden flex h-[calc(100dvh-64px)] lg:h-[calc(100dvh-106px)] min-h-0 lg:min-h-[480px] min-w-0">
        {/* Desktop Collapsible Sessions Sidebar */}
        {sidebarOpen && (
          <aside className="hidden lg:flex w-[264px] xl:w-[276px] shrink-0 bg-xuan/75 border-r border-black/[0.06] flex-col min-h-0">
            <div className="p-3 flex items-center justify-between gap-1.5 border-b border-black/[0.05]">
              <span className="text-xs font-extrabold text-ink px-1 truncate">Cuộc trò chuyện</span>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  disabled={creatingSession}
                  onClick={() => void handleCreateSession()}
                  title={hasUserMessages ? 'Tạo cuộc trò chuyện mới' : 'Bạn đang ở cuộc trò chuyện mới'}
                  className="inline-flex items-center gap-1 px-2.5 h-8 rounded-xl ai-aura text-white text-[11px] font-bold shadow-sm hover:opacity-95 transition disabled:opacity-60"
                >
                  <Plus className="w-3.5 h-3.5" /> Mới
                </button>
                <button
                  type="button"
                  onClick={() => setSidebarOpen(false)}
                  title="Thu gọn lịch sử"
                  aria-label="Thu gọn lịch sử"
                  className="inline-flex items-center justify-center w-8 h-8 rounded-xl text-muted hover:text-ink hover:bg-white transition"
                >
                  <PanelLeftClose className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-2.5 space-y-1 flex-1 min-h-0 overflow-y-auto chat-scroll">
              {sessions.map((s) => {
                const isActive = s.id === activeId;
                return (
                  <div
                    key={s.id}
                    className={`group relative rounded-xl transition flex items-center gap-1.5 px-2.5 py-2 ${
                      isActive
                        ? 'bg-white shadow-[0_1px_4px_rgba(20,22,31,0.06)] ring-1 ring-black/[0.07]'
                        : 'hover:bg-white/65'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => void handleSelectSession(s.id)}
                      className="text-left min-w-0 flex-1"
                    >
                      <div className={`text-xs truncate ${isActive ? 'font-extrabold text-ink' : 'font-semibold text-ink/80'}`}>
                        {s.title}
                      </div>
                      <div className="text-[10px] text-muted mt-0.5 tabular-nums">
                        {s._count?.messages ?? 1} tin nhắn
                      </div>
                    </button>
                    {sessions.length > 1 && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteSession(s.id)}
                        title="Xóa cuộc trò chuyện"
                        className="p-1.5 rounded-lg text-muted opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-seal hover:bg-seal-soft/70 transition shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="p-3 border-t border-black/[0.05] text-[11px] text-muted flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-celadon shrink-0" />
              <span className="truncate font-semibold">
                {user?.currentLevel || 'HSK 2'} · Trợ lý học tiếng Trung
              </span>
            </div>
          </aside>
        )}

        {/* Main Chat Workspace */}
        <section
          onDragEnter={handleDragEnter}
          onDragOver={(e) => {
            if (Array.from(e.dataTransfer.types).includes('Files')) e.preventDefault();
          }}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className="flex-1 min-w-0 flex flex-col bg-gradient-to-b from-white via-white to-xuan/35 relative overflow-hidden"
        >
          {/* Drag & Drop Overlay */}
          {dragOver && (
            <div className="absolute inset-3 z-30 rounded-2xl border-2 border-dashed border-indigo-500 bg-indigo-50/90 backdrop-blur-sm flex flex-col items-center justify-center gap-2 text-indigo-700 pointer-events-none fade-in">
              <div className="w-12 h-12 rounded-2xl ai-aura text-white flex items-center justify-center shadow-lg">
                <ImagePlus className="w-6 h-6" />
              </div>
              <div className="text-sm font-extrabold">Thả ảnh vào đây để hỏi Gia sư AI</div>
              <div className="text-xs text-indigo-600/80">Hỗ trợ ảnh sách, đề HSK, màn hình hoặc chữ viết tay</div>
            </div>
          )}

          {/* Desktop Floating Sidebar Expand Controls (only when sidebar is collapsed) */}
          {!sidebarOpen && (
            <div className="hidden lg:flex absolute top-3 left-3 z-10 items-center gap-1 p-1 rounded-2xl bg-white/90 backdrop-blur border border-black/10 shadow-sm fade-in">
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                title="Mở lịch sử trò chuyện"
                aria-label="Mở lịch sử trò chuyện"
                className="inline-flex items-center justify-center w-8 h-8 rounded-xl text-muted hover:text-ink hover:bg-xuan transition"
              >
                <PanelLeftOpen className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleCreateSession}
                title="Cuộc trò chuyện mới"
                aria-label="Cuộc trò chuyện mới"
                className="inline-flex items-center justify-center w-8 h-8 rounded-xl text-muted hover:text-indigo-600 hover:bg-indigo-50 transition"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Minimal Mobile Top Corner Controls (< lg only) */}
          <div className="lg:hidden shrink-0 px-3 pt-2.5 pb-1 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setMobileSessionsOpen(true)}
              title="Mở lịch sử trò chuyện"
              aria-label="Mở lịch sử trò chuyện"
              className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-xuan/90 border border-black/10 text-ink active:scale-95 transition"
            >
              <PanelLeftOpen className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleCreateSession}
              title="Cuộc trò chuyện mới"
              aria-label="Tạo cuộc trò chuyện mới"
              className="inline-flex items-center gap-1 px-3 h-9 rounded-full ai-aura text-white text-xs font-bold shadow-sm active:scale-95 transition"
            >
              <Plus className="w-3.5 h-3.5" /> Mới
            </button>
          </div>

          {/* Scrollable Message Stream OR Centered Welcome Screen */}
          <div
            ref={scrollRef}
            onScroll={handleScroll}
            className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden chat-scroll"
          >
            {loadingSessions && messages.length === 0 ? (
              <div className="h-full flex items-center justify-center p-6 text-xs font-semibold text-muted">
                Đang tải hội thoại Gia sư AI...
              </div>
            ) : loadError && messages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center p-6 text-center space-y-3">
                <div className="text-xs text-muted">{loadError}</div>
                <button
                  type="button"
                  onClick={() => void loadSessions(undefined, true)}
                  className="px-4 py-2 rounded-xl bg-lacquer text-white text-xs font-bold shadow-sm hover:opacity-90"
                >
                  Thử lại
                </button>
              </div>
            ) : !hasUserMessages ? (
              /* Spacious Centered Welcome Canvas (Mobile 2x2 + Desktop 2x2) */
              <div className="min-h-full max-w-2xl mx-auto px-3.5 sm:px-6 py-5 sm:py-12 flex flex-col items-center justify-center text-center">
                <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-2xl ai-aura text-white flex items-center justify-center shadow-lg mb-3 sm:mb-4">
                  <Sparkles className="w-5 h-5 sm:w-6 sm:h-6" />
                </div>
                <h2 className="text-lg sm:text-2xl font-extrabold text-ink tracking-tight">
                  Chào {shortName}, bạn muốn học gì?
                </h2>
                <p className="text-xs sm:text-sm text-muted mt-1 max-w-sm sm:max-w-md leading-relaxed">
                  Gõ câu hỏi, nhấn micro để nói hoặc gửi ảnh bài tập tiếng Trung.
                </p>

                <div className="grid grid-cols-2 gap-2 sm:gap-2.5 w-full mt-5 sm:mt-7 text-left">
                  {starterCards.map((card) => {
                    const Icon = card.icon;
                    return (
                      <button
                        key={card.title}
                        type="button"
                        onClick={card.onClick}
                        className="group p-3 sm:p-3.5 rounded-2xl bg-white border border-black/[0.08] hover:border-indigo-300 hover:shadow-md active:scale-[0.98] transition flex flex-col sm:flex-row items-start gap-2 sm:gap-3 text-left"
                      >
                        <div className={`w-8 h-8 sm:w-9 sm:h-9 rounded-xl flex items-center justify-center shrink-0 ${card.iconCls}`}>
                          <Icon className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-extrabold text-ink group-hover:text-indigo-700 transition leading-snug">
                            <span className="sm:hidden">{card.shortTitle}</span>
                            <span className="hidden sm:inline">{card.title}</span>
                          </div>
                          <div className="text-[11px] text-muted mt-0.5 line-clamp-2 leading-snug font-han">
                            {card.desc}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              /* Clean Editorial Conversation Feed */
              <div className="max-w-3xl mx-auto px-3.5 sm:px-6 py-4 sm:py-6 space-y-5 sm:space-y-6">
                {messages.map((m, idx) => {
                  // Hide the boilerplate first assistant greeting once the real conversation has started
                  if (idx === 0 && m.role === 'assistant' && m.content.includes('Bạn muốn hỏi ngữ pháp')) {
                    return null;
                  }

                  if (m.role === 'user') {
                    const startsWithImageTag = m.content.startsWith(IMAGE_TAG_PREFIX);
                    const hasStoredImageTag = !m.imageUrl && startsWithImageTag;
                    const displayText = startsWithImageTag
                      ? m.content.slice(IMAGE_TAG_PREFIX.length).trim()
                      : m.content;

                    return (
                      <div key={m.id} className="flex justify-end min-w-0 fade-in">
                        <div className="max-w-[86%] sm:max-w-[76%] min-w-0 bg-lacquer text-white rounded-[20px] sm:rounded-[22px] rounded-br-md px-3.5 sm:px-4 py-2.5 text-[14px] leading-relaxed shadow-sm space-y-2 chat-bubble-text">
                          {m.imageUrl && (
                            <button
                              type="button"
                              onClick={() => setLightboxUrl(m.imageUrl!)}
                              className="block rounded-xl overflow-hidden border border-white/15 bg-black/20 hover:opacity-95 transition"
                              title="Nhấn để phóng to ảnh"
                            >
                              <img
                                src={m.imageUrl}
                                alt="Ảnh học viên gửi"
                                className="max-h-52 sm:max-h-56 max-w-full object-contain rounded-xl"
                              />
                            </button>
                          )}
                          {hasStoredImageTag && (
                            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/10 text-[11px] font-semibold text-amber-200">
                              <ImageIcon className="w-3.5 h-3.5" />
                              <span>Ảnh đính kèm</span>
                            </div>
                          )}
                          {displayText && <div className="whitespace-pre-wrap font-han">{displayText}</div>}
                        </div>
                      </div>
                    );
                  }

                  const isCurrentlyStreaming = streaming && idx === messages.length - 1;
                  const speakableText = !isCurrentlyStreaming ? extractSpeakableChinese(m) : null;
                  const isRatingOpen = ratingOpenId === m.id;
                  const currentRating = m.rating ?? 0;
                  const activePreviewStar = isRatingOpen && hoverStar > 0 ? hoverStar : currentRating;

                  return (
                    <div key={m.id} className="flex flex-col sm:flex-row sm:items-start gap-2 sm:gap-3 min-w-0 fade-in">
                      {/* Compact inline AI badge on mobile, left avatar on desktop */}
                      <div className="flex items-center gap-2 sm:block shrink-0">
                        <div className="w-6 h-6 sm:w-8 sm:h-8 rounded-full ai-aura text-white flex items-center justify-center shrink-0 shadow-sm sm:mt-0.5">
                          <Sparkles className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                        </div>
                        <span className="sm:hidden text-[11px] font-extrabold text-ink/70">Gia sư AI</span>
                      </div>

                      <div className="flex-1 min-w-0 space-y-2.5">
                        {m.hanzi && !isCurrentlyStreaming && (
                          <div className="inline-flex max-w-full items-center gap-2.5 sm:gap-3 px-3 sm:px-3.5 py-2 sm:py-2.5 rounded-2xl bg-xuan border border-gold/25 shadow-[0_1px_2px_rgba(20,22,31,0.03)]">
                            <div className="min-w-0">
                              <div className="font-serifhan font-bold text-[15px] sm:text-base text-ink chat-bubble-text">
                                {m.hanzi}
                              </div>
                              {m.pinyin && (
                                <div className="pinyin-text text-[11px] sm:text-xs text-seal font-semibold chat-bubble-text mt-0.5">
                                  {m.pinyin}
                                </div>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => speakChinese(m.hanzi!)}
                              title="Nghe phát âm chuẩn"
                              className="w-9 h-9 sm:w-8 sm:h-8 rounded-xl bg-white border border-black/10 text-celadon hover:bg-celadon hover:text-white active:scale-95 transition flex items-center justify-center shrink-0"
                            >
                              <Volume2 className="w-4 h-4" />
                            </button>
                          </div>
                        )}

                        <div className="text-[14px] sm:text-[15px] text-ink leading-[1.7] font-han chat-bubble-text">
                          {m.content ? (
                            <>
                              {renderRichReply(m.content)}
                              {isCurrentlyStreaming && (
                                <span className="inline-block w-1.5 h-4 ml-1 align-middle rounded-sm bg-indigo-500 animate-pulse" />
                              )}
                            </>
                          ) : (
                            <div className="inline-flex items-center gap-1.5 py-2 text-xs font-semibold text-muted">
                              <span className="w-2 h-2 rounded-full bg-indigo-500 animate-bounce" style={{ animationDelay: '0ms' }} />
                              <span className="w-2 h-2 rounded-full bg-indigo-500 animate-bounce" style={{ animationDelay: '150ms' }} />
                              <span className="w-2 h-2 rounded-full bg-indigo-500 animate-bounce" style={{ animationDelay: '300ms' }} />
                            </div>
                          )}
                        </div>

                        {/* Touch-friendly Message Action Row (Listen · Copy · 1-5 Star Rating) */}
                        {!isCurrentlyStreaming && m.content && (
                          <div className="space-y-2 pt-0.5">
                            <div className="flex flex-wrap items-center gap-1">
                              {speakableText && (
                                <button
                                  type="button"
                                  onClick={() => speakChinese(speakableText)}
                                  title="Nghe phát âm tiếng Trung"
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 sm:px-2 sm:py-1 rounded-xl sm:rounded-lg text-[11px] font-semibold text-muted hover:text-celadon hover:bg-celadon-soft/60 active:scale-95 transition"
                                >
                                  <Volume2 className="w-3.5 h-3.5" />
                                  <span>Nghe</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => void handleCopy(m.id, m.content)}
                                title="Sao chép câu trả lời"
                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 sm:px-2 sm:py-1 rounded-xl sm:rounded-lg text-[11px] font-semibold text-muted hover:text-ink hover:bg-xuan active:scale-95 transition"
                              >
                                {copiedId === m.id ? (
                                  <>
                                    <Check className="w-3.5 h-3.5 text-celadon" />
                                    <span className="text-celadon">Đã chép</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3.5 h-3.5" />
                                    <span>Sao chép</span>
                                  </>
                                )}
                              </button>

                              {/* 1-5 Star Rating Trigger / Inline Star Bar */}
                              {!isRatingOpen ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRatingOpenId(m.id);
                                    setHoverStar(0);
                                  }}
                                  title="Đánh giá 1–5 sao để Gia sư AI cải thiện"
                                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 sm:px-2 sm:py-1 rounded-xl sm:rounded-lg text-[11px] font-semibold active:scale-95 transition ${
                                    currentRating > 0
                                      ? 'text-amber-700 bg-amber-50 border border-amber-200/80 hover:bg-amber-100/70'
                                      : 'text-muted hover:text-amber-600 hover:bg-amber-50/70'
                                  }`}
                                >
                                  <Star
                                    className={`w-3.5 h-3.5 ${
                                      currentRating > 0 ? 'fill-amber-400 text-amber-500' : ''
                                    }`}
                                  />
                                  <span>
                                    {currentRating > 0
                                      ? `${currentRating}/5${m.feedbackNote ? ` · ${m.feedbackNote}` : ''}`
                                      : 'Đánh giá'}
                                  </span>
                                </button>
                              ) : (
                                <div
                                  onMouseLeave={() => setHoverStar(0)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-amber-50/80 border border-amber-200/80 fade-in"
                                >
                                  <div className="flex items-center gap-0.5">
                                    {[1, 2, 3, 4, 5].map((star) => {
                                      const filled = star <= activePreviewStar;
                                      return (
                                        <button
                                          key={star}
                                          type="button"
                                          disabled={savingRatingId === m.id}
                                          onMouseEnter={() => setHoverStar(star)}
                                          onClick={() => void handleRateMessage(m.id, star)}
                                          title={`${star} sao — ${RATING_LABELS[star]}`}
                                          aria-label={`Đánh giá ${star} sao`}
                                          className="p-0.5 rounded hover:scale-110 active:scale-95 transition disabled:opacity-50"
                                        >
                                          <Star
                                            className={`w-4 h-4 transition ${
                                              filled
                                                ? 'fill-amber-400 text-amber-500'
                                                : 'text-amber-300 hover:text-amber-400'
                                            }`}
                                          />
                                        </button>
                                      );
                                    })}
                                  </div>
                                  {activePreviewStar > 0 && (
                                    <span className="text-[10px] font-bold text-amber-800 ml-1 whitespace-nowrap">
                                      {RATING_LABELS[activePreviewStar]}
                                    </span>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setRatingOpenId(null);
                                      setHoverStar(0);
                                    }}
                                    aria-label="Đóng đánh giá"
                                    className="ml-0.5 p-0.5 text-muted hover:text-ink"
                                  >
                                    <X className="w-3 h-3" />
                                  </button>
                                </div>
                              )}
                            </div>

                            {/* Quick 1-tap improvement chips when rated 1-3 stars */}
                            {isRatingOpen && currentRating > 0 && currentRating <= 3 && (
                              <div className="flex flex-wrap items-center gap-1.5 pl-0.5 fade-in">
                                <span className="text-[10px] font-bold text-muted">
                                  Gia sư cần cải thiện gì?
                                </span>
                                {IMPROVEMENT_CHIPS.map((chip) => (
                                  <button
                                    key={chip}
                                    type="button"
                                    onClick={() => void handleRateMessage(m.id, currentRating, chip)}
                                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition ${
                                      m.feedbackNote === chip
                                        ? 'bg-lacquer text-white border-lacquer'
                                        : 'bg-white border-black/10 text-ink hover:border-amber-400 hover:bg-amber-50/70'
                                    }`}
                                  >
                                    {chip}
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Floating Scroll-to-Bottom Pill */}
          {showScrollBottom && hasUserMessages && (
            <button
              type="button"
              onClick={() => scrollToBottom(true)}
              aria-label="Cuộn xuống tin nhắn mới nhất"
              className="absolute left-1/2 -translate-x-1/2 bottom-[96px] sm:bottom-[114px] z-10 inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-white border border-black/15 text-ink text-[11px] font-bold shadow-lg hover:bg-xuan active:scale-95 transition"
            >
              <ArrowDown className="w-3.5 h-3.5" /> Mới nhất
            </button>
          )}

          {/* Centered Floating Composer Dock */}
          <div className="shrink-0 px-2.5 sm:px-6 pb-2.5 sm:pb-4 pt-1.5 bg-gradient-to-t from-white via-white/95 to-transparent">
            <div className="max-w-3xl mx-auto space-y-2">
              {/* Hidden file / mobile camera inputs */}
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  void handleAttachFile(f);
                }}
              />
              <input
                ref={cameraInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  void handleAttachFile(f);
                }}
              />

              {/* Image-only contextual chips (appear ONLY when an image is attached) */}
              {attachedImage && !streaming && (
                <div className="flex gap-1.5 overflow-x-auto no-scrollbar fade-in">
                  {imageQuickChips.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => void handleSend(c)}
                      className="px-3 py-1 rounded-full bg-white border border-black/10 hover:border-indigo-300 hover:text-indigo-600 text-[11px] font-semibold whitespace-nowrap shrink-0 shadow-sm transition"
                    >
                      {c}
                    </button>
                  ))}
                </div>
              )}

              {/* Elevated Rounded Composer Box */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSend();
                }}
                className={`rounded-[24px] border bg-white transition shadow-[0_6px_28px_-12px_rgba(20,22,31,0.16)] ${
                  listening
                    ? 'border-seal/60 ring-2 ring-seal/15'
                    : 'border-black/[0.12] focus-within:border-indigo-400 focus-within:ring-2 focus-within:ring-indigo-100/90'
                }`}
              >
                {/* Live Voice Recording Strip */}
                {listening && (
                  <div className="px-3 py-2 border-b border-seal/15 bg-seal-soft/45 rounded-t-[24px] flex items-center justify-between gap-2 fade-in">
                    <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                      <span className="w-2 h-2 rounded-full bg-seal animate-ping shrink-0" />
                      <div className="flex items-center gap-0.5 h-4" aria-hidden="true">
                        <span className="w-0.5 h-3 rounded-full bg-seal voice-bar" style={{ animationDelay: '0ms' }} />
                        <span className="w-0.5 h-4 rounded-full bg-seal voice-bar" style={{ animationDelay: '150ms' }} />
                        <span className="w-0.5 h-2.5 rounded-full bg-seal voice-bar" style={{ animationDelay: '300ms' }} />
                        <span className="w-0.5 h-4 rounded-full bg-seal voice-bar" style={{ animationDelay: '450ms' }} />
                      </div>
                      <span className="hidden sm:inline text-xs font-extrabold text-seal">Đang nghe...</span>
                      <span className="text-[11px] font-bold text-seal sm:text-muted tabular-nums">
                        {formatTimer(voiceSeconds)}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={stopListening}
                        className="px-2.5 py-1.5 sm:py-1 rounded-xl bg-white border border-black/10 text-[11px] font-bold text-ink hover:bg-xuan active:scale-95 transition"
                      >
                        Xong
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const spokenNow = voiceLatestRef.current.trim() || input.trim();
                          stopListening();
                          if (spokenNow || attachedImage) {
                            void handleSend(spokenNow);
                          }
                        }}
                        className="px-3 py-1.5 sm:py-1 rounded-xl ai-aura text-white text-[11px] font-bold shadow-sm hover:opacity-95 active:scale-95 transition"
                      >
                        <span className="sm:hidden">Gửi</span>
                        <span className="hidden sm:inline">Dừng &amp; Gửi</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Attached Image Preview Strip */}
                {(attachedImage || processingImage) && (
                  <div className="px-3.5 pt-3 pb-1 flex items-center gap-2.5 fade-in">
                    {processingImage ? (
                      <div className="px-3 py-2 rounded-xl bg-xuan border border-black/5 text-xs font-semibold text-muted animate-pulse">
                        Đang xử lý ảnh...
                      </div>
                    ) : (
                      attachedImage && (
                        <div className="inline-flex items-center gap-2.5 p-1.5 pr-3 rounded-2xl bg-xuan border border-black/10">
                          <button
                            type="button"
                            onClick={() => setLightboxUrl(attachedImage.dataUrl)}
                            className="w-12 h-12 rounded-xl overflow-hidden border border-black/10 bg-white shrink-0"
                            title="Xem ảnh phóng to"
                          >
                            <img
                              src={attachedImage.dataUrl}
                              alt="Xem trước ảnh"
                              className="w-full h-full object-cover"
                            />
                          </button>
                          <div className="min-w-0 max-w-[170px] sm:max-w-[240px]">
                            <div className="text-xs font-bold text-ink truncate">{attachedImage.name}</div>
                            <div className="text-[10px] font-semibold text-muted">{attachedImage.sizeKb} KB</div>
                          </div>
                          <button
                            type="button"
                            onClick={() => setAttachedImage(null)}
                            aria-label="Gỡ ảnh đính kèm"
                            className="p-1 rounded-full bg-white border border-black/10 text-muted hover:text-seal hover:border-seal transition"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )
                    )}
                  </div>
                )}

                {/* Text Input Area */}
                <div className="px-4 pt-3 pb-1">
                  <textarea
                    ref={textareaRef}
                    rows={1}
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onPaste={handlePaste}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        if (canSend) void handleSend();
                      }
                    }}
                    placeholder={
                      attachedImage
                        ? 'Hỏi gì đó về ảnh này hoặc nhấn gửi ngay...'
                        : 'Hỏi bất cứ điều gì về tiếng Trung...'
                    }
                    className="w-full max-h-36 overflow-y-auto resize-none bg-transparent text-base sm:text-[15px] font-han leading-snug text-ink placeholder:text-muted/75 focus:outline-none"
                  />
                </div>

                {/* Minimal Icon-Only Bottom Bar (40px touch targets on mobile) */}
                <div className="px-2 pb-2 pt-0.5 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-0.5 sm:gap-1">
                    <button
                      type="button"
                      disabled={streaming || processingImage}
                      onClick={() => fileInputRef.current?.click()}
                      title="Gửi ảnh (hoặc dán Ctrl+V / kéo thả)"
                      aria-label="Gửi ảnh"
                      className="inline-flex items-center justify-center w-10 h-10 sm:w-9 sm:h-9 rounded-full text-muted hover:text-celadon hover:bg-xuan active:scale-95 transition disabled:opacity-50"
                    >
                      <ImagePlus className="w-[19px] h-[19px] sm:w-[18px] sm:h-[18px]" />
                    </button>

                    <button
                      type="button"
                      disabled={streaming || processingImage}
                      onClick={() => cameraInputRef.current?.click()}
                      title="Chụp ảnh"
                      aria-label="Chụp ảnh"
                      className="sm:hidden inline-flex items-center justify-center w-10 h-10 rounded-full text-muted hover:text-seal hover:bg-xuan active:scale-95 transition disabled:opacity-50"
                    >
                      <Camera className="w-[19px] h-[19px]" />
                    </button>

                    <button
                      type="button"
                      disabled={streaming}
                      onClick={handleToggleVoice}
                      title={listening ? 'Dừng thu âm' : 'Nói để hỏi'}
                      aria-label={listening ? 'Dừng thu âm' : 'Nói'}
                      className={`inline-flex items-center justify-center w-10 h-10 sm:w-9 sm:h-9 rounded-full active:scale-95 transition disabled:opacity-50 ${
                        listening
                          ? 'bg-seal text-white shadow-sm'
                          : 'text-muted hover:text-indigo-600 hover:bg-xuan'
                      }`}
                    >
                      {listening ? <MicOff className="w-[19px] h-[19px] sm:w-[18px] sm:h-[18px]" /> : <Mic className="w-[19px] h-[19px] sm:w-[18px] sm:h-[18px]" />}
                    </button>
                  </div>

                  {streaming ? (
                    <button
                      type="button"
                      onClick={handleStop}
                      title="Dừng phản hồi"
                      aria-label="Dừng phản hồi"
                      className="w-10 h-10 sm:w-9 sm:h-9 rounded-full bg-lacquer text-white flex items-center justify-center shadow-sm hover:opacity-90 active:scale-95 transition shrink-0"
                    >
                      <Square className="w-3.5 h-3.5 fill-current" />
                    </button>
                  ) : canSend ? (
                    <button
                      type="submit"
                      title="Gửi tin nhắn"
                      aria-label="Gửi tin nhắn"
                      className="w-10 h-10 sm:w-9 sm:h-9 rounded-full ai-aura text-white flex items-center justify-center shadow-sm hover:opacity-95 active:scale-95 transition shrink-0"
                    >
                      <ArrowUp className="w-4 h-4 stroke-[2.5]" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleOpenVoiceCall}
                      title="Giao tiếp thoại trực tiếp với Gia sư AI"
                      aria-label="Giao tiếp thoại trực tiếp với Gia sư AI"
                      className="w-10 h-10 sm:w-9 sm:h-9 rounded-full bg-indigo-600 hover:bg-indigo-700 text-white flex items-center justify-center shadow-md shadow-indigo-500/25 active:scale-95 transition shrink-0"
                    >
                      <AudioLines className="w-[18px] h-[18px]" />
                    </button>
                  )}
                </div>
              </form>
            </div>
          </div>
        </section>
      </div>

      {/* Native-feel Mobile Slide-In History Drawer (< lg) */}
      {mobileSessionsOpen && (
        <div
          onClick={() => setMobileSessionsOpen(false)}
          className="lg:hidden fixed inset-0 z-50 bg-lacquer/45 backdrop-blur-sm flex fade-in"
        >
          <aside
            onClick={(e) => e.stopPropagation()}
            className="w-[82%] max-w-[300px] bg-white h-full shadow-2xl flex flex-col slide-in-left"
          >
            <div className="px-4 py-3.5 border-b border-black/[0.06] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-xl ai-aura text-white flex items-center justify-center">
                  <Sparkles className="w-3.5 h-3.5" />
                </div>
                <span className="text-sm font-extrabold text-ink">Cuộc trò chuyện</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileSessionsOpen(false)}
                aria-label="Đóng lịch sử"
                className="w-8 h-8 rounded-full bg-xuan text-muted hover:text-ink flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 border-b border-black/[0.05]">
              <button
                type="button"
                onClick={handleCreateSession}
                className="w-full py-2.5 px-3 rounded-xl ai-aura text-white text-xs font-bold shadow-sm flex items-center justify-center gap-1.5 active:scale-[0.98] transition"
              >
                <Plus className="w-4 h-4" /> Tạo cuộc trò chuyện mới
              </button>
            </div>

            <div className="p-2.5 space-y-1 flex-1 min-h-0 overflow-y-auto chat-scroll">
              {sessions.map((s) => {
                const isActive = s.id === activeId;
                return (
                  <div
                    key={s.id}
                    className={`rounded-2xl px-3 py-2.5 flex items-center justify-between gap-2 transition ${
                      isActive ? 'bg-xuan ring-1 ring-indigo-300/80' : 'hover:bg-xuan/60'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => void handleSelectSession(s.id)}
                      className="text-left min-w-0 flex-1 py-0.5"
                    >
                      <div className={`text-xs truncate ${isActive ? 'font-extrabold text-ink' : 'font-semibold text-ink/85'}`}>
                        {s.title}
                      </div>
                      <div className="text-[10px] text-muted mt-0.5 tabular-nums">
                        {s._count?.messages ?? 1} tin nhắn
                      </div>
                    </button>
                    {sessions.length > 1 && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteSession(s.id)}
                        aria-label="Xóa cuộc trò chuyện"
                        className="w-9 h-9 rounded-xl text-muted hover:text-seal hover:bg-seal-soft/70 flex items-center justify-center shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="px-4 py-3 border-t border-black/[0.05] text-[11px] text-muted flex items-center gap-2 safe-bottom">
              <span className="w-2 h-2 rounded-full bg-celadon shrink-0" />
              <span className="truncate font-semibold">{user?.currentLevel || 'HSK 2'} · Gia sư AI</span>
            </div>
          </aside>
        </div>
      )}

      {/* Live Voice Call Mode with Real-Time Error Coaching & Roadmap Adaptation */}
      <AiVoiceCallModal
        open={voiceCallOpen}
        sessionId={activeId}
        userLevel={user?.currentLevel || 'HSK 2'}
        onClose={({ turnsCount, errorsCount, roadmapUpdated }) => {
          setVoiceCallOpen(false);
          if (roadmapUpdated) {
            notify(
              `Hoàn thành ${turnsCount} lượt thoại · Đã bắt ${errorsCount} lỗi và cập nhật vào Lộ trình AI!`,
              'ai'
            );
          } else if (turnsCount > 0) {
            notify(`Hoàn thành phiên giao tiếp thoại (${turnsCount} lượt nói)!`, 'success');
          }
        }}
        onTurnCommitted={handleVoiceTurnCommitted}
        notify={notify}
      />

      {/* Image Lightbox Modal */}
      {lightboxUrl && (
        <div
          onClick={() => setLightboxUrl(null)}
          className="fixed inset-0 z-50 bg-lacquer/80 backdrop-blur-sm flex items-center justify-center p-4 fade-in"
        >
          <div className="relative max-w-3xl max-h-[85vh] flex flex-col items-end gap-2" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setLightboxUrl(null)}
              className="p-2 rounded-full bg-white/15 hover:bg-white/25 text-white transition"
              aria-label="Đóng ảnh phóng to"
            >
              <X className="w-5 h-5" />
            </button>
            <img
              src={lightboxUrl}
              alt="Ảnh phóng to"
              className="max-w-full max-h-[78vh] rounded-2xl shadow-2xl object-contain bg-white"
            />
          </div>
        </div>
      )}
    </Layout>
  );
}
