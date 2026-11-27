# ورشة | إدارة مركز الصيانة

تطبيق عربي داخلي لتسجيل الأجهزة ومتابعة تكلفتها وحسابات فريق الصيانة. يستخدم React وVite وTypeScript للواجهة، وSupabase للمصادقة وقاعدة البيانات والصلاحيات.

## المتطلبات

- Node.js 20.19+ أو 22.12+
- pnpm 11.25.0 (الإصدار المثبت للمشروع)
- مشروع Supabase لتفعيل الدخول والحفظ المشترك

## التشغيل المحلي

ثبّت الحزم ثم شغّل خادم التطوير:

```bash
pnpm install
pnpm dev
```

فحص TypeScript وبناء نسخة النشر:

```bash
pnpm typecheck
pnpm build
```

## إعداد Supabase

1. أنشئ مشروع Supabase، واضبط مزود البريد الإلكتروني، وأوقف التسجيل العام للمستخدمين. الحسابات الجديدة تُنشأ بدعوات من المالك.
2. افحص جداول وسياسات `public` الموجودة أولًا، ثم شغّل ملف `supabase/migrations/202611270001_initial_schema.sql` مرة واحدة في SQL Editor أو عبر Supabase CLI بعد ربط المشروع. هذا ترحيل تأسيسي وليس آمنًا لإعادة التشغيل فوق مخطط جزئي أو جداول بنفس الأسماء؛ احتفظ بنسخة احتياطية قبل تطبيقه على مشروع يحتوي بيانات. ملف `supabase/config.toml` غير موجود حاليًا؛ إذا اخترت CLI فابدأ بـ `supabase init` ثم سجّل الدخول واربط المشروع قبل `supabase db push`.
3. أنشئ مستخدم المالك الأول من لوحة Supabase (Authentication → Users → Add user) وحدد بريده وكلمة مروره هناك. بعد ذلك افتح SQL Editor واستبدل `OWNER_EMAIL_HERE` و`OWNER_NAME_HERE` في النص التالي ثم شغّله مرة واحدة. يتحقق النص من عدم وجود مالك ومن وجود مستخدم Auth قبل إنشاء الملف الشخصي:

   ```sql
   do $$
   declare
     v_owner_id uuid;
     v_owner_email text := 'OWNER_EMAIL_HERE';
     v_owner_name text := 'OWNER_NAME_HERE';
   begin
     if exists (select 1 from public.profiles where role = 'owner') then
       raise exception 'An owner already exists; no changes were made.';
     end if;

     select u.id into v_owner_id
     from auth.users u
     where lower(u.email) = lower(v_owner_email);

     if v_owner_id is null then
       raise exception 'Create the matching Auth user before bootstrapping the owner.';
     end if;

     insert into public.profiles (id, full_name, role)
     values (v_owner_id, v_owner_name, 'owner');
   end;
   $$;
   ```

   لا تنشئ دور المالك من واجهة التطبيق. تسمح قاعدة البيانات بمالك واحد فقط؛ إذا ظهر خطأ، لا تعاود المحاولة قبل مراجعة حالة الحساب والملف الشخصي.
4. انشر الدالة `admin-create-user` إلى Supabase باستخدام CLI بعد الربط: `supabase functions deploy admin-create-user`. تستخدم الدالة مفاتيح Supabase التي توفرها بيئة Edge Function لإنشاء الدعوات، ولا تضع المفتاح السري في الواجهة.
5. انسخ `.env.example` إلى `.env.local` وأضف عنوان مشروع Supabase ومفتاح Publishable العام:

   ```dotenv
   VITE_SUPABASE_URL=https://your-project.supabase.co
   VITE_SUPABASE_PUBLISHABLE_KEY=your-publishable-key
   ```

   يمكن استخدام مفتاح `anon` القديم عند الحاجة. لا تستخدم مفاتيح `service_role` أو `secret` مع متغير يبدأ بـ `VITE_` أو داخل ملفات الواجهة.

عند غياب إعداد Supabase، يعرض التطبيق صفحة إعداد ولا يخزن بيانات تشغيل تجريبية في المتصفح. تحفظ الحسابات والأجهزة والدفعات في قاعدة البيانات بعد ربط المشروع وتشغيل الترحيل.

## النشر على Cloudflare Pages

- أمر البناء: `pnpm build`
- مجلد الإخراج: `dist`
- يعتمد سير GitHub Actions على البناء داخل GitHub، لذلك أضف `VITE_SUPABASE_URL` و`VITE_SUPABASE_PUBLISHABLE_KEY` إلى **Repository variables** في GitHub. يتحقق سير العمل منهما قبل البناء كي لا ينشر شاشة الإعداد دون قصد. المفتاح Publishable مخصص للاستخدام العام داخل التطبيق؛ لا تستخدم مفتاح Secret هنا.
- ملف `public/_redirects` يوجّه مسارات التطبيق إلى الواجهة. تنشر قاعدة البيانات ودالة Edge على Supabase بشكل مستقل.
- أنشئ مشروع Pages باسم `repair-management-system` بوضع Direct Upload، ثم أضف `CLOUDFLARE_API_TOKEN` و`CLOUDFLARE_ACCOUNT_ID` إلى GitHub **Repository secrets**. يحتاج الرمز صلاحية Account → Cloudflare Pages → Edit.
- هذا المسار يستخدم الرفع المباشر عبر Wrangler؛ لا يمكن تحويل مشروع Direct Upload لاحقًا إلى مشروع مربوط بتكامل Git الأصلي في Pages، لذا اختر هذا المسار عند إنشاء المشروع.
- يبدأ النشر تلقائيًا عند الدفع إلى الفرع `main`، كما يمكن تشغيله يدويًا من تبويب Actions. لا تضع `.env.local` أو أي مفتاح Secret في المستودع.

## تنظيم المشروع

- `src/app`: الجلسة، التنقل، وحماية المسارات بحسب دور المستخدم
- `src/app/pages.tsx`: صفحات النظام
- `src/styles`: المظهر العربي وRTL والوضعان الفاتح والداكن والاستجابة للشاشات
- `src/services`: اتصال Supabase من جهة المتصفح باستخدام المفتاح العام فقط
- `src/types`: نماذج بيانات النظام
- `supabase/migrations`: الجداول والسياسات ودوال قاعدة البيانات
- `supabase/functions/admin-create-user`: دعوات الحسابات الإدارية والموظفين

## الصلاحيات والبيانات المالية

يبدأ حساب الموظف بتسجيل الأجهزة ومراجعة أجهزته وحسابه. يحدد المالك أو المدير تكلفة الجهاز، وتدخل القيمة `00` لشطب الجهاز واستبعاده من الحسابات. لا يساوي الشطب انتظار التكلفة الفارغة. تُسجل دفعات الموظفين في سجل منفصل ولا تعدّل تكاليف الأجهزة. تحدد سياسات قاعدة البيانات ما يمكن لكل دور قراءته أو تغييره، وتُسجل التغييرات الإدارية في سجل النشاط.
