import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// 在手机或模拟器上调试时，Tauri 会把电脑的局域网地址放进 TAURI_DEV_HOST，
// 手机要通过这个地址连到电脑上的开发服务器。
const host = process.env.TAURI_DEV_HOST;

export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host ? { protocol: "ws", host, port: 1421 } : undefined,
    watch: { ignored: ["**/src-tauri/**"] },
  },
});
