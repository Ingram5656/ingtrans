import { useEffect, useState } from "react";
import { Icon } from "./components/Icon";
import { useBackHandler } from "./lib/back";
import { haptic } from "./lib/haptics";
import { isIOS } from "./lib/platform";
import { undoTrash, useTrash } from "./lib/trash";
import { t, useLang } from "./lib/i18n";
import type { Lecture } from "./lib/lecture";
import { applyPalette } from "./lib/palette";
import { useSettings } from "./lib/settings";
import { listCourses, listSessions, onStoreChange } from "./lib/store";
import type { Course, Session } from "./lib/types";
import { HomeView } from "./views/HomeView";
import { ListenView } from "./views/ListenView";
import { NoteView } from "./views/NoteView";
import { NotesListView } from "./views/NotesListView";
import { SettingsView } from "./views/SettingsView";

type Tab = "home" | "notes" | "settings";
type Overlay = { kind: "listen"; lecture: Lecture } | { kind: "note"; sessionId: string; organize: boolean } | null;

/** 手机按 390 宽设计 */
const DESIGN_WIDTH = 390;
/** 屏幕短边达到这个宽度就当平板 */
const TABLET_SHORT_SIDE = 600;
/** 平板上版面最宽多少（缩放前），再宽一行字太长，不好读 */
const TABLET_MAX_WIDTH = 640;

/** 量屏幕，算出缩放比例和版面大小：
 *  - 手机：按 390 宽排版，整体等比缩放到屏幕宽度，各种宽度的手机看起来一样；
 *  - 平板（iPad、安卓平板）：整体放大一点（短边越长放得越大，1.1～1.3 倍），
 *    版面加宽到最多 640，居中；横竖屏都能用，两边露出背景。
 *  用 transform 缩放（各内核表现一致），启动后、旋转、视口变化时都重新量一次。 */
function measure() {
  const vw = Math.max(window.innerWidth, document.documentElement.clientWidth);
  const vh = Math.max(window.innerHeight, document.documentElement.clientHeight, window.visualViewport?.height ?? 0);
  const short = Math.min(vw, vh);
  if (short >= TABLET_SHORT_SIDE) {
    const zoom = Math.min(1.3, Math.max(1.1, short / 700));
    const width = Math.min(vw / zoom, TABLET_MAX_WIDTH);
    return { zoom, width, height: vh / zoom, left: (vw - width * zoom) / 2, tablet: true };
  }
  const zoom = Math.min(vw / DESIGN_WIDTH, 1.35);
  return { zoom, width: DESIGN_WIDTH, height: vh / zoom, left: (vw - DESIGN_WIDTH * zoom) / 2, tablet: false };
}

/** 点输入框以外的空白处收起键盘（点按钮、选项不收，免得按钮位置跳动点不中） */
function useTapToDismissKeyboard() {
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const active = document.activeElement as HTMLElement | null;
      if (!active || !active.matches("input, textarea")) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, label, button, a, [role=tab], [role=radio], [role=switch]")) return;
      active.blur();
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, []);
}

/**
 * iPhone 上点屏幕顶部的时间回到顶部。
 * 系统只会滚动整个网页，而我们的列表在各自的滚动区域里，所以让网页本身能滚 1 像素：
 * 平时停在 1，系统把它滚回 0 时，就把当前页面里滚动过的区域都滚回顶部，再放回 1。
 * 手指在屏幕上滑动也可能带动网页，所以刚摸过屏幕的那一会儿不算。
 */
function useStatusBarTap() {
  useEffect(() => {
    if (!isIOS()) return;
    document.documentElement.classList.add("tap-to-top");
    let touchedAt = 0;
    const touched = () => {
      touchedAt = performance.now();
    };
    const park = () => {
      if (window.scrollY !== 1) window.scrollTo(0, 1);
    };
    const onScroll = () => {
      if (window.scrollY > 0) return;
      const active = document.activeElement as HTMLElement | null;
      if (performance.now() - touchedAt < 700 || active?.matches("input, textarea")) {
        window.setTimeout(park, 50);
        return;
      }
      document.querySelectorAll<HTMLElement>(".stage *").forEach((el) => {
        if (el.scrollTop > 0) el.scrollTo({ top: 0, behavior: "smooth" });
      });
      window.setTimeout(park, 50);
    };
    const t = window.setTimeout(park, 300);
    window.addEventListener("touchstart", touched, { capture: true, passive: true });
    window.addEventListener("touchend", touched, { capture: true, passive: true });
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("touchstart", touched, { capture: true });
      window.removeEventListener("touchend", touched, { capture: true });
      window.removeEventListener("scroll", onScroll);
      document.documentElement.classList.remove("tap-to-top");
    };
  }, []);
}

/** 按键震动：按点的是什么控件决定震感，不用每个按钮自己写 */
function useHapticClicks() {
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const el = (e.target as HTMLElement | null)?.closest<HTMLElement>("button, label.check");
      if (!el || (el instanceof HTMLButtonElement && el.disabled)) return;
      // 点勾选框的文字时，浏览器还会再替里面的勾选框补一次点击，只在那一次震
      if (el.matches("label.check") && !(e.target instanceof HTMLInputElement)) return;
      const role = el.getAttribute("role");
      // 已经选中的标签、选项再点一次，不震
      if ((role === "tab" && el.getAttribute("aria-selected") === "true") || (role === "radio" && el.getAttribute("aria-checked") === "true")) return;
      if (el.classList.contains("tab") && el.classList.contains("is-on")) return;
      if (el.classList.contains("btn--danger")) haptic("warning");
      else if (role === "tab" || role === "radio" || role === "switch" || el.classList.contains("tab") || el.matches("label.check") || el.hasAttribute("aria-pressed"))
        haptic("select");
      else if (el.classList.contains("btn--primary") || el.classList.contains("play")) haptic("heavy");
      else if (el.classList.contains("btn") || el.classList.contains("ibtn")) haptic("tap");
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);
}

function useStage() {
  const [stage, setStage] = useState(measure);
  useEffect(() => {
    const on = () => setStage(measure());
    window.addEventListener("resize", on);
    window.addEventListener("orientationchange", on);
    window.visualViewport?.addEventListener("resize", on);
    const ro = new ResizeObserver(on);
    ro.observe(document.documentElement);
    const timers = [100, 400, 1000].map((ms) => window.setTimeout(on, ms));
    return () => {
      window.removeEventListener("resize", on);
      window.removeEventListener("orientationchange", on);
      window.visualViewport?.removeEventListener("resize", on);
      ro.disconnect();
      timers.forEach((t) => window.clearTimeout(t));
    };
  }, []);
  return stage;
}

export function App() {
  useLang();
  const [settings] = useSettings();
  const stage = useStage();
  useHapticClicks();
  useTapToDismissKeyboard();
  useStatusBarTap();
  const trash = useTrash();
  const [tab, setTab] = useState<Tab>("home");
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [courses, setCourses] = useState<Course[]>([]);
  const [allSessions, setSessions] = useState<Session[]>([]);
  // 刚删掉、还能撤销的笔记先藏起来
  const sessions = trash.hidden.size ? allSessions.filter((s) => !trash.hidden.has(s.id)) : allSessions;

  useEffect(() => {
    const load = () => {
      listCourses().then(setCourses).catch(() => setCourses([]));
      listSessions().then(setSessions).catch(() => setSessions([]));
    };
    load();
    return onStoreChange(load);
  }, []);

  // 颜色来源：听课页和笔记页用这门课的配色，其他地方用设置里选的主题颜色
  const activeCourse =
    overlay?.kind === "listen"
      ? overlay.lecture.course
      : overlay?.kind === "note"
        ? courses.find((c) => c.id === sessions.find((s) => s.id === overlay.sessionId)?.courseId)
        : undefined;
  const palette = activeCourse?.palette ?? settings.theme;
  useEffect(() => {
    applyPalette(palette);
  }, [palette]);

  // 安卓返回键：在“笔记”“设置”页先回到首页
  useBackHandler(overlay === null && tab !== "home", () => setTab("home"));

  const tabs: { id: Tab; icon: "mic" | "notes" | "settings"; label: string }[] = [
    { id: "home", icon: "mic", label: t("听课") },
    { id: "notes", icon: "notes", label: t("笔记") },
    { id: "settings", icon: "settings", label: t("设置") },
  ];

  return (
    <>
    {/* 背景铺满整个屏幕；平板上版面两边露出来的也是它 */}
    <div className={"bg bg--screen" + (stage.tablet ? " bg--tablet" : "")} aria-hidden="true">
      <div className="bg__blob bg__blob--1" />
      <div className="bg__blob bg__blob--2" />
      <div className="bg__blob bg__blob--3" />
    </div>
    <div className="stage" style={{ width: stage.width, height: stage.height, left: stage.left, transform: `scale(${stage.zoom})` }}>

      {overlay?.kind === "listen" ? (
        <ListenView
          key="listen"
          lecture={overlay.lecture}
          onFinished={(s) => setOverlay({ kind: "note", sessionId: s.id, organize: true })}
          onAbandon={() => setOverlay(null)}
        />
      ) : overlay?.kind === "note" ? (
        <NoteView
          key={"note-" + overlay.sessionId}
          sessionId={overlay.sessionId}
          organize={overlay.organize}
          courses={courses}
          onBack={() => setOverlay(null)}
        />
      ) : (
        <>
          {tab === "home" && (
            <HomeView
              key="home"
              courses={courses}
              sessions={sessions}
              onStart={(lecture) => setOverlay({ kind: "listen", lecture })}
              onOpenNote={(id) => setOverlay({ kind: "note", sessionId: id, organize: false })}
              onOpenSettings={() => setTab("settings")}
              onShowAll={() => setTab("notes")}
            />
          )}
          {tab === "notes" && (
            <NotesListView key="notes" courses={courses} sessions={sessions} onOpen={(id) => setOverlay({ kind: "note", sessionId: id, organize: false })} />
          )}
          {tab === "settings" && <SettingsView key="settings" courses={courses} sessions={sessions} />}

          <nav className="tabbar glass" aria-label={t("主导航")}>
            {tabs.map((x) => (
              <button key={x.id} className={"tab" + (tab === x.id ? " is-on" : "")} aria-current={tab === x.id ? "page" : undefined} onClick={() => setTab(x.id)}>
                <Icon name={x.icon} />
                {x.label}
              </button>
            ))}
          </nav>
        </>
      )}
      {trash.undoCount > 0 && (
        <div className="undo glass glass--thick" role="status">
          <span>{t("已删除 {n} 节笔记", { n: trash.undoCount })}</span>
          <button className="btn btn--glass glass" onClick={undoTrash}>
            {t("撤销")}
          </button>
        </div>
      )}
      <div id="layer" />
    </div>
    </>
  );
}
