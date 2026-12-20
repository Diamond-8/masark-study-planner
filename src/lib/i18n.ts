import { useStore } from './store';
import type { UiLang } from './types';

type Forms = { zero?: string; one: string; two?: string; few?: string; many?: string; other: string };
const count = (lang: UiLang, n: number, f: Forms): string => {
  const rule = new Intl.PluralRules(lang).select(n) as keyof Forms;
  return (f[rule] ?? f.other).replace('#', String(n));
};
const A = (n: number, f: Forms) => count('ar', n, f);
const E = (n: number, one: string, other: string) => count('en', n, { one, other });

const wholeHours = (n: number) => A(n, { one: 'ساعة', two: 'ساعتان', few: '# ساعات', many: '# ساعة', other: '# ساعة' });
/** 2.5 is "ساعتان ونصف". */
const arabicHours = (n: number) => (Number.isInteger(n) ? wholeHours(n) : n < 1 ? 'نصف ساعة' : `${wholeHours(Math.floor(n))} ونصف`);

const ar = {
  appName: 'مسار',
  // navigation
  today: 'اليوم', plan: 'الخطة', subjects: 'موادي', settings: 'الإعدادات', back: 'رجوع', close: 'إغلاق', cancel: 'إلغاء', save: 'حفظ', next: 'التالي', retry: 'إعادة المحاولة',
  // units
  minutes: (n: number) => A(n, { one: 'دقيقة', two: 'دقيقتان', few: '# دقائق', many: '# دقيقة', other: '# دقيقة' }),
  hours: (n: number) => arabicHours(n),
  days: (n: number) => A(n, { zero: '0 يوم', one: 'يوم واحد', two: 'يومان', few: '# أيام', many: '# يومًا', other: '# يوم' }),
  topics: (n: number) => A(n, { zero: 'لا مواضيع', one: 'موضوع واحد', two: 'موضوعان', few: '# مواضيع', many: '# موضوعًا', other: '# موضوع' }),
  slides: (n: number) => A(n, { one: 'سلايد واحد', two: 'سلايدان', few: '# سلايدات', many: '# سلايدًا', other: '# سلايد' }),
  points: (n: number) => A(n, { zero: '0 نقطة', one: 'نقطة واحدة', two: 'نقطتان', few: '# نقاط', many: '# نقطة', other: '# نقطة' }),
  and: ' و',
  // today
  mustFinish: 'لازم تخلص اليوم', finishedToday: 'خلصت اليوم', aboutTime: (t: string) => `حوالي ${t}`, lessonCount: (n: number) => A(n, { zero: 'لا دروس', one: 'درس واحد', two: 'درسان', few: '# دروس', many: '# درسًا', other: '# درس' }), tasks: (n: number) => A(n, { one: 'مراجعة واحدة', two: 'مراجعتان', few: '# مراجعات', many: '# مراجعة', other: '# مراجعة' }), remaining: (t: string) => `بقي ${t}`, breakFor: (t: string) => `استراحة ${t}`,
  dayDone: 'أنهيت خطة اليوم', dayDoneText: 'عمل ممتاز. خذ راحتك، أو انتقل إلى دروس اليوم التالي.', nextDay: (d: string) => `دروس ${d}`, tomorrow: 'الغد', yesterday: 'أمس', lessonsOf: (d: string) => `دروس ${d}`, finishedOf: (d: string) => `أنهيت دروس ${d}`, dayComplete: 'كل ما في هذا اليوم منجز', chooseDay: 'اختر اليوم', freeDay: 'لا دروس في هذا اليوم', freeDayText: 'لم تضع الخطة شيئًا هنا.', chipOff: 'إجازة', chipExam: 'امتحان',
  dayOff: 'اليوم راحة', dayOffText: 'لا جلسات مجدولة اليوم. الراحة جزء من الخطة.',
  noTopics: 'ابدأ بإضافة أول مادة', noTopicsText: 'ارفع سلايداتك، وسيقسّمها التطبيق إلى مواضيع ويبني خطتك يومًا بيوم.',
  preparing: 'نجهّز خطتك', preparingText: 'نقرأ ملفاتك ونقسّمها إلى مواضيع. أبقِ التطبيق مفتوحًا، وستظهر الجلسات هنا.',
  nothingLeft: 'لا توجد جلسات مجدولة', nothingLeftText: 'أنهيت كل ما في الخطة، أو مرّت تواريخ امتحاناتك.', noDate: 'حدّد تاريخ امتحاناتك من الإعدادات لنبني الخطة.',
  learn: 'تعلّم', review: 'مراجعة', final: 'مراجعة نهائية', part: (a: number, b: number) => `جزء ${a} من ${b}`,
  markDone: 'إنهاء الجلسة', undo: 'تراجع عن الإنهاء', open: 'افتح الدرس', level: (n: number) => `المستوى ${n}`, streak: (n: string) => `سلسلة ${n}`,
  examIn: (t: string) => `بعد ${t}`, examToday: 'الامتحان اليوم', examTomorrow: 'الامتحان غدًا', examPassed: 'انتهى الامتحان', exams: 'الامتحانات',
  // plan
  shortTitle: 'مواضيع خارج الخطة', shortText: (t: string) => `ينقصك حوالي ${t}.`,
  shortHint: 'رتّبنا الأهم أولًا. هذه المواضيع لا يتسع لها الوقت الآن:', more: (n: number) => `و${n} غيرها`,
  rebalance: 'إعادة توزيع الخطة', rebalanced: 'أُعيد توزيع الخطة', examOf: (s: string) => `امتحان ${s}`, emptyPlan: 'ستظهر خطتك هنا بعد إضافة أول مادة.', missed: 'أُعيد توزيع ما فاتك على الأيام القادمة.',
  pastDate: 'هذا التاريخ مضى. تأكد من السنة.', needDate: 'بداية الامتحانات في الإعدادات تاريخ مضى، لذلك حدّد تاريخ هذه المادة.',
  perDay: (h: string) => `${h} في اليوم`, hoursEnough: (h: string) => `نعم، ${h} تكفيك`, hoursNotEnough: (h: string) => `لا، ${h} ما تكفيك`, hoursJustRight: 'تغطي كل المواضيع مع المراجعة، ويبقى لك وقت احتياطي قبل كل امتحان.', hoursCouldBe: (h: string) => `تغطي كل المواضيع مع المراجعة والوقت الاحتياطي. أقل ما تحتاجه ${h}.`, hoursNeed: (n: string, d: string, h: string) => `بقي عليك ${n}. عشان تخلصها وتراجعها بدون ضغط، أقل شيء ${d} في اليوم، والوقت التقريبي لها ${h}.`, hoursImpossible: 'الوقت المتبقي لا يغطي كل شيء حتى مع الدراسة طوال اليوم. وضعنا الأهم أولًا في خطتك.', makeIt: (h: string) => `اجعلها ${h}`, noDaysOff: (h: string) => `${h} بدون أيام راحة`,
  learnedBy: (d: string, n: string) => `تنهي المواضيع الجديدة ${d}، ويبقى لك ${n} للمراجعة.`, allLearned: 'أنهيت كل المواضيع الجديدة. بقيت المراجعة.', stateOk: 'على المسار', stateTight: 'الهامش ضيق', stateShort: 'الوقت لا يكفي',
  basedOn: (n: number) => `عدد الملفات المحسوبة: ${n}. أي ملف لم ترفعه غير محسوب.`, filesCount: (n: number) => A(n, { zero: 'لا ملفات', one: 'ملف واحد', two: 'ملفان', few: '# ملفات', many: '# ملفًا', other: '# ملف' }), notCounted: (a: string) => `بانتظار التحليل: ${a}.`,
  // subjects
  addSubject: 'إضافة مادة', subjectName: 'اسم المادة', subjectNamePh: 'مثال: Operating Systems', examDate: 'تاريخ الامتحان', examDateHint: 'اتركه فارغًا إن لم تعرفه، وسنعتمد بداية فترة الامتحانات.',
  explainLang: 'لغة الشرح', mixed: 'مختلط', both: 'الاثنان معًا', rewritingBoth: 'نكتب دروسك بالإنجليزي وتحته العربي. دروسك القديمة تبقى مفتوحة حتى تجهز الجديدة.', olderLesson: 'هذه النسخة القديمة. النسخة بالإنجليزي وتحته العربي تُكتب الآن وتظهر هنا وحدها.', mixedHint: 'النص بالإنجليزية وتحته العربي', arabic: 'العربية', arabicHint: 'العربي فقط', english: 'English', englishHint: 'الإنجليزي فقط',
  files: 'الملفات', addFiles: 'اختيار ملفات', fileTypes: 'PDF أو PPTX', readingFile: (n: string) => `نقرأ ${n}`, createSubject: 'إضافة المادة', noFiles: 'لا توجد ملفات في موادك', noFilesText: 'أضف ملفات المادة لنقسّمها إلى مواضيع ونبني الخطة.', noSubjects: 'لا توجد مواد بعد', noSubjectsText: 'أضف مادة وارفع ملفاتها لتبدأ.',
  editSubject: 'تعديل المادة', deleteSubject: 'حذف المادة', deleteSubjectQ: 'هل تحذف المادة وكل ما يخصها: ملفاتها وشروحاتها وبطاقاتها ونتائجها ودروسها المنجزة مع نقاطها؟ لا يمكن التراجع.', deleteFile: 'حذف الملف', deleteFileQ: 'هل تحذف هذا الملف مع مواضيعه وشروحاته ودروسه المنجزة ونقاطها؟ لا يمكن التراجع.', delete: 'حذف',
  topicsTitle: 'المواضيع', deckSummary: 'ملخص الملف كاملًا', fileOcr: 'نقرأ الصفحات المصوّرة', fileAnalyze: 'بانتظار التقسيم إلى مواضيع', summaryWaiting: 'يُكتب الملخص بعد الانتهاء من الدروس.', done: 'مكتمل',
  langChanged: 'تُكتب الدروس الآن باللغة الجديدة. الدروس السابقة محفوظة إن رجعت إليها.',
  // lesson
  lessonWaiting: 'هذا الدرس في الانتظار', lessonWaitingText: 'تُكتب الدروس واحدًا تلو الآخر حسب ترتيب خطتك.', lessonWriting: 'يُكتب هذا الدرس الآن', lessonWritingText: 'يستغرق هذا أقل من دقيقة عادةً.', lessonFailed: 'لم يكتمل هذا الدرس',
  explanation: 'الشرح', memorize: 'للحفظ', understand: 'للفهم', summary: 'الملخص', outside: 'من خارج السلايدات', slide: (n: number | string) => `سلايد ${n}`, slidesRange: (a: number, b: number) => a === b ? `سلايد ${a}` : `سلايدات \u2066${a}–${b}\u2069`,
  finishTopic: 'أنهيت هذا الموضوع', reopenTopic: 'إعادة فتح الموضوع', topicDone: 'أُنجز الموضوع', rewrite: 'إعادة كتابة الدرس', rewriteQ: 'هل تُحذف هذه النسخة من الدرس ويُكتب من جديد؟', aiNote: 'كُتب هذا الشرح بالذكاء الاصطناعي. اضغط رقم السلايد للتحقق من المصدر.', showAnswer: 'اضغط لإظهار الإجابة', difficulty: 'الصعوبة',
  original: 'السلايد الأصلي', slideText: 'نص السلايد', noOriginal: 'الملف الأصلي غير موجود على هذا الجهاز.',
  // settings
  studyTime: 'وقت الدراسة', examStart: 'بداية فترة الامتحانات', hoursPerDay: 'كم ساعة تقدر تدرس في اليوم؟', offDays: 'أيام الراحة الأسبوعية', offDates: 'أيام راحة محددة', addDate: 'إضافة يوم', remove: 'إزالة',
  appearance: 'المظهر', theme: 'الوضع', auto: 'تلقائي', light: 'فاتح', dark: 'داكن', textSize: 'حجم نص الدروس', uiLang: 'لغة التطبيق', sample: 'الـ Process هي برنامج قيد التنفيذ.',
  ai: 'الذكاء الاصطناعي', accessCode: 'رمز الدخول', accessCodeHint: 'الرمز الذي اخترته عند إعداد الخادم. ليس مفتاح Gemini.', check: 'تحقّق', connected: 'الاتصال يعمل',
  backup: 'النسخة الاحتياطية', backupText: 'نسخة إضافية تحتفظ بها في «الملفات». صدّر واحدة كل بضعة أيام.', withFiles: 'تضمين الملفات الأصلية (حجم أكبر)', export: 'تصدير نسخة', import: 'استيراد نسخة', importQ: 'سيحل محتوى النسخة محل كل ما في التطبيق الآن. هل تتابع؟', replace: 'استبدال', imported: 'تمت استعادة النسخة', notBackup: 'هذا الملف ليس نسخة احتياطية صالحة من مسار.', exportFailed: 'لم تكتمل النسخة الاحتياطية. جرّب بدون الملفات الأصلية.',
  wipe: 'حذف كل البيانات', wipeQ: 'هل تحذف كل المواد والدروس والتقدم من هذا الجهاز؟ ما تمت مزامنته يبقى في أجهزتك الأخرى وفي خادمك، ويعود إن أدخلت رمز الدخول مرة أخرى.', wipeQHosted: 'هل تحذف كل المواد والدروس والتقدم؟ لا يمكن التراجع.', storage: (u: string) => `المساحة المستخدمة: ${u}`,
  // onboarding
  welcome: 'خطة واضحة حتى يوم الامتحان', welcomeText: 'ارفع سلايداتك، وكل يوم ستعرف ماذا تدرس ولكم من الوقت.', start: 'ابدأ', whenExam: 'متى تبدأ امتحاناتك؟', whenExamText: 'يمكنك تحديد تاريخ كل مادة لاحقًا.', howMuch: 'كم تدرس في اليوم؟', howMuchText: 'اختر رقمًا تستطيع الالتزام به فعلًا.', connect: 'اربط التطبيق بخادمك', connectText: 'أدخل رمز الدخول الذي اخترته عند الإعداد.', finish: 'ابدأ الدراسة', later: 'لاحقًا',
  install: 'ثبّت التطبيق أولًا', installText: 'اضغط زر المشاركة في Safari، ثم «إضافة إلى الشاشة الرئيسية»، وافتح التطبيق من هناك. بيانات Safari لا تنتقل إلى التطبيق المثبّت.', continueHere: 'المتابعة في المتصفح',
  // hosted version
  usesClaude: 'يُكتب باستخدام Claude ويُحسب من حد استخدامك.', lessonNone: 'لم يُكتب هذا الدرس بعد', writeLesson: 'اكتب الدرس', summaryNone: 'لم يُكتب الملخص بعد', writeSummary: 'اكتب الملخص',
  prepareToday: (n: number) => A(n, { one: 'درس واحد من خطة اليوم غير مكتوب بعد.', two: 'درسان من خطة اليوم غير مكتوبين بعد.', few: '# دروس من خطة اليوم غير مكتوبة بعد.', many: '# درسًا من خطة اليوم غير مكتوبة بعد.', other: '# درس من خطة اليوم غير مكتوبة بعد.' }), prepareButton: 'جهّز دروس اليوم',
  unread: (n: string) => `لم نقرأ ${n} لأنها صور، وهذا الجهاز لا يسمح بإرسال الصور. احذف الملف وارفعه من متصفح الكمبيوتر لقراءتها.`, filesWaiting: 'توجد ملفات لم يكتمل تحليلها.', continueFiles: 'متابعة التحليل', backupTextHosted: 'بياناتك محفوظة في حسابك وتظهر على كل أجهزتك. النسخة الاحتياطية تنقلها إلى النسخة المثبّتة لاحقًا.', langChangedHosted: 'تُكتب الدروس الجديدة باللغة التي اخترتها. الدروس السابقة محفوظة إن رجعت إليها.',
  storageFailed: 'تعذّر تحميل بياناتك', storageFailedText: 'لم يُحذف شيء. تحقّق من الاتصال ثم أعد المحاولة.', unsaved: 'آخر التغييرات لم تُحفظ بعد. أبقِ الصفحة مفتوحة، وسنعيد المحاولة.', loading: 'نحمّل بياناتك',
  // cards
  cards: 'البطاقات', cardsCount: (n: number) => A(n, { zero: 'لا بطاقات', one: 'بطاقة واحدة', two: 'بطاقتان', few: '# بطاقات', many: '# بطاقة', other: '# بطاقة' }), cardsToday: (n: number) => `راجع ${A(n, { one: 'بطاقة واحدة', two: 'بطاقتين', few: '# بطاقات', many: '# بطاقة', other: '# بطاقة' })}`, cardsDone: 'راجعت بطاقات اليوم', flip: 'اقلب البطاقة', howWell: 'كيف كان تذكّرك؟',
  again: 'لم أتذكر', hard: 'صعبة', good: 'جيدة', easy: 'سهلة', later_: 'اليوم', inDays: (n: number) => A(n, { one: 'غدًا', two: 'بعد يومين', few: 'بعد # أيام', many: 'بعد # يومًا', other: 'بعد # يوم' }), pileDone: 'انتهت البطاقات', pileDoneText: (n: string) => `راجعت ${n}.`, noCards: 'لا توجد بطاقات هنا', noCardsText: 'تُنشأ البطاقات مع كل درس، ويمكنك إضافة بطاقاتك.', noneDue: 'لا بطاقات مستحقة اليوم', noneDueText: 'تبدأ مراجعة بطاقات كل موضوع في اليوم التالي لإنهائه.',
  addCard: 'إضافة بطاقة', editCard: 'تعديل البطاقة', front: 'السؤال', backSide: 'الإجابة', deleteCard: 'حذف البطاقة', topic: 'الموضوع', practice: 'تدرّب على البطاقات',
  // quizzes
  strengthen: 'تقوية', weakTag: 'يحتاج تقوية', quizMe: 'اختبر نفسك', quiz: 'اختبار قصير', mockExam: 'اختبار تجريبي', quizLang: 'لغة الاختبارات', quizWriting: 'نكتب الأسئلة الآن', quizWaiting: 'الأسئلة في الانتظار', quizNone: 'لا توجد أسئلة لهذا الموضوع بعد', writeQuiz: 'اكتب الأسئلة', quizFailed: 'لم تكتمل الأسئلة',
  questionOf: (a: number, b: number) => `سؤال ${a} من ${b}`, true_: 'صحيح', false_: 'خطأ', yourAnswer: 'إجابتك', writeAnswer: 'اكتب إجابتك', checkAnswer: 'تحقّق من الإجابة', checking: 'نقيّم إجابتك', dontKnow: 'لا أعرف', right: 'إجابة صحيحة', partly: 'إجابة صحيحة جزئيًا', wrong: 'إجابة غير صحيحة', correctIs: 'الإجابة الصحيحة', modelAnswer: 'الإجابة النموذجية', selfGrade: 'تعذّر التقييم التلقائي. قارن إجابتك بالنموذجية وقيّمها:', nextQuestion: 'السؤال التالي', seeResult: 'عرض النتيجة', finishExam: 'تسليم الاختبار', previous: 'السابق',
  result: 'النتيجة', scoreOf: (a: string, b: number) => `${a} من ${b}`, earnedPoints: (t: string) => `كسبت ${t}`, retryWrong: 'أعد الأسئلة الخاطئة فقط', newQuestions: 'أسئلة جديدة', weakNow: 'أضفنا جلسة تقوية لهذه المواضيع في خطتك:', allGood: 'أداء ممتاز. لا مواضيع ضعيفة في هذا الاختبار.', keepGoing: 'كل خطأ هنا هو خطأ لن يتكرر في الامتحان.', leaveQuiz: 'الخروج من الاختبار', leaveQuizQ: 'لن تُحفظ إجاباتك في هذا الاختبار. هل تخرج؟', leave: 'خروج', noAnswer: 'بدون إجابة',
  questions: (n: number) => A(n, { one: 'سؤال واحد', two: 'سؤالان', few: '# أسئلة', many: '# سؤالًا', other: '# سؤال' }), ungraded: 'تعذّر تقييم الإجابات المكتوبة، فلم تُحسب في النتيجة.',
  version: (n: number) => `الإصدار ${n}`,
  sync: 'المزامنة بين أجهزتك', syncText: 'افتح هذا الرابط على جهازك الآخر، واختر «أستخدم مسار على جهاز آخر»، ثم أدخل رمز الدخول نفسه.', syncNow: 'زامن الآن', syncing: 'تجري المزامنة…', syncedAt: (time: string) => `آخر مزامنة: ${time}`,
  syncErrors: { offline: 'لا يوجد اتصال. تغييراتك محفوظة هنا، وستُزامَن عند عودة الإنترنت.', bad_access_code: 'رمز الدخول غير صحيح. أدخله من جديد لتعمل المزامنة.', server: 'لم تكتمل المزامنة. تغييراتك محفوظة هنا، وسنعيد المحاولة تلقائيًا.' } as Record<string, string>,
  pointsTitle: 'النقاط والمستوى', resetPoints: 'تصفير النقاط والمستوى', resetPointsQ: 'تعود النقاط إلى صفر والمستوى إلى 1. دروسك وخطتك وسلسلة أيامك تبقى كما هي. لا يمكن التراجع.', pointsCleared: 'بدأت النقاط من جديد',
  allReady: 'كل الدروس جاهزة', nothingToWrite: 'أضف مادة وملفاتها لنبدأ الكتابة.', serverStarting: 'ننتظر رد الخادم ليبدأ الكتابة…', quizzesReady: (a: number, b: number) => `أسئلة ${a} من ${b} درسًا جاهزة`, writingTitle: 'كتابة الدروس',
  searchHint: 'ابحث: Chapter 2 أو اسم درس', searchFound: (a: number, b: number) => `${a} درسًا في ${b} ${b === 1 ? 'يوم' : 'أيام'}. اضغط اليوم لتفتحه.`, searchNone: 'لا يوجد شابتر أو درس بهذا الاسم.', searchUnplanned: (n: number) => `${n} منها لم تدخل الخطة بعد.`, pastDay: 'يوم سابق',
  closedIsFine: 'تقدر تقفل التطبيق. الكتابة مستمرة على خادمك.', resumeAlone: (time: string) => `نتابع وحدنا الساعة ${time}، حتى لو كان التطبيق مغلقًا.`,
  brand: 'مسار', orDrop: 'أو اسحبها وأفلتها هنا', orDropPage: 'يمكنك أيضًا سحب الملفات وإفلاتها في هذه الصفحة.', keysFlip: 'من لوحة المفاتيح: المسافة تقلب البطاقة.', keysRate: 'من لوحة المفاتيح: الأرقام من 1 إلى 4 لتقييم تذكّرك.', keysNext: 'من لوحة المفاتيح: Enter للمتابعة.', keysChoose: (n: number) => `من لوحة المفاتيح: الأرقام من 1 إلى ${n} لاختيار الإجابة.`,
  joinLink: 'أستخدم مسار على جهاز آخر', join: 'اجلب دروسك من جهازك الآخر', joinText: 'أدخل رمز الدخول نفسه الذي تستخدمه على جهازك الآخر.', joinEmpty: 'لا توجد بيانات مزامَنة بعد. افتح مسار على جهازك الآخر وهو متصل بالإنترنت، وتأكد أن الإصدار 5 أو أحدث، ثم اضغط «تحقّق» مرة أخرى.',
  formatQuestion: 'كيف راح يكون امتحانك؟', formatMcq: 'اختيارات (MCQ)', formatMcqHint: 'كل الأسئلة اختيار من متعدد', formatClassic: 'كتابي (Classic)', formatClassicHint: 'تكتب الإجابة بنفسك: عرّف، اشرح، قارن، حل مسألة', formatMixed: 'الاثنان معًا', formatMixedHint: 'اختيارات وصح وخطأ وكتابي', formatUnknown: 'لا أعلم', formatUnknownHint: 'الذكاء الاصطناعي يختار نوع كل سؤال حسب محتوى الدرس', startQuiz: 'ابدأ الاختبار', writeAndStart: 'جهّز الأسئلة وابدأ', quizOpens: 'يُفتح الاختبار وحده عندما تجهز الأسئلة.',
  mockIntro: 'أسئلة من كل ملفات المادة، وتظهر النتيجة والشرح بعد التسليم.', mockPrepare: 'جهّز أسئلة الاختبار', mockReady: (a: number, b: number) => `أسئلة ${a} من ${b} ملفات جاهزة`, mockStart: 'ابدأ الاختبار', history: 'النتائج السابقة', answersReview: 'مراجعة الإجابات',
  // generator
  gen: { ocr: 'نقرأ الصفحات المصوّرة', analyze: 'نقسّم الملف إلى مواضيع', lesson: 'نكتب الدرس', quiz: 'نكتب أسئلة الموضوع', mock: 'نكتب أسئلة الاختبار التجريبي', summary: 'نلخّص الملف', '': '' }, lessonsReady: (a: number, b: number) => `${a} من ${b} درسًا جاهز`,
  resumeAt: (t: string) => `نتابع تلقائيًا الساعة ${t} إذا كان التطبيق مفتوحًا.`, resumeNow: 'المتابعة الآن',
  errors: {
    usage_limit: 'وصلت إلى حد استخدام Claude في خطتك. تابع بعد أن يتجدد.', not_allowed: 'لم يُسمح للصفحة باستخدام Claude. أعد فتحها واضغط سماح عند الطلب.', other_tab: 'يجري تجهيز المحتوى على جهاز آخر أو في نافذة أخرى.',
    offline: 'لا يوجد اتصال بالخادم. ما جُهّز من الدروس متاح دون إنترنت.', bad_access_code: 'رمز الدخول غير صحيح. صحّحه من الإعدادات.', server_not_configured: 'الخادم ينقصه مفتاح Gemini أو رمز الدخول. راجع خطوة الأسرار في دليل التشغيل.', bad_key: 'رفضت Google مفتاح Gemini. أنشئ مفتاحًا جديدًا وأضفه إلى الخادم.',
    quota_minute: 'وصلنا إلى الحد المجاني في الدقيقة.', quota_day: 'انتهت الحصة المجانية لليوم.', bad_output: 'وصل رد ناقص من الذكاء الاصطناعي.', blocked: 'رفض الذكاء الاصطناعي معالجة هذا الجزء.', too_large: 'هذا الجزء أكبر من الحد المسموح.', server: 'تعذّر الوصول إلى خدمة الذكاء الاصطناعي.',
    unsupported: 'هذا النوع غير مدعوم. احفظ الملف بصيغة PDF أو PPTX.', encrypted: 'الملف محمي بكلمة مرور. أزل الحماية ثم ارفعه.', corrupt: 'تعذّرت قراءة الملف. افتحه واحفظه PDF ثم ارفعه.', empty: 'لم نجد نصًا أو صورًا في هذا الملف.', storage: 'لا توجد مساحة كافية على الجهاز.',
  } as Record<string, string>,
};

const en: typeof ar = {
  appName: 'Masar',
  today: 'Today', plan: 'Plan', subjects: 'Subjects', settings: 'Settings', back: 'Back', close: 'Close', cancel: 'Cancel', save: 'Save', next: 'Next', retry: 'Try again',
  minutes: (n) => `${n} min`, hours: (n) => E(n, '# hour', '# hours'), days: (n) => E(n, '# day', '# days'), topics: (n) => E(n, '# topic', '# topics'), slides: (n) => E(n, '# slide', '# slides'), points: (n) => E(n, '# point', '# points'), and: ' ',
  mustFinish: 'Finish today', finishedToday: 'Finished today', aboutTime: (t) => `about ${t}`, lessonCount: (n) => E(n, '# lesson', '# lessons'), tasks: (n) => E(n, '# review', '# reviews'), remaining: (t) => `${t} left`, breakFor: (t) => `${t} break`,
  dayDone: 'Today’s plan is done', dayDoneText: 'Great work. Rest, or move on to the next day.', nextDay: (d) => `Lessons for ${d}`, tomorrow: 'tomorrow', yesterday: 'yesterday', lessonsOf: (d) => `Lessons for ${d}`, finishedOf: (d) => `Finished: ${d}`, dayComplete: 'Everything on this day is done', chooseDay: 'Choose a day', freeDay: 'No lessons on this day', freeDayText: 'The plan has nothing here.', chipOff: 'Off', chipExam: 'Exam',
  dayOff: 'Today is a day off', dayOffText: 'No sessions today. Rest is part of the plan.',
  noTopics: 'Add your first subject', noTopicsText: 'Upload your slides. The app splits them into topics and plans each day for you.',
  preparing: 'Preparing your plan', preparingText: 'Reading your files and splitting them into topics. Keep the app open and sessions will appear here.',
  nothingLeft: 'No sessions planned', nothingLeftText: 'You finished everything in the plan, or your exam dates have passed.', noDate: 'Set your exam date in Settings to build the plan.',
  learn: 'Learn', review: 'Review', final: 'Final revision', part: (a, b) => `part ${a} of ${b}`,
  markDone: 'Finish session', undo: 'Undo finish', open: 'Open lesson', level: (n) => `Level ${n}`, streak: (n) => `Streak: ${n}`,
  examIn: (t) => `in ${t}`, examToday: 'Exam today', examTomorrow: 'Exam tomorrow', examPassed: 'Exam finished', exams: 'Exams',
  shortTitle: 'Topics outside the plan', shortText: (t) => `You are short by about ${t}.`,
  shortHint: 'The most important topics come first. These are outside the plan for now:', more: (n) => `and ${n} more`,
  rebalance: 'Rebalance plan', rebalanced: 'Plan rebalanced', examOf: (s) => `${s} exam`, emptyPlan: 'Your plan appears here after you add a subject.', missed: 'What you missed was spread over the coming days.',
  perDay: (h) => `${h} a day`, hoursEnough: (h) => `Yes, ${h} is enough`, hoursNotEnough: (h) => `No, ${h} is not enough`, hoursJustRight: 'It covers every topic and review, with spare time before each exam.', hoursCouldBe: (h) => `It covers every topic and review, with spare time. The least you need is ${h}.`, hoursNeed: (n, d, h) => `You have ${n} left. To finish and review them without a last-minute rush, do at least ${d} a day, about ${h}.`, hoursImpossible: 'The time left cannot cover everything, even studying all day. The most important topics come first in your plan.', makeIt: (h) => `Make it ${h}`, noDaysOff: (h) => `${h} with no days off`,
  learnedBy: (d, n) => `New topics end on ${d}, leaving ${n} to review.`, allLearned: 'All new topics are done. Only review is left.', stateOk: 'On track', stateTight: 'Little slack', stateShort: 'Not enough time',
  basedOn: (n) => `Files counted: ${n}. Anything you have not uploaded is not counted.`, filesCount: (n) => E(n, '# file', '# files'), notCounted: (a) => `Not counted yet: ${a} waiting for analysis.`,
  pastDate: 'This date has passed. Check the year.', needDate: 'The exam start in Settings has passed, so set a date for this subject.',
  addSubject: 'Add subject', subjectName: 'Subject name', subjectNamePh: 'e.g. Operating Systems', examDate: 'Exam date', examDateHint: 'Leave it empty if you don’t know it. The start of the exam period is used instead.',
  explainLang: 'Explanation language', mixed: 'Mixed', both: 'Both', rewritingBoth: 'Your lessons are being written in English with Arabic underneath. The earlier ones stay available until then.', olderLesson: 'This is the earlier version. The one in English with Arabic underneath is being written and will appear here by itself.', mixedHint: 'English with Arabic underneath', arabic: 'العربية', arabicHint: 'Arabic only', english: 'English', englishHint: 'English only',
  files: 'Files', addFiles: 'Choose files', fileTypes: 'PDF or PPTX', readingFile: (n) => `Reading ${n}`, createSubject: 'Add subject', noFiles: 'Your subjects have no files', noFilesText: 'Add files to split them into topics and build the plan.', noSubjects: 'No subjects yet', noSubjectsText: 'Add a subject and upload its files to begin.',
  editSubject: 'Edit subject', deleteSubject: 'Delete subject', deleteSubjectQ: 'Delete this subject with everything in it: files, lessons, cards, results, and finished lessons with their points? This cannot be undone.', deleteFile: 'Delete file', deleteFileQ: 'Delete this file with its topics, lessons and the points of its finished lessons? This cannot be undone.', delete: 'Delete',
  topicsTitle: 'Topics', deckSummary: 'Summary of the whole file', fileOcr: 'Reading scanned pages', fileAnalyze: 'Waiting to be split into topics', summaryWaiting: 'The summary is written after the lessons.', done: 'Done',
  langChanged: 'Lessons are now being written in the new language. Earlier ones are kept if you switch back.',
  lessonWaiting: 'This lesson is in the queue', lessonWaitingText: 'Lessons are written one by one in the order of your plan.', lessonWriting: 'Writing this lesson now', lessonWritingText: 'This usually takes less than a minute.', lessonFailed: 'This lesson was not completed',
  explanation: 'Explanation', memorize: 'Memorize', understand: 'Understand', summary: 'Summary', outside: 'Not from your slides', slide: (n) => `Slide ${n}`, slidesRange: (a, b) => (a === b ? `Slide ${a}` : `Slides ${a}–${b}`),
  finishTopic: 'I finished this topic', reopenTopic: 'Reopen topic', topicDone: 'Topic finished', rewrite: 'Rewrite lesson', rewriteQ: 'Delete this version of the lesson and write it again?', aiNote: 'Written by AI. Tap a slide number to check the source.', showAnswer: 'Tap to show the answer', difficulty: 'Difficulty',
  original: 'Original slide', slideText: 'Slide text', noOriginal: 'The original file is not on this device.',
  studyTime: 'Study time', examStart: 'Start of exam period', hoursPerDay: 'Study hours per day', offDays: 'Weekly days off', offDates: 'Specific days off', addDate: 'Add day', remove: 'Remove',
  appearance: 'Appearance', theme: 'Mode', auto: 'Automatic', light: 'Light', dark: 'Dark', textSize: 'Lesson text size', uiLang: 'App language', sample: 'A process is a program in execution.',
  ai: 'AI', accessCode: 'Access code', accessCodeHint: 'The code you chose when setting up the server. Not the Gemini key.', check: 'Check', connected: 'Connection works',
  backup: 'Backup', backupText: 'An extra copy to keep in Files. Export one every few days.', withFiles: 'Include original files (larger)', export: 'Export backup', import: 'Import backup', importQ: 'The backup will replace everything in the app now. Continue?', replace: 'Replace', imported: 'Backup restored', notBackup: 'This file is not a valid Masar backup.', exportFailed: 'The backup was not completed. Try without the original files.',
  wipe: 'Delete all data', wipeQ: 'Delete all subjects, lessons and progress from this device? What was synced stays on your other devices and your server, and comes back if you enter the access code again.', wipeQHosted: 'Delete all subjects, lessons and progress? This cannot be undone.', storage: (u) => `Storage used: ${u}`,
  welcome: 'A clear plan up to exam day', welcomeText: 'Upload your slides. Every day you will know what to study and for how long.', start: 'Start', whenExam: 'When do your exams start?', whenExamText: 'You can set a date for each subject later.', howMuch: 'How much do you study per day?', howMuchText: 'Pick a number you can really keep.', connect: 'Connect the app to your server', connectText: 'Enter the access code you chose during setup.', finish: 'Start studying', later: 'Later',
  install: 'Install the app first', installText: 'Tap Share in Safari, then “Add to Home Screen”, and open the app from there. Data in Safari does not move to the installed app.', continueHere: 'Continue in the browser',
  usesClaude: 'Written with Claude and counted towards your usage limit.', lessonNone: 'This lesson is not written yet', writeLesson: 'Write lesson', summaryNone: 'The summary is not written yet', writeSummary: 'Write summary',
  prepareToday: (n) => E(n, '# lesson in today’s plan is not written yet.', '# lessons in today’s plan are not written yet.'), prepareButton: 'Prepare today’s lessons',
  unread: (n) => `We could not read ${n} because they are pictures and this app view cannot send images. Delete the file and upload it from a computer browser to read them.`, filesWaiting: 'Some files are not fully analysed.', continueFiles: 'Continue analysis', backupTextHosted: 'Your data is saved in your account and appears on all your devices. A backup moves it to the installed version later.', langChangedHosted: 'New lessons use the language you chose. Earlier ones are kept if you switch back.',
  storageFailed: 'Your data could not be loaded', storageFailedText: 'Nothing was deleted. Check your connection and try again.', unsaved: 'Your latest changes are not saved yet. Keep this page open while we try again.', loading: 'Loading your data',
  cards: 'Cards', cardsCount: (n) => E(n, '# card', '# cards'), cardsToday: (n) => `Review ${E(n, '# card', '# cards')}`, cardsDone: 'Today’s cards reviewed', flip: 'Flip card', howWell: 'How well did you remember?',
  again: 'Again', hard: 'Hard', good: 'Good', easy: 'Easy', later_: 'today', inDays: (n) => (n === 1 ? 'tomorrow' : `in ${n} days`), pileDone: 'No cards left', pileDoneText: (n) => `You reviewed ${n}.`, noCards: 'No cards here', noCardsText: 'Cards are created with each lesson, and you can add your own.', noneDue: 'No cards due today', noneDueText: 'Cards of a topic come up from the day after you finish it.',
  addCard: 'Add card', editCard: 'Edit card', front: 'Question', backSide: 'Answer', deleteCard: 'Delete card', topic: 'Topic', practice: 'Practise cards',
  strengthen: 'Strengthen', weakTag: 'Needs work', quizMe: 'Quiz yourself', quiz: 'Short quiz', mockExam: 'Mock exam', quizLang: 'Quiz language', quizWriting: 'Writing the questions now', quizWaiting: 'The questions are in the queue', quizNone: 'No questions for this topic yet', writeQuiz: 'Write questions', quizFailed: 'The questions were not completed',
  questionOf: (a, b) => `Question ${a} of ${b}`, true_: 'True', false_: 'False', yourAnswer: 'Your answer', writeAnswer: 'Write your answer', checkAnswer: 'Check answer', checking: 'Grading your answer', dontKnow: 'I don’t know', right: 'Correct', partly: 'Partly correct', wrong: 'Not correct', correctIs: 'Correct answer', modelAnswer: 'Model answer', selfGrade: 'Automatic grading is not available. Compare with the model answer and grade yourself:', nextQuestion: 'Next question', seeResult: 'See result', finishExam: 'Submit exam', previous: 'Previous',
  result: 'Result', scoreOf: (a, b) => `${a} of ${b}`, earnedPoints: (t) => `You earned ${t}`, retryWrong: 'Retry only the wrong ones', newQuestions: 'New questions', weakNow: 'We added a strengthening session for these topics to your plan:', allGood: 'Excellent. No weak topics in this one.', keepGoing: 'Every mistake here is one you won’t repeat in the exam.', leaveQuiz: 'Leave quiz', leaveQuizQ: 'Your answers in this quiz will not be saved. Leave?', leave: 'Leave', noAnswer: 'No answer',
  questions: (n) => E(n, '# question', '# questions'), ungraded: 'Written answers could not be graded, so they are not counted.',
  version: (n) => `Version ${n}`,
  sync: 'Sync between your devices', syncText: 'Open this link on your other device, choose “I use Masar on another device”, then enter the same access code.', syncNow: 'Sync now', syncing: 'Syncing…', syncedAt: (time) => `Last synced: ${time}`,
  syncErrors: { offline: 'No connection. Your changes are saved here and will sync when you are back online.', bad_access_code: 'The access code is wrong. Enter it again for sync to work.', server: 'The sync did not finish. Your changes are saved here and we will try again automatically.' },
  pointsTitle: 'Points and level', resetPoints: 'Reset points and level', resetPointsQ: 'Points go back to zero and the level to 1. Your lessons, plan and streak stay as they are. This cannot be undone.', pointsCleared: 'Points start again',
  allReady: 'All lessons are ready', nothingToWrite: 'Add a subject with files to start.', serverStarting: 'Waiting for the server to start writing…', quizzesReady: (a, b) => `Questions ready for ${a} of ${b} lessons`, writingTitle: 'Lesson writing',
  searchHint: 'Search: Chapter 2 or a lesson name', searchFound: (a, b) => `${a} lessons on ${b} ${b === 1 ? 'day' : 'days'}. Tap a day to open it.`, searchNone: 'No chapter or lesson with that name.', searchUnplanned: (n) => `${n} of them are not in the plan yet.`, pastDay: 'Earlier day',
  closedIsFine: 'You can close the app. Writing goes on on your server.', resumeAlone: (time) => `We continue by ourselves at ${time}, even if the app is closed.`,
  brand: 'Masar', orDrop: 'or drag them here', orDropPage: 'You can also drag files onto this page.', keysFlip: 'Keyboard: Space flips the card.', keysRate: 'Keyboard: 1 to 4 to rate how well you remembered.', keysNext: 'Keyboard: Enter to continue.', keysChoose: (n) => `Keyboard: 1 to ${n} to choose an answer.`,
  joinLink: 'I use Masar on another device', join: 'Get your lessons from your other device', joinText: 'Enter the same access code you use on your other device.', joinEmpty: 'Nothing has been synced yet. Open Masar on your other device while it is online, make sure it is version 5 or newer, then press Check again.',
  formatQuestion: 'What will your exam look like?', formatMcq: 'Multiple choice (MCQ)', formatMcqHint: 'Every question has options', formatClassic: 'Written (Classic)', formatClassicHint: 'You write the answer: define, explain, compare, solve', formatMixed: 'Both', formatMixedHint: 'Multiple choice, true/false and written', formatUnknown: 'I don’t know', formatUnknownHint: 'The AI picks the type of each question to suit the lesson', startQuiz: 'Start quiz', writeAndStart: 'Prepare questions and start', quizOpens: 'The quiz opens by itself when the questions are ready.',
  mockIntro: 'Questions from every file of the subject. Results and explanations appear after you submit.', mockPrepare: 'Prepare exam questions', mockReady: (a, b) => `Questions ready for ${a} of ${b} files`, mockStart: 'Start exam', history: 'Earlier results', answersReview: 'Review answers',
  gen: { ocr: 'Reading scanned pages', analyze: 'Splitting the file into topics', lesson: 'Writing the lesson', quiz: 'Writing topic questions', mock: 'Writing mock exam questions', summary: 'Summarising the file', '': '' }, lessonsReady: (a, b) => `${a} of ${b} lessons ready`,
  resumeAt: (t) => `Continues by itself at ${t} if the app is open.`, resumeNow: 'Continue now',
  errors: {
    usage_limit: 'You reached your Claude usage limit. Continue after it resets.', not_allowed: 'This page may not use Claude. Reopen it and choose Allow when asked.', other_tab: 'Content is being prepared on another device or window.',
    offline: 'The server can’t be reached. Finished lessons work offline.', bad_access_code: 'The access code is wrong. Correct it in Settings.', server_not_configured: 'The server is missing its Gemini key or access code. See the secrets step in the setup guide.', bad_key: 'Google rejected the Gemini key. Create a new one and add it to the server.',
    quota_minute: 'The free limit per minute was reached.', quota_day: 'Today’s free quota is used up.', bad_output: 'The AI sent an incomplete answer.', blocked: 'The AI declined to process this part.', too_large: 'This part is larger than allowed.', server: 'The AI service can’t be reached.',
    unsupported: 'This type is not supported. Save the file as PDF or PPTX.', encrypted: 'The file has a password. Remove it and upload again.', corrupt: 'The file can’t be read. Open it, save it as PDF and upload that.', empty: 'No text or images were found in this file.', storage: 'There is not enough space on this device.',
  },
};

export const dictionaries = { ar, en };

export function useT() {
  const { settings } = useStore();
  const t = dictionaries[settings.lang];
  /** "3 hours 20 min" */
  const duration = (min: number) => {
    const h = Math.floor(min / 60);
    const m = Math.round(min % 60);
    if (!h) return t.minutes(m);
    return m ? `${t.hours(h)}${t.and}${t.minutes(m)}` : t.hours(h);
  };
  return { t, lang: settings.lang, duration };
}
