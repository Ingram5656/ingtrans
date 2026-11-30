// 前端调后端的地方都在这里。在普通浏览器里打开（没有 Tauri）时，
// 换成 mock.ts 里的假数据，方便在电脑上用 Chrome 的手机模式看界面。

import { invoke } from "@tauri-apps/api/core";
import type { Notes } from "./types";
import { normalizeNotes } from "./types";
import * as mock from "./mock";

export const inTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export interface TranscriptSegment {
  start: number;
  end: number;
  text: string;
  unclear: boolean;
}
export interface Transcript {
  segments: TranscriptSegment[];
  duration: number;
}

/** 后端返回的错误本来就是给用户看的中文；别的异常统一说一句 */
function errText(e: unknown): string {
  if (typeof e === "string") return e;
  if (e instanceof Error) return e.message;
  return "出了点问题，请再试一次";
}

export async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(cmd, args);
  } catch (e) {
    throw new Error(errText(e));
  }
}

export async function transcribe(
  audio: Uint8Array,
  opts: { key: string; language: string; prompt: string; filename: string },
): Promise<Transcript> {
  if (!inTauri) return mock.transcribe(audio.byteLength);
  try {
    return await invoke<Transcript>("transcribe", audio, {
      headers: {
        "x-key": encodeURIComponent(opts.key),
        "x-language": encodeURIComponent(opts.language),
        "x-prompt": encodeURIComponent(opts.prompt.slice(0, 600)),
        "x-filename": encodeURIComponent(opts.filename),
      },
    });
  } catch (e) {
    throw new Error(errText(e));
  }
}

/** target：译成什么语言，"zh" 或 "en"（中文课） */
export async function translate(key: string, text: string, context: string[], terms: string[], target: "zh" | "en" = "zh"): Promise<string> {
  if (!inTauri) return mock.translate(text);
  return call<string>("translate", { key, text, context, terms, target });
}

export async function liveNotes(key: string, course: string, transcript: string, previous: Notes | null): Promise<Notes> {
  if (!inTauri) return mock.notes();
  const v = await call<unknown>("live_notes", {
    key,
    course,
    transcript,
    previous: previous ? JSON.stringify(previous) : "（还没有）",
  });
  return normalizeNotes(v);
}

export async function finalNotes(key: string, course: string, transcript: string, terms: string[]): Promise<Notes> {
  if (!inTauri) return mock.notes();
  const v = await call<unknown>("final_notes", { key, course, transcript, terms });
  return normalizeNotes(v);
}

export async function checkKey(service: "groq" | "deepseek", key: string): Promise<void> {
  if (!inTauri) return mock.wait(600);
  return call<void>("check_key", { service, key });
}
