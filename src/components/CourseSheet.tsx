import { useEffect, useState } from "react";
import { t, tMsg } from "../lib/i18n";
import { PALETTE_NAMES, paletteColors, type PaletteId } from "../lib/palette";
import { deleteCourse, saveCourse } from "../lib/store";
import type { Course } from "../lib/types";
import { newId } from "../lib/types";
import { Segmented } from "./Segmented";
import { Sheet } from "./Sheet";

type LangChoice = "default" | "en" | "zh" | "auto";
const toChoice = (lang: string | undefined): LangChoice => (lang === undefined ? "default" : lang === "" ? "auto" : (lang as LangChoice));
const fromChoice = (c: LangChoice): string | undefined => (c === "default" ? undefined : c === "auto" ? "" : c);

/** 新建或修改一门课：名字、配色、课件术语 */
export function CourseSheet({
  show,
  course,
  onClose,
  onSaved,
}: {
  show: boolean;
  course: Course | null;
  onClose: () => void;
  onSaved?: (c: Course) => void;
}) {
  const [name, setName] = useState("");
  const [palette, setPalette] = useState<PaletteId>("neon");
  const [terms, setTerms] = useState("");
  const [lang, setLang] = useState<LangChoice>("default");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!show) return;
    setName(course?.name ?? "");
    setPalette(course?.palette ?? "neon");
    setTerms(course?.terms.join("\n") ?? "");
    setLang(toChoice(course?.lang));
    setConfirmDelete(false);
    setError("");
  }, [show, course]);

  const save = async () => {
    const c: Course = {
      id: course?.id ?? newId(),
      name: name.trim(),
      palette,
      terms: terms
        .split("\n")
        .map((x) => x.trim())
        .filter(Boolean),
      createdAt: course?.createdAt ?? Date.now(),
    };
    const l = fromChoice(lang);
    if (l !== undefined) c.lang = l;
    try {
      await saveCourse(c);
      onSaved?.(c);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const remove = async () => {
    if (!course) return;
    await deleteCourse(course.id);
    onClose();
  };

  return (
    <Sheet show={show} onClose={onClose} label={course ? t("修改课程") : t("新建课程")}>
      <h2>{course ? t("修改课程") : t("新建课程")}</h2>
      <div>
        <label className="label" htmlFor="course-name">
          {t("课程名")}
        </label>
        <input id="course-name" className="input" value={name} placeholder={t("比如：生物医学传感器")} onChange={(e) => setName(e.target.value)} />
      </div>
      <div>
        <span className="label">{t("老师讲课的语言")}</span>
        <Segmented
          small
          label={t("老师讲课的语言")}
          value={lang}
          onChange={setLang}
          options={[
            { value: "default", label: t("跟设置") },
            { value: "en", label: t("英语") },
            { value: "zh", label: t("中文") },
            { value: "auto", label: t("自动") },
          ]}
        />
        <p className="label" style={{ marginTop: 6, marginBottom: 0, fontWeight: 400 }}>
          {lang === "zh" ? t("中文课会把听写译成英文") : t("译文是中文")}
        </p>
      </div>
      <div>
        <span className="label">{t("配色")}</span>
        <div className="palettes" role="radiogroup" aria-label={t("配色")}>
          {PALETTE_NAMES.filter((p) => p.id !== "default").map((p) => {
            const c = paletteColors(p.id);
            return (
              <button
                key={p.id}
                role="radio"
                aria-checked={palette === p.id}
                aria-label={t(p.name)}
                className={"palette" + (palette === p.id ? " is-on" : "")}
                style={{ background: `linear-gradient(135deg, ${c[0]}, ${c[5]})` }}
                onClick={() => setPalette(p.id)}
              />
            );
          })}
        </div>
      </div>
      <div>
        <label className="label" htmlFor="course-terms">
          {t("课件术语（一行一条）")}
        </label>
        <textarea
          id="course-terms"
          className="textarea"
          value={terms}
          placeholder={"working electrode 工作电极\nreference electrode 参比电极"}
          onChange={(e) => setTerms(e.target.value)}
        />
      </div>
      {error && <p className="result-err">{tMsg(error)}</p>}
      <div className="sheet__actions">
        <button className="btn btn--primary btn--block" disabled={!name.trim()} onClick={save}>
          {course ? t("保存修改") : t("建好这门课")}
        </button>
        {course &&
          (confirmDelete ? (
            <button className="btn btn--danger btn--block" onClick={remove}>
              {t("删除课程和它的全部笔记")}
            </button>
          ) : (
            <button className="btn btn--text" onClick={() => setConfirmDelete(true)}>
              {t("删除这门课")}
            </button>
          ))}
      </div>
    </Sheet>
  );
}
