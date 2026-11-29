// 남아 있는 사진 원본(photos/{owner}/{pictorial}/{photo}/original) 정리. 한 번 돌리는 정리용.
// 이제 원본은 축소본을 만든 직후 지우지만, 그 전에 올린 사진은 원본이 남아 있다 (무료 플랜 Storage 1GB).
//
//   npm run storage:drop-originals -- --dry-run    지울 대상과 용량만 센다 (기본)
//   npm run storage:drop-originals -- --apply      실제로 지운다
//
// 같은 폴더에 display.jpg 와 thumb.jpg 가 둘 다 있는 원본만 지운다. 축소본이 없는 원본(업로드 도중 이탈 등)은
// 세기만 하고 건드리지 않는다.
// 접속 정보는 .env.local (로컬) 또는 환경 변수(클라우드)의 NEXT_PUBLIC_SUPABASE_URL · SUPABASE_SECRET_KEY 를 쓴다.
// service role(비밀 키)이라 RLS(만들어진 화보 파일 잠금)를 거치지 않는다.
import { existsSync, readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { createClient } from "@supabase/supabase-js";

function loadDotEnv(path) {
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

const { values } = parseArgs({
  options: { "dry-run": { type: "boolean" }, apply: { type: "boolean" } },
});
if (values.apply && values["dry-run"]) {
  console.error("--dry-run 과 --apply 중 하나만 주세요.");
  process.exit(2);
}
const apply = Boolean(values.apply);

loadDotEnv(".env.local");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;
if (!url || !key) {
  console.error("NEXT_PUBLIC_SUPABASE_URL · SUPABASE_SECRET_KEY 가 필요함 (.env.local 또는 환경 변수).");
  process.exit(1);
}

const BUCKET = "photos";
const PAGE = 1000;
const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const storage = supabase.storage.from(BUCKET);

/** 한 폴더의 항목을 끝까지 읽는다 (list 는 하위 폴더까지 내려가지 않음). 폴더는 id 가 null. */
async function listAll(prefix) {
  const out = [];
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await storage.list(prefix, { limit: PAGE, offset, sortBy: { column: "name", order: "asc" } });
    if (error) throw new Error(`list ${prefix || "/"}: ${error.message}`);
    out.push(...data);
    if (data.length < PAGE) return out;
  }
}
const folders = (items) => items.filter((o) => o.id === null).map((o) => o.name);

const mb = (n) => `${(n / 1024 / 1024).toFixed(1)} MB`;
const drop = []; // { path, size }
const keep = []; // 축소본이 없어 건드리지 않는 원본
let photoFolders = 0;

for (const owner of folders(await listAll(""))) {
  for (const pictorial of folders(await listAll(owner))) {
    for (const photo of folders(await listAll(`${owner}/${pictorial}`))) {
      photoFolders++;
      const prefix = `${owner}/${pictorial}/${photo}`;
      const files = new Map((await listAll(prefix)).filter((o) => o.id !== null).map((o) => [o.name, o]));
      const orig = files.get("original");
      if (!orig) continue;
      const item = { path: `${prefix}/original`, size: Number(orig.metadata?.size ?? 0) };
      (files.has("display.jpg") && files.has("thumb.jpg") ? drop : keep).push(item);
    }
  }
}

const sum = (a) => a.reduce((n, x) => n + x.size, 0);
console.log(`대상: ${url}`);
console.log(`사진 폴더 ${photoFolders}개`);
console.log(`지울 원본 (축소본·썸네일 있음): ${drop.length}개, ${mb(sum(drop))}`);
console.log(`건드리지 않는 원본 (축소본 없음): ${keep.length}개, ${mb(sum(keep))}`);
for (const x of keep) console.log(`  남김 ${x.path} (${mb(x.size)})`);

if (!apply) {
  console.log("--dry-run: 아무것도 지우지 않음. 지우려면 --apply");
  process.exit(0);
}

let removed = 0;
let failed = 0;
for (let i = 0; i < drop.length; i += 100) {
  const batch = drop.slice(i, i + 100).map((x) => x.path);
  const { data, error } = await storage.remove(batch);
  if (error) {
    failed += batch.length;
    console.error(`삭제 실패 (${batch.length}개): ${error.message}`);
    continue;
  }
  removed += data.length;
}
console.log(`--apply: 원본 ${removed}개 지움${failed ? `, ${failed}개 실패` : ""}.`);
process.exit(failed ? 1 : 0);
