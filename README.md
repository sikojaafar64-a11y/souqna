# سوقنا — نسخة ثابتة على GitHub Pages + Supabase

سوق عربي (RTL) فيه منتجات، تسجيل باسم مستخدم وكلمة سر، رسائل بين الأعضاء،
تقييمات بالنجوم، طلبات شراء، ولوحة إدارة. الواجهة ثابتة تُستضاف مجاناً على
GitHub Pages، والبيانات والصور والمصادقة على Supabase.

## أول حساب = مدير المنظمة

أول حساب يسجّل على الموقع يصبح مديراً تلقائياً. سجّل بحسابك القديم
(`SBOTXR`) بنفس اسم المستخدم لتستعيد الإدارة.

## الإعداد (مرة واحدة)

1. أنشئ مشروعاً مجانياً على <https://supabase.com>.
2. من **SQL Editor → New query** الصق محتوى `supabase/schema.sql` كاملاً واضغط **Run**.
3. من **Authentication → Sign In / Providers → Email** عطّل **Confirm email**
   (لأن أسماء المستخدمين تُحوَّل لبريد داخلي).
4. من **Project Settings → API** انسخ:
   - `Project URL`
   - `anon public` key
5. ضع القيمتين في `config.js`:

```js
window.SOUQ_CONFIG = {
  supabaseUrl: "https://xxxx.supabase.co",
  supabaseAnonKey: "eyJ...",
};
```

6. ارفع الملفات إلى مستودع GitHub وفعّل **Settings → Pages → Deploy from a branch → main / (root)**.

## ملاحظات

- المفتاح `anon` عام بطبيعته؛ الحماية كلها بقواعد RLS داخل `schema.sql`.
  لا تضع أبداً `service_role` key في الواجهة.
- مشاريع Supabase المجانية تتوقف بعد أسبوع بلا أي طلب. ملف
  `.github/workflows/keepalive.yml` يرسل طلباً كل يومين ليبقى المشروع شغّالاً.
  GitHub يوقف الجدولة بعد ~60 يوم بلا نشاط في المستودع؛ إن توقفت أعد تفعيلها
  من تبويب Actions.
- سياسة حذف العضو تنفَّذ عبر دالة `admin_delete_user` (مدير فقط).
- الصور تُخزَّن في bucket اسمه `products` بحد 4MB، وتُضغط في المتصفح قبل الرفع.
