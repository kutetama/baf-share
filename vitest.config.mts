import { fileURLToPath } from "node:url";
import { loadEnv } from "vite";
import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig(({ mode }) => ({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    environment: "node",
    // tests/e2e 는 Playwright 가 돌린다 (npm run test:e2e)
    exclude: [...configDefaults.exclude, "tests/e2e/**"],
    // tests/db 는 로컬 Supabase 가 필요하다 (.env.local 의 키를 읽음)
    env: loadEnv(mode, process.cwd(), ""),
    testTimeout: 30_000,
    hookTimeout: 60_000,
    fileParallelism: false,
  },
}));
