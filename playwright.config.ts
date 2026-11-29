import { loadEnv } from "vite";
import { defineConfig, devices } from "@playwright/test";

// e2e 는 로컬 Supabase(.env.local) + 앱 서버가 필요하다.
//   npm run db:start && npm run env:local && npm run test:e2e
// 이미 띄운 서버를 쓰려면 E2E_BASE_URL=http://localhost:3000 npm run test:e2e
Object.assign(process.env, { ...loadEnv("development", process.cwd(), ""), ...process.env });
const PORT = Number(process.env.E2E_PORT ?? 3107);
const baseURL = process.env.E2E_BASE_URL ?? `http://localhost:${PORT}`;

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: { baseURL, trace: "retain-on-failure", locale: "ko-KR" },
  projects: [
    { name: "phone", use: { ...devices["Pixel 7"], viewport: { width: 390, height: 844 } } },
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 900 } } },
    // 아이폰 Safari 와 같은 엔진(WebKit). 시스템 라이브러리가 없으면 E2E_WEBKIT=0 으로 끈다.
    ...(process.env.E2E_WEBKIT === "0"
      ? []
      : [
          {
            name: "iphone",
            use: {
              ...devices["iPhone 13"],
              viewport: { width: 390, height: 844 },
              launchOptions: process.env.E2E_WEBKIT_PATH ? { executablePath: process.env.E2E_WEBKIT_PATH } : {},
            },
          },
        ]),
  ],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : { command: `npx next dev -p ${PORT}`, url: baseURL, reuseExistingServer: true, timeout: 120_000 },
});
