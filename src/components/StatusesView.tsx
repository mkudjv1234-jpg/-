import React, { useRef, useState } from 'react';
import { Clock, Eye, Image as ImageIcon, Plus, Trash2, X } from 'lucide-react';
import { apiRequest, formatRelativeArabic, uploadMediaFile } from '../lib/api';
import { PrivacyLevel, PublicUser, StatusItem } from '../types';
import { UserAvatar } from './BrandLogo';

interface StatusesViewProps {
  me: PublicUser;
  statuses: StatusItem[];
  onRefresh: () => void;
  onNotify: (msg: string) => void;
}

const BG_TONES: Record<string, string> = {
  obsidian: 'from-[#0E0E13] via-[#1C1C24] to-[#08080A]',
  graphite: 'from-[#1F2229] via-[#14161B] to-[#0A0B0E]',
  silver: 'from-[#3B404B] via-[#1F2229] to-[#0D0E12]',
  slate: 'from-[#1A1D24] via-[#272B35] to-[#0B0C10]',
};

const PRIVACY_LABELS: Record<PrivacyLevel, string> = {
  all: 'الكل',
  contacts: 'جهات الاتصال',
  only_me: 'أنا فقط',
};

export const StatusesView: React.FC<StatusesViewProps> = ({
  me,
  statuses,
  onRefresh,
  onNotify,
}) => {
  const [creating, setCreating] = useState(false);
  const [kind, setKind] = useState<'text' | 'image' | 'video'>('text');
  const [text, setText] = useState('');
  const [mediaUrl, setMediaUrl] = useState('');
  const [bgTone, setBgTone] = useState('obsidian');
  const [privacy, setPrivacy] = useState<PrivacyLevel>(me.privacy.statusPrivacy || 'all');
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [activeStatus, setActiveStatus] = useState<StatusItem | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const myStatuses = statuses.filter((s) => s.authorId === me.id);
  const otherStatuses = statuses.filter((s) => s.authorId !== me.id);

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const uploaded = await uploadMediaFile(file);
      if (uploaded.kind === 'image' || uploaded.kind === 'video') {
        setKind(uploaded.kind);
        setMediaUrl(uploaded.url);
      } else {
        onNotify('يرجى اختيار صورة أو فيديو للحالة.');
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر رفع الملف.');
    } finally {
      setUploading(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiRequest('/api/statuses', {
        method: 'POST',
        body: JSON.stringify({ kind, text, mediaUrl, bgTone, privacy }),
      });
      setCreating(false);
      setText('');
      setMediaUrl('');
      setKind('text');
      onNotify('تم نشر الحالة وستختفي تلقائياً بعد 24 ساعة.');
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر نشر الحالة.');
    } finally {
      setSubmitting(false);
    }
  };

  const openStatus = async (item: StatusItem) => {
    setActiveStatus(item);
    if (!item.viewedByMe && item.authorId !== me.id) {
      try {
        await apiRequest(`/api/statuses/${item.id}/view`, { method: 'POST' });
        onRefresh();
      } catch {
        // Non-blocking view receipt
      }
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await apiRequest(`/api/statuses/${id}`, { method: 'DELETE' });
      setActiveStatus(null);
      onNotify('تم حذف الحالة.');
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر حذف الحالة.');
    }
  };

  const remainingHours = (expiresAtMs: number) =>
    Math.max(1, Math.ceil((expiresAtMs - Date.now()) / (1000 * 60 * 60)));

  return (
    <div className="h-full overflow-y-auto p-5 lg:p-8 pb-24 lg:pb-8">
      <div className="max-w-4xl mx-auto">
        <div className="flex items-center justify-between gap-4 border-b border-[#22222B] pb-5">
          <div>
            <h1 className="text-xl font-semibold text-[#F1F3F6]">الحالات</h1>
            <p className="mt-1 text-xs text-[#8F96A3]">
              تختفي الحالات تلقائياً بعد 24 ساعة · مع تحكم كامل بالخصوصية والمشاهدات
            </p>
          </div>
          <button
            type="button"
            onClick={() => setCreating(true)}
            className="h-11 px-4 rounded-xl silver-btn text-sm font-semibold flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>حالة جديدة</span>
          </button>
        </div>

        {/* My Statuses */}
        <section className="mt-7">
          <h2 className="text-sm font-medium text-[#A4AAB6] mb-3">حالاتي ({myStatuses.length})</h2>
          {myStatuses.length === 0 ? (
            <button
              type="button"
              onClick={() => setCreating(true)}
              className="w-full rounded-2xl border border-dashed border-[#2F2F3C] bg-[#101015] p-6 text-center hover:border-[#6A7180] transition-colors"
            >
              <span className="text-sm text-[#C8CDD6]">انشر أول حالة نصية أو صورة أو فيديو</span>
              <span className="block mt-1 text-xs text-[#6E7482]">صالحة لمدة 24 ساعة</span>
            </button>
          ) : (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {myStatuses.map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => openStatus(st)}
                  className="group text-right rounded-2xl border border-[#26262F] bg-[#121218] overflow-hidden hover:border-[#6B7280] transition-colors"
                >
                  <div className={`relative h-36 bg-gradient-to-br ${BG_TONES[st.bgTone || 'obsidian']} flex items-center justify-center p-4`}>
                    {st.kind === 'image' && st.mediaUrl ? (
                      <img src={st.mediaUrl} alt={st.text || 'حالة'} className="absolute inset-0 w-full h-full object-cover" />
                    ) : st.kind === 'video' && st.mediaUrl ? (
                      <video src={st.mediaUrl} className="absolute inset-0 w-full h-full object-cover" muted />
                    ) : (
                      <p className="text-sm font-medium text-[#F1F3F6] line-clamp-3 text-center">
                        {st.text}
                      </p>
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent" />
                    <div className="absolute bottom-2.5 right-3 left-3 flex items-center justify-between text-xs text-[#E6E8EC]">
                      <span className="flex items-center gap-1 tabular-nums">
                        <Eye className="w-3.5 h-3.5" />
                        {st.views.length}
                      </span>
                      <span>{PRIVACY_LABELS[st.privacy]}</span>
                    </div>
                  </div>
                  <div className="px-3.5 py-2.5 flex items-center justify-between text-xs text-[#8F96A3]">
                    <span>{formatRelativeArabic(st.createdAt)}</span>
                    <span className="flex items-center gap-1 tabular-nums">
                      <Clock className="w-3 h-3" />
                      {remainingHours(st.expiresAtMs)} س
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Recent Statuses from Others */}
        <section className="mt-9">
          <h2 className="text-sm font-medium text-[#A4AAB6] mb-3">
            التحديثات الأخيرة ({otherStatuses.length})
          </h2>
          {otherStatuses.length === 0 ? (
            <div className="rounded-2xl border border-[#22222B] bg-[#0F0F14] p-8 text-center text-sm text-[#6E7482]">
              لا توجد حالات من مستخدمين آخرين حالياً.
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {otherStatuses.map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => openStatus(st)}
                  className="text-right rounded-2xl border border-[#26262F] bg-[#121218] overflow-hidden hover:border-[#8F96A3] transition-colors"
                >
                  <div className={`relative h-44 bg-gradient-to-br ${BG_TONES[st.bgTone || 'obsidian']} flex items-center justify-center p-4`}>
                    {st.kind === 'image' && st.mediaUrl ? (
                      <img src={st.mediaUrl} alt={st.authorName} className="absolute inset-0 w-full h-full object-cover" />
                    ) : st.kind === 'video' && st.mediaUrl ? (
                      <video src={st.mediaUrl} className="absolute inset-0 w-full h-full object-cover" muted />
                    ) : (
                      <p className="text-sm font-medium text-[#F1F3F6] line-clamp-4 text-center">
                        {st.text}
                      </p>
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/30" />
                    <div className="absolute top-3 right-3 flex items-center gap-2">
                      <UserAvatar name={st.authorName} url={st.authorAvatarUrl} size="xs" />
                      <span className="text-xs font-medium text-white">{st.authorName}</span>
                    </div>
                    <div className="absolute bottom-2.5 right-3 left-3 flex items-center justify-between text-xs text-[#D4D8DF]">
                      <span>{formatRelativeArabic(st.createdAt)}</span>
                      <span>{st.viewedByMe ? 'تمت المشاهدة' : 'جديدة'}</span>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Create Status Modal */}
      {creating && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <form
            onSubmit={handleCreate}
            className="w-full max-w-md rounded-2xl border border-[#2C2C38] bg-[#131318] p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-[#F1F3F6]">نشر حالة جديدة</h3>
              <button
                type="button"
                onClick={() => setCreating(false)}
                className="p-2 text-[#8F96A3] hover:text-white"
                aria-label="إغلاق"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex items-center gap-2">
              <input
                ref={fileRef}
                type="file"
                accept="image/*,video/*"
                onChange={handleFile}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => {
                  setKind('text');
                  setMediaUrl('');
                }}
                className={`flex-1 py-2 rounded-lg text-xs font-medium border ${
                  kind === 'text'
                    ? 'border-[#D4D8DF] bg-[#22222C] text-white'
                    : 'border-[#2B2B36] text-[#8F96A3]'
                }`}
              >
                حالة نصية
              </button>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                disabled={uploading}
                className={`flex-1 py-2 rounded-lg text-xs font-medium border flex items-center justify-center gap-1.5 ${
                  kind !== 'text'
                    ? 'border-[#D4D8DF] bg-[#22222C] text-white'
                    : 'border-[#2B2B36] text-[#8F96A3]'
                }`}
              >
                <ImageIcon className="w-3.5 h-3.5" />
                <span>{uploading ? 'جارٍ الرفع...' : 'صورة / فيديو'}</span>
              </button>
            </div>

            {mediaUrl && kind === 'image' && (
              <img src={mediaUrl} alt="معاينة" className="w-full h-44 object-cover rounded-xl border border-[#2C2C38]" />
            )}
            {mediaUrl && kind === 'video' && (
              <video src={mediaUrl} controls className="w-full h-44 object-cover rounded-xl border border-[#2C2C38]" />
            )}

            <textarea
              rows={3}
              maxLength={700}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={kind === 'text' ? 'اكتب حالتك هنا...' : 'أضف تعليقاً (اختياري)...'}
              className="w-full rounded-xl bg-[#0D0D12] border border-[#292935] p-3.5 text-sm text-[#F1F3F6] placeholder:text-[#5F6673] focus:outline-none focus:border-[#9CA3AF]"
            />

            {kind === 'text' && (
              <div className="flex items-center gap-2">
                <span className="text-xs text-[#8F96A3]">الخلفية:</span>
                {Object.keys(BG_TONES).map((tone) => (
                  <button
                    key={tone}
                    type="button"
                    onClick={() => setBgTone(tone)}
                    className={`w-7 h-7 rounded-full bg-gradient-to-br ${BG_TONES[tone]} border ${
                      bgTone === tone ? 'border-[#F1F3F6] scale-110' : 'border-[#333340]'
                    }`}
                    aria-label={tone}
                  />
                ))}
              </div>
            )}

            <div>
              <label className="block text-xs text-[#8F96A3] mb-1.5">من يمكنه المشاهدة؟</label>
              <select
                value={privacy}
                onChange={(e) => setPrivacy(e.target.value as PrivacyLevel)}
                className="w-full h-11 rounded-xl bg-[#0D0D12] border border-[#292935] px-3 text-sm text-[#F1F3F6] focus:outline-none focus:border-[#9CA3AF]"
              >
                <option value="all">الكل</option>
                <option value="contacts">جهات الاتصال فقط</option>
                <option value="only_me">أنا فقط</option>
              </select>
            </div>

            <button
              type="submit"
              disabled={submitting || uploading || (kind === 'text' && !text.trim()) || (kind !== 'text' && !mediaUrl)}
              className="w-full h-11 rounded-xl silver-btn text-sm font-semibold"
            >
              {submitting ? 'جارٍ النشر...' : 'نشر الحالة (24 ساعة)'}
            </button>
          </form>
        </div>
      )}

      {/* Fullscreen Status Viewer */}
      {activeStatus && (
        <div className="fixed inset-0 z-50 bg-black/95 flex flex-col">
          <div className="flex items-center justify-between p-4 border-b border-[#1E1E26]">
            <div className="flex items-center gap-3">
              <UserAvatar name={activeStatus.authorName} url={activeStatus.authorAvatarUrl} size="sm" />
              <div>
                <div className="text-sm font-semibold text-white">{activeStatus.authorName}</div>
                <div className="text-xs text-[#8F96A3]">
                  {formatRelativeArabic(activeStatus.createdAt)} · {PRIVACY_LABELS[activeStatus.privacy]}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {(activeStatus.authorId === me.id || me.role === 'super_admin') && (
                <button
                  type="button"
                  onClick={() => handleDelete(activeStatus.id)}
                  className="p-2.5 rounded-xl border border-[#2D2D3A] text-red-300 hover:bg-red-950/40"
                  aria-label="حذف الحالة"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setActiveStatus(null)}
                className="p-2.5 rounded-xl border border-[#2D2D3A] text-[#E6E8EC]"
                aria-label="إغلاق"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className={`flex-1 flex items-center justify-center p-6 bg-gradient-to-br ${BG_TONES[activeStatus.bgTone || 'obsidian']}`}>
            {activeStatus.kind === 'image' && activeStatus.mediaUrl ? (
              <div className="max-w-2xl max-h-full text-center">
                <img src={activeStatus.mediaUrl} alt={activeStatus.text || 'حالة'} className="max-h-[65vh] rounded-2xl object-contain mx-auto" />
                {activeStatus.text && <p className="mt-4 text-sm text-[#F1F3F6]">{activeStatus.text}</p>}
              </div>
            ) : activeStatus.kind === 'video' && activeStatus.mediaUrl ? (
              <div className="max-w-2xl max-h-full text-center">
                <video src={activeStatus.mediaUrl} controls autoPlay className="max-h-[65vh] rounded-2xl mx-auto" />
                {activeStatus.text && <p className="mt-4 text-sm text-[#F1F3F6]">{activeStatus.text}</p>}
              </div>
            ) : (
              <p className="max-w-lg text-2xl sm:text-3xl font-medium leading-relaxed text-[#F1F3F6] text-center">
                {activeStatus.text}
              </p>
            )}
          </div>

          {(activeStatus.authorId === me.id || me.role === 'super_admin') && (
            <div className="p-4 border-t border-[#1E1E26] bg-[#0B0B0F] max-h-48 overflow-y-auto">
              <div className="max-w-lg mx-auto">
                <div className="flex items-center gap-2 text-xs text-[#C8CDD6] mb-2">
                  <Eye className="w-4 h-4" />
                  <span className="tabular-nums">المشاهدات ({activeStatus.views.length})</span>
                </div>
                {activeStatus.views.length === 0 ? (
                  <p className="text-xs text-[#6E7482]">لا توجد مشاهدات حتى الآن.</p>
                ) : (
                  <div className="space-y-1.5">
                    {activeStatus.views.map((v) => (
                      <div key={v.userId} className="flex items-center justify-between text-xs text-[#A4AAB6]">
                        <span>{v.name}</span>
                        <span>{formatRelativeArabic(v.viewedAt)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
