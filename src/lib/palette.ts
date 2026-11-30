// ingtrans 没有专辑封面，颜色来源是“课程”：每门课选一组预设配色，
// 进入这门课时背景色块和强调色换成它，1.2 秒过渡。首页和设置用系列默认调色板。

export type PaletteId = "default" | "neon" | "ocean" | "sunset" | "aurora" | "white";

/** 系列默认调色板（粉→紫） */
const DEFAULT: string[] = ["#FF9BB3", "#FF6F91", "#E3579E", "#C34A9F", "#9B47B4", "#6F48C6"];

/** 预设配色：两色插值成 6 色，和 ingfy 的拾音灯共用 */
const PRESETS: Record<Exclude<PaletteId, "default">, [string, string]> = {
  neon: ["#FF5FA2", "#7B5CFF"],
  ocean: ["#3DE8FF", "#2F5BFF"],
  sunset: ["#FFB547", "#FF4F7B"],
  aurora: ["#4BF0B5", "#9B7BFF"],
  white: ["#FFFFFF", "#C9C4E8"],
};

export const PALETTE_NAMES: { id: PaletteId; name: string }[] = [
  { id: "default", name: "默认" },
  { id: "neon", name: "霓虹" },
  { id: "ocean", name: "海洋" },
  { id: "sunset", name: "落日" },
  { id: "aurora", name: "极光" },
  { id: "white", name: "纯白" },
];

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHex([r, g, b]: [number, number, number]): string {
  return "#" + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
}

export function paletteColors(id: PaletteId): string[] {
  if (id === "default") return DEFAULT;
  const [a, b] = PRESETS[id].map(hexToRgb);
  return Array.from({ length: 6 }, (_, i) => {
    const k = i / 5;
    return rgbToHex([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]);
  });
}

/** 把 6 个颜色写进 --c0 ~ --c5；样式表里的 transition 负责 1.2 秒过渡 */
export function applyPalette(id: PaletteId): void {
  const root = document.documentElement;
  paletteColors(id).forEach((c, i) => root.style.setProperty(`--c${i}`, c));
}
