export type UiLang = 'ar' | 'en';
/** Language the AI explains in. "mixed" = Arabic prose with English technical terms. */
export type ContentMode = 'ar' | 'en' | 'mixed';
export type Theme = 'auto' | 'light' | 'dark';
/** Local calendar day, YYYY-MM-DD. */
export type Day = string;

export interface Settings {
  onboarded: boolean;
  lang: UiLang;
  theme: Theme;
  /** Reading text scale, 1 = default. */
  textScale: number;
  accessCode: string;
  examStart: Day;
  hoursPerDay: number;
  /** Weekdays off, 0 = Sunday. */
  offWeekdays: number[];
  offDates: Day[];
  /** Day the plan was last built, used to rebalance once per new day. */
  plannedOn: Day;
  /** Points count only from here on. `cards` were already reviewed that day. */
  pointsReset?: { at: number; day: Day; cards: number };
}

/** How the student expects to be examined. "auto" = not known, the AI chooses what suits the material. */
export type QuizFormat = 'mcq' | 'classic' | 'mixed' | 'auto';

export interface Subject {
  id: string;
  name: string;
  /** Empty when unknown: the plan then uses Settings.examStart. */
  examDate: Day | '';
  mode: ContentMode;
  /** Language of quizzes and the mock exam; the real exam may differ from the explanation. */
  quizMode: ContentMode;
  /** Last answer to "what will the exam look like?". Missing until the student was asked. */
  quizFormat?: QuizFormat;
  createdAt: number;
}

export type FileStatus =
  | 'ocr' // some slides are images and still need reading
  | 'analyze' // text ready, waiting to be split into topics
  | 'ready'
  | 'error';

export interface StudyFile {
  id: string;
  subjectId: string;
  name: string;
  kind: 'pdf' | 'pptx';
  size: number;
  slideCount: number;
  status: FileStatus;
  error?: string;
  /** Whole-deck summary per language mode, so switching back costs nothing. */
  summaries: Partial<Record<ContentMode, string>>;
  /** Picture slides that could not be read because the app was opened where images are not supported. */
  unread?: number;
  summaryError?: string;
  mockError?: string;
  createdAt: number;
}

export interface Slide {
  /** `${fileId}:${n}` */
  id: string;
  fileId: string;
  n: number;
  text: string;
  needsOcr: boolean;
}

/** Images waiting for OCR, removed as soon as their text is read. */
export interface SlideImage {
  id: string;
  fileId: string;
  mime: string;
  data: ArrayBuffer;
}

export interface Topic {
  id: string;
  subjectId: string;
  fileId: string;
  title: string;
  from: number;
  to: number;
  difficulty: number; // 1..5
  importance: number; // 1..3
  minutes: number;
  order: number;
  /** Day the topic was finished, '' while open. */
  doneOn: Day | '';
  lessonError?: string;
  quizError?: string;
  /** The stored lesson has a known defect and should be written again in the background. */
  refresh?: boolean;
}

export interface MemorizeItem { term: string; content: string; slides: number[] }
export interface UnderstandItem { concept: string; why: string; slides: number[] }

export interface Lesson {
  /** `${topicId}:${mode}` */
  id: string;
  topicId: string;
  mode: ContentMode;
  explanation: string;
  mustMemorize: MemorizeItem[];
  mustUnderstand: UnderstandItem[];
  summary: string[];
  createdAt: number;
}

export type SessionKind = 'learn' | 'review' | 'weak' | 'final';

export interface Session {
  id: string;
  date: Day;
  order: number;
  kind: SessionKind;
  subjectId: string;
  topicIds: string[];
  minutes: number;
  /** Part number when a long topic is split over several sessions. */
  part?: number;
  parts?: number;
  doneAt?: number;
}

export type Rating = 'again' | 'hard' | 'good' | 'easy';

export interface Card {
  id: string;
  subjectId: string;
  topicId: string;
  /** Language of an AI card. Cards the student wrote or edited are shown in every mode. */
  mode: ContentMode;
  own: boolean;
  front: string;
  back: string;
  slides: number[];
  /** Next review day, '' until the topic has been learned. */
  due: Day | '';
  /** Days between the last review and the next. */
  interval: number;
  ease: number;
  reps: number;
  lastOn: Day | '';
}

export type QuestionType = 'mcq' | 'tf' | 'short';

export interface Question {
  id: string;
  topicId: string;
  type: QuestionType;
  question: string;
  /** Choices of a multiple choice question. */
  options: string[];
  /** Index of the right option; for true/false 0 means true. */
  answer: number;
  /** Model answer of a short question. */
  model: string;
  explanation: string;
  slides: number[];
}

export interface Quiz {
  /** Built by quizKey(): topic or file, language, and the format unless it is "mixed". */
  id: string;
  subjectId: string;
  mode: ContentMode;
  questions: Question[];
}

export interface GivenAnswer {
  question: Question;
  /** Option index, or the text of a short answer. */
  given: number | string;
  /** 0, 0.5 or 1. */
  score: number;
  feedback?: string;
}

export interface Attempt {
  id: string;
  subjectId: string;
  kind: 'topic' | 'mock' | 'retry';
  topicId: string;
  mode: ContentMode;
  date: Day;
  at: number;
  answers: GivenAnswer[];
}

export interface DayStats { id: Day; cards: number }
