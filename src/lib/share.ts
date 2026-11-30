// 把一节笔记整理成纯文本，交给系统的分享面板；不支持分享时复制到剪贴板。

import { t } from "./i18n";
import type { Course, Notes, Session } from "./types";
import { clock } from "./types";

export function toText(s: Session, n: Notes | null, course?: Course): string {
  const out: string[] = [s.title || course?.name || "", ""];
  if (n) {
    if (n.summary) out.push(n.summary, "");
    n.sections.forEach((x) => {
      out.push("## " + x.title);
      x.points.forEach((p) => out.push("- " + p));
      out.push("");
    });
    if (n.review.length) {
      out.push("## " + t("回去要复习"));
      n.review.forEach((r) => out.push(`- ${r.time ? `[${r.time}] ` : ""}${r.text}`));
    }
  } else {
    s.lines.forEach((l) => out.push(`[${clock(l.t)}] ${l.zh || l.en}`));
  }
  return out.join("\n");
}

/** 分享一节笔记。返回 "shared"（分享了或用户取消）或 "copied"（复制到了剪贴板） */
export async function shareSession(session: Session, course?: Course): Promise<"shared" | "copied" | "failed"> {
  const text = toText(session, session.notes ?? session.liveNotes, course);
  const nav = navigator as Navigator & { share?: (d: { title?: string; text?: string }) => Promise<void> };
  try {
    if (nav.share) {
      await nav.share({ title: session.title || course?.name, text });
      return "shared";
    }
    await navigator.clipboard.writeText(text);
    return "copied";
  } catch (e) {
    // 用户在分享面板里点了取消，不算失败
    return e instanceof DOMException && e.name === "AbortError" ? "shared" : "failed";
  }
}
