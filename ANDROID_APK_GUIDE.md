# دليل تجهيز تطبيق ALSHUKRI PLUS كملف Android APK

## 1. المتطلبات الأساسية
- Node.js 20+
- Android Studio مع Android SDK (API 34+)
- Java JDK 17+

## 2. رفع شعار ALSHUKRI الأصلي
يمكنك وضع ملف الشعار الأصلي مباشرة في المسار:
`public/alshukri-logo.png`
أو رفعه من **لوحة تحكم الإدارة -> إعدادات التطبيق** ليظهر فوراً دون أي تغيير أو تشويه.

## 3. تفعيل إرسال SMS أو WhatsApp التلقائي (اختياري)
حالياً يعمل إرسال رموز التحقق **يدوياً** عبر نسخ الرمز أو فتح رابط WhatsApp / SMS مباشرة من لوحة الإدارة.
لتفعيل الإرسال التلقائي عبر خادم حقيقي، أضف المتغيرات التالية في إعدادات البيئة (Secrets) بعد ربط حساب Twilio أو Meta WhatsApp Business API:
- `TWILIO_ACCOUNT_SID`
- `TWILIO_AUTH_TOKEN`
- `TWILIO_PHONE_NUMBER`
- `WHATSAPP_CLOUD_TOKEN`
- `WHATSAPP_PHONE_NUMBER_ID`

## 4. خطوات بناء ملف APK
```bash
npm install
npm install @capacitor/core @capacitor/cli @capacitor/android
npm run build
npx cap add android
npx cap sync android
npx cap open android
```
من داخل **Android Studio**: اختر `Build -> Build Bundle(s) / APK(s) -> Build APK(s)` للحصول على ملف `app-debug.apk`.
للإنتاج، اربط `server.url` في `capacitor.config.ts` برابط الخادم المنشور ليعمل التطبيق مع المحادثات الفورية وWebSocket.

## 5. نشر Firebase Cloud Functions (اختياري)
مجلد `functions/` يحتوي على مخطط الدوال السحابية (إنشاء والتحقق من OTP وتنظيف الحالات المنتهية بعد 24 ساعة). نشرها يتطلب ترقية مشروع Firebase إلى خطة **Blaze** وتنفيذ:
```bash
firebase deploy --only firestore:rules,storage,functions
```
