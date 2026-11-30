import type { PaletteId } from "./palette";

export interface Course {
  id: string;
  name: string;
  palette: PaletteId;
  /** 课件术语，一行一条，比如“working electrode 工作电极” */
  terms: string[];
  createdAt: number;
  /** 这门课老师讲课的语言；不填就跟设置里的走。空字符串 = 自动识别 */
  lang?: string;
}

/** 一门课实际用的讲课语言 */
export function lectureLangOf(course: Pick<Course, "lang"> | null | undefined, fallback: string): string {
  return course?.lang ?? fallback;
}

/** 讲课语言是中文时译成英文，其余译成中文 */
export function translateTarget(lang: string): "zh" | "en" {
  return lang === "zh" ? "en" : "zh";
}

/** 听写出来的一句，带译文 */
export interface Line {
  /** 从开始听课算起的秒数（不含暂停） */
  t: number;
  en: string;
  /** 译文；还没翻好时是 null */
  zh: string | null;
  unclear: boolean;
}

export interface Notes {
  summary: string;
  sections: { title: string; points: string[] }[];
  terms: { zh: string; en: string }[];
  review: { text: string; time: string }[];
}

export interface Session {
  id: string;
  courseId: string;
  /** 这节课的标题，整理笔记后用第一个小节的标题或摘要开头 */
  title: string;
  startedAt: number;
  /** 听了多少秒（不含暂停） */
  seconds: number;
  /** 听写了多少秒声音，用来估算花费 */
  billedSeconds: number;
  lines: Line[];
  /** 课上边听边记的要点 */
  liveNotes: Notes | null;
  /** 下课后整理的笔记 */
  notes: Notes | null;
  /** 复习清单里勾掉了哪几条 */
  reviewDone: boolean[];
  /** 存了录音就有，录音本身在 IndexedDB 的 audio 表里 */
  audioType: string | null;
}

export const EMPTY_NOTES: Notes = { summary: "", sections: [], terms: [], review: [] };

/** 模型返回的东西不一定规整，这里兜一遍 */
export function normalizeNotes(v: unknown): Notes {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const arr = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
  const str = (x: unknown): string => (typeof x === "string" ? x : x == null ? "" : String(x));
  const rec = (x: unknown) => (x && typeof x === "object" ? (x as Record<string, unknown>) : {});
  return {
    summary: str(o.summary),
    sections: arr(o.sections)
      .map((s) => ({ title: str(rec(s).title), points: arr(rec(s).points).map(str).filter(Boolean) }))
      .filter((s) => s.title || s.points.length),
    terms: arr(o.terms)
      .map((s) => ({ zh: str(rec(s).zh), en: str(rec(s).en) }))
      .filter((s) => s.zh || s.en),
    review: arr(o.review)
      .map((s) => ({ text: str(rec(s).text), time: str(rec(s).time) }))
      .filter((s) => s.text),
  };
}

export function clock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(r).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function newId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}
