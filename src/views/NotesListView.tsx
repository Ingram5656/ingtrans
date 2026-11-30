import { useEffect, useState } from "react";
import { Icon } from "../components/Icon";
import { Sheet } from "../components/Sheet";
import { SwipeRow } from "../components/SwipeRow";
import { t, useLang } from "../lib/i18n";
import { useBackHandler } from "../lib/back";
import { shareSession } from "../lib/share";
import { trashSessions } from "../lib/trash";
import { paletteColors } from "../lib/palette";
import type { Course, Session } from "../lib/types";

export function SessionRow({
  session,
  course,
  onOpen,
  selecting = false,
  selected = false,
}: {
  session: Session;
  course?: Course;
  onOpen: () => void;
  selecting?: boolean;
  selected?: boolean;
}) {
  const lang = useLang();
  const c = paletteColors(course?.palette ?? "default");
  const date = new Date(session.startedAt).toLocaleDateString(lang === "en" ? "en-GB" : "zh-CN", { month: "short", day: "numeric" });
  const left = session.notes ? session.notes.review.filter((_, i) => !session.reviewDone[i]).length : 0;
  return (
    <button className={"row" + (selected ? " is-selected" : "")} onClick={onOpen} aria-pressed={selecting ? selected : undefined}>
      {selecting && (
        <span className={"pick" + (selected ? " is-on" : "")} aria-hidden="true">
          {selected && <Icon name="check" size={14} stroke={3} />}
        </span>
      )}
      <span className="avatar" style={{ background: `linear-gradient(135deg, ${c[1]}, ${c[5]})` }} aria-hidden="true">
        {(course?.name ?? "?").slice(0, 1)}
      </span>
      <span className="row__main">
        <span className="row__name" style={{ display: "block", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
          {session.title || t("还没整理")}
        </span>
        <span className="row__sub" style={{ display: "block" }}>
          {[course?.name, date, t("{n} 分钟", { n: Math.max(1, Math.round(session.seconds / 60)) })].filter(Boolean).join(" · ")}
        </span>
      </span>
      {selecting ? null : left > 0 ? <span className="chip chip--warn">{t("{n} 处待复习", { n: left })}</span> : <Icon name="chevron" size={18} />}
    </button>
  );
}

export function NotesListView({ courses, sessions, onOpen }: { courses: Course[]; sessions: Session[]; onOpen: (id: string) => void }) {
  useLang();
  const [q, setQ] = useState("");
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [asking, setAsking] = useState(false);
  // 左滑露出删除按钮的那一行
  const [openId, setOpenId] = useState<string | null>(null);
  // 安卓返回键：先退出多选
  useBackHandler(selecting, () => {
    setSelecting(false);
    setPicked(new Set());
  });
  // 长按弹出菜单的那一节
  const [menuFor, setMenuFor] = useState<Session | null>(null);
  const query = q.trim().toLowerCase();
  const hit = (s: Session) => {
    if (!query) return true;
    const course = courses.find((c) => c.id === s.courseId);
    const hay = [
      s.title,
      course?.name ?? "",
      s.notes?.summary ?? "",
      ...(s.notes?.sections.flatMap((x) => [x.title, ...x.points]) ?? []),
      ...s.lines.map((l) => l.en + " " + (l.zh ?? "")),
    ]
      .join("\n")
      .toLowerCase();
    return hay.includes(query);
  };
  const groups = courses
    .map((c) => ({ course: c, items: sessions.filter((s) => s.courseId === c.id && hit(s)) }))
    .filter((g) => g.items.length);
  const visible = groups.flatMap((g) => g.items.map((s) => s.id));

  // 笔记被删或列表变了，选中的里面去掉已经不存在的
  useEffect(() => {
    setPicked((prev) => {
      const ids = new Set(sessions.map((s) => s.id));
      const next = new Set([...prev].filter((id) => ids.has(id)));
      return next.size === prev.size ? prev : next;
    });
    if (sessions.length === 0) setSelecting(false);
  }, [sessions]);

  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const allPicked = visible.length > 0 && visible.every((id) => picked.has(id));
  // 取消删除：左滑来的就把那一行也收回去
  const cancelAsk = () => {
    setAsking(false);
    if (!selecting) {
      setPicked(new Set());
      setOpenId(null);
    }
  };
  const exit = () => {
    setSelecting(false);
    setPicked(new Set());
  };
  // 删掉选中的：先藏起来，底部提示可以撤销，几秒后才真删
  const remove = () => {
    trashSessions([...picked]);
    setAsking(false);
    exit();
  };

  return (
    <>
    <div className="screen">
      <div className="page" style={selecting ? { paddingBottom: "calc(var(--safe-bottom) + 180px)" } : undefined}>
        <header className="page-head">
          <h1>{t("笔记")}</h1>
          {sessions.length > 0 && (
            <button className="btn btn--glass glass btn--small" onClick={() => {
                setOpenId(null);
                if (selecting) exit();
                else setSelecting(true);
              }}>
              {selecting ? t("完成") : t("选择")}
            </button>
          )}
        </header>
        <div style={{ position: "relative" }}>
          <span style={{ position: "absolute", left: 14, top: 11, color: "var(--t3)" }}>
            <Icon name="search" size={20} />
          </span>
          <input className="input" style={{ paddingLeft: 42, height: 44, borderRadius: 999 }} value={q} placeholder={t("搜笔记、原文、译文")} aria-label={t("搜索笔记")} onChange={(e) => setQ(e.target.value)} />
        </div>
        {groups.length === 0 ? (
          <div className="empty glass">{query ? t("没找到包含“{q}”的笔记", { q }) : t("还没有笔记。开始听一节课，下课后笔记会出现在这里。")}</div>
        ) : (
          groups.map((g) => (
            <section key={g.course.id}>
              <div className="group__title">{g.course.name}</div>
              <div className="group glass">
                {g.items.map((s) => (
                  <SwipeRow
                    key={s.id}
                    open={openId === s.id}
                    onOpenChange={(o) => setOpenId(o ? s.id : null)}
                    disabled={selecting}
                    onDelete={() => {
                      // 左滑删除不再确认，删了可以撤销（和 iPhone 邮件一样）
                      setOpenId(null);
                      trashSessions([s.id]);
                    }}
                    onLongPress={() => setMenuFor(s)}
                  >
                    <SessionRow
                      session={s}
                      course={g.course}
                      selecting={selecting}
                      selected={selecting && picked.has(s.id)}
                      onOpen={() => (selecting ? toggle(s.id) : onOpen(s.id))}
                    />
                  </SwipeRow>
                ))}
              </div>
            </section>
          ))
        )}
      </div>
    </div>

      {selecting && (
        <div className="select-bar glass--thick" role="toolbar" aria-label={t("选择笔记")}>
          <button className="btn btn--text" onClick={() => setPicked(allPicked ? new Set() : new Set(visible))}>
            {allPicked ? t("全不选") : t("全选")}
          </button>
          <span className="select-bar__count">{t("已选 {n} 节", { n: picked.size })}</span>
          <button className="btn btn--danger btn--small" disabled={picked.size === 0} onClick={() => setAsking(true)}>
            <Icon name="trash" size={16} />
            {t("删除")}
          </button>
        </div>
      )}

      <Sheet show={asking} onClose={cancelAsk} label={t("删除笔记")}>
        <div>
          <h2>{t("删除 {n} 节笔记？", { n: picked.size })}</h2>
          <p className="sheet__lead">{t("听写、译文、笔记和录音都会删掉。删完几秒内可以撤销。")}</p>
        </div>
        <div className="sheet__actions">
          <button className="btn btn--danger btn--block" onClick={remove}>
            {t("删除 {n} 节笔记", { n: picked.size })}
          </button>
          <button className="btn btn--glass glass btn--block" onClick={cancelAsk}>
            {t("留着")}
          </button>
        </div>
      </Sheet>

      {/* 长按一节笔记弹出的菜单 */}
      <Sheet show={menuFor !== null} onClose={() => setMenuFor(null)} label={t("笔记操作")}>
        {menuFor && (
          <>
            <div>
              <h2 style={{ fontSize: 18 }}>{menuFor.title || t("还没整理")}</h2>
              <p className="sheet__lead">{courses.find((c) => c.id === menuFor.courseId)?.name}</p>
            </div>
            <div className="menu glass">
              <button
                className="menu__item"
                onClick={() => {
                  const id = menuFor.id;
                  setMenuFor(null);
                  onOpen(id);
                }}
              >
                <Icon name="notes" size={20} />
                {t("打开")}
              </button>
              <button
                className="menu__item"
                onClick={() => {
                  const s = menuFor;
                  setMenuFor(null);
                  void shareSession(s, courses.find((c) => c.id === s.courseId));
                }}
              >
                <Icon name="share" size={20} />
                {t("分享")}
              </button>
              <button
                className="menu__item"
                onClick={() => {
                  const s = menuFor;
                  setMenuFor(null);
                  setSelecting(true);
                  setPicked(new Set([s.id]));
                }}
              >
                <Icon name="check" size={20} />
                {t("多选")}
              </button>
              <button
                className="menu__item menu__item--danger"
                onClick={() => {
                  const id = menuFor.id;
                  setMenuFor(null);
                  trashSessions([id]);
                }}
              >
                <Icon name="trash" size={20} />
                {t("删除")}
              </button>
            </div>
          </>
        )}
      </Sheet>
    </>
  );
}
