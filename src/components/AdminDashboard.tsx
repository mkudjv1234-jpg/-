import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Ban,
  CheckCircle2,
  Copy,
  KeyRound,
  MessageCircle,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import { apiRequest, formatRelativeArabic, uploadBrandLogoFile } from '../lib/api';
import { AdminOverviewData, AppConfig } from '../types';
import { UserAvatar } from './BrandLogo';

interface AdminDashboardProps {
  onConfigUpdated: (config: AppConfig) => void;
  onNotify: (msg: string) => void;
}

type AdminTab = 'overview' | 'requests' | 'users' | 'groups' | 'reports' | 'settings';

interface IssuedCodeModal {
  code: string;
  phone: string;
  name: string;
  expiresAtMs: number;
  messageText: string;
  whatsappUrl: string;
  smsUrl: string;
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  onConfigUpdated,
  onNotify,
}) => {
  const [tab, setTab] = useState<AdminTab>('requests');
  const [data, setData] = useState<AdminOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [issuedCode, setIssuedCode] = useState<IssuedCodeModal | null>(null);
  const [userSearch, setUserSearch] = useState('');

  // Editable app settings
  const [appName, setAppName] = useState('ALSHUKRI PLUS');
  const [allowRegistrations, setAllowRegistrations] = useState(true);
  const [otpExpiryMinutes, setOtpExpiryMinutes] = useState(15);
  const [maxFileSizeMb, setMaxFileSizeMb] = useState(20);
  const [savingConfig, setSavingConfig] = useState(false);
  const logoInputRef = useRef<HTMLInputElement>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<AdminOverviewData>('/api/admin/overview');
      setData(res);
      setAppName(res.config.appName);
      setAllowRegistrations(res.config.allowRegistrations);
      setOtpExpiryMinutes(res.config.otpExpiryMinutes);
      setMaxFileSizeMb(res.config.maxFileSizeMb);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر تحميل بيانات الإدارة.');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const approveRequest = async (id: string) => {
    try {
      await apiRequest(`/api/admin/requests/${id}/approve`, { method: 'POST' });
      onNotify('تمت الموافقة على الطلب. يمكنك الآن إنشاء رمز التحقق وإرساله يدوياً.');
      void loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر قبول الطلب.');
    }
  };

  const rejectRequest = async (id: string) => {
    try {
      await apiRequest(`/api/admin/requests/${id}/reject`, { method: 'POST' });
      onNotify('تم رفض الطلب.');
      void loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر رفض الطلب.');
    }
  };

  const generateCode = async (id: string) => {
    try {
      const res = await apiRequest<IssuedCodeModal>(`/api/admin/requests/${id}/generate-code`, {
        method: 'POST',
      });
      setIssuedCode(res);
      void loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر إنشاء رمز التحقق.');
    }
  };

  const generateUserLoginCode = async (userId: string) => {
    try {
      const res = await apiRequest<IssuedCodeModal>(`/api/admin/users/${userId}/generate-login-code`, {
        method: 'POST',
      });
      setIssuedCode(res);
      void loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر إنشاء رمز الدخول.');
    }
  };

  const toggleBan = async (userId: string, isBanned: boolean) => {
    try {
      await apiRequest(`/api/admin/users/${userId}/${isBanned ? 'unban' : 'ban'}`, { method: 'POST' });
      onNotify(isBanned ? 'تم إلغاء حظر المستخدم.' : 'تم حظر المستخدم وفصله فوراً.');
      void loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر تنفيذ الإجراء.');
    }
  };

  const deleteGroup = async (groupId: string) => {
    try {
      await apiRequest(`/api/admin/groups/${groupId}`, { method: 'DELETE' });
      onNotify('تم حذف المجموعة.');
      void loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر حذف المجموعة.');
    }
  };

  const updateReportStatus = async (id: string, status: string) => {
    try {
      await apiRequest(`/api/admin/reports/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      void loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر تحديث البلاغ.');
    }
  };

  const saveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      const res = await apiRequest<{ config: AppConfig }>('/api/admin/config', {
        method: 'PATCH',
        body: JSON.stringify({
          appName,
          allowRegistrations,
          otpExpiryMinutes: Number(otpExpiryMinutes),
          maxFileSizeMb: Number(maxFileSizeMb),
        }),
      });
      onConfigUpdated(res.config);
      onNotify('تم حفظ إعدادات التطبيق.');
      void loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر حفظ الإعدادات.');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleUploadLogo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const res = await uploadBrandLogoFile(file);
      onNotify('تم رفع شعار ALSHUKRI الأصلي وتطبيقه دون أي تعديل.');
      if (data) {
        const nextCfg = { ...data.config, logoUrl: res.logoUrl };
        onConfigUpdated(nextCfg);
      }
      void loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر رفع الشعار.');
    }
  };

  const copyText = async (txt: string, label: string) => {
    try {
      await navigator.clipboard.writeText(txt);
      onNotify(`تم نسخ ${label}.`);
    } catch {
      onNotify('تعذر النسخ تلقائياً. يرجى النسخ يدوياً.');
    }
  };

  const statusLabel = (s: string) =>
    s === 'pending'
      ? 'قيد الانتظار'
      : s === 'approved'
        ? 'تمت الموافقة'
        : s === 'rejected'
          ? 'مرفوض'
          : s === 'verified'
            ? 'مفعّل'
            : s;

  const filteredUsers =
    data?.users.filter((u) => {
      if (!userSearch.trim()) return true;
      const q = userSearch.toLowerCase();
      return u.name.toLowerCase().includes(q) || (u.phone || '').toLowerCase().includes(q);
    }) || [];

  return (
    <div className="h-full overflow-y-auto p-5 lg:p-8 pb-24 lg:pb-8">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#22222B] pb-5">
          <div>
            <h1 className="text-xl font-semibold text-[#F1F3F6] flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-[#D4D8DF]" />
              <span>لوحة تحكم الإدارة</span>
            </h1>
            <p className="mt-1 text-xs text-[#8F96A3]">
              إدارة طلبات التسجيل · إصدار رموز التحقق يدوياً · التحكم الكامل في المستخدمين والمجموعات
            </p>
          </div>
          <button
            type="button"
            onClick={loadOverview}
            className="h-10 px-4 rounded-xl border border-[#323240] bg-[#14141A] text-xs text-[#E6E8EC] hover:border-[#8F96A3] flex items-center gap-2"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>تحديث البيانات</span>
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="flex items-center gap-1 p-1 rounded-xl bg-[#111116] border border-[#22222B] overflow-x-auto">
          {(
            [
              ['overview', 'نظرة عامة'],
              ['requests', `الطلبات (${data?.stats.pendingRequests || 0})`],
              ['users', `المستخدمون (${data?.stats.totalUsers || 0})`],
              ['groups', `المجموعات (${data?.stats.totalGroups || 0})`],
              ['reports', `البلاغات (${data?.stats.openReports || 0})`],
              ['settings', 'إعدادات التطبيق'],
            ] as [AdminTab, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`px-3.5 py-2 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 transition-colors ${
                tab === id
                  ? 'bg-[#23232D] text-[#F1F3F6]'
                  : 'text-[#8F96A3] hover:text-[#E6E8EC]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {!data && loading && (
          <div className="p-10 text-center text-sm text-[#8F96A3]">جارٍ تحميل لوحة الإدارة...</div>
        )}

        {data && tab === 'overview' && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="rounded-2xl border border-[#24242E] bg-[#111116] p-5">
                <div className="text-xs text-[#8F96A3]">إجمالي المستخدمين</div>
                <div className="mt-2 text-3xl font-semibold text-[#F1F3F6] tabular-nums">
                  {data.stats.totalUsers}
                </div>
                <div className="mt-1 text-xs text-[#6E7482] tabular-nums">
                  نشط {data.stats.activeUsers} · متصل الآن {data.stats.onlineNow}
                </div>
              </div>
              <div className="rounded-2xl border border-[#24242E] bg-[#111116] p-5">
                <div className="text-xs text-[#8F96A3]">طلبات بانتظار المراجعة</div>
                <div className="mt-2 text-3xl font-semibold text-[#F1F3F6] tabular-nums">
                  {data.stats.pendingRequests}
                </div>
                <div className="mt-1 text-xs text-[#6E7482]">تتطلب موافقة يدوية</div>
              </div>
              <div className="rounded-2xl border border-[#24242E] bg-[#111116] p-5">
                <div className="text-xs text-[#8F96A3]">المجموعات النشطة</div>
                <div className="mt-2 text-3xl font-semibold text-[#F1F3F6] tabular-nums">
                  {data.stats.totalGroups}
                </div>
                <div className="mt-1 text-xs text-[#6E7482]">خاضعة لإشراف الإدارة</div>
              </div>
              <div className="rounded-2xl border border-[#24242E] bg-[#111116] p-5">
                <div className="text-xs text-[#8F96A3]">البلاغات المفتوحة</div>
                <div className="mt-2 text-3xl font-semibold text-[#F1F3F6] tabular-nums">
                  {data.stats.openReports}
                </div>
                <div className="mt-1 text-xs text-[#6E7482]">قيد المتابعة</div>
              </div>
            </div>

            <div className="rounded-2xl border border-[#24242E] bg-[#111116] p-6 space-y-3 text-sm">
              <h2 className="font-semibold text-[#F1F3F6]">حالة الربط الحقيقي للخدمات</h2>
              <div className="grid sm:grid-cols-3 gap-4 pt-2 text-xs">
                <div className="border-t border-[#22222B] pt-3">
                  <div className="text-[#8F96A3]">مشروع Firebase</div>
                  <div className="mt-1 font-mono text-[#E6E8EC]">
                    {data.providers.firebaseProjectId || 'غير متصل'}
                  </div>
                </div>
                <div className="border-t border-[#22222B] pt-3">
                  <div className="text-[#8F96A3]">بوابة SMS التلقائية</div>
                  <div className="mt-1 text-[#E6E8EC]">
                    {data.providers.smsConfigured
                      ? 'مرتبطة'
                      : 'غير مربوطة — يتم الإرسال يدوياً من لوحة الإدارة'}
                  </div>
                </div>
                <div className="border-t border-[#22222B] pt-3">
                  <div className="text-[#8F96A3]">بوابة WhatsApp التلقائية</div>
                  <div className="mt-1 text-[#E6E8EC]">
                    {data.providers.whatsappConfigured
                      ? 'مرتبطة'
                      : 'غير مربوطة — يتم الإرسال عبر رابط WhatsApp اليدوي'}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {data && tab === 'requests' && (
          <div className="rounded-2xl border border-[#24242E] bg-[#111116] overflow-hidden">
            {data.requests.length === 0 ? (
              <div className="p-10 text-center text-sm text-[#8F96A3]">
                لا توجد طلبات تسجيل أو دخول حالياً.
              </div>
            ) : (
              <div className="divide-y divide-[#1D1D26]">
                {data.requests.map((req) => (
                  <div
                    key={req.id}
                    className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-[#F1F3F6]">{req.name}</span>
                        <span className="text-xs text-[#6E7482]">·</span>
                        <span dir="ltr" className="text-xs font-mono text-[#C8CDD6]">
                          {req.phone}
                        </span>
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-[#8F96A3]">
                        <span>{req.type === 'login' ? 'طلب دخول' : 'تسجيل جديد'}</span>
                        <span>·</span>
                        <span>{statusLabel(req.status)}</span>
                        <span>·</span>
                        <span>{formatRelativeArabic(req.createdAt)}</span>
                        {req.hasActiveCode && (
                          <>
                            <span>·</span>
                            <span className="text-[#E6E8EC]">يوجد رمز فعال</span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {req.status === 'pending' && (
                        <>
                          <button
                            type="button"
                            onClick={() => approveRequest(req.id)}
                            className="h-9 px-3.5 rounded-xl silver-btn text-xs font-semibold flex items-center gap-1.5"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>موافقة</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => rejectRequest(req.id)}
                            className="h-9 px-3.5 rounded-xl border border-[#3B262B] bg-red-950/25 text-xs text-red-200 flex items-center gap-1.5"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            <span>رفض</span>
                          </button>
                        </>
                      )}
                      {req.status === 'approved' && (
                        <button
                          type="button"
                          onClick={() => generateCode(req.id)}
                          className="h-9 px-3.5 rounded-xl silver-btn text-xs font-semibold flex items-center gap-1.5"
                        >
                          <KeyRound className="w-3.5 h-3.5" />
                          <span>{req.hasActiveCode ? 'إعادة توليد الرمز' : 'إنشاء رمز تحقق'}</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {data && tab === 'users' && (
          <div className="space-y-4">
            <input
              type="text"
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
              placeholder="بحث بالاسم أو رقم الهاتف..."
              className="w-full max-w-sm h-10 rounded-xl bg-[#111116] border border-[#282834] px-3.5 text-sm text-[#F1F3F6]"
            />
            <div className="rounded-2xl border border-[#24242E] bg-[#111116] divide-y divide-[#1D1D26]">
              {filteredUsers.map((u) => (
                <div key={u.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <UserAvatar name={u.name} url={u.avatarUrl} size="sm" online={u.isOnline} />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#F1F3F6] truncate">{u.name}</div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[#8F96A3]">
                        <span dir="ltr" className="font-mono">{u.phone}</span>
                        <span>·</span>
                        <span>{u.role === 'super_admin' ? 'مدير رئيسي' : u.status === 'banned' ? 'محظور' : 'نشط'}</span>
                      </div>
                    </div>
                  </div>

                  {u.role !== 'super_admin' && (
                    <div className="flex items-center gap-2 shrink-0">
                      {u.status === 'active' && (
                        <button
                          type="button"
                          onClick={() => generateUserLoginCode(u.id)}
                          className="h-9 px-3 rounded-xl border border-[#323240] bg-[#181821] text-xs text-[#E6E8EC] flex items-center gap-1.5"
                        >
                          <KeyRound className="w-3.5 h-3.5" />
                          <span>رمز دخول</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => toggleBan(u.id, u.status === 'banned')}
                        className={`h-9 px-3 rounded-xl text-xs flex items-center gap-1.5 border ${
                          u.status === 'banned'
                            ? 'border-[#3E3E4E] bg-[#1A1A22] text-[#F1F3F6]'
                            : 'border-[#3B262B] bg-red-950/25 text-red-200'
                        }`}
                      >
                        <Ban className="w-3.5 h-3.5" />
                        <span>{u.status === 'banned' ? 'إلغاء الحظر' : 'حظر'}</span>
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {data && tab === 'groups' && (
          <div className="rounded-2xl border border-[#24242E] bg-[#111116] divide-y divide-[#1D1D26]">
            {data.groups.length === 0 ? (
              <div className="p-10 text-center text-sm text-[#8F96A3]">لا توجد مجموعات حالياً.</div>
            ) : (
              data.groups.map((g) => (
                <div key={g.id} className="p-4 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <UserAvatar name={g.title} url={g.avatarUrl} size="sm" />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#F1F3F6] truncate">{g.title}</div>
                      <div className="text-xs text-[#8F96A3] tabular-nums">
                        {g.members.length} أعضاء · {g.onlyAdminsSend ? 'إرسال للمشرفين فقط' : 'إرسال مفتوح'}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => deleteGroup(g.id)}
                    className="h-9 px-3 rounded-xl border border-[#3B262B] bg-red-950/25 text-xs text-red-200 flex items-center gap-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>حذف</span>
                  </button>
                </div>
              ))
            )}
          </div>
        )}

        {data && tab === 'reports' && (
          <div className="rounded-2xl border border-[#24242E] bg-[#111116] divide-y divide-[#1D1D26]">
            {data.reports.length === 0 ? (
              <div className="p-10 text-center text-sm text-[#8F96A3]">لا توجد بلاغات مسجلة.</div>
            ) : (
              data.reports.map((rep) => (
                <div key={rep.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-semibold text-[#F1F3F6]">
                      بلاغ عن: {rep.targetLabel}
                    </div>
                    <div className="mt-1 text-xs text-[#C8CDD6]">{rep.reason}</div>
                    <div className="mt-1 text-xs text-[#6E7482]">
                      المُبلّغ: {rep.reporterName} · {formatRelativeArabic(rep.createdAt)}
                    </div>
                  </div>
                  <select
                    value={rep.status}
                    onChange={(e) => updateReportStatus(rep.id, e.target.value)}
                    className="h-9 rounded-xl bg-[#0C0C10] border border-[#2C2C38] px-3 text-xs text-[#F1F3F6]"
                  >
                    <option value="open">مفتوح</option>
                    <option value="reviewed">قيد المراجعة</option>
                    <option value="resolved">تمت المعالجة</option>
                    <option value="dismissed">مغلق</option>
                  </select>
                </div>
              ))
            )}
          </div>
        )}

        {data && tab === 'settings' && (
          <div className="space-y-6 max-w-2xl">
            <div className="rounded-2xl border border-[#24242E] bg-[#111116] p-6 space-y-4">
              <h2 className="text-sm font-semibold text-[#F1F3F6]">شعار ALSHUKRI الأصلي</h2>
              <p className="text-xs text-[#8F96A3] leading-relaxed">
                ارفع ملف الشعار الأصلي (PNG / SVG / WebP) ليظهر مباشرة في جميع شاشات التطبيق دون أي تغيير أو إعادة رسم أو تشويه.
              </p>
              <input ref={logoInputRef} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" onChange={handleUploadLogo} className="hidden" />
              <button
                type="button"
                onClick={() => logoInputRef.current?.click()}
                className="h-10 px-4 rounded-xl border border-[#383846] bg-[#1A1A22] text-xs font-medium text-[#F1F3F6] hover:border-[#8F96A3] flex items-center gap-2"
              >
                <Upload className="w-4 h-4" />
                <span>رفع الشعار الأصلي</span>
              </button>
            </div>

            <form onSubmit={saveConfig} className="rounded-2xl border border-[#24242E] bg-[#111116] p-6 space-y-4">
              <div>
                <label className="block text-xs text-[#A4AAB6] mb-1.5">اسم التطبيق</label>
                <input
                  type="text"
                  required
                  value={appName}
                  onChange={(e) => setAppName(e.target.value)}
                  className="w-full h-11 rounded-xl bg-[#0B0B0F] border border-[#292935] px-3.5 text-sm text-[#F1F3F6]"
                />
              </div>

              <label className="flex items-center justify-between gap-4 cursor-pointer">
                <span className="text-sm text-[#E6E8EC]">فتح استقبال طلبات التسجيل الجديدة</span>
                <input
                  type="checkbox"
                  checked={allowRegistrations}
                  onChange={(e) => setAllowRegistrations(e.target.checked)}
                  className="w-4 h-4 accent-[#D4D8DF]"
                />
              </label>

              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-[#A4AAB6] mb-1.5">
                    مدة صلاحية رمز التحقق (دقيقة)
                  </label>
                  <input
                    type="number"
                    min={2}
                    max={60}
                    value={otpExpiryMinutes}
                    onChange={(e) => setOtpExpiryMinutes(Number(e.target.value))}
                    className="w-full h-11 rounded-xl bg-[#0B0B0F] border border-[#292935] px-3.5 text-sm tabular-nums text-[#F1F3F6]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#A4AAB6] mb-1.5">
                    الحد الأقصى لحجم الملف (MB)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={25}
                    value={maxFileSizeMb}
                    onChange={(e) => setMaxFileSizeMb(Number(e.target.value))}
                    className="w-full h-11 rounded-xl bg-[#0B0B0F] border border-[#292935] px-3.5 text-sm tabular-nums text-[#F1F3F6]"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={savingConfig}
                className="w-full h-11 rounded-xl silver-btn text-sm font-semibold"
              >
                {savingConfig ? 'جارٍ الحفظ...' : 'حفظ إعدادات التطبيق'}
              </button>
            </form>
          </div>
        )}
      </div>

      {/* One-time Manual OTP Handoff Modal */}
      {issuedCode && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl border border-[#343442] bg-[#121218] p-6 space-y-5">
            <div>
              <h3 className="text-base font-semibold text-[#F1F3F6]">تم إنشاء رمز التحقق بنجاح</h3>
              <p className="mt-1 text-xs text-[#8F96A3]">
                للمستخدم: {issuedCode.name} ·{' '}
                <span dir="ltr" className="font-mono">{issuedCode.phone}</span>
              </p>
            </div>

            <div className="rounded-xl border border-[#383A47] bg-[#0B0B0F] py-5 text-center">
              <div
                dir="ltr"
                className="text-4xl font-mono font-semibold tracking-[0.35em] text-[#F1F3F6] tabular-nums"
              >
                {issuedCode.code}
              </div>
              <div className="mt-2 text-xs text-[#8F96A3]">
                يُعرض مرة واحدة فقط · صالح للاستخدام مرة واحدة
              </div>
            </div>

            <p className="text-xs leading-relaxed text-[#A4AAB6]">
              يتم إرسال الرمز يدوياً بواسطتك عبر التطبيق الذي تختاره (لم يتم ربط مزود SMS أو WhatsApp API تلقائي بعد).
            </p>

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => copyText(issuedCode.code, 'رمز التحقق')}
                className="h-11 rounded-xl border border-[#343442] bg-[#1A1A22] text-xs text-[#E6E8EC] flex items-center justify-center gap-1.5"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>نسخ</span>
              </button>
              <a
                href={issuedCode.whatsappUrl}
                target="_blank"
                rel="noreferrer"
                className="h-11 rounded-xl silver-btn text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                <span>WhatsApp</span>
              </a>
              <a
                href={issuedCode.smsUrl}
                className="h-11 rounded-xl border border-[#343442] bg-[#1A1A22] text-xs text-[#E6E8EC] flex items-center justify-center gap-1.5"
              >
                <Smartphone className="w-3.5 h-3.5" />
                <span>SMS</span>
              </a>
            </div>

            <button
              type="button"
              onClick={() => setIssuedCode(null)}
              className="w-full h-10 rounded-xl border border-[#2B2B36] text-xs text-[#8F96A3] hover:text-white"
            >
              إغلاق
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
