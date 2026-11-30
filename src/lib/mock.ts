// 只在普通浏览器里预览界面时用：假装听写、翻译、整理笔记。
// 装进手机的版本走真的 Groq 和 DeepSeek，不会用到这里。

import type { Notes } from "./types";
import type { Transcript } from "./api";

export const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

const LINES: [string, string, boolean][] = [
  ["So the working electrode is where the reaction we care about actually happens.", "所以，工作电极就是我们关心的那个反应真正发生的地方。", false],
  ["And we hold its potential constant against the reference electrode.", "我们让它的电位相对参比电极保持恒定。", false],
  ["The [没听清] layer keeps the enzyme from washing off.", "那层 [没听清] 让酶不会被冲掉。", true],
  ["When glucose oxidase meets glucose, it produces hydrogen peroxide.", "葡萄糖氧化酶遇到葡萄糖时，会生成过氧化氢。", false],
  ["The current we measure is proportional to the glucose concentration.", "我们测到的电流与葡萄糖浓度成正比。", false],
  ["This part will definitely be on the exam, so go back and read chapter five.", "这部分考试一定会考，回去把第五章读一遍。", false],
];
let n = 0;

export async function transcribe(_bytes: number): Promise<Transcript> {
  await wait(500);
  const [en, , unclear] = LINES[n % LINES.length];
  n++;
  return { segments: [{ start: 0, end: 4, text: en, unclear }], duration: 5 };
}

export async function translate(text: string): Promise<string> {
  await wait(400);
  const hit = LINES.find(([en]) => en === text.replace(/^\[没听清\] /, ""));
  return hit ? hit[1] : "（示例译文）" + text.slice(0, 20);
}

export async function notes(): Promise<Notes> {
  await wait(1500);
  return {
    summary: "老师从三电极体系讲起，说明工作电极、参比电极和对电极各自的作用，再以葡萄糖传感器为例，讲酶怎样把葡萄糖浓度变成可以测量的电流。",
    sections: [
      { title: "三电极体系", points: ["工作电极：被测反应发生的地方", "参比电极：电位保持恒定，作为测量基准", "对电极：和工作电极组成回路，让电流流过"] },
      { title: "葡萄糖传感器", points: ["葡萄糖氧化酶催化葡萄糖氧化，生成过氧化氢", "测到的电流与葡萄糖浓度成正比（安培法）", "酶外面有一层膜，防止酶被冲掉（待确认）"] },
    ],
    terms: [
      { zh: "工作电极", en: "working electrode" },
      { zh: "参比电极", en: "reference electrode" },
      { zh: "葡萄糖氧化酶", en: "glucose oxidase" },
    ],
    review: [
      { text: "酶外面那层膜叫什么", time: "00:09" },
      { text: "第五章，老师说考试一定会考", time: "00:27" },
    ],
  };
}
