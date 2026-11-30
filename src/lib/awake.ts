// 听课时不让屏幕自动锁上：iPhone 走系统设置（Rust 的 keep_awake），
// 安卓和其他平台用网页的 Screen Wake Lock。切到后台再回来时，网页的锁会被系统收走，要重新申请。

import { invoke } from "@tauri-apps/api/core";
import { inTauri } from "./api";
import { isIOS } from "./platform";

interface WakeLockSentinelLike {
  release: () => Promise<void>;
}

let wanted = false;
let lock: WakeLockSentinelLike | null = null;

async function requestWebLock() {
  const wl = (navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<WakeLockSentinelLike> } }).wakeLock;
  if (!wl || lock) return;
  try {
    lock = await wl.request("screen");
  } catch {
    // 不支持或被拒绝，就按系统设置自动锁屏
  }
}

function onVisible() {
  if (wanted && document.visibilityState === "visible") {
    lock = null;
    void requestWebLock();
  }
}

export function keepAwake(on: boolean) {
  if (on === wanted) return;
  wanted = on;
  if (inTauri && isIOS()) {
    void invoke("keep_awake", { on }).catch(() => undefined);
    return;
  }
  if (on) {
    document.addEventListener("visibilitychange", onVisible);
    void requestWebLock();
  } else {
    document.removeEventListener("visibilitychange", onVisible);
    const l = lock;
    lock = null;
    void l?.release().catch(() => undefined);
  }
}
