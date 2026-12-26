import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Edit3,
  Eye,
  EyeOff,
  Lock,
  Shield,
  Sparkles,
  Trash2,
  Unlock,
  UserPlus,
  Volume2,
  X
} from 'lucide-react';
import { LearnerAiProfileData, LearnerAiProfilePanel } from '../LearnerAiProfilePanel';
import { SkillRadarSvg } from '../ShanShuiSvg';
import { apiFetch } from '../../lib/api';

export interface VocabItem {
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
}

export interface UserSummary {
  id: string;
  name: string;
  email: string;
  role: 'LEARNER' | 'ADMIN';
  currentLevel: string;
  targetLevel: string;
  streak: number;
  dailyGoalPct: number;
  isActive: boolean;
  createdAt?: string;
}

interface UserDetail360Response {
  user: UserSummary;
  summary: {
    masteredVocab: number;
    learningVocab: number;
    grammarDone: number;
    writingsCount: number;
    attemptsCount: number;
    checkinsCount: number;
    chatCount: number;
  };
  skills: Array<{ label: string; score: number }>;
  roadmapStages: Array<{
    id: number;
    weekLabel: string;
    title: string;
    status: string;
    isAiGenerated: boolean;
  }>;
  recentWritings: Array<{
    id: number;
    inputMode: string;
    content: string;
    scoreOverall: number;
    hasHandwritingImage: boolean;
    createdAt: string;
  }>;
  recentAttempts: Array<{
    id: number;
    examTitle: string;
    level: number;
    score: number;
    totalQuestions: number;
    durationSec: number;
    createdAt: string;
  }>;
  aiProfile?: LearnerAiProfileData;
}

import { speakChinese } from '../../lib/speech';
export { speakChinese };

export function VocabStudioDrawer({
  editingItem,
  onClose,
  onSaved,
  notify
}: {
  editingItem: VocabItem | null;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
  notify: (msg: string, type?: 'info' | 'success' | 'ai' | 'warn') => void;
}) {
  const isEdit = Boolean(editingItem?.id && editingItem.id > 0);
  const [hanzi, setHanzi] = useState(editingItem?.hanzi || '');
  const [pinyin, setPinyin] = useState(editingItem?.pinyin || '');
  const [meaning, setMeaning] = useState(editingItem?.meaning || '');
  const [pos, setPos] = useState(editingItem?.pos || 'Danh từ');
  const [hskLevel, setHskLevel] = useState(editingItem?.hskLevel || 1);
  const [topic, setTopic] = useState(editingItem?.topic || 'Giao tiếp');
  const [exampleHanzi, setExampleHanzi] = useState(editingItem?.exampleHanzi || '');
  const [examplePinyin, setExamplePinyin] = useState(editingItem?.examplePinyin || '');
  const [exampleVi, setExampleVi] = useState(editingItem?.exampleVi || '');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hanzi.trim() || !pinyin.trim() || !meaning.trim()) {
      notify('Vui lòng nhập đầy đủ Chữ Hán, Pinyin và Nghĩa tiếng Việt.', 'warn');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        hanzi: hanzi.trim(),
        pinyin: pinyin.trim(),
        meaning: meaning.trim(),
        pos: pos.trim() || 'Danh từ',
        hskLevel: Number(hskLevel) || 1,
        topic: topic.trim() || 'Chung',
        exampleHanzi: exampleHanzi.trim(),
        examplePinyin: examplePinyin.trim(),
        exampleVi: exampleVi.trim()
      };
      if (isEdit && editingItem) {
        await apiFetch(`/admin/vocab/${editingItem.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload)
        });
        notify(`Đã cập nhật từ "${payload.hanzi}" vào PostgreSQL.`, 'success');
      } else {
        await apiFetch('/admin/vocab', {
          method: 'POST',
          body: JSON.stringify(payload)
        });
        notify(`Đã thêm từ "${payload.hanzi}" vào kho HSK.`, 'success');
      }
      await onSaved();
      onClose();
    } catch (err: any) {
      notify(err.message || 'Không thể lưu từ vựng.', 'warn');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-40 bg-lacquer/45 backdrop-blur-sm flex justify-end"
    >
      <aside className="w-full max-w-lg bg-xuan h-full shadow-2xl border-l border-black/10 flex flex-col slide-in-right">
        <div className="px-6 py-4 bg-white border-b border-black/5 flex items-center justify-between">
          <div>
            <div className="text-[10px] font-extrabold uppercase tracking-wider text-seal">
              Biên tập Từ vựng HSK
            </div>
            <h3 className="font-extrabold text-base text-ink font-han">
              {isEdit ? `Chỉnh sửa: ${editingItem?.hanzi}` : 'Thêm từ vựng HSK mới'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl hover:bg-black/5 text-muted hover:text-ink"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-5 text-xs">
          {/* Live Porcelain Flashcard Preview */}
          <div className="luminous-card rounded-3xl p-5 mizige-faint gold-hairline text-center relative">
            <div className="flex items-center justify-between mb-2">
              <span className="px-2 py-0.5 rounded-md bg-seal-soft text-seal text-[10px] font-extrabold">
                HSK {hskLevel}
              </span>
              <button
                type="button"
                onClick={() => speakChinese(hanzi || '你好')}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-black/10 text-[10px] font-bold text-ink hover:border-celadon hover:text-celadon transition"
              >
                <Volume2 className="w-3 h-3" />
                Nghe thử
              </button>
            </div>
            <div className="font-serifhan text-5xl font-bold text-ink my-2">
              {hanzi || '汉字'}
            </div>
            <div className="font-pinyin text-xs font-bold text-celadon">
              {pinyin || 'hàn zì'}
            </div>
            <div className="text-sm font-extrabold text-ink mt-1">
              {meaning || 'Nghĩa tiếng Việt'}
            </div>
            {(exampleHanzi || examplePinyin || exampleVi) && (
              <div className="mt-3 pt-3 border-t border-black/5 text-[11px] text-muted space-y-0.5">
                {exampleHanzi && <div className="font-han font-bold text-ink">{exampleHanzi}</div>}
                {examplePinyin && <div className="font-pinyin text-seal">{examplePinyin}</div>}
                {exampleVi && <div>{exampleVi}</div>}
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="font-bold text-ink block mb-1">Chữ Hán *</label>
              <input
                required
                value={hanzi}
                onChange={(e) => setHanzi(e.target.value)}
                placeholder="VD: 坚持"
                className="w-full px-3.5 py-2.5 rounded-xl border border-black/10 bg-white focus:outline-none focus:border-seal font-han text-sm font-bold"
              />
            </div>
            <div>
              <label className="font-bold text-ink block mb-1">Pinyin *</label>
              <input
                required
                value={pinyin}
                onChange={(e) => setPinyin(e.target.value)}
                placeholder="VD: jiān chí"
                className="w-full px-3.5 py-2.5 rounded-xl border border-black/10 bg-white focus:outline-none focus:border-seal font-pinyin"
              />
            </div>
          </div>

          <div>
            <label className="font-bold text-ink block mb-1">Nghĩa tiếng Việt *</label>
            <input
              required
              value={meaning}
              onChange={(e) => setMeaning(e.target.value)}
              placeholder="VD: Kiên trì, bền bỉ"
              className="w-full px-3.5 py-2.5 rounded-xl border border-black/10 bg-white focus:outline-none focus:border-seal font-medium"
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="font-bold text-ink block mb-1">Cấp HSK</label>
              <select
                value={hskLevel}
                onChange={(e) => setHskLevel(Number(e.target.value))}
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
              <label className="font-bold text-ink block mb-1">Từ loại</label>
              <input
                value={pos}
                onChange={(e) => setPos(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-black/10 bg-white font-medium"
              />
            </div>
            <div>
              <label className="font-bold text-ink block mb-1">Chủ đề</label>
              <input
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-black/10 bg-white font-medium"
              />
            </div>
          </div>

          <div className="space-y-2.5 pt-2 border-t border-black/5">
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-muted">
              Câu ví dụ minh họa
            </div>
            <input
              value={exampleHanzi}
              onChange={(e) => setExampleHanzi(e.target.value)}
              placeholder="Câu chữ Hán (VD: 学习汉语需要坚持。)"
              className="w-full px-3.5 py-2 rounded-xl border border-black/10 bg-white font-han"
            />
            <input
              value={examplePinyin}
              onChange={(e) => setExamplePinyin(e.target.value)}
              placeholder="Pinyin ví dụ (VD: Xuéxí Hànyǔ xūyào jiānchí.)"
              className="w-full px-3.5 py-2 rounded-xl border border-black/10 bg-white font-pinyin"
            />
            <input
              value={exampleVi}
              onChange={(e) => setExampleVi(e.target.value)}
              placeholder="Dịch nghĩa tiếng Việt"
              className="w-full px-3.5 py-2 rounded-xl border border-black/10 bg-white"
            />
          </div>

          <div className="pt-2 flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl bg-white border border-black/10 font-bold text-ink hover:bg-black/5"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={saving}
              className="flex-1 py-2.5 rounded-xl seal-stamp text-white font-bold shadow-md hover:opacity-95 disabled:opacity-60 inline-flex items-center justify-center gap-1.5"
            >
              <CheckCircle2 className="w-4 h-4" />
              {saving ? 'Đang lưu vào PostgreSQL...' : isEdit ? 'Cập nhật Từ vựng' : 'Lưu vào Kho HSK'}
            </button>
          </div>
        </form>
      </aside>
    </div>
  );
}

export function LearnerAccountDrawer({
  editingUser,
  onClose,
  onSaved,
  notify
}: {
  editingUser: UserSummary | null;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
  notify: (msg: string, type?: 'info' | 'success' | 'ai' | 'warn') => void;
}) {
  const isEdit = Boolean(editingUser);
  const [name, setName] = useState(editingUser?.name || '');
  const [email, setEmail] = useState(editingUser?.email || '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [currentLevel, setCurrentLevel] = useState(editingUser?.currentLevel || 'Mới bắt đầu (HSK 0)');
  const [targetLevel, setTargetLevel] = useState(editingUser?.targetLevel || 'HSK 1');
  const [isActive, setIsActive] = useState(editingUser ? editingUser.isActive : true);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !email.trim()) {
      notify('Vui lòng nhập đầy đủ họ tên và email học viên.', 'warn');
      return;
    }
    if (!isEdit && password.length < 6) {
      notify('Mật khẩu học viên tối thiểu 6 ký tự.', 'warn');
      return;
    }
    if (isEdit && password.length > 0 && password.length < 6) {
      notify('Mật khẩu mới tối thiểu 6 ký tự (hoặc để trống để giữ nguyên).', 'warn');
      return;
    }
    setSaving(true);
    try {
      if (isEdit && editingUser) {
        await apiFetch(`/admin/users/${editingUser.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: name.trim(),
            email: email.trim(),
            ...(password ? { password } : {}),
            currentLevel,
            targetLevel,
            isActive
          })
        });
        notify(`Đã cập nhật tài khoản học viên "${name.trim()}".`, 'success');
      } else {
        await apiFetch('/admin/users', {
          method: 'POST',
          body: JSON.stringify({
            name: name.trim(),
            email: email.trim(),
            password,
            currentLevel,
            targetLevel,
            isActive
          })
        });
        notify(`Đã tạo tài khoản học viên "${name.trim()}".`, 'success');
      }
      await onSaved();
      onClose();
    } catch (err: any) {
      notify(err.message || 'Không thể lưu tài khoản học viên.', 'warn');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-lacquer/45 backdrop-blur-sm flex justify-end"
    >
      <aside className="w-full max-w-md bg-xuan h-full shadow-2xl border-l border-black/10 flex flex-col slide-in-right">
        <div className="px-6 py-4 bg-white border-b border-black/5 flex items-center justify-between">
          <div>
            <div className="text-[10px] font-extrabold uppercase tracking-wider text-seal flex items-center gap-1">
              <UserPlus className="w-3.5 h-3.5" />
              {isEdit ? 'Chỉnh sửa học viên' : 'Thêm học viên mới'}
            </div>
            <h3 className="font-extrabold text-base text-ink">
              {isEdit ? editingUser?.name : 'Tạo tài khoản Học viên'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl hover:bg-black/5 text-muted hover:text-ink"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-4 text-xs">
          <div className="px-3 py-2 rounded-xl bg-celadon-soft/70 text-celadon text-[11px] font-semibold">
            Quyền tài khoản cố định: <b>Học viên (LEARNER)</b> · Hệ thống tự khởi tạo lộ trình HSK tương ứng.
          </div>

          <div>
            <label className="font-bold text-ink block mb-1">Họ và tên *</label>
            <input
              required
              minLength={2}
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ví dụ: Nguyễn Minh Tuấn"
              className="w-full px-3.5 py-2.5 rounded-xl border border-black/10 bg-white text-base sm:text-xs focus:outline-none focus:border-seal"
            />
          </div>

          <div>
            <label className="font-bold text-ink block mb-1">Email đăng nhập *</label>
            <input
              required
              type="email"
              maxLength={120}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="hocvien@example.com"
              className="w-full px-3.5 py-2.5 rounded-xl border border-black/10 bg-white text-base sm:text-xs focus:outline-none focus:border-seal"
            />
          </div>

          <div>
            <label className="font-bold text-ink block mb-1">
              {isEdit ? 'Đặt lại mật khẩu mới (tùy chọn)' : 'Mật khẩu *'}
            </label>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                required={!isEdit}
                minLength={isEdit ? undefined : 6}
                maxLength={72}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={isEdit ? 'Để trống nếu giữ mật khẩu hiện tại' : 'Tối thiểu 6 ký tự'}
                className="w-full px-3.5 py-2.5 pr-10 rounded-xl border border-black/10 bg-white text-base sm:text-xs focus:outline-none focus:border-seal"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-3 top-2.5 text-muted hover:text-ink"
                aria-label="Hiện hoặc ẩn mật khẩu"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="font-bold text-ink block mb-1">Trình độ hiện tại</label>
              <select
                value={currentLevel}
                onChange={(e) => setCurrentLevel(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-black/10 bg-white text-base sm:text-xs font-bold"
              >
                <option value="Mới bắt đầu (HSK 0)">Mới bắt đầu (HSK 0)</option>
                <option value="HSK 1">HSK 1</option>
                <option value="HSK 2">HSK 2</option>
                <option value="HSK 3">HSK 3</option>
                <option value="HSK 4">HSK 4</option>
                <option value="HSK 5">HSK 5</option>
              </select>
            </div>
            <div>
              <label className="font-bold text-ink block mb-1">Mục tiêu HSK</label>
              <select
                value={targetLevel}
                onChange={(e) => setTargetLevel(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-black/10 bg-white text-base sm:text-xs font-bold text-seal"
              >
                <option value="HSK 1">HSK 1</option>
                <option value="HSK 2">HSK 2</option>
                <option value="HSK 3">HSK 3</option>
                <option value="HSK 4">HSK 4</option>
                <option value="HSK 5">HSK 5</option>
              </select>
            </div>
          </div>

          <div className="p-3.5 rounded-2xl bg-white border border-black/5 flex items-center justify-between gap-3">
            <div>
              <div className="font-bold text-ink">Trạng thái tài khoản</div>
              <div className="text-[11px] text-muted">
                {isActive ? 'Cho phép học viên đăng nhập và học tập' : 'Tạm khóa, không thể đăng nhập'}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setIsActive((v) => !v)}
              className={`px-3 py-1.5 rounded-xl text-[11px] font-bold transition ${
                isActive ? 'bg-celadon-soft text-celadon' : 'bg-seal-soft text-seal'
              }`}
            >
              {isActive ? 'Hoạt động' : 'Đang khóa'}
            </button>
          </div>

          <div className="pt-3 flex items-center gap-2 border-t border-black/5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl bg-white border border-black/10 font-bold text-ink hover:bg-black/5"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={saving}
              className="flex-1 py-2.5 rounded-xl seal-stamp text-white font-bold shadow-md hover:opacity-95 disabled:opacity-60"
            >
              {saving ? 'Đang lưu...' : isEdit ? 'Lưu thay đổi' : 'Tạo tài khoản học viên'}
            </button>
          </div>
        </form>
      </aside>
    </div>
  );
}

export function User360Drawer({
  userId,
  onClose,
  onUpdated,
  onEditUser,
  onDeleteUser,
  notify
}: {
  userId: string;
  onClose: () => void;
  onUpdated: () => Promise<void> | void;
  onEditUser?: (user: UserSummary) => void;
  onDeleteUser?: (user: UserSummary) => void;
  notify: (msg: string, type?: 'info' | 'success' | 'ai' | 'warn') => void;
}) {
  const [detail, setDetail] = useState<UserDetail360Response | null>(null);
  const [loading, setLoading] = useState(true);
  const [acting, setActing] = useState(false);

  const loadDetail = async () => {
    setLoading(true);
    try {
      const data = await apiFetch<UserDetail360Response>(`/admin/users/${userId}/detail`);
      setDetail(data);
    } catch (err: any) {
      notify(err.message || 'Không thể tải hồ sơ 360° học viên.', 'warn');
      onClose();
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDetail();
  }, [userId]);

  const handleToggleLock = async () => {
    if (!detail) return;
    setActing(true);
    try {
      await apiFetch(`/admin/users/${detail.user.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !detail.user.isActive })
      });
      notify(
        detail.user.isActive
          ? `Đã tạm khóa tài khoản ${detail.user.name}.`
          : `Đã mở khóa tài khoản ${detail.user.name}.`,
        'success'
      );
      await loadDetail();
      await onUpdated();
    } catch (err: any) {
      notify(err.message || 'Cập nhật trạng thái thất bại.', 'warn');
    } finally {
      setActing(false);
    }
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-40 bg-lacquer/45 backdrop-blur-sm flex justify-end"
    >
      <aside className="w-full max-w-lg bg-xuan h-full shadow-2xl border-l border-black/10 flex flex-col slide-in-right">
        <div className="px-6 py-4 bg-white border-b border-black/5 flex items-center justify-between">
          <div>
            <div className="text-[10px] font-extrabold uppercase tracking-wider text-celadon">
              Hồ sơ Học viên 360°
            </div>
            <h3 className="font-extrabold text-base text-ink">
              {detail ? detail.user.name : 'Đang tải dữ liệu...'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl hover:bg-black/5 text-muted hover:text-ink"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-5 text-xs">
          {loading || !detail ? (
            <div className="luminous-card rounded-2xl p-8 text-center text-muted font-medium">
              Đang tổng hợp dữ liệu PostgreSQL &amp; biểu đồ Radar 5 kỹ năng...
            </div>
          ) : (
            <>
              {/* Profile Header */}
              <div className="lacquer-panel text-white rounded-3xl p-5 flex items-center justify-between gap-4">
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-12 h-12 rounded-2xl seal-stamp flex items-center justify-center font-extrabold text-base shrink-0">
                    {detail.user.name
                      .split(/\s+/)
                      .slice(-2)
                      .map((p) => p[0])
                      .join('')
                      .toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <div className="font-extrabold text-base truncate">{detail.user.name}</div>
                    <div className="text-[11px] text-slate-300 truncate">{detail.user.email}</div>
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      <span className="px-2 py-0.5 rounded-md bg-white/10 text-[10px] font-bold">
                        {detail.user.currentLevel} → {detail.user.targetLevel}
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-amber-400/20 text-amber-300 text-[10px] font-bold">
                        🔥 Streak {detail.user.streak} ngày
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                          detail.user.isActive
                            ? 'bg-emerald-400/20 text-emerald-300'
                            : 'bg-red-500/30 text-red-200'
                        }`}
                      >
                        {detail.user.isActive ? 'Hoạt động' : 'Đã khóa'}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Quick Summary Metrics */}
              <div className="grid grid-cols-4 gap-2">
                {[
                  { lb: 'Từ vựng', val: detail.summary.masteredVocab + detail.summary.learningVocab },
                  { lb: 'Ngữ pháp', val: detail.summary.grammarDone },
                  { lb: 'Bài viết AI', val: detail.summary.writingsCount },
                  { lb: 'Đề HSK', val: detail.summary.attemptsCount }
                ].map((m) => (
                  <div key={m.lb} className="luminous-card rounded-2xl p-3 text-center">
                    <div className="font-mono font-extrabold text-lg text-ink tabular-nums">
                      {m.val}
                    </div>
                    <div className="text-[10px] font-bold text-muted">{m.lb}</div>
                  </div>
                ))}
              </div>

              {/* AI Long-Term Competency Profile (Synced with Learner Portal) */}
              {detail.aiProfile && (
                <LearnerAiProfilePanel profile={detail.aiProfile} compact />
              )}

              {/* 5-Skill Radar */}
              <div className="luminous-card rounded-3xl p-4">
                <div className="flex items-center justify-between mb-2">
                  <h4 className="font-extrabold text-ink">Radar 5 kỹ năng thực tế</h4>
                  <span className="text-[10px] font-bold text-celadon">
                    Mục tiêu ngày {detail.user.dailyGoalPct}%
                  </span>
                </div>
                <SkillRadarSvg
                  stats={detail.skills.map((s) => ({ label: s.label, pct: s.score }))}
                />
              </div>

              {/* AI Roadmap */}
              <div className="luminous-card rounded-3xl p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <h4 className="font-extrabold text-ink flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-indigo-600" />
                    Lộ trình cá nhân hóa AI
                  </h4>
                  <span className="text-[10px] font-bold text-muted">
                    {detail.roadmapStages.length} chặng
                  </span>
                </div>
                {detail.roadmapStages.length === 0 ? (
                  <p className="text-muted text-[11px]">Chưa có chặng lộ trình nào.</p>
                ) : (
                  <div className="space-y-1.5">
                    {detail.roadmapStages.map((st) => (
                      <div
                        key={st.id}
                        className="px-3 py-2 rounded-xl bg-white border border-black/5 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-ink truncate">
                            {st.weekLabel} · {st.title}
                          </div>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-bold shrink-0 ${
                            st.status === 'done'
                              ? 'bg-celadon-soft text-celadon'
                              : st.status === 'active'
                              ? 'bg-seal-soft text-seal'
                              : 'bg-slate-100 text-muted'
                          }`}
                        >
                          {st.status}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Recent Exams & Writings */}
              {(detail.recentAttempts.length > 0 || detail.recentWritings.length > 0) && (
                <div className="luminous-card rounded-3xl p-4 space-y-2.5">
                  <h4 className="font-extrabold text-ink">Lịch sử luyện thi &amp; bài viết</h4>
                  {detail.recentAttempts.map((a) => (
                    <div
                      key={`att-${a.id}`}
                      className="px-3 py-2 rounded-xl bg-white border border-black/5 flex items-center justify-between"
                    >
                      <span className="font-semibold text-ink truncate">{a.examTitle}</span>
                      <span className="tabular-nums font-bold text-celadon shrink-0">
                        {a.score}/{a.totalQuestions} câu
                      </span>
                    </div>
                  ))}
                  {detail.recentWritings.map((w) => (
                    <div
                      key={`wr-${w.id}`}
                      className="px-3 py-2 rounded-xl bg-white border border-black/5 flex items-center justify-between gap-2"
                    >
                      <span className="font-han text-ink truncate">
                        {w.hasHandwritingImage ? '✍️ ' : '⌨️ '}
                        {w.content}
                      </span>
                      <span className="font-mono font-bold text-indigo-600 shrink-0">
                        {w.scoreOverall.toFixed(1)}/10
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {/* Admin Actions */}
              {detail.user.role === 'ADMIN' ? (
                <div className="pt-2 px-3.5 py-2.5 rounded-xl bg-gold-soft/70 gold-hairline text-[11px] font-semibold text-ink inline-flex items-center gap-2 w-full">
                  <Shield className="w-4 h-4 text-gold shrink-0" />
                  Tài khoản Quản trị duy nhất của hệ thống (không thể khóa hoặc tạo thêm Admin).
                </div>
              ) : (
                <div className="pt-2 flex flex-wrap gap-2">
                  {onEditUser && (
                    <button
                      type="button"
                      disabled={acting}
                      onClick={() => {
                        onClose();
                        onEditUser(detail.user);
                      }}
                      className="flex-1 py-2.5 px-3 rounded-xl bg-white border border-black/10 font-bold text-ink hover:border-lacquer inline-flex items-center justify-center gap-1.5 transition"
                    >
                      <Edit3 className="w-3.5 h-3.5" /> Sửa thông tin
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={acting}
                    onClick={handleToggleLock}
                    className={`flex-1 py-2.5 px-3 rounded-xl font-bold inline-flex items-center justify-center gap-1.5 transition ${
                      detail.user.isActive
                        ? 'bg-amber-50 text-amber-800 border border-amber-300/60 hover:bg-amber-100'
                        : 'bg-celadon-soft text-celadon hover:bg-celadon hover:text-white'
                    }`}
                  >
                    {detail.user.isActive ? (
                      <>
                        <Lock className="w-3.5 h-3.5" /> Khóa tài khoản
                      </>
                    ) : (
                      <>
                        <Unlock className="w-3.5 h-3.5" /> Mở khóa
                      </>
                    )}
                  </button>
                  {onDeleteUser && (
                    <button
                      type="button"
                      disabled={acting}
                      onClick={() => {
                        onClose();
                        onDeleteUser(detail.user);
                      }}
                      className="py-2.5 px-3 rounded-xl bg-seal-soft text-seal hover:bg-seal hover:text-white font-bold inline-flex items-center justify-center gap-1.5 transition"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Xóa
                    </button>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
