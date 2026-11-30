import { useSettings, getSettings } from "./settings";
import { EN } from "./i18n-en";

type Vars = Record<string, string | number>;

function fill(s: string, vars?: Vars): string {
  if (!vars) return s;
  return s.replace(/\{(\w+)\}/g, (_, k: string) => (k in vars ? String(vars[k]) : `{${k}}`));
}

/** 直接用中文原文当 key：t("开始听课")、t("还剩 {n} 分钟", { n: 3 }) */
export function t(zh: string, vars?: Vars): string {
  const lang = getSettings().lang;
  const text = lang === "en" ? EN[zh] ?? zh : zh;
  return fill(text, vars);
}

/** 后端返回的中文提示，显示前也过一遍 */
export function tMsg(msg: string): string {
  if (getSettings().lang !== "en" || EN[msg]) return t(msg);
  // 带状态码的提示，比如“Groq 出错了（500）”，按“Groq 出错了（{n}）”去查
  const m = msg.match(/（(\d+)）/);
  if (m) {
    const key = msg.replace(m[0], "（{n}）");
    if (EN[key]) return fill(EN[key], { n: m[1] });
  }
  return msg;
}

/** 用到 t() 的组件调一次，切换语言时才会刷新 */
export function useLang(): "zh" | "en" {
  const [s] = useSettings();
  return s.lang;
}
