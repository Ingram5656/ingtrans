// 录音：从麦克风取声音，每 10 秒切一段交出去听写；同时可以另录一份整节录音用来回放。
//
// 为什么不用网页内核的声音处理来取声音：在 iPhone 上它常常只收到静音（一串零），
// 系统自带的录音器（MediaRecorder）则能稳定录到声音。所以听写用的声音一律来自录音器，
// 声音处理只用来画波形，画不出来也不影响听写。

export interface Chunk {
  /** 一段录音文件（iPhone 上是 m4a，安卓上是 webm） */
  audio: Uint8Array;
  /** 文件名，Groq 靠扩展名判断格式 */
  filename: string;
  /** 这一段从开始听课算起的秒数（不含暂停） */
  start: number;
  seconds: number;
}

export interface RecorderEvents {
  onChunk: (c: Chunk) => void;
  /** 0~1 的音量，用来画波形 */
  onLevel: (level: number) => void;
  /** 录音过程中发现的问题 */
  onError?: (message: string) => void;
  /** 录音被来电、Siri 等打断（true），或者已经接上（false） */
  onInterrupted?: (on: boolean) => void;
}

export interface Recorder {
  start(): Promise<void>;
  pause(): void;
  resume(): void;
  /** 停下；如果另录了整节录音，返回它 */
  stop(): Promise<Blob | null>;
  /** 听了多少秒（不含暂停） */
  elapsed(): number;
}

/** 每段多长（秒） */
const SEGMENT = 10;
/** 波形能用时，一段里最大音量低于这个就当作没人说话，不送去听写 */
const QUIET_PEAK = 0.03;

/** 用哪种录音格式：iPhone 上是 mp4，安卓上是 webm */
export function pickAudioType(): string | null {
  if (typeof MediaRecorder === "undefined") return null;
  for (const t of ["audio/mp4", "audio/webm;codecs=opus", "audio/webm"]) {
    if (MediaRecorder.isTypeSupported(t)) return t;
  }
  return null;
}

interface Segment {
  rec: MediaRecorder;
  parts: Blob[];
  start: number;
  peak: number;
}

export class MicRecorder implements Recorder {
  private stream: MediaStream | null = null;
  private type = "audio/mp4";
  private ctx: AudioContext | null = null;
  private node: ScriptProcessorNode | null = null;
  private full: MediaRecorder | null = null;
  private fullParts: Blob[] = [];
  private seg: Segment | null = null;
  private segTimer = 0;
  private wakeLock: { release(): Promise<void> } | null = null;

  private paused = false;
  /** 之前几段连续录音累计的秒数 */
  private clockBase = 0;
  /** 这一段连续录音开始的时刻；暂停时为 0 */
  private runSince = 0;
  /** 波形有没有收到过真实的声音；收到过才拿它来跳过安静的段 */
  private meterAlive = false;

  constructor(
    private ev: RecorderEvents,
    private opts: { noiseSuppression: boolean; keepAudio: boolean },
  ) {}

  elapsed(): number {
    return this.clockBase + (this.runSince ? (performance.now() - this.runSince) / 1000 : 0);
  }

  async start(): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("这台手机的网页内核没有提供麦克风接口");
    const type = pickAudioType();
    if (!type) throw new Error("这台手机不支持录音");
    this.type = type;

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: false, noiseSuppression: this.opts.noiseSuppression, autoGainControl: true },
      });
    } catch (e) {
      const name = e instanceof DOMException ? e.name : "";
      throw new Error(
        name === "NotAllowedError"
          ? "没有麦克风权限，请到手机的设置里允许 ingtrans 使用麦克风"
          : "打不开麦克风，请检查有没有别的应用在用",
      );
    }

    this.startMeter();

    if (this.opts.keepAudio) {
      this.full = new MediaRecorder(this.stream, { mimeType: type, audioBitsPerSecond: 64000 });
      this.full.ondataavailable = (e) => e.data.size && this.fullParts.push(e.data);
      this.full.start(10000);
    }

    this.runSince = performance.now();
    this.startSegment();

    // 尽量不让屏幕自己锁上：锁屏后网页内核可能停止录音
    try {
      const nav = navigator as unknown as { wakeLock?: { request(t: "screen"): Promise<{ release(): Promise<void> }> } };
      this.wakeLock = (await nav.wakeLock?.request("screen")) ?? null;
    } catch {
      this.wakeLock = null;
    }
  }

  /** 波形：只用来显示，出问题也不影响听写 */
  private startMeter() {
    try {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new Ctx();
      const src = ctx.createMediaStreamSource(this.stream!);
      const node = ctx.createScriptProcessor(2048, 1, 1);
      node.onaudioprocess = (e) => {
        if (this.paused) return;
        const d = e.inputBuffer.getChannelData(0);
        let sq = 0;
        for (let i = 0; i < d.length; i++) sq += d[i] * d[i];
        const level = Math.min(1, Math.sqrt(sq / d.length) * 12);
        if (level > 0.002) this.meterAlive = true;
        if (this.seg) this.seg.peak = Math.max(this.seg.peak, level);
        this.ev.onLevel(level);
      };
      src.connect(node);
      const mute = ctx.createGain();
      mute.gain.value = 0;
      node.connect(mute);
      mute.connect(ctx.destination);
      void ctx.resume().catch(() => undefined);
      this.ctx = ctx;
      this.node = node;
    } catch {
      this.ctx = null;
      this.node = null;
    }
  }

  private startSegment() {
    if (!this.stream) return;
    let rec: MediaRecorder;
    try {
      rec = new MediaRecorder(this.stream, { mimeType: this.type, audioBitsPerSecond: 32000 });
    } catch {
      this.ev.onError?.("录音器启动失败，请退出重开 ingtrans；还不行就到设置里关掉“保存录音”再试");
      return;
    }
    const seg: Segment = { rec, parts: [], start: this.elapsed(), peak: 0 };
    rec.ondataavailable = (e) => e.data.size && seg.parts.push(e.data);
    try {
      rec.start();
    } catch {
      this.ev.onError?.("录音器启动失败，请退出重开 ingtrans；还不行就到设置里关掉“保存录音”再试");
      return;
    }
    this.seg = seg;
    this.segTimer = window.setTimeout(() => {
      void this.cutSegment();
      if (!this.paused) this.startSegment();
    }, SEGMENT * 1000);
  }

  /** 结束当前这一段，录好后交出去；返回的 Promise 在交出去之后才完成 */
  private cutSegment(): Promise<void> {
    window.clearTimeout(this.segTimer);
    const seg = this.seg;
    this.seg = null;
    if (!seg || seg.rec.state === "inactive") return Promise.resolve();
    const end = this.elapsed();
    return new Promise((resolve) => {
      seg.rec.onstop = async () => {
        try {
          const seconds = end - seg.start;
          const quiet = this.meterAlive && seg.peak < QUIET_PEAK;
          const blob = new Blob(seg.parts, { type: this.type });
          if (seconds >= 0.8 && blob.size > 1000 && !quiet) {
            const audio = new Uint8Array(await blob.arrayBuffer());
            const filename = this.type.includes("mp4") ? "segment.m4a" : "segment.webm";
            this.ev.onChunk({ audio, filename, start: seg.start, seconds });
          }
        } finally {
          resolve();
        }
      };
      seg.rec.stop();
    });
  }

  pause() {
    if (this.paused) return;
    void this.cutSegment();
    this.clockBase = this.elapsed();
    this.runSince = 0;
    this.paused = true;
    if (this.full?.state === "recording") this.full.pause();
    this.ev.onLevel(0);
  }

  resume() {
    if (!this.paused) return;
    this.paused = false;
    this.runSince = performance.now();
    void this.ctx?.resume().catch(() => undefined);
    if (this.full?.state === "paused") this.full.resume();
    this.startSegment();
  }

  async stop(): Promise<Blob | null> {
    await this.cutSegment();
    this.clockBase = this.elapsed();
    this.runSince = 0;
    this.paused = true;
    let blob: Blob | null = null;
    const full = this.full;
    if (full && full.state !== "inactive") {
      await new Promise<void>((resolve) => {
        full.onstop = () => resolve();
        full.stop();
      });
      blob = this.fullParts.length ? new Blob(this.fullParts, { type: full.mimeType }) : null;
    }
    this.node?.disconnect();
    this.stream?.getTracks().forEach((t) => t.stop());
    await this.ctx?.close().catch(() => undefined);
    await this.wakeLock?.release().catch(() => undefined);
    this.node = null;
    this.ctx = null;
    this.stream = null;
    return blob;
  }
}

/** 是不是 iPhone / iPad（iPad 新系统会自称 Mac，用触点数区分） */
export { isIOS } from "./platform";

/**
 * iPhone 上的录音：调系统录音器（Rust 那边的 native_rec），每 10 秒收一段。
 * 网页内核在 iPhone 上拿到的常常是静音，所以 iPhone 一律走这里。
 */
export class NativeRecorder implements Recorder {
  private cutTimer = 0;
  private meterTimer = 0;
  private paused = false;
  private clockBase = 0;
  private runSince = 0;
  private segStart = 0;
  private peak = 0;
  private cutting: Promise<void> = Promise.resolve();
  private watchTimer = 0;
  private interrupted = false;

  constructor(
    private ev: RecorderEvents,
    private opts: { keepAudio: boolean },
    private call: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>,
  ) {}

  elapsed(): number {
    return this.clockBase + (this.runSince ? (performance.now() - this.runSince) / 1000 : 0);
  }

  async start(): Promise<void> {
    await this.call<void>("native_rec_start", { keepFull: this.opts.keepAudio });
    this.runSince = performance.now();
    this.segStart = 0;
    this.startTimers();
  }

  private startTimers() {
    this.cutTimer = window.setInterval(() => {
      void this.cut(true);
    }, SEGMENT * 1000);
    this.meterTimer = window.setInterval(async () => {
      if (this.paused) return;
      try {
        const level = await this.call<number>("native_rec_level");
        this.peak = Math.max(this.peak, level);
        this.ev.onLevel(level);
      } catch {
        // 波形只是显示用，取不到就算了
      }
    }, 120);
    // 来电、Siri、闹钟会让系统停掉录音：发现停了就提示，并一直试着接上
    this.watchTimer = window.setInterval(() => void this.watch(), 1500);
  }

  private async watch() {
    if (this.paused) return;
    try {
      const alive = await this.call<boolean>("native_rec_alive");
      if (alive) {
        if (this.interrupted) {
          this.interrupted = false;
          this.ev.onInterrupted?.(false);
        }
        return;
      }
      if (!this.interrupted) {
        this.interrupted = true;
        this.ev.onInterrupted?.(true);
      }
      const ok = await this.call<boolean>("native_rec_recover");
      if (ok) {
        // 打断期间那段没录到，接上后从现在开始算新的一段
        this.segStart = this.elapsed();
        this.peak = 0;
        this.interrupted = false;
        this.ev.onInterrupted?.(false);
      }
    } catch {
      // 下次再试
    }
  }

  private stopTimers() {
    window.clearInterval(this.cutTimer);
    window.clearInterval(this.meterTimer);
    window.clearInterval(this.watchTimer);
  }

  /** 收走当前这一段交出去；几次收段按顺序来，不会交错 */
  private cut(next: boolean): Promise<void> {
    this.cutting = this.cutting.then(async () => {
      const start = this.segStart;
      const end = this.elapsed();
      const peak = this.peak;
      this.segStart = end;
      this.peak = 0;
      try {
        const buf = await this.call<ArrayBuffer>("native_rec_cut", { next });
        const seconds = end - start;
        // 锁屏时网页不跑，量不到音量；这种很长的一段不按“太安静”丢掉
        const unmetered = seconds > SEGMENT * 1.5;
        if (buf.byteLength > 1000 && seconds >= 0.8 && (unmetered || peak >= QUIET_PEAK)) {
          this.ev.onChunk({ audio: new Uint8Array(buf), filename: "segment.m4a", start, seconds });
        }
      } catch (e) {
        this.ev.onError?.(e instanceof Error ? e.message : String(e));
      }
    });
    return this.cutting;
  }

  pause() {
    if (this.paused) return;
    this.paused = true;
    this.stopTimers();
    void this.cut(false).then(() => this.call<void>("native_rec_pause").catch(() => undefined));
    this.clockBase = this.elapsed();
    this.runSince = 0;
    this.ev.onLevel(0);
  }

  resume() {
    if (!this.paused) return;
    this.paused = false;
    this.runSince = performance.now();
    this.segStart = this.elapsed();
    this.call<void>("native_rec_resume")
      .then(() => this.startTimers())
      .catch((e) => this.ev.onError?.(e instanceof Error ? e.message : String(e)));
  }

  async stop(): Promise<Blob | null> {
    this.stopTimers();
    if (!this.paused) await this.cut(false);
    else await this.cutting;
    this.clockBase = this.elapsed();
    this.runSince = 0;
    this.paused = true;
    try {
      const buf = await this.call<ArrayBuffer>("native_rec_stop");
      return buf.byteLength > 0 ? new Blob([buf], { type: "audio/mp4" }) : null;
    } catch {
      return null;
    }
  }
}

/** 浏览器预览用：不碰麦克风，每 4 秒假装听到一段 */
export class FakeRecorder implements Recorder {
  private timer = 0;
  private heard = 0;
  private paused = false;
  constructor(private ev: RecorderEvents) {}
  async start() {
    let tick = 0;
    this.timer = window.setInterval(() => {
      if (this.paused) return;
      this.heard += 0.1;
      tick++;
      this.ev.onLevel(0.25 + 0.5 * Math.abs(Math.sin(tick / 3)) * Math.random());
      if (tick % 40 === 0) this.ev.onChunk({ audio: new Uint8Array(16000), filename: "segment.m4a", start: this.heard - 4, seconds: 4 });
    }, 100);
  }
  pause() {
    this.paused = true;
    this.ev.onLevel(0);
  }
  resume() {
    this.paused = false;
  }
  elapsed() {
    return this.heard;
  }
  async stop() {
    window.clearInterval(this.timer);
    return null;
  }
}
