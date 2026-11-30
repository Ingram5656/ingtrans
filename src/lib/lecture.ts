// 一节课从开始到下课的流程：录音 → 一句句听写 → 翻译 → 隔几分钟记一次要点。
// 界面只订阅这里的状态，不直接碰录音和网络。

import * as api from "./api";
import { FakeRecorder, isIOS, MicRecorder, NativeRecorder, type Chunk, type Recorder } from "./recorder";
import { getSettings } from "./settings";
import { saveAudio, saveSession } from "./store";
import type { Course, Line, Notes, Session } from "./types";
import { clock, lectureLangOf, translateTarget } from "./types";

export interface LectureState {
  status: "starting" | "listening" | "paused" | "stopping" | "stopped";
  seconds: number;
  level: number;
  lines: Line[];
  liveNotes: Notes | null;
  /** 最近一次出错，界面上弹一条提示 */
  error: string | null;
  /** 还在排队听写的句数 */
  pending: number;
  /** 录音被来电、Siri 等打断了，正在等着接上 */
  interrupted: boolean;
  /** 因为网络问题没听写成功、等着补的段数 */
  waiting: number;
}

/** Groq whisper-large-v3 的价格：每小时 0.111 美元（2026-11 查的） */
export const USD_PER_SECOND = 0.111 / 3600;
/** 换成人民币时按 1 美元约 7.2 元估 */
export const CNY_PER_USD = 7.2;

export function money(usd: number, currency: "CNY" | "USD"): string {
  if (currency === "USD") return "$" + (usd < 0.01 ? usd.toFixed(3) : usd.toFixed(2));
  const cny = usd * CNY_PER_USD;
  return "¥" + (cny < 0.1 ? cny.toFixed(3) : cny.toFixed(2));
}

const LIVE_NOTES_EVERY = 180;

/** 一节课的听写排成带时间的文本，交给模型整理 */
export function transcriptText(lines: Line[]): string {
  return lines.map((l) => `[${clock(l.t)}] ${l.unclear ? "[没听清] " : ""}${l.en}`).join("\n");
}

export class Lecture {
  state: LectureState = { status: "starting", seconds: 0, level: 0, lines: [], liveNotes: null, error: null, pending: 0, interrupted: false, waiting: 0 };
  private listeners = new Set<(s: LectureState) => void>();
  private recorder: Recorder;
  private queue: Promise<void> = Promise.resolve();
  private ticker = 0;
  private lastNotesAt = 0;
  private notedLines = 0;
  private notesBusy = false;
  private lastSaved = 0;
  /** 没听写成功的段，网络好了再补 */
  private failed: { chunk: Chunk; tries: number }[] = [];
  private retryTimer = 0;
  private onOnline = () => this.retryFailed();

  constructor(
    readonly course: Course,
    readonly session: Session,
    private keepAudio: boolean,
  ) {
    const s = getSettings();
    const events = {
      onChunk: (c: Chunk) => this.enqueue(c),
      onLevel: (level: number) => this.set({ level }),
      onError: (message: string) => this.set({ error: message }),
      onInterrupted: (on: boolean) => this.set({ interrupted: on }),
    };
    // iPhone 上网页内核录到的常是静音，改用系统录音器；其他平台用网页录音；浏览器预览用假数据
    this.recorder = !api.inTauri
      ? new FakeRecorder(events)
      : isIOS()
        ? new NativeRecorder(events, { keepAudio }, api.call)
        : new MicRecorder(events, { noiseSuppression: s.noiseSuppression, keepAudio });
  }

  subscribe(fn: (s: LectureState) => void): () => void {
    this.listeners.add(fn);
    fn(this.state);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private set(patch: Partial<LectureState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((fn) => fn(this.state));
  }

  async start() {
    try {
      await this.recorder.start();
    } catch (e) {
      this.set({ status: "stopped", error: e instanceof Error ? e.message : String(e) });
      throw e;
    }
    this.set({ status: "listening" });
    this.ticker = window.setInterval(() => this.tick(), 500);
    this.retryTimer = window.setInterval(() => this.retryFailed(), 15000);
    window.addEventListener("online", this.onOnline);
  }

  private tick() {
    const seconds = this.recorder.elapsed();
    this.set({ seconds });
    if (seconds - this.lastSaved > 30) {
      this.lastSaved = seconds;
      void this.persist();
    }
    if (
      getSettings().liveNotes &&
      !this.notesBusy &&
      seconds - this.lastNotesAt > LIVE_NOTES_EVERY &&
      this.state.lines.length > this.notedLines
    ) {
      void this.updateLiveNotes();
    }
  }

  pause() {
    if (this.state.status !== "listening") return;
    this.recorder.pause();
    this.set({ status: "paused", level: 0 });
  }

  resume() {
    if (this.state.status !== "paused") return;
    this.recorder.resume();
    this.set({ status: "listening" });
  }

  dismissError() {
    this.set({ error: null });
  }

  private enqueue(c: Chunk) {
    this.set({ pending: this.state.pending + 1 });
    this.queue = this.queue.then(() => this.handle(c)).finally(() => this.set({ pending: Math.max(0, this.state.pending - 1) }));
  }

  private async handle(c: Chunk, tries = 0) {
    const s = getSettings();
    const prompt = this.course.terms.join(", ");
    let result: api.Transcript;
    try {
      result = await api.transcribe(c.audio, { key: s.groqKey, language: lectureLangOf(this.course, s.lectureLang), prompt, filename: c.filename });
    } catch (e) {
      // 先存着，网络好了再补；同一段最多试 20 次。只在第一次失败时提示，免得一直弹
      if (tries < 20) this.failed.push({ chunk: c, tries: tries + 1 });
      this.set({ waiting: this.failed.length, ...(tries === 0 ? { error: e instanceof Error ? e.message : String(e) } : {}) });
      return;
    }
    this.session.billedSeconds += Math.max(c.seconds, result.duration);
    const fresh: Line[] = result.segments.map((g) => ({
      t: c.start + g.start,
      en: g.text,
      zh: null,
      unclear: g.unclear,
    }));
    if (!fresh.length) return;
    // 补上来的段时间靠前，按时间插回原位
    const lines = [...this.state.lines, ...fresh].sort((a, b) => a.t - b.t);
    this.set({ lines });
    fresh.forEach((line) => void this.translateLine(line));
  }

  /** 把没听写成功的段重新排进队列 */
  private retryFailed() {
    if (!this.failed.length || navigator.onLine === false) return;
    const todo = this.failed;
    this.failed = [];
    for (const f of todo) {
      this.set({ pending: this.state.pending + 1 });
      this.queue = this.queue
        .then(() => this.handle(f.chunk, f.tries))
        .finally(() => this.set({ pending: Math.max(0, this.state.pending - 1), waiting: this.failed.length }));
    }
  }

  private async translateLine(line: Line) {
    const s = getSettings();
    const at = this.state.lines.indexOf(line);
    const context = this.state.lines.slice(Math.max(0, at - 3), Math.max(0, at)).map((l) => l.en);
    let zh: string;
    try {
      zh = await api.translate(s.deepseekKey, line.unclear ? `[没听清] ${line.en}` : line.en, context, this.course.terms, translateTarget(lectureLangOf(this.course, s.lectureLang)));
    } catch (e) {
      zh = "";
      this.set({ error: e instanceof Error ? e.message : String(e) });
    }
    // 翻译期间可能插进了补上的句子，按对象找回这一句的位置
    const lines = this.state.lines.slice();
    const index = lines.indexOf(line);
    if (index >= 0) lines[index] = { ...line, zh };
    this.set({ lines });
  }

  private async updateLiveNotes() {
    this.notesBusy = true;
    this.lastNotesAt = this.recorder.elapsed();
    const from = this.notedLines;
    const upto = this.state.lines.length;
    try {
      const notes = await api.liveNotes(
        getSettings().deepseekKey,
        this.course.name,
        transcriptText(this.state.lines.slice(from, upto)),
        this.state.liveNotes,
      );
      this.notedLines = upto;
      this.set({ liveNotes: notes });
    } catch (e) {
      this.set({ error: e instanceof Error ? e.message : String(e) });
    } finally {
      this.notesBusy = false;
    }
  }

  private async persist() {
    this.session.seconds = this.recorder.elapsed();
    this.session.lines = this.state.lines;
    this.session.liveNotes = this.state.liveNotes;
    try {
      await saveSession(this.session);
    } catch (e) {
      this.set({ error: e instanceof Error ? e.message : String(e) });
    }
  }

  /** 下课：停止录音，等排队的听写做完（最多 20 秒），存好这节课 */
  async stop(): Promise<Session> {
    this.set({ status: "stopping" });
    window.clearInterval(this.ticker);
    window.clearInterval(this.retryTimer);
    window.removeEventListener("online", this.onOnline);
    const blob = await this.recorder.stop();
    // 下课前再补一次没听写成功的段
    this.retryFailed();
    await Promise.race([this.queue, new Promise((r) => setTimeout(r, 20000))]);
    if (this.failed.length) {
      this.set({ error: "有几段因为网络问题没能听写" });
    }
    if (blob && this.keepAudio) {
      try {
        await saveAudio(this.session.id, blob);
        this.session.audioType = blob.type;
      } catch (e) {
        this.set({ error: e instanceof Error ? e.message : String(e) });
      }
    }
    await this.persist();
    this.set({ status: "stopped" });
    return this.session;
  }
}
