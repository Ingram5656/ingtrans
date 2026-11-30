import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Icon } from "../components/Icon";
import { Segmented } from "../components/Segmented";
import { Sheet } from "../components/Sheet";
import { Switch } from "../components/Switch";
import { t, tMsg, useLang } from "../lib/i18n";
import { money, USD_PER_SECOND, type Lecture, type LectureState } from "../lib/lecture";
import { useSettings } from "../lib/settings";
import { keepAwake } from "../lib/awake";
import { useBackHandler } from "../lib/back";
import { haptic } from "../lib/haptics";
import { deleteSession } from "../lib/store";
import type { Line, Notes, Session } from "../lib/types";
import { clock } from "../lib/types";

const BARS = 22;

/** 把课件术语在句子里标出来；[没听清] 换成虚线框 */
function mark(text: string, terms: string[]): ReactNode[] {
  const words = terms
    .flatMap((x) => x.split(/\s{2,}|\t|=|：|:/))
    .flatMap((x) => {
      // “working electrode 工作电极”拆成英文和中文两部分
      const m = x.match(/^([A-Za-z][A-Za-z\s-]*?)\s+([^A-Za-z].*)$/);
      return m ? [m[1], m[2]] : [x];
    })
    .map((x) => x.trim())
    .filter((x) => x.length >= 2)
    .sort((a, b) => b.length - a.length);
  const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`(\\[没听清\\]${words.length ? "|" + words.map(escape).join("|") : ""})`, "gi");
  return text.split(pattern).map((part, i) => {
    if (i % 2 === 0) return part;
    if (part === "[没听清]") return <span key={i} className="unclear">{t("没听清")}</span>;
    return <span key={i} className="term">{part}</span>;
  });
}

export function ListenView({ lecture, onFinished, onAbandon }: { lecture: Lecture; onFinished: (s: Session) => void; onAbandon: () => void }) {
  useLang();
  const [settings, update] = useSettings();
  const [st, setSt] = useState<LectureState>(lecture.state);
  const [view, setView] = useState<"trans" | "notes">("trans");
  const [ending, setEnding] = useState(false);
  const [quick, setQuick] = useState(false);
  const [levels, setLevels] = useState<number[]>(() => Array(BARS).fill(0));
  const scrollRef = useRef<HTMLDivElement>(null);
  const stick = useRef(true);

  useEffect(() => lecture.subscribe(setSt), [lecture]);

  // 安卓返回键：不直接离开，先问要不要下课
  useBackHandler(true, () => setEnding(true));

  // 听课期间屏幕不自动锁上，方便一直看译文；离开听课页恢复
  useEffect(() => {
    keepAwake(true);
    return () => keepAwake(false);
  }, []);

  // 波形：每 80 毫秒取一次音量，往左推
  const levelRef = useRef(0);
  levelRef.current = st.level;
  useEffect(() => {
    const id = window.setInterval(() => {
      setLevels((prev) => [...prev.slice(1), levelRef.current]);
    }, 80);
    return () => window.clearInterval(id);
  }, []);

  // 新句子出来时，如果本来就在底部，就跟着滚到底
  useEffect(() => {
    const el = scrollRef.current;
    if (el && stick.current) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [st.lines.length, view]);

  // 出错提示 6 秒后自己收起
  useEffect(() => {
    if (!st.error) return;
    const id = window.setTimeout(() => lecture.dismissError(), 6000);
    return () => window.clearTimeout(id);
  }, [st.error, lecture]);

  const paused = st.status === "paused";
  const unclear = st.lines.filter((l) => l.unclear).length;
  const cost = money(lecture.session.billedSeconds * USD_PER_SECOND, settings.currency);

  const finish = async () => {
    setEnding(false);
    const s = await lecture.stop();
    haptic("success");
    if (s.lines.length === 0) {
      // 一句都没听到，就不留这节
      await deleteSession(s.id).catch(() => undefined);
      onAbandon();
    } else onFinished(s);
  };

  const status =
    st.status === "stopping"
      ? t("正在收尾")
      : st.interrupted && !paused
        ? t("录音被打断了 · 结束后自动接上")
        : paused
        ? t("已暂停 · {t}", { t: clock(st.seconds) })
        : st.waiting > 0
          ? t("网络不好 · {n} 段等着补", { n: st.waiting })
          : st.pending > 0
          ? t("正在听写 · {t}", { t: clock(st.seconds) })
          : t("录音中 · {t}", { t: clock(st.seconds) });

  const colors = useMemo(() => Array.from({ length: BARS }, (_, i) => `var(--c${Math.min(5, Math.floor((i / BARS) * 6))})`), []);

  return (
    <div className="screen" style={{ overflow: "hidden" }}>
      <div
        ref={scrollRef}
        className="listen__scroll"
        style={{ ["--scale" as string]: settings.textScale }}
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}
      >
        {view === "trans" ? (
          st.lines.length === 0 ? (
            <div className="empty" style={{ marginTop: 80 }}>
              {paused ? t("已暂停。点下面的按钮接着听。") : t("正在听。老师开口后，原文和译文会一句句出现在这里。")}
            </div>
          ) : (
            <div className="lines selectable">
              {st.lines.map((l: Line, i) => (
                <div key={i} className={"line" + (i === st.lines.length - 1 ? " is-latest" : "")}>
                  <div className="line__time num">
                    {clock(l.t)}
                    {l.unclear && <span className="chip chip--warn" style={{ height: 20, fontSize: 11 }}>{t("没听清")}</span>}
                  </div>
                  {settings.showOriginal && <p className="line__en">{mark(l.en, lecture.course.terms)}</p>}
                  <p className={"line__zh" + (l.zh === null ? " is-waiting" : "")}>
                    {l.zh === null ? t("正在翻译…") : l.zh === "" ? t("这句没翻成") : mark(l.zh, lecture.course.terms)}
                  </p>
                </div>
              ))}
              {!paused && st.pending > 0 && (
                <div className="line">
                  <span className="live">
                    <span className="dot" />
                    {t("正在听写")}
                  </span>
                </div>
              )}
            </div>
          )
        ) : (
          <LiveNotes notes={st.liveNotes} enabled={settings.liveNotes} />
        )}
      </div>

      <div className="capsule glass">
        <span className={"rec-dot" + (paused || st.status === "stopping" ? " is-paused" : "")} aria-hidden="true" />
        <div className="capsule__main">
          <div className="capsule__title">{lecture.course.name}</div>
          <div className="capsule__sub num">{status}</div>
        </div>
        {/* 下课放在最上面，暂停放在最下面，两个离得远，不容易点错 */}
        <button className="btn btn--glass glass btn--small" disabled={st.status === "stopping"} onClick={() => setEnding(true)}>
          {t("下课")}
        </button>
      </div>

      <div className="listen__tabs">
        <Segmented
          small
          label={t("视图")}
          value={view}
          onChange={setView}
          options={[
            { value: "trans", label: t("翻译") },
            { value: "notes", label: t("笔记") },
          ]}
        />
      </div>

      {st.error && (
        <div className="toast glass glass--thick" role="alert">
          <span style={{ flex: 1 }}>{tMsg(st.error)}</span>
          <button className="ibtn" aria-label={t("关闭提示")} onClick={() => lecture.dismissError()}>
            <Icon name="close" size={18} />
          </button>
        </div>
      )}

      <div className="dock glass">
        <button className="source" onClick={() => setQuick(true)}>
          <Icon name="mic" size={20} />
          <span>
            <span className="source__name">{t("手机麦克风")}</span>
            <span className="source__sub">{settings.noiseSuppression ? t("降噪 开") : t("降噪 关")}</span>
          </span>
        </button>
        <div className="wave" aria-hidden="true">
          {levels.map((v, i) => (
            <span key={i} className="wave__bar" style={{ height: 4 + Math.round(v * 36), background: colors[i], color: colors[i], opacity: paused ? 0.3 : 0.9 }} />
          ))}
        </div>
        <button
          className="play"
          aria-label={paused ? t("接着听") : t("暂停")}
          disabled={st.status === "stopping"}
          onClick={() => (paused ? lecture.resume() : lecture.pause())}
        >
          <Icon name={paused ? "play" : "pause"} size={24} />
        </button>
      </div>

      <Sheet show={ending} onClose={() => setEnding(false)} label={t("下课确认")}>
        <div>
          <h2>{t("下课了吗？")}</h2>
          <p className="sheet__lead">{t("确认后会停止录音，用这节课的全部听写重新整理一份笔记。")}</p>
        </div>
        <div className="stats">
          <div className="stat">
            <b className="num">{Math.max(1, Math.round(st.seconds / 60))}</b>
            <span>{t("分钟")}</span>
          </div>
          <div className="stat">
            <b className="num">{st.lines.length}</b>
            <span>{t("句听写")}</span>
          </div>
          <div className={"stat" + (unclear ? " stat--warn" : "")}>
            <b className="num">{unclear}</b>
            <span>{t("处没听清")}</span>
          </div>
        </div>
        <div className="group" style={{ background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.1)" }}>
          <div className="row">
            <span className="row__main t2">{t("听写已花")}</span>
            <span className="num" style={{ fontWeight: 600 }}>{cost}</span>
          </div>
          <div className="row">
            <span className="row__main t2">{t("整理要等")}</span>
            <span style={{ fontWeight: 600 }}>{t("几十秒")}</span>
          </div>
        </div>
        <div className="sheet__actions">
          <button className="btn btn--primary btn--block" onClick={finish}>
            {st.lines.length ? t("下课，整理笔记") : t("下课，不留这节")}
          </button>
          <button className="btn btn--glass glass btn--block" onClick={() => setEnding(false)}>
            {t("还没下课，继续听")}
          </button>
        </div>
      </Sheet>

      <Sheet show={quick} onClose={() => setQuick(false)} label={t("听课设置")}>
        <h2>{t("听课设置")}</h2>
        <div className="group glass">
          <div className="row">
            <span className="row__main row__name">{t("显示英文原文")}</span>
            <Switch label={t("显示英文原文")} on={settings.showOriginal} onChange={(v) => update({ showOriginal: v })} />
          </div>
          <div className="row">
            <span className="row__main row__name">{t("课上记要点")}</span>
            <Switch label={t("课上记要点")} on={settings.liveNotes} onChange={(v) => update({ liveNotes: v })} />
          </div>
          <div className="row row--stack">
            <span className="row__name">{t("文字大小")}</span>
            <Segmented
              small
              label={t("文字大小")}
              value={String(settings.textScale)}
              onChange={(v) => update({ textScale: Number(v) })}
              options={[
                { value: "0.9", label: t("小") },
                { value: "1", label: t("中") },
                { value: "1.2", label: t("大") },
                { value: "1.4", label: t("特大") },
              ]}
            />
          </div>
        </div>
        <p className="t3" style={{ fontSize: 13, padding: "0 6px" }}>{t("降噪要下次开始听课时才生效，在设置里改。")}</p>
      </Sheet>
    </div>
  );
}

function LiveNotes({ notes, enabled }: { notes: Notes | null; enabled: boolean }) {
  if (!enabled) return <div className="empty" style={{ marginTop: 80 }}>{t("课上记要点已关闭。下课后仍会整理完整的笔记。")}</div>;
  if (!notes || (!notes.sections.length && !notes.review.length))
    return <div className="empty" style={{ marginTop: 80 }}>{t("每过三分钟左右记一次要点，第一次要等一会儿。")}</div>;
  return (
    <div className="lines selectable" style={{ padding: "0 16px", gap: 14 }}>
      {notes.sections.map((s, i) => (
        <section key={i} className="card glass">
          <h2>{s.title}</h2>
          <ul className="points">
            {s.points.map((p, j) => (
              <li key={j}>{p}</li>
            ))}
          </ul>
        </section>
      ))}
      {notes.review.map((r, i) => (
        <div key={"r" + i} className="card glass" style={{ display: "flex", gap: 12, alignItems: "flex-start", padding: "14px 18px" }}>
          <span className="chip chip--warn" style={{ flexShrink: 0 }}>{t("回去复习")}</span>
          <p style={{ fontSize: 14 }}>
            {r.time && <span className="t3 num">{r.time} </span>}
            {r.text}
          </p>
        </div>
      ))}
      <p className="t3" style={{ fontSize: 12, padding: "4px 4px 0" }}>{t("课上先记个大概，下课后会用整节的听写重新整理一遍。")}</p>
    </div>
  );
}
