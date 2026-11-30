// 删除后可撤销：先从界面上藏起来，底部提示“已删除 · 撤销”，几秒后才真的删。
// 撤销窗口内又删了别的，就把上一批先删掉，提示换成新的这一批。

import { useEffect, useState } from "react";
import { deleteSession } from "./store";

const UNDO_MS = 5000;

let hidden = new Set<string>();
let batch: { ids: string[]; timer: number } | null = null;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((fn) => fn());
}

async function commit(ids: string[]) {
  for (const id of ids) await deleteSession(id).catch(() => undefined);
  const next = new Set(hidden);
  ids.forEach((id) => next.delete(id));
  hidden = next;
  emit();
}

/** 删掉这些笔记（可撤销） */
export function trashSessions(ids: string[]) {
  if (!ids.length) return;
  if (batch) {
    window.clearTimeout(batch.timer);
    void commit(batch.ids);
  }
  hidden = new Set([...hidden, ...ids]);
  const timer = window.setTimeout(() => {
    const b = batch;
    batch = null;
    emit();
    if (b) void commit(b.ids);
  }, UNDO_MS);
  batch = { ids, timer };
  emit();
}

/** 撤销最近一次删除 */
export function undoTrash() {
  if (!batch) return;
  window.clearTimeout(batch.timer);
  const next = new Set(hidden);
  batch.ids.forEach((id) => next.delete(id));
  hidden = next;
  batch = null;
  emit();
}

/** 界面用：哪些笔记要藏起来，以及当前可撤销的那一批有几节 */
export function useTrash(): { hidden: Set<string>; undoCount: number } {
  const [, force] = useState(0);
  useEffect(() => {
    const fn = () => force((n) => n + 1);
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  }, []);
  return { hidden, undoCount: batch?.ids.length ?? 0 };
}
