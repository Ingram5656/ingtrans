// 安卓的返回键（和返回手势）：按下时先关最上面的面板、退出多选、返回上一页；
// 都没有时才退出应用。做法是往网页历史里多压一条记录：
// 系统返回会先让网页后退一步，我们收到 popstate 就处理掉、再压回去。
// iPhone 没有返回键，这套逻辑在那边不会被触发。

import { useEffect, useRef } from "react";
import { isAndroid } from "./platform";

/** 只在安卓上启用 */
const enabled = typeof window !== "undefined" && isAndroid();

type Handler = { fn: () => void };
const stack: Handler[] = [];
let armed = false;
/** 我们自己调 history.back() 引起的那次 popstate，不当成用户按了返回 */
let selfBack = false;

function arm() {
  if (armed) return;
  armed = true;
  history.pushState({ ingtrans: true }, "");
}

if (enabled) {
  window.addEventListener("popstate", () => {
    armed = false;
    if (selfBack) {
      selfBack = false;
      if (stack.length) arm();
      return;
    }
    const top = stack[stack.length - 1];
    if (top) {
      top.fn();
      // 处理完还有可以返回的东西，就继续拦着
      window.setTimeout(() => {
        if (stack.length) arm();
      }, 0);
    }
    // 没有可返回的：不再压记录，再按一次返回就交给系统退出应用
  });
}

/** active 为 true 期间，按返回键会调用 fn；后注册的先处理 */
export function useBackHandler(active: boolean, fn: () => void) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    if (!active || !enabled) return;
    const h: Handler = { fn: () => ref.current() };
    stack.push(h);
    arm();
    return () => {
      const i = stack.indexOf(h);
      if (i >= 0) stack.splice(i, 1);
      // 面板是点按钮关掉的、没人再需要拦返回键了：把多压的那条记录退掉，
      // 免得下次按返回键“没反应”
      if (!stack.length && armed) {
        armed = false;
        selfBack = true;
        history.back();
      }
    };
  }, [active]);
}
