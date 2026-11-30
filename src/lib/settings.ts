import { useEffect, useState } from "react";
import type { PaletteId } from "./palette";

export interface Settings {
  /** 界面语言 */
  lang: "zh" | "en";
  /** Groq 密钥，用来听写 */
  groqKey: string;
  /** DeepSeek 密钥，用来翻译和整理笔记 */
  deepseekKey: string;
  /** 老师讲课的语言（Whisper 的语言代码），空字符串 = 不过滤，让它自己判断 */
  lectureLang: string;
  /** 麦克风降噪 */
  noiseSuppression: boolean;
  /** 保存录音；null = 还没问过，第一次听课时问 */
  saveAudio: boolean | null;
  /** 课上边听边记要点 */
  liveNotes: boolean;
  /** 听课页显示英文原文 */
  showOriginal: boolean;
  /** 听课页文字大小的倍数 */
  textScale: number;
  /** 花费用什么货币显示 */
  currency: "CNY" | "USD";
  /** 按键震动（只在 iPhone 上有效） */
  haptics: boolean;
  /** 主题颜色：首页、笔记列表、设置用这组配色；听课页和笔记页用课程自己的配色 */
  theme: PaletteId;
}

export const DEFAULT_SETTINGS: Settings = {
  lang: "zh",
  groqKey: "",
  deepseekKey: "",
  lectureLang: "en",
  noiseSuppression: true,
  saveAudio: null,
  liveNotes: true,
  showOriginal: true,
  textScale: 1,
  currency: "CNY",
  theme: "default",
  haptics: true,
};

const KEY = "ingtrans.settings";
const listeners = new Set<(s: Settings) => void>();

function load(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    // 以后加新设置，老用户自动拿到默认值
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<Settings>) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

let current: Settings = load();

export function getSettings(): Settings {
  return current;
}

export function updateSettings(patch: Partial<Settings>): void {
  current = { ...current, ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    // 设置很小，正常不会存不下；真存不下也不影响这次使用
  }
  listeners.forEach((fn) => fn(current));
}

export function useSettings(): [Settings, (patch: Partial<Settings>) => void] {
  const [s, setS] = useState<Settings>(current);
  useEffect(() => {
    listeners.add(setS);
    return () => {
      listeners.delete(setS);
    };
  }, []);
  return [s, updateSettings];
}

export function hasKeys(s: Settings): boolean {
  return s.groqKey.trim() !== "" && s.deepseekKey.trim() !== "";
}
