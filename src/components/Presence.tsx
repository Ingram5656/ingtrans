import { useEffect, useState, type ReactNode } from "react";

/** 关掉时先播退场动画再卸载。子元素拿到 data-leaving 属性，样式据此退场。 */
export function Presence({ show, children, ms = 240 }: { show: boolean; children: ReactNode; ms?: number }) {
  const [mounted, setMounted] = useState(show);
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    if (show) {
      setMounted(true);
      setLeaving(false);
      return;
    }
    if (!mounted) return;
    setLeaving(true);
    const id = window.setTimeout(() => {
      setMounted(false);
      setLeaving(false);
    }, ms);
    return () => window.clearTimeout(id);
  }, [show, ms, mounted]);
  if (!mounted) return null;
  return <div className="presence" data-leaving={leaving ? "" : undefined}>{children}</div>;
}
