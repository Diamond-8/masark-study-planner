# مسار: مخطط المذاكرة | Masar

AI study planner that turns lecture slides into a daily plan up to the exam, with lessons, flashcards and quizzes. An installable web app in English and Arabic, with offline use and sync between devices.

**Built with:** TypeScript, React, Vite, Cloudflare Workers and Durable Objects, Gemini API.

تطبيق ويب يقرأ سلايداتك، ويبني خطة يومية حتى الامتحان، ويكتب لك شرح كل موضوع مع بطاقات واختبارات.

للتطبيق نسختان من الكود نفسه:

- **نسخة Claude:** صفحة خاصة تفتحها برابط دون أي إعداد. تستخدم حصتك في Claude وتحتاج إلى إنترنت.
- **النسخة المثبّتة:** أيقونة على الآيفون تعمل دون إنترنت مع Gemini المجاني. خطواتها في الأسفل.

لنقل بياناتك بينهما: الإعدادات، ثم تصدير نسخة، ثم استيراد نسخة.

الدروس والأسئلة والملخصات يكتبها الخادم (Durable Object alarm) حتى والتطبيق مغلق. قراءة السلايدات المصوّرة وحدها تحتاج التطبيق مفتوحًا.

النسخة المثبّتة تتزامن بين أجهزتك: افتح رابطها على الجهاز الثاني، واختر «أستخدم مسار على جهاز آخر»، ثم أدخل رمز الدخول نفسه. تُحفظ نسخة المزامنة في حسابك في Cloudflare (Durable Object)، ويعمل التطبيق دون إنترنت ثم يزامن عند عودته.

## التشغيل السريع على ويندوز

1. أنشئ حسابًا مجانيًا على https://dash.cloudflare.com/sign-up وفعّل بريدك.
2. أنشئ مفتاحًا مجانيًا من https://aistudio.google.com/apikey دون ربط بطاقة دفع.
3. افتح مجلد المشروع، واكتب `cmd` في شريط العنوان واضغط Enter.
4. اكتب `setup` واضغط Enter، واتبع ما يظهر. في النهاية تُفتح صفحة فيها رمز QR للآيفون ورمز الدخول.

## التشغيل اليدوي (بديل)

1. **Node.js:** ثبّت نسخة LTS من https://nodejs.org (الإصدار 22.19 أو أحدث).
2. **مفتاح Gemini المجاني:** ادخل إلى https://aistudio.google.com/apikey وأنشئ مفتاحًا. لا تربط به بطاقة دفع، فيبقى على الخطة المجانية. لا ترسل المفتاح لأحد، ولا تلصقه في أي محادثة.
3. **حساب Cloudflare:** أنشئ حسابًا مجانيًا من https://dash.cloudflare.com/sign-up وفعّل بريدك.
4. **المشروع:** فك ضغط الملف، وافتح مجلد `study-planner`، ثم اكتب `cmd` في شريط العنوان واضغط Enter.
5. نفّذ الأوامر بالترتيب، وانتظر انتهاء كل أمر:

```
npm install
npx wrangler login
npm run deploy
npx wrangler secret put GEMINI_API_KEY
npx wrangler secret put ACCESS_CODE
```

- `wrangler login` يفتح المتصفح. اضغط Allow.
- `npm run deploy` قد يطلب منك اختيار اسم فرعي لـ workers.dev في المرة الأولى. في النهاية يطبع رابط التطبيق، وينتهي بـ `workers.dev`.
- عند `GEMINI_API_KEY` الصق مفتاح Gemini. لن يظهر وأنت تلصقه، وهذا طبيعي.
- عند `ACCESS_CODE` اختر رمزًا من 12 حرفًا أو أكثر. هذا هو الرمز الذي ستكتبه في التطبيق، وهو ما يمنع غيرك من استهلاك حصتك.

## التثبيت على الآيفون

1. افتح الرابط في **Safari**.
2. اضغط زر المشاركة، ثم «إضافة إلى الشاشة الرئيسية».
3. افتح التطبيق **من الأيقونة** وأكمل الإعداد هناك. بيانات Safari لا تنتقل إلى التطبيق المثبّت.

## التحديث لاحقًا

كل دفع (push) إلى الفرع `main` على GitHub ينشره Cloudflare تلقائيًا. لا تنفّذ `npm run deploy` من مجلد قديم. تبقى بياناتك كما هي ما دام الرابط نفسه.

## حل المشكلات

| المشكلة | الحل |
|---|---|
| «رمز الدخول غير صحيح» | نفّذ `npx wrangler secret put ACCESS_CODE` من جديد، ثم اكتب الرمز نفسه في الإعدادات |
| «الخادم ينقصه مفتاح» | أحد السرّين غير مضاف. أعد الأمرين الأخيرين |
| «رفضت Google مفتاح Gemini» | أنشئ مفتاحًا جديدًا وأضفه بالأمر نفسه |
| «انتهت الحصة المجانية لليوم» | تتجدد الحصة عند منتصف الليل بتوقيت كاليفورنيا. الدروس الجاهزة تبقى متاحة |
| PowerShell يرفض تشغيل npm | استخدم `cmd` بدلًا منه |

## Code map

| Path | Purpose |
|---|---|
| `worker/index.ts` | Secure AI proxy. Holds the key, checks the access code, falls back between models |
| `src/lib/extract.ts` | Reads PDF and PPTX on the device, picks slides that need OCR |
| `src/lib/generator.ts` | Resumable queue: OCR, topics, lessons, summaries |
| `src/lib/prompts.ts` | Prompts, JSON schemas and validation of AI output |
| `src/lib/planner.ts` | Deterministic plan builder |
| `src/lib/progress.ts` | Points, levels, streak, progress |
| `src/lib/cards.ts` | Flashcards from lessons and spaced repetition |
| `src/lib/store.ts`, `db.ts`, `backup.ts` | State, IndexedDB, export and import |
| `src/lib/platform.ts`, `cloud.ts` | What differs inside Claude: AI calls and cloud storage |
| `src/screens`, `src/components` | Interface |

`npm test` runs the unit tests. `npm run build:claude` builds the Claude version into `dist-claude`. For local development create `.dev.vars` with `GEMINI_API_KEY=` and `ACCESS_CODE=`, then run `npm run dev`. Change the AI models in `wrangler.jsonc` under `MODELS`.
