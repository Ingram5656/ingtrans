import { useState } from "react";
import { CourseSheet } from "../components/CourseSheet";
import { Icon } from "../components/Icon";
import { Segmented } from "../components/Segmented";
import { Switch } from "../components/Switch";
import { checkKey, inTauri } from "../lib/api";
import { haptic, hapticsAvailable } from "../lib/haptics";
import { t, tMsg, useLang } from "../lib/i18n";
import { money, USD_PER_SECOND } from "../lib/lecture";
import { PALETTE_NAMES, paletteColors } from "../lib/palette";
import { isIOS } from "../lib/recorder";
import { useSettings, type Settings } from "../lib/settings";
import type { Course, Session } from "../lib/types";

const VERSION = "0.1.1";
/** iPhone 上用系统录音，网页的降噪开关不起作用 */
const ON_IPHONE = inTauri && isIOS();

function KeyRow({ service, name, field, site }: { service: "groq" | "deepseek"; name: string; field: "groqKey" | "deepseekKey"; site: string }) {
  const [settings, update] = useSettings();
  const [show, setShow] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const test = async () => {
    setTesting(true);
    setResult(null);
    try {
      await checkKey(service, settings[field]);
      setResult({ ok: true, text: t("✓ 能用") });
      haptic("success");
    } catch (e) {
      setResult({ ok: false, text: "✕ " + tMsg(e instanceof Error ? e.message : String(e)) });
      haptic("warning");
    } finally {
      setTesting(false);
    }
  };
  return (
    <div className="row row--stack">
      <label className="row__name" htmlFor={"key-" + service}>
        {name}
      </label>
      <div style={{ display: "flex", gap: 8 }}>
        <input
          id={"key-" + service}
          className="input mono"
          type={show ? "text" : "password"}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          value={settings[field]}
          placeholder={t("粘贴密钥")}
          onChange={(e) => {
            update({ [field]: e.target.value.trim() } as Partial<Settings>);
            setResult(null);
          }}
        />
        <button className="btn btn--glass glass btn--small" style={{ flexShrink: 0, height: 42 }} onClick={() => setShow(!show)}>
          {show ? t("藏起") : t("显示")}
        </button>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <button className="btn btn--glass glass btn--small" disabled={testing || !settings[field]} onClick={test}>
          {testing ? t("正在试") : t("试一下")}
        </button>
        {result ? (
          <span className={result.ok ? "result-ok" : "result-err"}>{result.text}</span>
        ) : (
          <span className="t3 mono selectable" style={{ fontSize: 12, marginLeft: "auto" }}>
            {site}
          </span>
        )}
      </div>
    </div>
  );
}

export function SettingsView({ courses, sessions }: { courses: Course[]; sessions: Session[] }) {
  useLang();
  const [s, update] = useSettings();
  const [editing, setEditing] = useState<{ show: boolean; course: Course | null }>({ show: false, course: null });

  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);
  const monthSeconds = sessions.filter((x) => x.startedAt >= monthStart.getTime()).reduce((a, x) => a + x.billedSeconds, 0);

  return (
    <div className="screen">
      <div className="page">
        <header className="page-head">
          <h1>{t("设置")}</h1>
        </header>

        <section>
          <div className="group__title">{t("密钥")}</div>
          <div className="group glass">
            <KeyRow service="groq" name={t("Groq 密钥（听写）")} field="groqKey" site="console.groq.com/keys" />
            <KeyRow service="deepseek" name={t("DeepSeek 密钥（翻译和笔记）")} field="deepseekKey" site="platform.deepseek.com" />
          </div>
        </section>

        <section>
          <div className="group__title">{t("听课")}</div>
          <div className="group glass">
            <div className="row row--stack">
              <span>
                <span className="row__name" style={{ display: "block" }}>{t("默认讲课语言")}</span>
                <span className="row__sub" style={{ display: "block", whiteSpace: "normal" }}>{t("新建的课用这个；每门课也可以在课程里单独设")}</span>
              </span>
              <Segmented
                small
                label={t("默认讲课语言")}
                value={s.lectureLang}
                onChange={(v) => update({ lectureLang: v })}
                options={[
                  { value: "en", label: t("英语") },
                  { value: "zh", label: t("中文") },
                  { value: "", label: t("自动识别") },
                ]}
              />
            </div>
            {!ON_IPHONE && (
              <div className="row">
                <span className="row__main row__name">{t("麦克风降噪")}</span>
                <Switch label={t("麦克风降噪")} on={s.noiseSuppression} onChange={(v) => update({ noiseSuppression: v })} />
              </div>
            )}
            <div className="row">
              <span className="row__main row__name">{t("保存录音")}</span>
              <Switch label={t("保存录音")} on={s.saveAudio === true} onChange={(v) => update({ saveAudio: v })} />
            </div>
            <div className="row">
              <span className="row__main row__name">{t("课上记要点")}</span>
              <Switch label={t("课上记要点")} on={s.liveNotes} onChange={(v) => update({ liveNotes: v })} />
            </div>
            <div className="row">
              <span className="row__main row__name">{t("显示英文原文")}</span>
              <Switch label={t("显示英文原文")} on={s.showOriginal} onChange={(v) => update({ showOriginal: v })} />
            </div>
          </div>
        </section>

        <section>
          <div className="group__title">{t("课程")}</div>
          <div className="group glass">
            {courses.map((c) => {
              const col = paletteColors(c.palette);
              return (
                <button key={c.id} className="row" onClick={() => setEditing({ show: true, course: c })}>
                  <span className="course-chip__dot" style={{ width: 14, height: 14, background: `linear-gradient(135deg, ${col[1]}, ${col[5]})` }} />
                  <span className="row__main row__name">{c.name}</span>
                  <span className="row__value">{t("术语 {n} 条", { n: c.terms.length })}</span>
                  <Icon name="chevron" size={18} />
                </button>
              );
            })}
            <button className="row" onClick={() => setEditing({ show: true, course: null })}>
              <Icon name="plus" size={20} />
              <span className="row__main row__name">{t("新建课程")}</span>
            </button>
          </div>
        </section>

        <section>
          <div className="group__title">{t("外观")}</div>
          <div className="group glass">
            <div className="row row--stack">
              <span className="row__name">{t("主题颜色")}</span>
              <div className="palettes" role="radiogroup" aria-label={t("主题颜色")}>
                {PALETTE_NAMES.map((p) => {
                  const c = paletteColors(p.id);
                  return (
                    <span key={p.id} className="palette-pick">
                      <button
                        role="radio"
                        aria-checked={s.theme === p.id}
                        aria-label={t(p.name)}
                        className={"palette" + (s.theme === p.id ? " is-on" : "")}
                        style={{ background: `linear-gradient(135deg, ${c[0]}, ${c[5]})` }}
                        onClick={() => update({ theme: p.id })}
                      />
                      <span className={s.theme === p.id ? "" : "t3"}>{t(p.name)}</span>
                    </span>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        <section>
          <div className="group__title">{t("通用")}</div>
          <div className="group glass">
            {hapticsAvailable && (
              <div className="row">
                <span className="row__main row__name">{t("按键震动")}</span>
                <Switch
                  label={t("按键震动")}
                  on={s.haptics}
                  onChange={(v) => {
                    update({ haptics: v });
                    // 打开时震一下，让人知道是什么感觉
                    if (v) window.setTimeout(() => haptic("select"), 0);
                  }}
                />
              </div>
            )}
            <div className="row">
              <span className="row__main row__name">{t("界面语言")}</span>
              <Segmented
                small
                label={t("界面语言")}
                value={s.lang}
                onChange={(v) => update({ lang: v })}
                options={[
                  { value: "zh", label: "中文" },
                  { value: "en", label: "English" },
                ]}
              />
            </div>
            <div className="row">
              <span className="row__main row__name">{t("花费单位")}</span>
              <Segmented
                small
                label={t("花费单位")}
                value={s.currency}
                onChange={(v) => update({ currency: v })}
                options={[
                  { value: "CNY", label: t("人民币") },
                  { value: "USD", label: t("美元") },
                ]}
              />
            </div>
            <div className="row">
              <span className="row__main row__name">{t("本月听写花费")}</span>
              <span className="row__value num">{money(monthSeconds * USD_PER_SECOND, s.currency)}</span>
            </div>
            <div className="row">
              <span className="row__main row__name">{t("版本")}</span>
              <span className="row__value num">{VERSION}</span>
            </div>
          </div>
        </section>

        <div className="credit">Made by Ingram &amp; Claude</div>
      </div>
      <CourseSheet show={editing.show} course={editing.course} onClose={() => setEditing({ show: false, course: editing.course })} />
    </div>
  );
}
