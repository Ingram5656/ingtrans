import React from "react";
import ReactDOM from "react-dom/client";
import "@fontsource/sora/400.css";
import "@fontsource/sora/600.css";
import "@fontsource/sora/700.css";
import "@fontsource/sora/800.css";
import "./styles.css";
import { isAndroid, isIOS } from "./lib/platform";

// 给不同系统套上一个类名，样式里按系统微调（比如安卓状态栏的留白）
document.documentElement.classList.add(isIOS() ? "is-ios" : isAndroid() ? "is-android" : "is-web");
import { App } from "./App";

// ingtrans 只有一个窗口，不用按窗口标签分界面
ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
