// 로컬 Supabase 가 떠 있을 때 .env.local 을 만든다.
//   npm run env:local
// 이미 있는 .env.local 은 덮어쓰지 않는다 (--force 로 덮어씀).
import { execFileSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";

const force = process.argv.includes("--force");
if (existsSync(".env.local") && !force) {
  console.log(".env.local 이 이미 있음. 덮어쓰려면 npm run env:local -- --force");
  process.exit(0);
}

let status;
try {
  status = JSON.parse(execFileSync("npx", ["supabase", "status", "-o", "json"], { encoding: "utf8" }));
} catch {
  console.error("로컬 Supabase 가 안 떠 있음. 먼저 npm run db:start");
  process.exit(1);
}

const pick = (...keys) => keys.map((k) => status[k]).find(Boolean);
const lines = [
  "# npm run env:local 로 생성됨 (로컬 Supabase 전용 키)",
  `NEXT_PUBLIC_SUPABASE_URL=${pick("API_URL")}`,
  `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=${pick("PUBLISHABLE_KEY", "ANON_KEY")}`,
  `SUPABASE_SECRET_KEY=${pick("SECRET_KEY", "SERVICE_ROLE_KEY")}`,
  "NEXT_PUBLIC_SITE_URL=http://localhost:3000",
  "",
];
writeFileSync(".env.local", lines.join("\n"));
console.log(".env.local 생성함");
