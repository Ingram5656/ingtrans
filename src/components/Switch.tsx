/** 开关：46×28 胶囊，开启时底色是 c1→c5 渐变 */
export function Switch({ on, onChange, label, disabled }: { on: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      className={"switch" + (on ? " is-on" : "")}
      onClick={() => onChange(!on)}
    >
      <span className="switch__knob" />
    </button>
  );
}
