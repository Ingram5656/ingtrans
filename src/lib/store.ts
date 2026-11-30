// 课程、每节课的听写和笔记、录音，都存在手机上的 IndexedDB 里，不上传。

import type { Course, Session } from "./types";

const DB_NAME = "ingtrans";
const VERSION = 1;

let dbPromise: Promise<IDBDatabase> | null = null;

function db(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, VERSION);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains("courses")) d.createObjectStore("courses", { keyPath: "id" });
        if (!d.objectStoreNames.contains("sessions")) d.createObjectStore("sessions", { keyPath: "id" });
        if (!d.objectStoreNames.contains("audio")) d.createObjectStore("audio");
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(new Error("打不开本地数据"));
    });
  }
  return dbPromise;
}

function run<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  return db().then(
    (d) =>
      new Promise<T>((resolve, reject) => {
        const tx = d.transaction(store, mode);
        const req = fn(tx.objectStore(store));
        tx.oncomplete = () => resolve(req.result as T);
        tx.onerror = () => {
          const name = tx.error?.name ?? "";
          reject(new Error(name === "QuotaExceededError" ? "手机空间不够，存不下了" : "存储出错了"));
        };
      }),
  );
}

const listeners = new Set<() => void>();
function changed() {
  listeners.forEach((fn) => fn());
}
/** 数据变了就通知，列表页据此刷新 */
export function onStoreChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export async function listCourses(): Promise<Course[]> {
  const all = await run<Course[]>("courses", "readonly", (s) => s.getAll());
  return all.sort((a, b) => a.createdAt - b.createdAt);
}

export async function saveCourse(c: Course): Promise<void> {
  await run("courses", "readwrite", (s) => s.put(c));
  changed();
}

export async function deleteCourse(id: string): Promise<void> {
  const sessions = (await listSessions()).filter((s) => s.courseId === id);
  for (const s of sessions) await deleteSession(s.id);
  await run("courses", "readwrite", (s) => s.delete(id));
  changed();
}

export async function listSessions(): Promise<Session[]> {
  const all = await run<Session[]>("sessions", "readonly", (s) => s.getAll());
  return all.sort((a, b) => b.startedAt - a.startedAt);
}

export async function getSession(id: string): Promise<Session | undefined> {
  return run<Session | undefined>("sessions", "readonly", (s) => s.get(id));
}

export async function saveSession(x: Session): Promise<void> {
  await run("sessions", "readwrite", (s) => s.put(x));
  changed();
}

export async function deleteSession(id: string): Promise<void> {
  await run("audio", "readwrite", (s) => s.delete(id));
  await run("sessions", "readwrite", (s) => s.delete(id));
  changed();
}

export async function saveAudio(id: string, blob: Blob): Promise<void> {
  await run("audio", "readwrite", (s) => s.put(blob, id));
}

export async function getAudio(id: string): Promise<Blob | undefined> {
  return run<Blob | undefined>("audio", "readonly", (s) => s.get(id));
}
