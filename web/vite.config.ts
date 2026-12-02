import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    // 本地开发同源代理：/api 与 /ws 直连 kind Ingress，避免浏览器对 nip.io 走系统代理。
    proxy: {
      "/api": { target: "http://127.0.0.1" },
      "/ws": { target: "ws://127.0.0.1", ws: true },
    },
  },
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.{ts,tsx}"],
    setupFiles: ["./src/test/setup.ts"],
    coverage: {
      enabled: false,
      provider: "v8",
      reporter: ["text", "lcov"],
      // 不清理历史报告：本机安全策略会拦截批量删除，且报告目录已在 .gitignore 中。
      clean: false,
      include: ["src/**/*.{ts,tsx}"],
      exclude: [
        "src/**/*.test.{ts,tsx}",
        "src/test/**",
        "src/main.tsx",
        "src/codex/generated/**",
        "src/codex/schema/**",
      ],
      // 覆盖率门槛 80%：2026-12-02 补齐 WorkspaceEntry/OIDC/TaskSidebar 等测试后分支回到 80。
      thresholds: {
        lines: 80,
        functions: 80,
        branches: 80,
        statements: 80,
      },
    },
  },
});
