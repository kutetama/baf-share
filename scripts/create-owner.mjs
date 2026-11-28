// 오너 계정 만들기. 파일럿 동안 가입은 닫혀 있어서(enable_signup = false) 계정은 이 스크립트로만 만든다.
//
//   npm run owner:create -- --email me@example.com --name 보스
//
// 비밀번호는 화면에서 묻는다(셸 기록에 남지 않게). 자동화할 때만 OWNER_PASSWORD 환경 변수로 넘긴다.
// 접속 정보는 .env.local (로컬) 또는 환경 변수(클라우드)의 NEXT_PUBLIC_SUPABASE_URL · SUPABASE_SECRET_KEY 를 쓴다.
// service role(비밀 키)로 Auth 관리 API 를 부르므로 가입이 닫혀 있어도 만들 수 있고, 메일 확인도 건너뛴다.
import { existsSync, readFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { parseArgs } from "node:util";
import { createClient } from "@supabase/supabase-js";

function loadDotEnv(path) {
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

function askHidden(question) {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (s) => {
      // 입력한 글자는 화면에 찍지 않는다
      if (s.includes(question)) rl.output.write(s);
    };
    rl.question(question, (answer) => {
      rl.close();
      process.stdout.write("\n");
      resolve(answer);
    });
  });
}

loadDotEnv(".env.local");

const { values } = parseArgs({
  options: { email: { type: "string" }, name: { type: "string", default: "" } },
});
const email = (values.email ?? "").trim().toLowerCase();
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.error("사용법: npm run owner:create -- --email me@example.com [--name 이름]");
  process.exit(1);
}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;
if (!url || !key) {
  console.error("NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SECRET_KEY 가 없음. 로컬이면 npm run env:local 먼저.");
  process.exit(1);
}

const password = process.env.OWNER_PASSWORD ?? (await askHidden("비밀번호 (8자 이상): "));
if (password.length < 8) {
  console.error("비밀번호는 8자 이상이어야 함.");
  process.exit(1);
}

const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const { data, error } = await admin.auth.admin.createUser({
  email,
  password,
  email_confirm: true,
  user_metadata: { display_name: values.name.trim().slice(0, 30) },
});
if (error) {
  if (/already/i.test(error.message)) {
    console.error(`이미 있는 계정: ${email}. 비밀번호를 바꾸려면 Studio(로컬) 또는 대시보드 Authentication → Users 에서.`);
  } else {
    console.error("계정을 만들지 못함:", error.message);
  }
  process.exit(1);
}

console.log(`오너 계정을 만들었음: ${email} (${data.user.id})`);
