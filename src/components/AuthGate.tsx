import React, { useEffect, useState } from 'react';
import { signInWithPopup } from 'firebase/auth';
import { ArrowLeft, KeyRound, Lock, Phone, ShieldCheck, User, UserPlus } from 'lucide-react';
import { apiRequest, setSessionToken } from '../lib/api';
import { auth, googleProvider } from '../lib/firebase';
import { AdminBootstrapStatus, PublicUser } from '../types';
import { BrandLogo } from './BrandLogo';
import { PWAInstallButton } from './PWAInstall';

interface AuthGateProps {
  logoUrl: string;
  appName: string;
  onAuthenticated: (user: PublicUser, token: string) => void;
}

type Mode = 'register' | 'verify' | 'admin';

export const AuthGate: React.FC<AuthGateProps> = ({ logoUrl, appName, onAuthenticated }) => {
  const [mode, setMode] = useState<Mode>('register');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [pinMode, setPinMode] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [statusKind, setStatusKind] = useState<'info' | 'error' | 'success'>('info');
  const [loading, setLoading] = useState(false);

  // Admin state
  const [adminBootstrap, setAdminBootstrap] = useState<AdminBootstrapStatus | null>(null);
  const [adminPhone, setAdminPhone] = useState('+249116758993');
  const [adminPasscode, setAdminPasscode] = useState('');
  const [adminPasscodeConfirm, setAdminPasscodeConfirm] = useState('');

  useEffect(() => {
    apiRequest<AdminBootstrapStatus>('/api/admin/bootstrap-status')
      .then((res) => setAdminBootstrap(res))
      .catch(() => {});
  }, []);

  const showMsg = (kind: 'info' | 'error' | 'success', msg: string) => {
    setStatusKind(kind);
    setStatusMessage(msg);
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setStatusMessage('');
    try {
      const res = await apiRequest<{ message: string }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({ name, phone }),
      });
      showMsg('success', res.message);
      setMode('verify');
    } catch (err) {
      showMsg('error', err instanceof Error ? err.message : 'تعذر إرسال طلب التسجيل.');
    } finally {
      setLoading(false);
    }
  };

  const handleCheckStatus = async () => {
    if (!phone.trim()) {
      showMsg('error', 'أدخل رقم الهاتف أولاً للتحقق من حالة الطلب.');
      return;
    }
    setLoading(true);
    setStatusMessage('');
    try {
      const res = await apiRequest<{ status: string; hasActiveCode?: boolean; hasPin?: boolean }>(
        `/api/auth/status?phone=${encodeURIComponent(phone)}`,
      );
      if (res.status === 'none') {
        showMsg('info', 'لا يوجد طلب تسجيل لهذا الرقم بعد. أرسل طلب تسجيل جديد أولاً.');
      } else if (res.status === 'pending') {
        showMsg('info', 'طلبك قيد مراجعة الإدارة. لا يمكنك الدخول قبل الموافقة وتفعيل رمز التحقق.');
      } else if (res.status === 'rejected') {
        showMsg('error', 'تم رفض طلب التسجيل لهذا الرقم من قِبل الإدارة.');
      } else if (res.status === 'banned') {
        showMsg('error', 'هذا الحساب محظور من قِبل الإدارة.');
      } else if (res.status === 'approved') {
        setPinMode(false);
        showMsg(
          'success',
          res.hasActiveCode
            ? 'تمت الموافقة على طلبك وأُصدر رمز تحقق. أدخل الرمز المكون من 6 أرقام.'
            : 'تمت الموافقة على طلبك. بانتظار قيام الإدارة بإنشاء وإرسال رمز التحقق.',
        );
      } else if (res.status === 'registered') {
        showMsg(
          'info',
          res.hasPin
            ? 'هذا الرقم مسجل ومفعّل. يمكنك الدخول برمز PIN الخاص بك أو طلب رمز تحقق من الإدارة.'
            : 'هذا الرقم مسجل ومفعّل. اضغط على «طلب رمز دخول من الإدارة» لإصدار رمز مؤقت.',
        );
        if (res.hasPin) setPinMode(true);
      }
    } catch (err) {
      showMsg('error', err instanceof Error ? err.message : 'تعذر فحص حالة الطلب.');
    } finally {
      setLoading(false);
    }
  };

  const handleRequestLoginCode = async () => {
    if (!phone.trim()) {
      showMsg('error', 'أدخل رقم الهاتف المسجل أولاً.');
      return;
    }
    setLoading(true);
    setStatusMessage('');
    try {
      const res = await apiRequest<{ message: string }>('/api/auth/request-login-code', {
        method: 'POST',
        body: JSON.stringify({ phone }),
      });
      showMsg('success', res.message);
    } catch (err) {
      showMsg('error', err instanceof Error ? err.message : 'تعذر إرسال طلب رمز الدخول.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOrPin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setStatusMessage('');
    try {
      const endpoint = pinMode ? '/api/auth/login-pin' : '/api/auth/verify';
      const body = pinMode ? { phone, pin: code } : { phone, code };
      const res = await apiRequest<{ token: string; user: PublicUser }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      setSessionToken(res.token);
      onAuthenticated(res.user, res.token);
    } catch (err) {
      showMsg('error', err instanceof Error ? err.message : 'فشل التحقق.');
    } finally {
      setLoading(false);
    }
  };

  const handleAdminSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setStatusMessage('');
    try {
      if (adminBootstrap?.needsSetup) {
        if (adminPasscode !== adminPasscodeConfirm) {
          showMsg('error', 'تأكيد كلمة المرور غير مطابق.');
          setLoading(false);
          return;
        }
        const res = await apiRequest<{ token: string; user: PublicUser }>('/api/admin/setup', {
          method: 'POST',
          body: JSON.stringify({ phone: adminPhone, passcode: adminPasscode }),
        });
        setSessionToken(res.token);
        onAuthenticated(res.user, res.token);
      } else {
        const res = await apiRequest<{ token: string; user: PublicUser }>('/api/admin/login', {
          method: 'POST',
          body: JSON.stringify({ passcode: adminPasscode }),
        });
        setSessionToken(res.token);
        onAuthenticated(res.user, res.token);
      }
    } catch (err) {
      showMsg('error', err instanceof Error ? err.message : 'تعذر تسجيل دخول الإدارة.');
    } finally {
      setLoading(false);
    }
  };

  const handleAdminGoogleSignIn = async () => {
    setLoading(true);
    setStatusMessage('');
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      const idToken = await cred.user.getIdToken();
      const res = await apiRequest<{ token: string; user: PublicUser }>('/api/admin/login-google', {
        method: 'POST',
        body: JSON.stringify({ idToken }),
      });
      setSessionToken(res.token);
      onAuthenticated(res.user, res.token);
    } catch (err) {
      showMsg('error', err instanceof Error ? err.message : 'تعذر تسجيل الدخول عبر Google.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div dir="rtl" className="min-h-screen bg-[#08080A] text-[#E6E8EC] grid lg:grid-cols-12">
      {/* Editorial Brand Visual Side (Desktop) */}
      <aside className="relative hidden lg:flex lg:col-span-6 xl:col-span-7 flex-col justify-between p-12 overflow-hidden border-l border-[#1E1E26]">
        <img
          src="/src/assets/images/auth_obsidian_backdrop_1798612966840.jpg"
          alt="خلفية ALSHUKRI PLUS المعمارية الفاخرة"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-55"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#08080A] via-[#08080A]/65 to-[#08080A]/45" />

        <div className="relative z-10 flex items-center justify-between">
          <BrandLogo logoUrl={logoUrl} appName={appName} size="md" />
          <PWAInstallButton compact />
        </div>

        <div className="relative z-10 max-w-xl">
          <h1 className="text-4xl xl:text-5xl font-semibold leading-[1.2] text-[#F1F3F6] [text-wrap:balance]">
            تواصل خاص وآمن
            <br />
            <span className="silver-gradient-text">تحت إشراف مباشر</span>
          </h1>
          <p className="mt-5 text-base leading-relaxed text-[#A4AAB6] max-w-lg">
            منصة مراسلة اجتماعية فاخرة تعتمد على الاسم ورقم الهاتف فقط، مع مراجعة يدوية لكل طلب
            تسجيل وإصدار رموز تحقق مؤقتة ومشفرة للاستخدام مرة واحدة.
          </p>
          <div className="mt-10 grid grid-cols-3 gap-6 border-t border-[#26262F] pt-7 text-sm">
            <div>
              <div className="text-[#F1F3F6] font-semibold">بدون بريد إلكتروني</div>
              <div className="mt-1 text-xs text-[#8F96A3]">تسجيل بالاسم والهاتف فقط</div>
            </div>
            <div>
              <div className="text-[#F1F3F6] font-semibold">موافقة الإدارة</div>
              <div className="mt-1 text-xs text-[#8F96A3]">تفعيل يدوي قبل الدخول</div>
            </div>
            <div>
              <div className="text-[#F1F3F6] font-semibold">مراسلة فورية</div>
              <div className="mt-1 text-xs text-[#8F96A3]">محادثات ومجموعات وحالات</div>
            </div>
          </div>
        </div>

        <div className="relative z-10 flex items-center gap-3 text-xs text-[#8F96A3]">
          <span>ALSHUKRI PLUS</span>
          <span aria-hidden="true">·</span>
          <span>واجهة عربية RTL</span>
          <span aria-hidden="true">·</span>
          <span>تحقق يدوي آمن عبر SMS أو WhatsApp</span>
        </div>
      </aside>

      {/* Auth Form Side */}
      <main className="lg:col-span-6 xl:col-span-5 flex flex-col justify-between p-6 sm:p-10 lg:p-12">
        <div className="flex items-center justify-between lg:hidden mb-8">
          <BrandLogo logoUrl={logoUrl} appName={appName} size="sm" />
          <PWAInstallButton compact />
        </div>

        <div className="w-full max-w-md mx-auto my-auto">
          <div className="mb-7">
            <h2 className="text-2xl font-semibold text-[#F1F3F6]">
              {mode === 'register'
                ? 'طلب تسجيل حساب جديد'
                : mode === 'verify'
                  ? 'التفعيل وتسجيل الدخول'
                  : 'بوابة المدير الرئيسي'}
            </h2>
            <p className="mt-2 text-sm text-[#8F96A3]">
              {mode === 'register'
                ? 'أدخل اسمك ورقم هاتفك فقط. سيتم إرسال طلبك للإدارة للمراجعة.'
                : mode === 'verify'
                  ? 'أدخل رقم هاتفك مع رمز التحقق المرسل لك من الإدارة أو رمز PIN الخاص بك.'
                  : 'تسجيل دخول محمي ومخصص لإدارة المستخدمين وطلبات التسجيل.'}
            </p>
          </div>

          {/* Mode Tabs */}
          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#121217] border border-[#23232C] mb-6">
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setStatusMessage('');
              }}
              className={`py-2.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                mode === 'register'
                  ? 'bg-[#22222B] text-[#F1F3F6]'
                  : 'text-[#8F96A3] hover:text-[#E6E8EC]'
              }`}
            >
              تسجيل جديد
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('verify');
                setStatusMessage('');
              }}
              className={`py-2.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                mode === 'verify'
                  ? 'bg-[#22222B] text-[#F1F3F6]'
                  : 'text-[#8F96A3] hover:text-[#E6E8EC]'
              }`}
            >
              تفعيل / دخول
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('admin');
                setStatusMessage('');
              }}
              className={`py-2.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                mode === 'admin'
                  ? 'bg-[#22222B] text-[#F1F3F6]'
                  : 'text-[#8F96A3] hover:text-[#E6E8EC]'
              }`}
            >
              الإدارة
            </button>
          </div>

          {statusMessage && (
            <div
              role="alert"
              className={`mb-5 rounded-xl border px-4 py-3 text-sm leading-relaxed ${
                statusKind === 'error'
                  ? 'border-red-500/35 bg-red-950/25 text-red-200'
                  : statusKind === 'success'
                    ? 'border-[#D4D8DF]/35 bg-[#1B1B24] text-[#F1F3F6]'
                    : 'border-[#2C2C38] bg-[#14141A] text-[#C8CDD6]'
              }`}
            >
              {statusMessage}
            </div>
          )}

          {mode === 'register' && (
            <form onSubmit={handleRegister} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#A4AAB6] mb-1.5">
                  الاسم الكامل
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-[#8F96A3] absolute right-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={80}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="مثال: أحمد الشكري"
                    className="w-full h-12 rounded-xl bg-[#111116] border border-[#282834] pr-10 pl-4 text-sm text-[#F1F3F6] placeholder:text-[#5F6673] focus:outline-none focus:border-[#9CA3AF]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#A4AAB6] mb-1.5">
                  رقم الهاتف (مع رمز الدولة)
                </label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-[#8F96A3] absolute right-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="tel"
                    required
                    dir="ltr"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+249XXXXXXXXX"
                    className="w-full h-12 rounded-xl bg-[#111116] border border-[#282834] pr-10 pl-4 text-sm text-[#F1F3F6] text-right font-mono placeholder:text-[#5F6673] focus:outline-none focus:border-[#9CA3AF]"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full h-12 rounded-xl silver-btn text-sm font-semibold flex items-center justify-center gap-2 mt-2"
              >
                <UserPlus className="w-4 h-4" />
                <span>{loading ? 'جارٍ إرسال الطلب...' : 'إرسال طلب التسجيل للإدارة'}</span>
              </button>

              <p className="text-xs text-[#8F96A3] leading-relaxed pt-2">
                لا يُطلب بريد إلكتروني للمستخدمين. بعد موافقة المدير الرئيسي ستستلم رمز التحقق
                يدوياً عبر SMS أو WhatsApp.
              </p>
            </form>
          )}

          {mode === 'verify' && (
            <form onSubmit={handleVerifyOrPin} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#A4AAB6] mb-1.5">
                  رقم الهاتف
                </label>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Phone className="w-4 h-4 text-[#8F96A3] absolute right-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="tel"
                      required
                      dir="ltr"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+249XXXXXXXXX"
                      className="w-full h-12 rounded-xl bg-[#111116] border border-[#282834] pr-10 pl-4 text-sm text-[#F1F3F6] text-right font-mono placeholder:text-[#5F6673] focus:outline-none focus:border-[#9CA3AF]"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleCheckStatus}
                    disabled={loading}
                    className="h-12 px-4 rounded-xl border border-[#2E2E3B] bg-[#16161D] text-xs font-medium text-[#D4D8DF] hover:border-[#8F96A3] transition-colors whitespace-nowrap shrink-0"
                  >
                    فحص الحالة
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between text-xs pt-1">
                <span className="text-[#A4AAB6] font-medium">
                  {pinMode ? 'رمز الدخول الشخصي (PIN)' : 'رمز التحقق من الإدارة (6 أرقام)'}
                </span>
                <button
                  type="button"
                  onClick={() => setPinMode((v) => !v)}
                  className="text-[#D4D8DF] hover:text-white underline underline-offset-4"
                >
                  {pinMode ? 'استخدام رمز الإدارة المؤقت' : 'لدي رمز PIN خاص'}
                </button>
              </div>

              <div className="relative">
                <KeyRound className="w-4 h-4 text-[#8F96A3] absolute right-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  dir="ltr"
                  maxLength={6}
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/[^\d٠-٩۰-۹]/g, '').slice(0, 6))}
                  placeholder="000000"
                  className="w-full h-12 rounded-xl bg-[#111116] border border-[#282834] pr-10 pl-4 text-center text-lg tracking-[0.45em] font-mono tabular-nums text-[#F1F3F6] placeholder:text-[#4C5260] focus:outline-none focus:border-[#9CA3AF]"
                />
              </div>

              <button
                type="submit"
                disabled={loading || code.length < 6}
                className="w-full h-12 rounded-xl silver-btn text-sm font-semibold flex items-center justify-center gap-2"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>{loading ? 'جارٍ التحقق...' : pinMode ? 'تسجيل الدخول' : 'تفعيل الحساب والدخول'}</span>
              </button>

              <button
                type="button"
                onClick={handleRequestLoginCode}
                disabled={loading}
                className="w-full h-11 rounded-xl border border-[#282834] bg-transparent text-xs text-[#A4AAB6] hover:text-[#F1F3F6] hover:border-[#4B5060] transition-colors"
              >
                مستخدم مسجل مسبقاً؟ اطلب رمز دخول جديد من الإدارة
              </button>
            </form>
          )}

          {mode === 'admin' && (
            <div className="space-y-4">
              {adminBootstrap?.needsSetup && (
                <div className="rounded-xl border border-[#3E3E4E] bg-[#14141B] p-4 text-xs leading-relaxed text-[#C8CDD6]">
                  إعداد التشغيل الأول للمدير الرئيسي: أنشئ كلمة مرور محمية (تُحفظ مشفرة على الخادم)
                  لتأمين لوحة تحكم الإدارة فوراً.
                </div>
              )}

              <form onSubmit={handleAdminSubmit} className="space-y-4">
                {adminBootstrap?.needsSetup && (
                  <div>
                    <label className="block text-xs font-medium text-[#A4AAB6] mb-1.5">
                      رقم هاتف المدير الرئيسي
                    </label>
                    <input
                      type="tel"
                      dir="ltr"
                      required
                      value={adminPhone}
                      onChange={(e) => setAdminPhone(e.target.value)}
                      className="w-full h-12 rounded-xl bg-[#111116] border border-[#282834] px-4 text-sm text-right font-mono text-[#F1F3F6] focus:outline-none focus:border-[#9CA3AF]"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-[#A4AAB6] mb-1.5">
                    {adminBootstrap?.needsSetup ? 'تعيين كلمة مرور الإدارة الجديدة' : 'كلمة مرور الإدارة'}
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-[#8F96A3] absolute right-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="password"
                      required
                      minLength={adminBootstrap?.needsSetup ? 8 : 1}
                      value={adminPasscode}
                      onChange={(e) => setAdminPasscode(e.target.value)}
                      placeholder="••••••••"
                      className="w-full h-12 rounded-xl bg-[#111116] border border-[#282834] pr-10 pl-4 text-sm text-[#F1F3F6] focus:outline-none focus:border-[#9CA3AF]"
                    />
                  </div>
                </div>

                {adminBootstrap?.needsSetup && (
                  <div>
                    <label className="block text-xs font-medium text-[#A4AAB6] mb-1.5">
                      تأكيد كلمة مرور الإدارة
                    </label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={adminPasscodeConfirm}
                      onChange={(e) => setAdminPasscodeConfirm(e.target.value)}
                      placeholder="••••••••"
                      className="w-full h-12 rounded-xl bg-[#111116] border border-[#282834] px-4 text-sm text-[#F1F3F6] focus:outline-none focus:border-[#9CA3AF]"
                    />
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full h-12 rounded-xl silver-btn text-sm font-semibold flex items-center justify-center gap-2"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>
                    {loading
                      ? 'جارٍ التحقق...'
                      : adminBootstrap?.needsSetup
                        ? 'تأمين وتفعيل لوحة الإدارة'
                        : 'دخول لوحة الإدارة'}
                  </span>
                </button>
              </form>

              <div className="relative py-2 flex items-center">
                <div className="flex-1 border-t border-[#23232C]" />
                <span className="px-3 text-xs text-[#6E7482]">أو</span>
                <div className="flex-1 border-t border-[#23232C]" />
              </div>

              <button
                type="button"
                disabled={loading}
                onClick={handleAdminGoogleSignIn}
                className="w-full h-12 rounded-xl border border-[#2E2E3B] bg-[#14141A] text-sm font-medium text-[#E6E8EC] hover:border-[#8F96A3] transition-colors flex items-center justify-center gap-2"
              >
                <ShieldCheck className="w-4 h-4 text-[#D4D8DF]" />
                <span>التحقق بحساب Google المعتمد للإدارة</span>
              </button>
            </div>
          )}
        </div>

        <footer className="mt-8 pt-5 border-t border-[#1C1C23] flex flex-wrap items-center justify-between gap-2 text-xs text-[#6E7482]">
          <span>ALSHUKRI PLUS · حماية متقدمة للحسابات</span>
          <span>التحقق اليدوي نشط · الربط التلقائي للرسائل اختياري</span>
        </footer>
      </main>
    </div>
  );
};
