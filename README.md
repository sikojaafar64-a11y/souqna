# سوقنا — نسخة ثابتة على GitHub Pages + Supabase

سوق عربي (RTL) فيه منتجات، تسجيل باسم مستخدم وكلمة سر، رسائل بين الأعضاء،
تقييمات بالنجوم، طلبات شراء، ولوحة إدارة. الواجهة ثابتة تُستضاف مجاناً على
GitHub Pages، والبيانات والصور والمصادقة على Supabase.

## الروابط

- الموقع: <https://sikojaafar64-a11y.github.io/souqna/>
- المستودع: <https://github.com/sikojaafar64-a11y/souqna>
- مشروع Supabase: `latvrufvabmjwyuvqakm.supabase.co`

## أول حساب = مدير المنظمة

أول حساب يسجّل على الموقع يصبح مديراً تلقائياً. سجّل بحسابك القديم
(`SBOTXR`) بنفس اسم المستخدم لتستعيد الإدارة.

## الإعداد (تم مرة واحدة)

1. أُنشئ مشروع Supabase مجاني.
2. نُفِّذ محتوى `supabase/schema.sql` كاملاً من **SQL Editor** (الجداول + الصلاحيات + الصور).
3. عُطِّل **Confirm email** من **Authentication → Sign In / Providers → Email**
   (لأن أسماء المستخدمين تُحوَّل لبريد داخلي).
4. وُضع `Project URL` و`Publishable key` (أو `anon` key) في `config.js`.
5. رُفعت الملفات إلى GitHub وفُعِّل **Settings → Pages → Deploy from a branch → main / (root)**.

المفتاح العام (publishable/anon) آمن للنشر؛ الحماية كلها بقواعد RLS داخل
`schema.sql`. لا تضع أبداً `service_role` أو `secret key` في الواجهة.

## الصيانة

- مشاريع Supabase المجانية تتوقف بعد أسبوع بلا أي طلب. ملف
  `.github/workflows/keepalive.yml` يرسل طلباً كل يومين ليبقى المشروع شغّالاً.
  GitHub يوقف الجدولة بعد ~60 يوم بلا نشاط في المستودع؛ إن توقفت أعد تفعيلها
  من تبويب Actions.
- سياسة حذف العضو تنفَّذ عبر دالة `admin_delete_user` (مدير فقط).
- الصور تُخزَّن في bucket اسمه `products` بحد 4MB، وتُضغط في المتصفح قبل الرفع.

## إعادة الإعداد من الصفر

1. نفّذ `supabase/schema.sql` في مشروع Supabase جديد.
2. عطّل **Confirm email**.
3. ضع `supabaseUrl` و`supabaseAnonKey` في `config.js`.
4. حدّث رابط المشروع في `.github/workflows/keepalive.yml`.
