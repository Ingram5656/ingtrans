/** 分段控件：白色滑块在选项间滑动（位移用弹簧曲线），选项等宽 */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
  small,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  label: string;
  small?: boolean;
}) {
  const index = Math.max(0, options.findIndex((o) => o.value === value));
  return (
    <div
      className={"seg glass" + (small ? " seg--small" : "")}
      role="tablist"
      aria-label={label}
      style={{ ["--n" as string]: options.length, ["--i" as string]: index }}
    >
      <span className="seg__thumb" aria-hidden="true" />
      {options.map((o) => (
        <button
          key={o.value}
          role="tab"
          aria-selected={o.value === value}
          className={"seg__opt" + (o.value === value ? " is-on" : "")}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
