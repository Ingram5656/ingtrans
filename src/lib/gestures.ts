// 手势：从左边缘往右滑返回、面板往下拉关掉。
// 整个界面是按 390 宽设计再等比缩放的（App.tsx 的 .stage），
// 手指移动的距离要除以缩放比例，才是元素自己坐标里的距离。

import { useEffect, useRef, useState } from "react";
import { haptic } from "./haptics";

/** 元素当前被缩放了多少倍 */
function zoomOf(el: HTMLElement): number {
  const w = el.offsetWidth;
  return w ? el.getBoundingClientRect().width / w : 1;
}

/** 从屏幕左边缘多少像素以内开始滑才算“返回”手势 */
const EDGE = 30;

/**
 * 从左边缘往右滑返回，和 iPhone 系统应用一样：页面跟着手指走，
 * 滑过三分之一或者甩一下就返回，否则弹回原处。返回的 ref 挂到整页最外层。
 */
export function useSwipeBack<T extends HTMLElement>(onBack: () => void, enabled = true) {
  const ref = useRef<T>(null);
  const back = useRef(onBack);
  back.current = onBack;

  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled) return;
    let x0 = 0;
    let y0 = 0;
    let t0 = 0;
    let dx = 0;
    let zoom = 1;
    let state: "idle" | "maybe" | "drag" = "idle";
    let passed = false;

    const reset = (animate: boolean) => {
      el.style.transition = animate ? "transform 0.32s var(--ease-apple), opacity 0.32s var(--ease-apple)" : "";
      el.style.transform = "";
      el.style.opacity = "";
    };

    const start = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      const p = e.touches[0];
      const left = el.getBoundingClientRect().left;
      if (p.clientX - left > EDGE) return;
      x0 = p.clientX;
      y0 = p.clientY;
      t0 = performance.now();
      dx = 0;
      zoom = zoomOf(el);
      passed = false;
      state = "maybe";
    };

    const move = (e: TouchEvent) => {
      if (state === "idle") return;
      const p = e.touches[0];
      const mx = p.clientX - x0;
      const my = p.clientY - y0;
      if (state === "maybe") {
        if (Math.abs(my) > 10 && Math.abs(my) > Math.abs(mx)) {
          state = "idle";
          return;
        }
        if (mx < 10) return;
        state = "drag";
        el.style.transition = "none";
      }
      e.preventDefault();
      dx = Math.max(0, mx / zoom);
      const w = el.offsetWidth;
      el.style.transform = `translateX(${dx}px)`;
      el.style.opacity = String(1 - Math.min(0.5, (dx / w) * 0.6));
      const now = dx > w * 0.33;
      if (now !== passed) {
        passed = now;
        if (now) haptic("tap");
      }
    };

    const end = () => {
      if (state !== "drag") {
        state = "idle";
        return;
      }
      state = "idle";
      const w = el.offsetWidth;
      const speed = dx / Math.max(1, performance.now() - t0); // 每毫秒多少像素
      if (dx > w * 0.33 || (speed > 0.6 && dx > 40)) {
        el.style.transition = "transform 0.24s var(--ease-exit), opacity 0.24s var(--ease-exit)";
        el.style.transform = `translateX(${w}px)`;
        el.style.opacity = "0";
        window.setTimeout(() => back.current(), 200);
      } else reset(true);
    };

    el.addEventListener("touchstart", start, { passive: true });
    el.addEventListener("touchmove", move, { passive: false });
    el.addEventListener("touchend", end);
    el.addEventListener("touchcancel", end);
    return () => {
      el.removeEventListener("touchstart", start);
      el.removeEventListener("touchmove", move);
      el.removeEventListener("touchend", end);
      el.removeEventListener("touchcancel", end);
    };
  }, [enabled]);

  return ref;
}

/**
 * 面板往下拉关掉：面板内容在最顶上时往下拖，拖过 110 像素或甩一下就关。
 * 从输入框里开始的拖动不算，免得和选字、滚动打架。
 */
export function useDragDown<T extends HTMLElement>(onClose: () => void) {
  // 面板是关掉后才卸载、打开后下一轮才挂上的，用回调 ref 记下真正挂上的那个元素，
  // 元素一出现就绑手势
  const [el, setEl] = useState<T | null>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    if (!el) return;
    let y0 = 0;
    let x0 = 0;
    let t0 = 0;
    let dy = 0;
    let zoom = 1;
    let state: "idle" | "maybe" | "drag" = "idle";

    const start = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, select")) return;
      if (el.scrollTop > 0) return;
      y0 = e.touches[0].clientY;
      x0 = e.touches[0].clientX;
      t0 = performance.now();
      dy = 0;
      zoom = zoomOf(el);
      state = "maybe";
    };

    const move = (e: TouchEvent) => {
      if (state === "idle") return;
      const my = e.touches[0].clientY - y0;
      const mx = e.touches[0].clientX - x0;
      if (state === "maybe") {
        if (my < 0 || (Math.abs(mx) > 10 && Math.abs(mx) > my)) {
          state = "idle";
          return;
        }
        if (my < 8) return;
        state = "drag";
        el.style.transition = "none";
      }
      e.preventDefault();
      // 越往下越拖不动一点，手感像系统面板
      dy = my / zoom;
      el.style.transform = `translateY(${dy > 200 ? 200 + (dy - 200) * 0.4 : dy}px)`;
    };

    const end = () => {
      if (state !== "drag") {
        state = "idle";
        return;
      }
      state = "idle";
      const speed = dy / Math.max(1, performance.now() - t0);
      if (dy > 110 || (speed > 0.6 && dy > 30)) {
        haptic("tap");
        el.style.transition = "";
        close.current();
      } else {
        el.style.transition = "transform 0.32s var(--ease-spring)";
        el.style.transform = "";
      }
    };

    el.addEventListener("touchstart", start, { passive: true });
    el.addEventListener("touchmove", move, { passive: false });
    el.addEventListener("touchend", end);
    el.addEventListener("touchcancel", end);
    return () => {
      el.removeEventListener("touchstart", start);
      el.removeEventListener("touchmove", move);
      el.removeEventListener("touchend", end);
      el.removeEventListener("touchcancel", end);
    };
  }, [el]);

  return setEl;
}
