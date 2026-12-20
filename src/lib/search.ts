/** Finds the lessons of a chapter, a file or a topic, and the days they are planned on. */
import type { Session, StudyFile, Subject, Topic } from './types';

const KEYWORD = '(?:chapter|chap|ch|lecture|lect|lec|week|wk|unit|part|module|الفصل|فصل|الشابتر|شابتر|المحاضرة|محاضرة|الوحدة|وحدة)';
const digits = (s: string) => s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660));
const clean = (s: string) => digits(s).toLowerCase().replace(/[_.\-–]+/g, ' ').replace(/\s+/g, ' ').trim();

/** The chapter number in a file name such as "Chapter_02 Arrays.pdf" or "CH3.pdf". */
export function chapterOf(name: string): number | null {
  const s = clean(name.replace(/\.(pdf|pptx)$/i, ''));
  const m = s.match(new RegExp(`${KEYWORD}\\s*0*(\\d{1,3})(?!\\d)`, 'i')) ?? s.match(/(?:^|\D)0*(\d{1,2})(?!\d)/);
  return m ? Number(m[1]) : null;
}

export interface SearchResult { topics: Topic[]; days: { date: string; sessions: Session[] }[]; unplanned: Topic[] }

export function search(query: string, d: { subjects: Subject[]; files: StudyFile[]; topics: Topic[]; sessions: Session[] }): SearchResult | null {
  const q = clean(query);
  if (!q) return null;
  // "chapter 2", "ch2", "شابتر 2", "2", and optionally a subject name: "java chapter 2".
  const m = q.match(new RegExp(`^(.*?)\\s*(?:${KEYWORD}\\s*)?0*(\\d{1,3})$`, 'i'));
  const subjectOf = new Map(d.subjects.map((s) => [s.id, s]));
  let files: StudyFile[] = [];
  if (m) {
    const n = Number(m[2]);
    const rest = m[1].trim();
    const inSubject = (f: StudyFile) => !rest || clean(subjectOf.get(f.subjectId)?.name ?? '').includes(rest) || clean(f.name).includes(rest);
    files = d.files.filter((f) => inSubject(f) && chapterOf(f.name) === n);
    // Files without numbers in their names: the n-th file of the subject, in upload order.
    if (!files.length) {
      for (const s of d.subjects) {
        const own = d.files.filter((f) => f.subjectId === s.id && inSubject(f)).sort((a, b) => a.createdAt - b.createdAt);
        if (own.length && own.every((f) => chapterOf(f.name) === null) && own[n - 1]) files.push(own[n - 1]);
      }
    }
  }
  const byFile = new Set(files.map((f) => f.id));
  const topics = (byFile.size
    ? d.topics.filter((t) => byFile.has(t.fileId))
    : d.topics.filter((t) => [t.title, d.files.find((f) => f.id === t.fileId)?.name ?? '', subjectOf.get(t.subjectId)?.name ?? ''].some((x) => clean(x).includes(q))))
    .sort((a, b) => a.order - b.order);
  const ids = new Set(topics.map((t) => t.id));
  const hits = d.sessions.filter((s) => s.topicIds.some((id) => ids.has(id)));
  const days = [...new Set(hits.map((s) => s.date))].sort().map((date) => ({ date, sessions: hits.filter((s) => s.date === date).sort((a, b) => a.order - b.order) }));
  const planned = new Set(hits.flatMap((s) => s.topicIds));
  return { topics, days, unplanned: topics.filter((t) => !planned.has(t.id) && !t.doneOn) };
}
