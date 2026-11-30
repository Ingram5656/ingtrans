import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "../components/Icon";
import { Segmented } from "../components/Segmented";
import { Sheet } from "../components/Sheet";
import { finalNotes } from "../lib/api";
import { useBackHandler } from "../lib/back";
import { useSwipeBack } from "../lib/gestures";
import { t, tMsg, useLang } from "../lib/i18n";
import { transcriptText } from "../lib/lecture";
import { shareSession } from "../lib/share";
import { getSettings } from "../lib/settings";
import { deleteSession, getAudio, getSession, onStoreChange, saveSession } from "../lib/store";
import type { Course, Notes, Session } from "../lib/types";
import { clock } from "../lib/types";

type Tab = "notes" | "lines" | "terms";

export function NoteView({ sessionId, organize, courses, onBack }: { sessionId: string; organize: boolean; courses: Course[]; onBack: () => void }) {
  const lang = useLang();
  const [session, setSession] = useState<Session | null>(null);
  const [tab, setTab] = useState<Tab>("notes");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [flash, setFlash] = useState("");
  const [confirm, setConfirm] = useState<"delete" | "redo" | null>(null);
  const started = useRef(false);
  // 从左边缘往右滑返回；有面板开着时不响应
  const swipeRef = useSwipeBack<HTMLDivElement>(onBack, !!session && confirm === null);
  useBackHandler(true, onBack);

  const load = useCallback(() => {
    getSession(sessionId).then((s) => setSession(s ?? null));
  }, [sessionId]);
  useEffect(() => {
    load();
    return onStoreChange(load);
  }, [load]);

  const course = courses.find((c) => c.id === session?.courseId);

  const runNotes = useCallback(
    async (s: Session) => {
      setBusy(true);
      setError("");
      try {
        const notes = await finalNotes(getSettings().deepseekKey, course?.name ?? "", transcriptText(s.lines), course?.terms ?? []);
        const title = notes.sections[0]?.title || notes.summary.slice(0, 16) || s.title;
        await saveSession({ ...s, notes, title, reviewDone: notes.review.map(() => false) });
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setBusy(false);
      }
    },
    [course],
  );

  // 刚下课进来：自动整理一次
  useEffect(() => {
    if (organize && session && !session.notes && !started.current && course) {
      started.current = true;
      void runNotes(session);
    }
  }, [organize, session, course, runNotes]);

  useEffect(() => {
    if (!flash) return;
    const id = window.setTimeout(() => setFlash(""), 2000);
    return () => window.clearTimeout(id);
  }, [flash]);

  if (!session) return <div className="screen" />;

  const notes = session.notes ?? session.liveNotes;
  const date = new Date(session.startedAt).toLocaleDateString(lang === "en" ? "en-GB" : "zh-CN", { month: "long", day: "numeric" });

  const share = async () => {
    if ((await shareSession(session, course)) === "copied") setFlash(t("笔记已复制，可以粘贴到别的应用"));
  };

  const toggleReview = (i: number) => {
    const done = session.reviewDone.slice();
    done[i] = !done[i];
    void saveSession({ ...session, reviewDone: done });
  };

  const remove = async () => {
    await deleteSession(session.id);
    onBack();
  };

  return (
    <div ref={swipeRef} className="screen" style={{ overflow: "hidden" }}>
      <div className="screen">
        <div className="page" style={{ paddingTop: "calc(var(--safe-top) + 70px)", paddingBottom: session.audioType ? "calc(var(--safe-bottom) + 110px)" : undefined, gap: 14 }}>
          <div style={{ padding: "0 4px" }}>
            <h1 style={{ fontSize: 28, fontWeight: 800, letterSpacing: "-0.01em" }}>{session.title || course?.name || t("这节课")}</h1>
            <p className="t2" style={{ fontSize: 13, marginTop: 6 }}>
              {[course?.name, date, t("{n} 分钟", { n: Math.max(1, Math.round(session.seconds / 60)) })].filter(Boolean).join(" · ")}
            </p>
          </div>

          <Segmented
            label={t("笔记视图")}
            value={tab}
            onChange={setTab}
            options={[
              { value: "notes", label: t("笔记") },
              { value: "lines", label: t("双语原文") },
              { value: "terms", label: t("术语") },
            ]}
          />

          {busy && (
            <div className="card glass busy">
              <span className="spinner" />
              <div>
                <b>{t("正在整理笔记")}</b>
                <p className="t3" style={{ fontSize: 13 }}>{t("用整节的听写重新整理，通常要几十秒。")}</p>
              </div>
            </div>
          )}
          {error && (
            <div className="card glass" role="alert">
              <p style={{ marginBottom: 12 }}>{tMsg(error)}</p>
              <button className="btn btn--glass glass btn--small" onClick={() => void runNotes(session)}>
                {t("再整理一次")}
              </button>
            </div>
          )}

          {tab === "notes" && <NotesBody session={session} notes={notes} busy={busy} onToggle={toggleReview} onOrganize={() => void runNotes(session)} />}
          {tab === "lines" && <LinesBody session={session} />}
          {tab === "terms" && <TermsBody notes={notes} course={course} />}

          <div style={{ display: "flex", justifyContent: "center", gap: 4, flexWrap: "wrap", marginTop: 8 }}>
            {session.notes && session.lines.length > 0 && (
              <button className="btn btn--text" disabled={busy} onClick={() => setConfirm("redo")}>
                {t("用听写重新整理")}
              </button>
            )}
            <button className="btn btn--text" onClick={() => setConfirm("delete")}>
              <Icon name="trash" size={16} />
              {t("删除这节笔记")}
            </button>
          </div>
        </div>
      </div>

      <div className="note-head">
        <button className="ibtn glass" aria-label={t("返回")} onClick={onBack}>
          <Icon name="back" stroke={2} />
        </button>
        <button className="ibtn glass" aria-label={t("分享笔记")} onClick={share}>
          <Icon name="share" size={20} />
        </button>
      </div>

      {flash && (
        <div className="toast glass" role="status" style={{ top: "calc(var(--safe-top) + 64px)" }}>
          {flash}
        </div>
      )}

      {session.audioType && <Player sessionId={session.id} />}

      <Sheet show={confirm === "delete"} onClose={() => setConfirm(null)} label={t("删除这节笔记")}>
        <div>
          <h2>{t("删除这节笔记？")}</h2>
          <p className="sheet__lead">{t("听写、译文、笔记和录音都会删掉，找不回来。")}</p>
        </div>
        <div className="sheet__actions">
          <button className="btn btn--danger btn--block" onClick={remove}>
            {t("删除这节笔记")}
          </button>
          <button className="btn btn--glass glass btn--block" onClick={() => setConfirm(null)}>
            {t("留着")}
          </button>
        </div>
      </Sheet>

      <Sheet show={confirm === "redo"} onClose={() => setConfirm(null)} label={t("用听写重新整理")}>
        <div>
          <h2>{t("重新整理笔记？")}</h2>
          <p className="sheet__lead">{t("会用这节课的全部听写再整理一遍，替换现在的笔记，复习清单的勾选也会清空。要等几十秒。")}</p>
        </div>
        <div className="sheet__actions">
          <button
            className="btn btn--primary btn--block"
            onClick={() => {
              setConfirm(null);
              void runNotes(session);
            }}
          >
            {t("替换成新整理的笔记")}
          </button>
          <button className="btn btn--glass glass btn--block" onClick={() => setConfirm(null)}>
            {t("不用了")}
          </button>
        </div>
      </Sheet>
    </div>
  );
}

function NotesBody({ session, notes, busy, onToggle, onOrganize }: { session: Session; notes: Notes | null; busy: boolean; onToggle: (i: number) => void; onOrganize: () => void }) {
  if (!notes) {
    if (busy) return null;
    return (
      <div className="empty glass">
        <p style={{ marginBottom: 12 }}>{t("这节还没有整理好的笔记。")}</p>
        {session.lines.length > 0 && (
          <button className="btn btn--primary" onClick={onOrganize}>
            {t("整理笔记")}
          </button>
        )}
      </div>
    );
  }
  return (
    <>
      {!session.notes && <p className="t3" style={{ fontSize: 13, padding: "0 6px" }}>{t("下面是课上记的要点，完整的笔记还没整理好。")}</p>}
      {notes.summary && (
        <section className="card glass">
          <div className="card__label">{t("这节讲了什么")}</div>
          <p className="selectable">{notes.summary}</p>
        </section>
      )}
      {notes.sections.map((s, i) => (
        <section key={i} className="card glass selectable">
          <h2>
            <span className="num" style={{ color: "var(--c0)", marginRight: 10 }}>{i + 1}</span>
            {s.title}
          </h2>
          <ul className="points">
            {s.points.map((p, j) => (
              <li key={j}>{p}</li>
            ))}
          </ul>
        </section>
      ))}
      {notes.review.length > 0 && (
        <section className="card glass">
          <h2>{t("回去要复习")}</h2>
          {notes.review.map((r, i) => {
            const done = !!session.reviewDone[i];
            return (
              <label key={i} className={"check" + (done ? " is-done" : "")}>
                <input type="checkbox" checked={done} onChange={() => onToggle(i)} />
                <span>
                  <span className="check__text" style={{ display: "block", fontSize: 15, lineHeight: 1.45 }}>{r.text}</span>
                  {r.time && <span className="t3 num" style={{ fontSize: 12 }}>{r.time}</span>}
                </span>
              </label>
            );
          })}
        </section>
      )}
    </>
  );
}

function LinesBody({ session }: { session: Session }) {
  if (!session.lines.length) return <div className="empty glass">{t("这节没有听写。")}</div>;
  return (
    <div className="card glass selectable" style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {session.lines.map((l, i) => (
        <div key={i} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <span className="t3 num" style={{ fontSize: 11 }}>
            {clock(l.t)} {l.unclear && <span style={{ color: "#ffd9a3" }}>· {t("没听清")}</span>}
          </span>
          <span className="t3" style={{ fontSize: 13, lineHeight: 1.5 }}>{l.en}</span>
          <span style={{ fontSize: 15, lineHeight: 1.55 }}>{l.zh || t("（没有译文）")}</span>
        </div>
      ))}
    </div>
  );
}

function TermsBody({ notes, course }: { notes: Notes | null; course?: Course }) {
  const terms = notes?.terms ?? [];
  return (
    <>
      <section className="card glass">
        <h2>{t("这节出现的术语")}</h2>
        {terms.length ? (
          <div className="terms selectable">
            {terms.map((x, i) => (
              <div key={i} className="term-chip">
                <b>{x.zh}</b>
                <span>{x.en}</span>
              </div>
            ))}
          </div>
        ) : (
          <p className="t3" style={{ fontSize: 14 }}>{t("整理好笔记后会列在这里。")}</p>
        )}
      </section>
      {course && course.terms.length > 0 && (
        <section className="card glass">
          <h2>{t("课件术语表")}</h2>
          <ul className="points selectable">
            {course.terms.map((x, i) => (
              <li key={i}>{x}</li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function Player({ sessionId }: { sessionId: string }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [pos, setPos] = useState(0);
  const [len, setLen] = useState(0);

  useEffect(() => {
    let u: string | null = null;
    getAudio(sessionId).then((b) => {
      if (!b) return;
      u = URL.createObjectURL(b);
      setUrl(u);
    });
    return () => {
      if (u) URL.revokeObjectURL(u);
    };
  }, [sessionId]);

  if (!url) return null;
  const pct = len ? (pos / len) * 100 : 0;

  return (
    <div className="player glass">
      <audio
        ref={audio}
        src={url}
        preload="metadata"
        onLoadedMetadata={(e) => setLen(Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : 0)}
        onTimeUpdate={(e) => setPos(e.currentTarget.currentTime)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
      />
      <button className="play" aria-label={playing ? t("暂停回放") : t("回放原声")} onClick={() => (playing ? audio.current?.pause() : void audio.current?.play())}>
        <Icon name={playing ? "pause" : "play"} size={22} />
      </button>
      <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 8, minWidth: 0 }}>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}>
          <b>{t("回放原声")}</b>
          <span className="t2 num">
            {clock(pos)} / {len ? clock(len) : "--:--"}
          </span>
        </div>
        <input
          className="range"
          type="range"
          min={0}
          max={len || 1}
          step={1}
          value={pos}
          aria-label={t("回放进度")}
          style={{ ["--p" as string]: pct + "%" }}
          onChange={(e) => {
            const v = Number(e.target.value);
            if (audio.current) audio.current.currentTime = v;
            setPos(v);
          }}
        />
      </div>
    </div>
  );
}

