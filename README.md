# في بيتك (Fi Beitak)

موقع وظائف عمل عن بعد، عربي بالكامل (RTL)، ثابت بدون قاعدة بيانات، يتولد من ملفات JSON.

- **الاسم الحالي:** في بيتك — الاسم قابل للتغيير من `data/site.json` فقط.
- **النطاق المؤقت:** https://fibeitak.pages.dev
- **الاستضافة:** Cloudflare Pages
- **الكود:** HTML/CSS/JS بدون مكتبات خارجية، والخطوط مستضافة محلياً (لا طلبات لجهات خارجية).

## الأوامر

```bash
node build/build.mjs --check    # التحقق من صحة بيانات الوظائف
node build/build.mjs            # بناء الموقع في dist/
node build/build.mjs --preview  # بناء مع المسودات (للمعاينة المحلية فقط)
node build/verify-links.mjs     # فحص كل روابط التقديم
node admin/admin.mjs <أمر>      # أداة الإدارة
```

## الروتين اليومي (إضافة وظيفة)

1. `node admin/admin.mjs new --slug <slug>` — ينشئ مسودة من القالب بتاريخ اليوم.
2. املأ الحقول بالعربي من الإعلان الأصلي (ملخص، مهام، مهارات، متطلبات، من تناسبها).
3. `node admin/admin.mjs check` — يرفض أي حقل ناقص أو تصنيف/مستوى غير معروف أو رابط غير https.
4. `node build/verify-links.mjs` — يتأكد أن رابط التقديم يعمل.
5. `node admin/admin.mjs publish <slug>` ثم `node build/build.mjs`.
6. أي وظيفة تُغلق: `node admin/admin.mjs close <slug>` — تخرج من القوائم ومن خريطة الموقع، وتُوسم صفحتها بأنها مغلقة.

أوامر أخرى: `list`، `stats`، `feature`، `unfeature`، `reopen`، `review <slug>`، `delete <slug>`، `add --from file.json`.

## هيكل المشروع

```
data/site.json          إعدادات الموقع (الاسم، النطاق، بريد التواصل، بيانات الكاتب، إعدادات AdSense)
data/jobs/*.json        وظيفة واحدة لكل ملف
data/categories.json    الأقسام + وصف كل قسم
data/countries.json     الدول التي تُبنى لها صفحات
data/levels.json        مستويات الخبرة
data/companies.json     معلومات الشركات (تظهر في صفحة الوظيفة)
data/job-template.json  قالب فارغ
build/build.mjs         مولّد الصفحات
build/lib/schema.mjs    قواعد التحقق المشتركة
build/verify-links.mjs  فحص روابط التقديم
admin/admin.mjs         أداة الإدارة المحلية
assets/                 CSS، JS، الأيقونة، الخطوط
dist/                   الناتج (لا يُرفع إلى git)
```

## الأدلة (محتوى أصلي)

`data/guides/*.json` — كل دليل ملف JSON فيه عنوان، وصف، مقدمة، أقسام (h2 + فقرات + قوائم)، وروابط داخلية. البناء يولّد `/guides/` وصفحة لكل دليل مع جدول محتويات وبيانات `BlogPosting`.

## الصفحات

`/` · `/jobs/` (فلاتر: مجال، دولة، خبرة، نوع عمل، راتب معلن، حديث) · `/jobs/<slug>/` · `/categories/` + 11 قسم · `/countries/` + 7 صفحات دول · `/levels/<مستوى>/` · `/guides/` + 5 أدلة · `/about/` · `/trust/` · `/contact/` · `/privacy/` · `/terms/` · `404` · `sitemap.xml` · `robots.txt` · `feed.xml`

## قواعد الجودة (لا تكسرها)

- **لا نسخ**: كل ملخص ومتطلبات مكتوبة بالعربي من قراءة الإعلان الأصلي.
- **لا رابط وهمي**: كل `applyUrl` يُفحص قبل النشر، ويُحذف الإعلان إذا مات.
- **لا ادعاء تحقق**: العبارة المستخدمة هي «راجعنا الإعلان وفتحنا رابط التقديم في <تاريخ>» — لا تكتب «موثق» أو «مضمون».
- **لا إعلان منتهٍ**: الإعلان المغلق يُوسم ويُستبعد من الفهرسة، لا يُترك كأنه مفتوح.
- **لا راتب مُقدَّر**: إن لم يذكر الإعلان راتباً نكتب «الإعلان لا يذكر راتباً».
- **مستوى الخبرة تقدير**: مكتوب صراحةً في الصفحة أنه تقدير بناءً على نص الإعلان.

## تغيير اسم الموقع

عدّل `name`, `nameEn`, `tagline`, `description`, `ownerName`, `authorName` في `data/site.json` ثم أعد البناء. لا يوجد أي اسم مكتوب داخل القوالب أو الـ slugs.

## النشر على Cloudflare Pages

1. مستودع GitHub باسم `fibeitak` (بدون `dist/`).
2. Cloudflare Pages → Connect to Git → اختر المستودع.
3. Build command: `node build/build.mjs` — Output directory: `dist`
4. بعد أول نشر: Search Console → أضف الموقع → أرسل `/sitemap.xml`.

## AdSense

- صفحة الخصوصية تحتوي إفصاحات إعلانات Google وملفات تعريف الارتباط وخيارات الإيقاف.
- صفحة «عن الموقع» بها كاتب ومحتوى أصلي، وصفحة «كيف نتحقق» تشرح المنهجية.
- عند القبول: ضع `adsense.publisherId` في `data/site.json` واضبط `enabled: true` — البناء يضيف سكربت AdSense وملف `ads.txt` تلقائياً.
- بريد التواصل مضبوط: `qr.generator.contact@gmail.com`.
- **قبل الإطلاق:** ضع `adsense.publisherId` فقط بعد قبول الموقع في AdSense.

## ما لم يُنفَّذ (يحتاج باكند)

لوحة تحكم في المتصفح بحسابات، عدّادات مشاهدات ونقرات، صندوق بلاغات، تنبيهات بريدية، حسابات مستخدمين ومفضلة، صفحات شركات، ومتابعة طلبات. التفاصيل في مقترح المرحلة الثانية.
