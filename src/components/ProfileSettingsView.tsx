import React, { useRef, useState } from 'react';
import { Camera, KeyRound, LogOut, Save, Shield } from 'lucide-react';
import { apiRequest, uploadMediaFile } from '../lib/api';
import { PrivacyLevel, PublicUser } from '../types';
import { UserAvatar } from './BrandLogo';
import { PWAInstallButton } from './PWAInstall';

interface ProfileSettingsViewProps {
  me: PublicUser;
  onUpdated: (user: PublicUser) => void;
  onLogout: () => void;
  onNotify: (msg: string) => void;
}

export const ProfileSettingsView: React.FC<ProfileSettingsViewProps> = ({
  me,
  onUpdated,
  onLogout,
  onNotify,
}) => {
  const [name, setName] = useState(me.name);
  const [bio, setBio] = useState(me.bio || '');
  const [avatarUrl, setAvatarUrl] = useState(me.avatarUrl || '');
  const [showPhone, setShowPhone] = useState(me.privacy.showPhone);
  const [showLastSeen, setShowLastSeen] = useState(me.privacy.showLastSeen);
  const [showReadReceipts, setShowReadReceipts] = useState(me.privacy.showReadReceipts);
  const [statusPrivacy, setStatusPrivacy] = useState<PrivacyLevel>(me.privacy.statusPrivacy);
  const [newPin, setNewPin] = useState('');
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const handleAvatar = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const up = await uploadMediaFile(file);
      if (up.kind !== 'image') {
        onNotify('يرجى اختيار صورة صالحة.');
        return;
      }
      setAvatarUrl(up.url);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر رفع الصورة الشخصية.');
    } finally {
      setUploading(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiRequest<{ user: PublicUser }>('/api/me', {
        method: 'PATCH',
        body: JSON.stringify({
          name,
          bio,
          avatarUrl,
          privacy: { showPhone, showLastSeen, showReadReceipts, statusPrivacy },
        }),
      });
      onUpdated(res.user);
      onNotify('تم حفظ بيانات الملف الشخصي وإعدادات الخصوصية.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر حفظ التغييرات.');
    } finally {
      setSaving(false);
    }
  };

  const handleSavePin = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/me/pin', {
        method: 'POST',
        body: JSON.stringify({ pin: newPin }),
      });
      setNewPin('');
      onUpdated({ ...me, hasPin: true });
      onNotify('تم تفعيل رمز الدخول السريع (PIN) بنجاح.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر حفظ رمز PIN.');
    }
  };

  return (
    <div className="h-full overflow-y-auto p-5 lg:p-8 pb-24 lg:pb-8">
      <div className="max-w-2xl mx-auto space-y-6">
        <div className="border-b border-[#22222B] pb-5 flex items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold text-[#F1F3F6]">الملف الشخصي والخصوصية</h1>
            <p className="mt-1 text-xs text-[#8F96A3]">
              {me.role === 'super_admin' ? 'حساب المدير الرئيسي' : 'حساب عضو مفعّل'} ·{' '}
              <span dir="ltr" className="font-mono">{me.phone}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="h-10 px-4 rounded-xl border border-[#343442] bg-[#14141A] text-xs font-medium text-[#E6E8EC] hover:border-red-400/50 hover:text-red-200 transition-colors flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            <LogOut className="w-4 h-4" />
            <span>خروج</span>
          </button>
        </div>

        <form onSubmit={handleSave} className="rounded-2xl border border-[#24242E] bg-[#111116] p-6 space-y-5">
          <div className="flex items-center gap-4">
            <UserAvatar name={name || me.name} url={avatarUrl} size="xl" online={me.isOnline} />
            <div>
              <input ref={fileRef} type="file" accept="image/*" onChange={handleAvatar} className="hidden" />
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileRef.current?.click()}
                className="h-10 px-4 rounded-xl border border-[#373744] bg-[#191921] text-xs font-medium text-[#E6E8EC] hover:border-[#8F96A3] flex items-center gap-2"
              >
                <Camera className="w-4 h-4" />
                <span>{uploading ? 'جارٍ الرفع...' : 'تغيير الصورة الشخصية'}</span>
              </button>
              <p className="mt-1.5 text-xs text-[#6E7482]">PNG أو JPEG أو WebP</p>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs text-[#A4AAB6] mb-1.5">اسم المستخدم</label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full h-11 rounded-xl bg-[#0B0B0F] border border-[#292935] px-3.5 text-sm text-[#F1F3F6] focus:outline-none focus:border-[#9CA3AF]"
              />
            </div>
            <div>
              <label className="block text-xs text-[#A4AAB6] mb-1.5">رقم الهاتف (مرتبط بالحساب)</label>
              <input
                type="text"
                dir="ltr"
                readOnly
                value={me.phone || ''}
                className="w-full h-11 rounded-xl bg-[#0B0B0F]/60 border border-[#23232C] px-3.5 text-sm text-right font-mono text-[#8F96A3]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs text-[#A4AAB6] mb-1.5">النبذة الشخصية</label>
            <textarea
              rows={3}
              maxLength={240}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="اكتب نبذة مختصرة عنك..."
              className="w-full rounded-xl bg-[#0B0B0F] border border-[#292935] p-3.5 text-sm text-[#F1F3F6] placeholder:text-[#5F6673] focus:outline-none focus:border-[#9CA3AF]"
            />
          </div>

          <div className="border-t border-[#22222B] pt-5 space-y-3.5">
            <div className="flex items-center gap-2 text-sm font-medium text-[#E6E8EC]">
              <Shield className="w-4 h-4 text-[#C8CDD6]" />
              <span>إعدادات الخصوصية</span>
            </div>

            <label className="flex items-center justify-between gap-4 cursor-pointer">
              <div>
                <div className="text-sm text-[#E6E8EC]">إظهار رقم الهاتف للآخرين</div>
                <div className="text-xs text-[#6E7482]">يبقى ظاهراً دائماً للمدير الرئيسي فقط عند الإغلاق</div>
              </div>
              <input
                type="checkbox"
                checked={showPhone}
                onChange={(e) => setShowPhone(e.target.checked)}
                className="w-4 h-4 accent-[#D4D8DF]"
              />
            </label>

            <label className="flex items-center justify-between gap-4 cursor-pointer">
              <div>
                <div className="text-sm text-[#E6E8EC]">إظهار حالة الاتصال وآخر ظهور</div>
                <div className="text-xs text-[#6E7482]">التحكم في ظهور مؤشر «متصل الآن»</div>
              </div>
              <input
                type="checkbox"
                checked={showLastSeen}
                onChange={(e) => setShowLastSeen(e.target.checked)}
                className="w-4 h-4 accent-[#D4D8DF]"
              />
            </label>

            <label className="flex items-center justify-between gap-4 cursor-pointer">
              <div>
                <div className="text-sm text-[#E6E8EC]">مؤشرات قراءة الرسائل</div>
                <div className="text-xs text-[#6E7482]">إرسال علامة القراءة الفضية المزدوجة</div>
              </div>
              <input
                type="checkbox"
                checked={showReadReceipts}
                onChange={(e) => setShowReadReceipts(e.target.checked)}
                className="w-4 h-4 accent-[#D4D8DF]"
              />
            </label>

            <div className="flex items-center justify-between gap-4 pt-1">
              <div className="text-sm text-[#E6E8EC]">الخصوصية الافتراضية للحالات</div>
              <select
                value={statusPrivacy}
                onChange={(e) => setStatusPrivacy(e.target.value as PrivacyLevel)}
                className="h-10 rounded-xl bg-[#0B0B0F] border border-[#292935] px-3 text-xs text-[#F1F3F6]"
              >
                <option value="all">الكل</option>
                <option value="contacts">جهات الاتصال فقط</option>
                <option value="only_me">أنا فقط</option>
              </select>
            </div>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full h-11 rounded-xl silver-btn text-sm font-semibold flex items-center justify-center gap-2"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'جارٍ الحفظ...' : 'حفظ التغييرات'}</span>
          </button>
        </form>

        {me.role !== 'super_admin' && (
          <form onSubmit={handleSavePin} className="rounded-2xl border border-[#24242E] bg-[#111116] p-6 space-y-4">
            <div className="flex items-center gap-2 text-sm font-medium text-[#E6E8EC]">
              <KeyRound className="w-4 h-4 text-[#C8CDD6]" />
              <span>رمز الدخول السريع (اختياري)</span>
            </div>
            <p className="text-xs text-[#8F96A3] leading-relaxed">
              {me.hasPin
                ? 'لديك رمز PIN مفعّل حالياً للدخول لاحقاً دون انتظار رمز جديد من الإدارة.'
                : 'عيّن رمز PIN من 6 أرقام لتسهيل تسجيل دخولك مستقبلاً (يُحفظ مشفراً على الخادم).'}
            </p>
            <div className="flex gap-2">
              <input
                type="password"
                inputMode="numeric"
                maxLength={6}
                dir="ltr"
                value={newPin}
                onChange={(e) => setNewPin(e.target.value.replace(/[^\d]/g, '').slice(0, 6))}
                placeholder="6 أرقام"
                className="flex-1 h-11 rounded-xl bg-[#0B0B0F] border border-[#292935] px-4 text-center font-mono tracking-[0.4em] text-[#F1F3F6] focus:outline-none focus:border-[#9CA3AF]"
              />
              <button
                type="submit"
                disabled={newPin.length !== 6}
                className="h-11 px-5 rounded-xl border border-[#3E3E4E] bg-[#1A1A22] text-xs font-medium text-[#F1F3F6] disabled:opacity-40 whitespace-nowrap"
              >
                حفظ PIN
              </button>
            </div>
          </form>
        )}

        <PWAInstallButton />
      </div>
    </div>
  );
};
