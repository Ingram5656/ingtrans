import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { useBackHandler } from "../lib/back";
import { useDragDown } from "../lib/gestures";
import { t } from "../lib/i18n";
import { Presence } from "./Presence";

/** 从底部升起的厚玻璃面板 */
export function Sheet({ show, onClose, label, children }: { show: boolean; onClose: () => void; label: string; children: ReactNode }) {
  // 放到舞台最上层，盖住底部导航和各页面的浮层
  const layer = document.getElementById("layer");
  const ref = useDragDown<HTMLDivElement>(onClose);
  useBackHandler(show, onClose);
  const node = (
    <Presence show={show}>
      <div className="sheet-backdrop" onClick={onClose} />
      <div ref={ref} className="sheet glass glass--thick" role="dialog" aria-modal="true" aria-label={label}>
        {/* 顶部小横条：往下拉或点一下都能关 */}
        <button className="sheet__grab" aria-label={t("关闭")} onClick={onClose} />
        {children}
      </div>
    </Presence>
  );
  return layer ? createPortal(node, layer) : node;
}
