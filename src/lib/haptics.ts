// 按键震动。iPhone 走系统的 Taptic Engine（Rust 那边的 haptic 命令）；
// 安卓用网页的 navigator.vibrate，震很短一下。设置里可以关掉。

import { invoke } from "@tauri-apps/api/core";
import { inTauri } from "./api";
import { isAndroid, isIOS } from "./platform";
import { getSettings } from "./settings";

export type HapticKind = "tap" | "select" | "heavy" | "success" | "warning";

/** 安卓上各种震感对应的震动时长（毫秒），数组是“震-停-震” */
const ANDROID: Record<HapticKind, number | number[]> = {
  tap: 8,
  select: 5,
  heavy: 18,
  success: [10, 60, 14],
  warning: [20, 80, 20],
};

export const hapticsAvailable = inTauri && (isIOS() || (isAndroid() && typeof navigator.vibrate === "function"));

export function haptic(kind: HapticKind = "tap") {
  if (!hapticsAvailable || !getSettings().haptics) return;
  if (isIOS()) void invoke("haptic", { kind }).catch(() => undefined);
  else navigator.vibrate(ANDROID[kind]);
}
