import { useEffect, useRef, type ReactNode } from "react";
import { haptic } from "../lib/haptics";
import { t } from "../lib/i18n";
import { Icon } from "./Icon";

/** 露出的删除按钮有多宽 */
const ACTION = 88;

/**
 * 左滑露出“删除”，和 iPhone 邮件、备忘录一样：
 * 滑过一半松手停在打开的位置，点“删除”才删；一直滑到头也算点了“删除”。
 * 同一时间只开一行，由外面用 open / onOpenChange 管。
 */
export function SwipeRow({
  children,
  open,
  onOpenChange,
  onDelete,
  onLongPress,
  disabled,
}: {
  children: ReactNode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDelete: () => void;
  /** 长按（不动手指按住约半秒） */
  onLongPress?: () => void;
  disabled?: boolean;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const cb = useRef({ onOpenChange, onDelete, onLongPress, open });
  cb.current = { onOpenChange, onDelete, onLongPress, open };

  // 外面把它关掉（比如开了别的行）时回到原位
  useEffect(() => {
    const el = body.current;
    if (!el) return;
    el.style.transition = "transform 0.36s var(--ease-spring)";
    el.style.transform = open ? `translateX(${-ACTION}px)` : "";
    wrap.current?.style.setProperty("--reveal", open ? `${ACTION}px` : "0px");
  }, [open]);

  useEffect(() => {
    const el = wrap.current;
    const b = body.current;
    if (!el || !b || disabled) return;
    let x0 = 0;
    let y0 = 0;
    let base = 0;
    let dx = 0;
    let zoom = 1;
    let state: "idle" | "maybe" | "drag" = "idle";
    let far = false;
    let dragged = false;
    let pressTimer = 0;
    const cancelPress = () => {
      window.clearTimeout(pressTimer);
      pressTimer = 0;
    };

    const start = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      x0 = e.touches[0].clientX;
      y0 = e.touches[0].clientY;
      base = cb.current.open ? -ACTION : 0;
      dx = base;
      zoom = el.offsetWidth ? el.getBoundingClientRect().width / el.offsetWidth : 1;
      far = false;
      dragged = false;
      state = "maybe";
      cancelPress();
      if (cb.current.onLongPress && !cb.current.open) {
        pressTimer = window.setTimeout(() => {
          pressTimer = 0;
          if (state !== "maybe") return;
          state = "idle";
          dragged = true; // 松手后的那次点击不当成“打开”
          haptic("heavy");
          cb.current.onLongPress?.();
        }, 450);
      }
    };

    const move = (e: TouchEvent) => {
      if (state === "idle") return;
      const mx = (e.touches[0].clientX - x0) / zoom;
      const my = (e.touches[0].clientY - y0) / zoom;
      if (Math.abs(mx) > 6 || Math.abs(my) > 6) cancelPress();
      if (state === "maybe") {
        if (Math.abs(my) > 8 && Math.abs(my) > Math.abs(mx)) {
          state = "idle";
          return;
        }
        if (Math.abs(mx) < 8) return;
        state = "drag";
        dragged = true;
        b.style.transition = "none";
      }
      e.preventDefault();
      const w = el.offsetWidth;
      dx = Math.min(0, base + mx);
      b.style.transform = `translateX(${dx}px)`;
      el.style.setProperty("--reveal", `${-dx}px`);
      const nowFar = -dx > w * 0.6;
      if (nowFar !== far) {
        far = nowFar;
        el.classList.toggle("is-far", far);
        haptic(far ? "heavy" : "tap");
      }
    };

    const end = () => {
      cancelPress();
      if (state !== "drag") {
        state = "idle";
        return;
      }
      state = "idle";
      b.style.transition = "transform 0.36s var(--ease-spring)";
      el.classList.remove("is-far");
      const settle = (px: number) => {
        b.style.transform = px ? `translateX(${-px}px)` : "";
        el.style.setProperty("--reveal", `${px}px`);
      };
      if (far) {
        settle(ACTION);
        cb.current.onOpenChange(true);
        cb.current.onDelete();
        return;
      }
      const shouldOpen = -dx > ACTION / 2;
      settle(shouldOpen ? ACTION : 0);
      if (shouldOpen !== cb.current.open) cb.current.onOpenChange(shouldOpen);
    };

    // 滑动后松手会顺带触发一次点击，这一次不当成“打开笔记”
    const click = (e: MouseEvent) => {
      if (dragged) {
        dragged = false;
        e.stopPropagation();
        e.preventDefault();
        return;
      }
      if (cb.current.open && !(e.target as HTMLElement).closest(".swipe__action")) {
        e.stopPropagation();
        e.preventDefault();
        cb.current.onOpenChange(false);
      }
    };

    el.addEventListener("touchstart", start, { passive: true });
    el.addEventListener("touchmove", move, { passive: false });
    el.addEventListener("touchend", end);
    el.addEventListener("touchcancel", end);
    el.addEventListener("click", click, true);
    return () => {
      cancelPress();
      el.removeEventListener("touchstart", start);
      el.removeEventListener("touchmove", move);
      el.removeEventListener("touchend", end);
      el.removeEventListener("touchcancel", end);
      el.removeEventListener("click", click, true);
    };
  }, [disabled]);

  return (
    <div ref={wrap} className={"swipe" + (open ? " is-open" : "")}>
      <button className="swipe__action" aria-label={t("删除")} tabIndex={open ? 0 : -1} onClick={onDelete}>
        <Icon name="trash" size={20} />
        <span>{t("删除")}</span>
      </button>
      <div ref={body} className="swipe__body">
        {children}
      </div>
    </div>
  );
}
