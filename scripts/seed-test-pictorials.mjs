// 테스트 화보 시드. 운영자(관리자) 계정에 AI 생성 사진으로 만든 화보 5편을 넣는다.
//
//   npm run seed:test-pictorials -- --dir <이미지 폴더>            무엇을 할지 보여주기만 (기본)
//   npm run seed:test-pictorials -- --dir <이미지 폴더> --apply    만들기 (이미 있으면 지우고 다시 만듦)
//   npm run seed:test-pictorials -- --remove                       시드 화보와 Storage 객체 지우기
//   옵션: --owner <이메일>  운영자가 여러 명일 때 주인 지정 (한 명이면 생략 가능)
//
// 정책 (오너 결정 2026-11-29): AI 생성 사진은 테스트 목적으로, 관리자 계정에서만 올릴 수 있다.
// 그래서 주인이 관리자(profiles.role = 'admin')가 아니면 아무것도 하지 않는다.
//
// 앱과 같은 길로 만든다.
//   * 사진: src/lib/photos.ts 와 같은 sharp 설정으로 display.jpg(긴 변 1440) · thumb.jpg(480)만 올린다. 원본은 올리지 않는다.
//   * 화보: 주인 세션으로 create_pictorial RPC (초대코드가 있으면 같은 트랜잭션에서 소모 + 파트너 노출 동의).
//   * 초대코드: issue_invite_code RPC (운영자는 어느 파트너 코드든 발급 가능).
//   * 승인: 운영자 세션으로 admin_log_view → admin_required_guideline_keys → admin_review (내용 지문 확인).
//     그래서 approved_content_hash · approved_at · 감사 로그가 실제 심사와 같게 남는다.
//   * 에디터 픽: admin_set_pick RPC.
// 주인 세션은 service role 로 매직 링크 토큰을 만들어 바로 검증해서 얻는다 (메일은 보내지 않음). 끝나면 그 세션만 로그아웃한다.
//
// 시드 표시: 화보 id 와 사진 id 를 고정 UUID(아래 seedUuid, 이름 기반)로 만든다. 그래서 다시 돌리면 같은 id 를
// 지우고 다시 만들고(중복 없음), --remove 는 이 id 들만 지운다. 제목 등 화면에 보이는 곳에는 표시를 남기지 않는다.
//
// 접속 정보: .env.local (로컬) 또는 환경 변수 NEXT_PUBLIC_SUPABASE_URL · NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY · SUPABASE_SECRET_KEY.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";

// src/lib/photos.ts 와 같은 값 (단위 테스트가 확인)
export const BUCKET = "photos";
export const DISPLAY_LONG_EDGE = 1440;
export const THUMB_LONG_EDGE = 480;
export const SHARP_INPUT = { failOn: "error", limitInputPixels: 120_000_000 };
export const DISPLAY_JPEG = { quality: 80, mozjpeg: true };
export const THUMB_JPEG = { quality: 76, mozjpeg: true };

/** 이름 기반 고정 UUID (v5 모양). 같은 이름이면 언제나 같은 id. */
export function seedUuid(name) {
  const h = createHash("sha1").update(`baf-share/test-seed/${name}`).digest();
  h[6] = (h[6] & 0x0f) | 0x50;
  h[8] = (h[8] & 0x3f) | 0x80;
  const x = h.subarray(0, 16).toString("hex");
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20, 32)}`;
}

// ---------------------------------------------------------------------------
// 화보 5편. folder = --dir 아래 폴더, shots = 사진 순서(첫 장이 커버). 파일 이름은 NN-<shot>[-s<seed>].png
// ---------------------------------------------------------------------------
export const PICTORIALS = [
  {
    key: "barbell41",
    folder: "bafshare-p1-barbell41",
    shots: ["studio", "before", "squat", "seated", "window"],
    template: "cover",
    title: "마흔하나, 처음 들어본 바벨",
    subtitle: "체중계 숫자보다 바벨 무게가 먼저 늘었다",
    theme: "40대 이상 도전",
    period: "32주",
    pick: true,
    blocks: [
      {
        type: "metrics",
        rows: [
          { label: "스쿼트 1RM", before: "빈 봉 20kg", after: "62.5kg" },
          { label: "데드리프트 1RM", before: "30kg", after: "80kg" },
          { label: "플랭크", before: "40초", after: "3분 10초" },
          { label: "계단 5층", before: "쉬어서 올라감", after: "한 번에" },
          { label: "체지방률", before: "33%", after: "26%" },
        ],
      },
      {
        type: "log",
        text: [
          "주 3회 전신 루틴 (월·수·토, 회당 60분)",
          "월: 스쿼트 5x5, 벤치프레스, 랫풀다운",
          "수: 데드리프트, 오버헤드프레스, 케이블 로우",
          "토: 런지, 힙힌지 연습, 코어 20분",
          "식단: 끼니마다 단백질 손바닥 하나, 저녁 밥은 반 공기",
          "잠: 11시 전에 잔 다음 날 기록이 좋았음",
        ].join("\n"),
      },
      {
        type: "qa",
        items: [
          { q: "시작한 계기는?", a: "건강검진에서 근육량이 또래 평균보다 낮다는 말을 들었어요. 유산소만 하던 저한테 트레이너가 바벨을 권했고, 빈 봉부터 시작했어요." },
          { q: "가장 힘들었던 순간은?", a: "석 달째 스쿼트가 45kg에서 안 올라갈 때요. 무게를 내리고 자세부터 다시 잡았더니 한 달 뒤에 넘었어요." },
          { q: "다음 목표는?", a: "데드리프트 100kg, 그리고 쉰 살에도 이 루틴을 그대로 하고 있는 것." },
        ],
      },
      {
        type: "text",
        title: "빈 봉 20kg의 무게",
        body: [
          "처음 바벨을 어깨에 얹었을 때 20kg이 이렇게 무거운 줄 몰랐어요.",
          "그날 기록장에 '빈 봉, 5회, 무서움'이라고 적었어요. 지금은 그 줄을 보면 웃음이 나요.",
          "몸이 바뀐 것도 좋지만, 무거운 걸 들 수 있다는 감각이 일상을 바꿨어요. 장바구니도, 아이 짐도 이제 가벼워요.",
        ].join("\n"),
      },
    ],
  },
  {
    key: "postpartum14",
    folder: "bafshare-p2-postpartum",
    shots: ["standing", "before", "plank", "stroller", "smile"],
    template: "docu",
    title: "14개월, 다시 내 몸으로",
    subtitle: "유모차를 밀며 걷던 길에서 시작한 회복",
    theme: "출산 후 회복",
    period: "14개월",
    pick: true,
    blocks: [
      {
        type: "metrics",
        rows: [
          { label: "플랭크", before: "15초", after: "2분" },
          { label: "복직근 이개", before: "손가락 2개", after: "손가락 1개 미만" },
          { label: "5km 걷기", before: "58분", after: "41분" },
          { label: "맨몸 스쿼트", before: "10회", after: "50회" },
          { label: "수면 시간", before: "4시간", after: "6시간 30분" },
          { label: "체지방률", before: "34%", after: "27%" },
        ],
      },
      {
        type: "log",
        text: [
          "산후 6개월까지: 재활 PT 상담 후 호흡·골반저근 운동만",
          "7~9개월: 유모차 걷기 하루 40분, 브릿지·버드독",
          "10~12개월: 주 2회 필라테스, 플랭크 10초씩 늘리기",
          "13~14개월: 맨몸 스쿼트·런지 추가, 주 3회 30분",
          "식단: 수유 끝날 때까지 굶지 않기, 간식은 그릭요거트와 견과",
        ].join("\n"),
      },
      {
        type: "qa",
        items: [
          { q: "시작한 계기는?", a: "아이를 안고 일어설 때 허리가 먼저 아팠어요. 예뻐지려는 것보다 아이를 오래 안아 주고 싶어서 시작했어요." },
          { q: "식단은 어떻게 했나요?", a: "수유 중이라 양은 줄이지 않았어요. 끼니를 거르지 않는 것, 단백질을 먼저 먹는 것 두 가지만 지켰어요." },
          { q: "촬영 후 달라진 것은?", a: "거울 앞에서 '예전 몸'을 찾지 않게 됐어요. 지금 몸이 할 수 있는 걸 세는 쪽으로 바뀌었어요." },
        ],
      },
      { type: "quote", body: "빨리 돌아가는 것보다 다치지 않고 돌아가는 게 목표였어요." },
    ],
  },
  {
    key: "muscle25",
    folder: "bafshare-p3-muscle20",
    shots: ["studio", "before", "cable", "run", "bw"],
    template: "gallery",
    title: "스물다섯, 처음 찍는 몸",
    subtitle: "분할 루틴 1년, 무리하지 않은 마지막 4주",
    theme: "첫 바디프로필",
    period: "12개월",
    pick: false,
    blocks: [
      {
        type: "metrics",
        rows: [
          { label: "벤치프레스 1RM", before: "50kg", after: "95kg" },
          { label: "스쿼트 1RM", before: "60kg", after: "130kg" },
          { label: "턱걸이", before: "2개", after: "14개" },
          { label: "체중", before: "63kg", after: "72kg" },
          { label: "체지방률", before: "17%", after: "11%" },
          { label: "수면 시간", before: "5시간", after: "7시간 30분" },
        ],
      },
      {
        type: "log",
        text: [
          "4분할 주 5회: 가슴·삼두 / 등·이두 / 하체 / 어깨·코어 / 약점 부위",
          "세트마다 두세 개 남기고 끝내기 (RPE 8 안쪽)",
          "단백질: 체중 1kg당 1.6~2g, 하루 네 끼로 나눠서",
          "수면: 7시간 이상, 자정 전 취침",
          "마지막 4주: 하루 300kcal씩만 줄이고 유산소 20분 추가",
          "촬영 전날·당일도 물은 평소대로 (수분 빼기 안 함)",
        ].join("\n"),
      },
      {
        type: "qa",
        items: [
          { q: "식단은 어떻게 했나요?", a: "탄수화물을 끊지 않았어요. 촬영 직전에 물과 소금을 확 줄이는 방법도 들었지만, 어지럽고 위험하다고 해서 하지 않았어요. 사진은 조금 덜 선명해도 괜찮다고 생각했어요." },
          { q: "가장 힘들었던 순간은?", a: "친구들 약속이 많은 연말이요. 술자리는 줄이되 빠지지는 않았고, 다음 날 루틴을 그대로 했어요." },
          { q: "다음 목표는?", a: "촬영 뒤에도 체중을 천천히 되돌리면서 스쿼트 150kg." },
        ],
      },
    ],
  },
  {
    key: "office30min",
    folder: "bafshare-p4-office30",
    shots: ["studio", "before", "bag", "night", "row"],
    template: "cover",
    title: "퇴근 후 30분",
    subtitle: "야근 없는 날만 하자고 시작한 11개월",
    theme: "직장인 루틴",
    period: "11개월",
    pick: false,
    blocks: [
      {
        type: "metrics",
        rows: [
          { label: "스쿼트 1RM", before: "40kg", after: "100kg" },
          { label: "덤벨 로우", before: "12kg x 10", after: "30kg x 10" },
          { label: "5km 달리기", before: "34분", after: "25분 40초" },
          { label: "허리둘레", before: "88cm", after: "79cm" },
          { label: "체지방률", before: "25%", after: "16%" },
        ],
      },
      {
        type: "log",
        text: [
          "평일 19:10 회사 앞 헬스장 도착, 딱 30분",
          "월: 스쿼트·런지 / 화: 덤벨 로우·랫풀다운 / 목: 벤치·숄더프레스 / 금: 인터벌 러닝 20분",
          "주말: 둘 중 하루 강변 5km",
          "점심: 회사 식당에서 밥 2/3, 단백질 반찬 두 번",
          "회식 날은 쉬는 날로 치고 다음 날 다시",
        ].join("\n"),
      },
      {
        type: "qa",
        items: [
          { q: "시작한 계기는?", a: "입사 3년 만에 허리둘레가 6cm 늘었어요. 시간이 없다는 핑계를 없애려고 '30분만'으로 정했어요." },
          { q: "가장 힘들었던 순간은?", a: "분기 마감 2주 동안 한 번도 못 갔을 때요. 다시 가는 첫날이 제일 어려웠는데, 30분이라서 다시 갈 수 있었어요." },
        ],
      },
    ],
  },
  {
    key: "fitness26",
    folder: "bafshare-p5-fitness26",
    shots: ["studio", "before", "squat", "stairs", "window"],
    template: "docu",
    title: "스물여섯, 건강하게 찍은 첫 화보",
    subtitle: "굶지 않고, 무리하지 않고, 16주",
    theme: "첫 바디프로필",
    period: "16주",
    pick: false,
    partner: "lumen",
    blocks: [
      {
        type: "metrics",
        rows: [
          { label: "힙 쓰러스트", before: "40kg x 8", after: "100kg x 8" },
          { label: "고블릿 스쿼트", before: "8kg x 10", after: "24kg x 10" },
          { label: "5km 달리기", before: "38분", after: "29분" },
          { label: "공원 계단 왕복", before: "2회", after: "6회" },
          { label: "체지방률", before: "29%", after: "22%" },
          { label: "생리 주기", before: "28일", after: "28일 (유지)" },
        ],
      },
      {
        type: "log",
        text: [
          "주 4회, 회당 60분: 하체 2 · 상체 1 · 전신 1",
          "하체 날: 힙 쓰러스트 4x8, 고블릿 스쿼트, 루마니안 데드리프트",
          "주말: 공원 계단 오르기 20분",
          "밀프렙 (일요일 2시간): 닭가슴살·연어, 현미밥, 구운 채소 4일치",
          "하루 세 끼 + 간식 한 번, 탄수화물은 끊지 않음",
        ].join("\n"),
      },
      {
        type: "qa",
        items: [
          { q: "식단은 어떻게 했나요?", a: "일요일에 나흘치를 만들어 두고, 나머지 사흘은 밖에서 먹되 단백질부터 골랐어요. 칼로리는 하루 200~300kcal만 줄였어요." },
          { q: "촬영 후 달라진 것은?", a: "몸무게보다 기록을 보게 됐어요. 힙 쓰러스트 100kg은 사진보다 더 자랑하고 싶은 숫자예요." },
          { q: "다음 목표는?", a: "하프 마라톤 완주. 촬영 때 몸을 유지하는 것보다 계속 운동하는 사람으로 남는 게 목표예요." },
        ],
      },
      {
        type: "text",
        title: "건강하게 준비한다는 것",
        body: [
          "코치와 처음 정한 규칙은 세 가지였어요. 굶지 않기, 물 줄이지 않기, 생리 주기가 흔들리면 바로 멈추기.",
          "16주 동안 주기는 한 번도 밀리지 않았고, 촬영 당일에도 아침을 먹고 갔어요.",
          "사진 속 몸은 그날 하루의 몸이 아니라 16주 동안 지켜 온 생활이라고 생각해요.",
        ].join("\n"),
      },
    ],
  },
];

// ---------------------------------------------------------------------------
// 실행
// ---------------------------------------------------------------------------
const IMAGE_RE = (shot) => new RegExp(`^\\d{2}-${shot}(-s\\d+)?\\.(png|jpe?g|webp)$`, "i");

/** 폴더에서 shots 순서대로 사진 파일을 찾는다. 빠진 사진은 건너뛰고 경고, 한 장에 여러 파일이면 오류. */
export function findPhotos(dir, pic) {
  const folder = join(dir, pic.folder);
  const names = existsSync(folder) ? readdirSync(folder) : [];
  const found = [];
  const missing = [];
  for (const shot of pic.shots) {
    const hits = names.filter((n) => IMAGE_RE(shot).test(n));
    if (hits.length > 1) throw new Error(`${pic.folder}: '${shot}' 사진이 여러 개 (${hits.join(", ")}). 하나만 남겨주세요.`);
    if (hits.length) found.push({ shot, file: join(folder, hits[0]) });
    else missing.push(shot);
  }
  return { found, missing };
}

function loadDotEnv(path) {
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

const die = (msg) => {
  console.error(msg);
  process.exit(1);
};

async function main() {
  const { values } = parseArgs({
    options: {
      dir: { type: "string" },
      apply: { type: "boolean", default: false },
      remove: { type: "boolean", default: false },
      owner: { type: "string" },
    },
  });
  if (!values.remove && !values.dir) {
    die("사용법: npm run seed:test-pictorials -- --dir <이미지 폴더> [--apply] [--owner <이메일>]\n        npm run seed:test-pictorials -- --remove [--owner <이메일>]");
  }

  loadDotEnv(".env.local");
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!url || !anonKey || !secret) {
    die("NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY / SUPABASE_SECRET_KEY 가 없음. 로컬이면 npm run env:local 먼저.");
  }
  console.log(`대상: ${new URL(url).host}`);

  // 사진 먼저 확인 (접속 전에 실수를 잡는다)
  const plan = [];
  if (!values.remove) {
    const dir = resolve(values.dir);
    for (const pic of PICTORIALS) {
      const { found, missing } = findPhotos(dir, pic);
      if (found.length < 3) die(`${pic.folder}: 사진이 ${found.length}장뿐 (3장 이상 필요). 빠진 컷: ${missing.join(", ")}`);
      if (missing.length) console.warn(`  주의: ${pic.folder} 에서 빠진 컷 ${missing.join(", ")} (나머지 ${found.length}장으로 만듦)`);
      plan.push({ pic, photos: found });
    }
  }

  const { createClient } = await import("@supabase/supabase-js");
  const opts = { auth: { persistSession: false, autoRefreshToken: false } };
  const admin = createClient(url, secret, opts);

  // 주인 = 운영자 계정
  const { data: admins, error: aErr } = await admin.from("profiles").select("id").eq("role", "admin");
  if (aErr) die(`운영자 목록을 읽지 못함: ${aErr.message}`);
  const adminIds = new Set((admins ?? []).map((a) => a.id));
  let owner = null;
  const wanted = values.owner?.trim().toLowerCase();
  for (let page = 1; page < 50 && !owner; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) die(`계정 목록을 읽지 못함: ${error.message}`);
    const hit = wanted
      ? data.users.find((u) => u.email?.toLowerCase() === wanted)
      : adminIds.size === 1
        ? data.users.find((u) => adminIds.has(u.id))
        : null;
    if (hit) owner = hit;
    if (data.users.length < 200) break;
  }
  if (!wanted && adminIds.size !== 1) die(`운영자 계정이 ${adminIds.size}명. --owner <이메일> 로 지정해 주세요.`);
  if (!owner) die(`계정을 찾지 못함: ${wanted ?? "(운영자)"}`);
  if (!adminIds.has(owner.id)) die(`${owner.email} 은 운영자가 아님. AI 생성 사진은 운영자 계정에만 올릴 수 있음 (2026-11-29 정책).`);
  console.log(`주인: ${owner.email} (운영자)`);

  const ids = PICTORIALS.map((p) => seedUuid(p.key));
  const { data: existing } = await admin.from("pictorials").select("id, owner_id, title").in("id", ids);
  for (const e of existing ?? []) {
    if (e.owner_id !== owner.id) die(`시드 id ${e.id} 를 다른 계정이 쓰고 있음. 멈춤.`);
  }

  if (!values.apply && !values.remove) {
    console.log("\n[미리 보기] --apply 를 붙이면 아래대로 만듦 (이미 있는 시드 화보는 지우고 다시 만듦)");
    for (const { pic, photos } of plan) {
      const has = (existing ?? []).some((e) => e.id === seedUuid(pic.key));
      console.log(`  ${has ? "교체" : "새로"}  ${pic.title}  [${pic.template} · ${pic.theme}${pic.pick ? " · 에디터 픽" : ""}${pic.partner ? ` · 파트너 ${pic.partner}` : ""}]  사진 ${photos.length}장`);
    }
    return;
  }

  // 주인 세션: 매직 링크 토큰을 만들어 바로 검증 (메일 발송 없음)
  const user = createClient(url, anonKey, opts);
  const link = await admin.auth.admin.generateLink({ type: "magiclink", email: owner.email });
  if (link.error) die(`세션 토큰을 만들지 못함: ${link.error.message}`);
  const v = await user.auth.verifyOtp({ type: "magiclink", token_hash: link.data.properties.hashed_token });
  if (v.error || v.data.user?.id !== owner.id) die(`주인 세션을 열지 못함: ${v.error?.message ?? "다른 계정"}`);

  try {
    // 지우기 (교체할 때도 먼저 지운다)
    const removed = [];
    for (const pic of PICTORIALS) {
      const t = await removeOne(admin, user, owner.id, pic);
      if (t) removed.push(t);
    }
    if (removed.length) console.log(`지움: ${removed.join(" / ")}`);
    if (values.remove) {
      if (!removed.length) console.log("지울 시드 화보 없음.");
      return;
    }

    const sharp = (await import("sharp")).default;
    for (const { pic, photos } of plan) await createOne(user, sharp, owner.id, pic, photos);
    console.log("\n완료.");
  } finally {
    await user.auth.signOut({ scope: "local" });
  }
}

/** 시드 화보 하나를 앱의 삭제 순서대로 지운다: 초대코드 → 화보 행(사진 행·공유 링크 cascade) → Storage 객체. */
async function removeOne(admin, user, ownerId, pic) {
  const id = seedUuid(pic.key);
  const { data: row } = await user.from("pictorials").select("id, title").eq("id", id).eq("owner_id", ownerId).maybeSingle();
  if (row) {
    // 이 화보에 쓴 초대코드는 시드가 발급한 것이라 같이 지운다 (다시 돌릴 때 쓴 코드가 쌓이지 않게)
    const c = await admin.from("invite_codes").delete().eq("pictorial_id", id);
    if (c.error) throw new Error(`초대코드를 지우지 못함: ${c.error.message}`);
    const d = await user.from("pictorials").delete().eq("id", id);
    if (d.error) throw new Error(`화보를 지우지 못함 (${row.title}): ${d.error.message}`);
  }
  // 폴더에 남은 객체 모두 (사진 행에 없던 것, 반쯤 올라간 것까지)
  const base = `${ownerId}/${id}`;
  const { data: folders } = await user.storage.from(BUCKET).list(base, { limit: 1000 });
  const paths = [];
  for (const f of folders ?? []) {
    const { data: files } = await user.storage.from(BUCKET).list(`${base}/${f.name}`, { limit: 100 });
    for (const x of files ?? []) paths.push(`${base}/${f.name}/${x.name}`);
  }
  if (paths.length) {
    const rm = await user.storage.from(BUCKET).remove(paths);
    if (rm.error) throw new Error(`Storage 객체를 지우지 못함 (${base}): ${rm.error.message}`);
  }
  return row ? row.title : paths.length ? `${pic.key} (남은 파일 ${paths.length}개)` : null;
}

async function createOne(user, sharp, ownerId, pic, photos) {
  const id = seedUuid(pic.key);
  const up = [];
  for (const ph of photos) {
    const photoId = seedUuid(`${pic.key}/photo/${ph.shot}`);
    const prefix = `${ownerId}/${id}/${photoId}`;
    const base = sharp(readFileSync(ph.file), SHARP_INPUT).rotate();
    const display = await base
      .clone()
      .resize(DISPLAY_LONG_EDGE, DISPLAY_LONG_EDGE, { fit: "inside", withoutEnlargement: true })
      .jpeg(DISPLAY_JPEG)
      .toBuffer({ resolveWithObject: true });
    const thumb = await base
      .clone()
      .resize(THUMB_LONG_EDGE, THUMB_LONG_EDGE, { fit: "inside", withoutEnlargement: true })
      .jpeg(THUMB_JPEG)
      .toBuffer();
    for (const [name, data] of [["display.jpg", display.data], ["thumb.jpg", thumb]]) {
      const r = await user.storage.from(BUCKET).upload(`${prefix}/${name}`, data, { contentType: "image/jpeg", upsert: true });
      if (r.error) throw new Error(`사진을 올리지 못함 (${ph.file}): ${r.error.message}`);
    }
    up.push({ id: photoId, storage_path: prefix, width: display.info.width, height: display.info.height });
  }

  let inviteCode = null;
  if (pic.partner) {
    const { data: pt } = await user.from("partners").select("id").eq("slug", pic.partner).maybeSingle();
    if (!pt) throw new Error(`파트너를 찾지 못함: ${pic.partner}`);
    const c = await user.rpc("issue_invite_code", { p_partner: pt.id });
    if (c.error) throw new Error(`초대코드를 발급하지 못함: ${c.error.message}`);
    inviteCode = c.data;
  }

  const created = await user.rpc("create_pictorial", {
    p: {
      id,
      title: pic.title,
      subtitle: pic.subtitle,
      theme: pic.theme,
      period: pic.period,
      template: pic.template,
      visibility: "public",
      blocks: pic.blocks,
      series_prev_id: null,
      invite_code: inviteCode,
      partner_consent: Boolean(pic.partner),
      photos: up,
    },
  });
  if (created.error) throw new Error(`화보를 만들지 못함 (${pic.title}): ${created.error.message}`);

  // 운영자 심사: 상세 화면을 연 것처럼 열람 기록 → 필요한 체크리스트 → 본 내용 지문으로 승인
  const viewed = await user.rpc("admin_log_view", { p_pictorial: id });
  if (viewed.error) throw new Error(`열람 기록 실패: ${viewed.error.message}`);
  const { data: row, error: rErr } = await user.from("pictorials").select("content_hash").eq("id", id).single();
  if (rErr) throw new Error(`화보를 다시 읽지 못함: ${rErr.message}`);
  const keys = await user.rpc("admin_required_guideline_keys", { p_pictorial: id });
  if (keys.error) throw new Error(`체크리스트를 읽지 못함: ${keys.error.message}`);
  const rv = await user.rpc("admin_review", {
    p_pictorial: id,
    p_approve: true,
    p_checklist: keys.data,
    p_reason: null,
    p_content_hash: row.content_hash,
  });
  if (rv.error) throw new Error(`승인하지 못함 (${pic.title}): ${rv.error.message}`);
  if (pic.pick) {
    const pk = await user.rpc("admin_set_pick", { p_pictorial: id, p_pick: true });
    if (pk.error) throw new Error(`에디터 픽 실패: ${pk.error.message}`);
  }
  console.log(
    `만듦: ${pic.title}  [${pic.template} · ${pic.theme}${pic.pick ? " · 에디터 픽" : ""}${inviteCode ? ` · ${pic.partner} 초대코드 ${inviteCode}` : ""}]  /p/${id}`,
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((e) => die(e instanceof Error ? e.message : String(e)));
}
