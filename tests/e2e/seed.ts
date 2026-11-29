// e2e 테스트용 데이터. 로컬 Supabase 에 운영자·주인 계정과 화보를 만들고, 끝나면 계정째 지운다.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import sharp from "sharp";

const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
const SECRET = process.env.SUPABASE_SECRET_KEY!;
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
export const PW = "e2e-pass-1234";
export const GUIDE = ["exposure", "pose", "extreme_diet", "comparison", "ai", "pledge"];

export type U = { id: string; email: string; c: SupabaseClient };

export function service() {
  if (!URL_ || !ANON || !SECRET) throw new Error(".env.local 이 없음. npm run db:start && npm run env:local 먼저.");
  return createClient(URL_, SECRET, opts);
}

export async function makeUser(tag: string, run: string, role: "admin" | "user" = "user"): Promise<U> {
  const admin = service();
  const email = `e2e-${tag}-${run}@example.com`;
  const { data, error } = await admin.auth.admin.createUser({ email, password: PW, email_confirm: true, user_metadata: { display_name: `e2e ${tag}` } });
  if (error) throw error;
  if (role === "admin") await admin.from("profiles").update({ role: "admin" }).eq("id", data.user.id);
  const c = createClient(URL_, ANON, opts);
  const s = await c.auth.signInWithPassword({ email, password: PW });
  if (s.error) throw s.error;
  return { id: data.user.id, email, c };
}

let jpeg: Buffer | null = null;
export async function createPictorial(u: U, title: string, extra: Record<string, unknown> = {}) {
  jpeg ??= await sharp({ create: { width: 40, height: 50, channels: 3, background: "#456" } }).jpeg().toBuffer();
  const id = crypto.randomUUID();
  const photos = [];
  for (let i = 0; i < 3; i++) {
    const pid = crypto.randomUUID();
    const prefix = `${u.id}/${id}/${pid}`;
    for (const f of ["original", "display.jpg", "thumb.jpg"]) {
      const { error } = await u.c.storage.from("photos").upload(`${prefix}/${f}`, jpeg, { contentType: "image/jpeg" });
      if (error) throw error;
    }
    photos.push({ id: pid, storage_path: prefix, width: 40, height: 50 });
  }
  const { error } = await u.c.rpc("create_pictorial", {
    p: { id, title, template: "cover", visibility: "private", blocks: [], photos, ...extra },
  });
  if (error) throw error;
  return id;
}

export async function row(id: string) {
  const { data } = await service().from("pictorials").select("visibility, review, hidden, editor_pick, reject_reason").eq("id", id).single();
  return data!;
}

/** 계정을 지우면 화보·사진 행도 같이 지워진다(cascade). 사진 파일은 테스트용 작은 파일이라 그대로 둔다. */
export async function cleanup(users: (U | undefined)[]) {
  const admin = service();
  for (const u of users) if (u) await admin.auth.admin.deleteUser(u.id);
}

export function anon() {
  return createClient(URL_, ANON, opts);
}

/** 운영자 M 으로 바로 승인 (DB 함수 직접 호출) */
export async function approve(M: U, id: string) {
  const { data } = await service().from("pictorials").select("content_hash").eq("id", id).single();
  const { error } = await M.c.rpc("admin_review", { p_pictorial: id, p_approve: true, p_checklist: GUIDE, p_reason: null, p_content_hash: data!.content_hash });
  if (error) throw error;
}
