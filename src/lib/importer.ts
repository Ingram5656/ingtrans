// 导入录音或视频：整个文件交给 Groq 听写，再逐句翻译、整理成笔记。

import * as api from "./api";
import { transcriptText } from "./lecture";
import { t } from "./i18n";
import { getSettings } from "./settings";
import { saveAudio, saveSession } from "./store";
import type { Course, Line, Session } from "./types";
import { lectureLangOf, newId, translateTarget } from "./types";

const MAX = 25 * 1024 * 1024;

export async function importFile(course: Course, file: File, onProgress: (text: string) => void): Promise<Session> {
  if (file.size > MAX) throw new Error("文件太大了，请选 25 MB 以内的");
  const s = getSettings();
  const lang = lectureLangOf(course, s.lectureLang);
  onProgress(t("正在听写"));
  const bytes = new Uint8Array(await file.arrayBuffer());
  const result = await api.transcribe(bytes, {
    key: s.groqKey,
    language: lang,
    prompt: course.terms.join(", "),
    filename: file.name || "audio.m4a",
  });
  if (!result.segments.length) throw new Error("这个文件里没听到有人说话");

  const lines: Line[] = result.segments.map((g) => ({ t: g.start, en: g.text, zh: null, unclear: g.unclear }));
  // 同时翻 4 句，太多会被限流
  let done = 0;
  let next = 0;
  const worker = async () => {
    while (next < lines.length) {
      const i = next++;
      const context = lines.slice(Math.max(0, i - 3), i).map((l) => l.en);
      try {
        lines[i].zh = await api.translate(s.deepseekKey, lines[i].en, context, course.terms, translateTarget(lang));
      } catch {
        lines[i].zh = "";
      }
      done++;
      onProgress(t("正在翻译 {n}/{m}", { n: done, m: lines.length }));
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);

  const session: Session = {
    id: newId(),
    courseId: course.id,
    title: file.name.replace(/\.[^.]+$/, ""),
    startedAt: file.lastModified || Date.now(),
    seconds: result.duration,
    billedSeconds: result.duration,
    lines,
    liveNotes: null,
    notes: null,
    reviewDone: [],
    audioType: file.type || null,
  };
  try {
    await saveAudio(session.id, file);
  } catch {
    session.audioType = null;
  }
  onProgress(t("正在整理笔记"));
  try {
    session.notes = await api.finalNotes(s.deepseekKey, course.name, transcriptText(lines), course.terms);
    session.reviewDone = session.notes.review.map(() => false);
  } catch {
    // 笔记没整理成也先存下听写，笔记页上可以再试
  }
  await saveSession(session);
  return session;
}
