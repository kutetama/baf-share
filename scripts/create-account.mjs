// 계정 만들기. 파일럿 동안 가입은 닫혀 있어서(enable_signup = false) 계정은 이 스크립트(또는 대시보드)로만 만든다.
//
//   npm run owner:create -- --email me@example.com --name 보스            오너 = 운영자(role admin)
//   npm run partner:create -- --email studio@example.com --partner lumen  파트너 계정 (파트너 화면에서 문의·초대코드)
//
// 이미 있는 계정이면 새로 만들지 않고 역할(운영자)·파트너 소속만 더한다. 비밀번호도 묻지 않는다.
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
  options: {
    email: { type: "string" },
    name: { type: "string", default: "" },
    admin: { type: "boolean", default: false },
    partner: { type: "string" },
  },
});
const email = (values.email ?? "").trim().toLowerCase();
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || (!values.admin && !values.partner)) {
  console.error("사용법: npm run owner:create -- --email me@example.com [--name 이름]");
  console.error("        npm run partner:create -- --email studio@example.com --partner <파트너 slug> [--name 이름]");
  process.exit(1);
}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;
if (!url || !key) {
  console.error("NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SECRET_KEY 가 없음. 로컬이면 npm run env:local 먼저.");
  process.exit(1);
}

const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

let partnerId = null;
if (values.partner) {
  const { data: pt } = await admin.from("partners").select("id, name").eq("slug", values.partner).maybeSingle();
  if (!pt) {
    console.error(`파트너를 찾지 못함: ${values.partner} (partners.slug)`);
    process.exit(1);
  }
  partnerId = pt.id;
}

// 이미 있는 계정인지 (Auth 관리 API 에 이메일 검색이 없어 페이지를 넘기며 찾는다)
async function findUser() {
  for (let page = 1; page < 50; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    const u = data.users.find((x) => x.email?.toLowerCase() === email);
    if (u || data.users.length < 200) return u ?? null;
  }
  return null;
}

let user = await findUser();
if (user) {
  console.log(`이미 있는 계정: ${email}. 역할·소속만 더함. (비밀번호는 Studio·대시보드 Authentication → Users 에서)`);
} else {
  const password = process.env.OWNER_PASSWORD ?? (await askHidden("비밀번호 (8자 이상): "));
  if (password.length < 8) {
    console.error("비밀번호는 8자 이상이어야 함.");
    process.exit(1);
  }
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { display_name: values.name.trim().slice(0, 30) },
  });
  if (error) {
    console.error("계정을 만들지 못함:", error.message);
    process.exit(1);
  }
  user = data.user;
  console.log(`계정을 만들었음: ${email} (${user.id})`);
}

if (values.admin) {
  const { error } = await admin.from("profiles").update({ role: "admin" }).eq("id", user.id);
  if (error) {
    console.error("운영자 역할을 주지 못함:", error.message);
    process.exit(1);
  }
  console.log("운영자(role admin)로 지정함. 아래 탭에 '운영'이 보임.");
}
if (partnerId) {
  const { error } = await admin.from("partner_members").upsert({ partner_id: partnerId, user_id: user.id });
  if (error) {
    console.error("파트너 소속을 더하지 못함:", error.message);
    process.exit(1);
  }
  console.log(`파트너 ${values.partner} 소속으로 더함. 아래 탭에 '파트너'가 보임.`);
}
