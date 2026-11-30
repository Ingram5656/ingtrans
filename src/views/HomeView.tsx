import { useEffect, useRef, useState } from "react";
import { CourseSheet } from "../components/CourseSheet";
import { Icon } from "../components/Icon";
import { Sheet } from "../components/Sheet";
import { t, tMsg, useLang } from "../lib/i18n";
import { importFile } from "../lib/importer";
import { Lecture } from "../lib/lecture";
import { paletteColors } from "../lib/palette";
import { pickAudioType } from "../lib/recorder";
import { hasKeys, useSettings } from "../lib/settings";
import type { Course, Session } from "../lib/types";
import { lectureLangOf, newId } from "../lib/types";
import { SessionRow } from "./NotesListView";

const LANG_NAMES: Record<string, string> = { en: "英语", zh: "中文", "": "自动识别" };

export function HomeView({
  courses,
  sessions,
  onStart,
  onOpenNote,
  onOpenSettings,
  onShowAll,
}: {
  courses: Course[];
  sessions: Session[];
  onStart: (l: Lecture) => void;
  onOpenNote: (id: string) => void;
  onOpenSettings: () => void;
  onShowAll: () => void;
}) {
  const lang = useLang();
  const [settings, update] = useSettings();
  const [courseId, setCourseId] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ show: boolean; course: Course | null }>({ show: false, course: null });
  const [askAudio, setAskAudio] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState("");
  const [importing, setImporting] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  // 默认选最近上过的那门课
  useEffect(() => {
    if (courseId && courses.some((c) => c.id === courseId)) return;
    const recent = sessions[0]?.courseId;
    setCourseId(courses.find((c) => c.id === recent)?.id ?? courses[0]?.id ?? null);
  }, [courses, sessions, courseId]);

  const course = courses.find((c) => c.id === courseId) ?? null;
  const ready = hasKeys(settings);
  const count = course ? sessions.filter((s) => s.courseId === course.id).length : 0;
  const today = new Date().toLocaleDateString(lang === "en" ? "en-GB" : "zh-CN", { month: "long", day: "numeric", weekday: "short" });

  const begin = async (keep: boolean) => {
    if (!course) return;
    setStarting(true);
    setError("");
    const session: Session = {
      id: newId(),
      courseId: course.id,
      title: "",
      startedAt: Date.now(),
      seconds: 0,
      billedSeconds: 0,
      lines: [],
      liveNotes: null,
      notes: null,
      reviewDone: [],
      audioType: null,
    };
    const lecture = new Lecture(course, session, keep && pickAudioType() !== null);
    try {
      await lecture.start();
      onStart(lecture);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setStarting(false);
    }
  };

  const start = () => {
    // 第一次听课时问一次要不要存录音
    if (settings.saveAudio === null) setAskAudio(true);
    else void begin(settings.saveAudio);
  };

  const answerAudio = (keep: boolean) => {
    update({ saveAudio: keep });
    setAskAudio(false);
    void begin(keep);
  };

  const onFile = async (f: File | undefined) => {
    if (!f || !course) return;
    setImporting(t("正在读取文件"));
    try {
      const s = await importFile(course, f, setImporting);
      setImporting("");
      onOpenNote(s.id);
    } catch (e) {
      setImporting("");
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className="screen">
      <div className="page">
        <header className="page-head">
          <div>
            <div className="page-head__date">{today}</div>
            <h1>{t("听课")}</h1>
          </div>
          <button className="ibtn glass" aria-label={t("设置")} onClick={onOpenSettings}>
            <Icon name="settings" />
          </button>
        </header>

        {!ready ? (
          <section className="hero glass">
            <span className="chip" style={{ alignSelf: "flex-start" }}>
              {t("第一次用")}
            </span>
            <div>
              <h2>{t("先填两个密钥")}</h2>
              <p className="hero__meta">{t("听写用 Groq，翻译和整理笔记用 DeepSeek。两个都填好就能开始听课。")}</p>
            </div>
            <button className="btn btn--primary btn--block" onClick={onOpenSettings}>
              {t("去填密钥")}
            </button>
          </section>
        ) : !course ? (
          <section className="hero glass">
            <div>
              <h2>{t("先建一门课")}</h2>
              <p className="hero__meta">{t("每门课有自己的配色和课件术语，笔记也按课分开放。")}</p>
            </div>
            <button className="btn btn--primary btn--block" onClick={() => setEditing({ show: true, course: null })}>
              <Icon name="plus" />
              {t("新建课程")}
            </button>
          </section>
        ) : (
          <section className="hero glass">
            <div className="course-pick" role="radiogroup" aria-label={t("选一门课")}>
              {courses.map((c) => (
                <button key={c.id} role="radio" aria-checked={c.id === courseId} className={"course-chip" + (c.id === courseId ? " is-on" : "")} onClick={() => setCourseId(c.id)}>
                  <span className="course-chip__dot" style={{ background: `linear-gradient(135deg, ${paletteColors(c.palette)[1]}, ${paletteColors(c.palette)[5]})` }} />
                  {c.name}
                </button>
              ))}
              <button className="course-chip" onClick={() => setEditing({ show: true, course: null })}>
                <Icon name="plus" size={16} />
                {t("新建课程")}
              </button>
            </div>
            <div className="hero__top">
              <div>
                <h2>{course.name}</h2>
                <p className="hero__meta">{t("上过 {n} 节 · 术语 {m} 条", { n: count, m: course.terms.length })}</p>
              </div>
              <button className="btn btn--text" onClick={() => setEditing({ show: true, course })}>
                {t("修改")}
              </button>
            </div>
            <div className="hero__tags">
              <button className="chip" aria-label={t("改这门课的讲课语言")} onClick={() => setEditing({ show: true, course })}>
                {t("讲课语言：{x}", { x: t(LANG_NAMES[lectureLangOf(course, settings.lectureLang)] ?? lectureLangOf(course, settings.lectureLang)) })}
              </button>
              {settings.saveAudio !== null && <span className="chip">{settings.saveAudio ? t("保存录音") : t("不存录音")}</span>}
            </div>
            <button className="btn btn--primary btn--block" disabled={starting} onClick={start}>
              <Icon name="mic" stroke={2} />
              {starting ? t("正在打开麦克风") : t("开始听课")}
            </button>
            <button className="btn btn--text" style={{ alignSelf: "center" }} onClick={() => fileRef.current?.click()}>
              <Icon name="import" size={16} />
              {t("导入录音或视频")}
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="audio/*,video/*"
              hidden
              onChange={(e) => {
                void onFile(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </section>
        )}

        {error && (
          <div className="toast glass" role="alert" style={{ position: "relative", top: 0, left: 0, right: 0 }}>
            <span style={{ flex: 1 }}>{tMsg(error)}</span>
            <button className="ibtn" aria-label={t("关闭提示")} onClick={() => setError("")}>
              <Icon name="close" size={18} />
            </button>
          </div>
        )}

        <div className="section-head">
          <h3>{t("最近的笔记")}</h3>
          {sessions.length > 0 && (
            <button className="btn btn--text" style={{ height: 32, padding: 0, color: "var(--c0)" }} onClick={onShowAll}>
              {t("全部")}
            </button>
          )}
        </div>
        {sessions.length === 0 ? (
          <div className="empty glass">{t("还没有笔记。开始听一节课，下课后笔记会出现在这里。")}</div>
        ) : (
          <div className="group glass">
            {sessions.slice(0, 4).map((s) => (
              <SessionRow key={s.id} session={s} course={courses.find((c) => c.id === s.courseId)} onOpen={() => onOpenNote(s.id)} />
            ))}
          </div>
        )}
        <div className="credit">Made by Ingram &amp; Claude</div>
      </div>

      <CourseSheet show={editing.show} course={editing.course} onClose={() => setEditing({ show: false, course: editing.course })} onSaved={(c) => setCourseId(c.id)} />

      <Sheet show={askAudio} onClose={() => setAskAudio(false)} label={t("要不要保存录音")}>
        <div>
          <h2>{t("要不要保存录音？")}</h2>
          <p className="sheet__lead">{t("存下来可以在笔记里回放老师的原声，一节课大约 20 到 40 MB，只存在这台手机上。以后可以在设置里改。")}</p>
        </div>
        <div className="sheet__actions">
          <button className="btn btn--primary btn--block" onClick={() => answerAudio(true)}>
            {t("保存录音")}
          </button>
          <button className="btn btn--glass glass btn--block" onClick={() => answerAudio(false)}>
            {t("只要文字，不存录音")}
          </button>
        </div>
      </Sheet>

      <Sheet show={importing !== ""} onClose={() => undefined} label={t("正在导入")}>
        <div className="busy">
          <span className="spinner" />
          <div>
            <h2 style={{ fontSize: 18 }}>{importing}</h2>
            <p className="sheet__lead">{t("导入要等一会儿，请不要切到别的应用。")}</p>
          </div>
        </div>
      </Sheet>
    </div>
  );
}
