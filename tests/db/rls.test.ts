// RLS·Storage·RPC 통합 테스트. 로컬 Supabase 가 떠 있어야 한다 (npm run db:start && npm run env:local).
//   npm run test:db
// 사용자 A(주인), B(남), 익명(anon) 세 시점에서 같은 데이터를 확인한다.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
const SECRET = process.env.SUPABASE_SECRET_KEY!;
const ready = Boolean(URL_ && ANON && SECRET);

const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = ready ? createClient(URL_, SECRET, opts) : (null as unknown as SupabaseClient);
const anon = ready ? createClient(URL_, ANON, opts) : (null as unknown as SupabaseClient);

const run = Date.now().toString(36);
const PW = "test-pass-1234";
type U = { id: string; c: SupabaseClient };

async function makeUser(tag: string, name: string): Promise<U> {
  const email = `${tag}-${run}@example.com`;
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password: PW,
    email_confirm: true,
    user_metadata: { display_name: name },
  });
  if (error) throw error;
  const c = createClient(URL_, ANON, opts);
  const s = await c.auth.signInWithPassword({ email, password: PW });
  if (s.error) throw s.error;
  return { id: data.user.id, c };
}

let jpeg: Buffer;
const uuid = () => crypto.randomUUID();

/** 사진 n장을 올리고(원본 + 축소본) create_pictorial 용 photos 배열을 돌려준다 */
async function uploadPhotos(u: U, pid: string, n: number) {
  const photos = [];
  for (let i = 0; i < n; i++) {
    const id = uuid();
    const prefix = `${u.id}/${pid}/${id}`;
    for (const f of ["original", "display.jpg", "thumb.jpg"]) {
      const { error } = await u.c.storage.from("photos").upload(`${prefix}/${f}`, jpeg, { contentType: "image/jpeg" });
      if (error) throw error;
    }
    photos.push({ id, storage_path: prefix, width: 8, height: 10 });
  }
  return photos;
}

async function createPictorial(u: U, extra: Record<string, unknown> = {}) {
  const id = uuid();
  const photos = await uploadPhotos(u, id, 3);
  const { data, error } = await u.c.rpc("create_pictorial", {
    p: { id, title: "테스트 화보", template: "cover", visibility: "private", blocks: [], photos, ...extra },
  });
  return { id, photos, data, error };
}

describe.skipIf(!ready)("RLS · Storage · RPC", () => {
  let A: U, B: U;
  let pid: string;
  let prefix: string;

  beforeAll(async () => {
    jpeg = await sharp({ create: { width: 8, height: 10, channels: 3, background: "#456" } }).jpeg().toBuffer();
    [A, B] = await Promise.all([makeUser("a", "주인"), makeUser("b", "남")]);
    const r = await createPictorial(A);
    expect(r.error).toBeNull();
    pid = r.id;
    prefix = r.photos[0].storage_path;
  });

  afterAll(async () => {
    if (!ready) return;
    for (const u of [A, B]) if (u) await admin.auth.admin.deleteUser(u.id);
  });

  describe("비공개 화보", () => {
    it("주인은 읽는다", async () => {
      const { data } = await A.c.from("pictorials").select("id").eq("id", pid);
      expect(data).toHaveLength(1);
    });
    it("남과 익명은 화보·사진 행을 못 읽는다", async () => {
      for (const c of [B.c, anon]) {
        expect((await c.from("pictorials").select("id").eq("id", pid)).data).toEqual([]);
        expect((await c.from("pictorial_photos").select("id").eq("pictorial_id", pid)).data).toEqual([]);
      }
    });
    it("남은 수정·삭제 못 한다 (0행)", async () => {
      await B.c.from("pictorials").update({ title: "탈취" }).eq("id", pid);
      await B.c.from("pictorials").delete().eq("id", pid);
      const { data } = await admin.from("pictorials").select("title").eq("id", pid).single();
      expect(data!.title).toBe("테스트 화보");
    });
    it("남·익명은 축소본 서명 URL 을 못 만든다", async () => {
      for (const c of [B.c, anon]) {
        const { data, error } = await c.storage.from("photos").createSignedUrl(`${prefix}/display.jpg`, 60);
        expect(data?.signedUrl ?? null).toBeNull();
        expect(error).not.toBeNull();
      }
    });
    it("남의 폴더에는 못 올린다", async () => {
      const { error } = await B.c.storage.from("photos").upload(`${A.id}/${pid}/${uuid()}/original`, jpeg, { contentType: "image/jpeg" });
      expect(error).not.toBeNull();
    });
  });

  describe("컬럼 권한", () => {
    it("주인도 verified·review·hidden·partner_id 는 못 바꾼다", async () => {
      for (const patch of [{ verified: true }, { review: "approved" }, { hidden: true }, { partner_id: "00000000-0000-4000-8000-000000000001" }]) {
        const { error } = await A.c.from("pictorials").update(patch).eq("id", pid);
        expect(error?.code, JSON.stringify(patch)).toBe("42501");
      }
    });
    it("만든 뒤 글·블록·템플릿은 못 바꾼다 (편집 화면 전까지)", async () => {
      for (const patch of [{ title: "바꿈" }, { blocks: [{ type: "quote", body: "x" }] }, { template: "docu" }]) {
        const { error } = await A.c.from("pictorials").update(patch).eq("id", pid);
        expect(error?.code, JSON.stringify(patch)).toBe("42501");
      }
    });
    it("사진 행은 만든 뒤 바꾸거나 뺄 수 없다", async () => {
      const u = await A.c.from("pictorial_photos").update({ position: 5 }).eq("pictorial_id", pid);
      expect(u.error?.code).toBe("42501");
      const d = await A.c.from("pictorial_photos").delete().eq("pictorial_id", pid);
      expect(d.error?.code).toBe("42501");
    });
    it("만들어진 화보의 사진 파일은 주인도 덮어쓰거나 지울 수 없다", async () => {
      const up = await A.c.storage.from("photos").upload(`${prefix}/display.jpg`, jpeg, { contentType: "image/jpeg", upsert: true });
      expect(up.error).not.toBeNull();
      await A.c.storage.from("photos").remove([`${prefix}/display.jpg`]);
      const { data } = await admin.storage.from("photos").list(prefix);
      expect(data!.map((o) => o.name)).toContain("display.jpg");
    });
    it("insert 로 verified 나 남의 owner_id 를 넣을 수 없다", async () => {
      const r1 = await A.c.from("pictorials").insert({ title: "x", verified: true });
      expect(r1.error?.code).toBe("42501");
      const r2 = await A.c.from("pictorials").insert({ title: "x", owner_id: B.id });
      expect(r2.error?.code).toBe("42501");
    });
    it("남의 화보를 후속 화보의 이전 편으로 지정할 수 없다", async () => {
      const r = await B.c.from("pictorials").insert({ title: "x", series_prev_id: pid });
      expect(r.error).not.toBeNull();
    });
    it("공유 링크의 password_hash 는 주인도 못 읽는다", async () => {
      const { error } = await A.c.from("share_links").select("password_hash");
      expect(error?.code).toBe("42501");
    });
    it("초대코드·감사 로그·리드·신고 테이블은 클라이언트가 못 읽는다", async () => {
      for (const t of ["invite_codes", "audit_log", "leads", "reports"]) {
        const { data, error } = await A.c.from(t).select("*").limit(1);
        expect(error?.code ?? (data?.length === 0 ? "empty" : "rows"), t).toMatch(/42501|empty/);
      }
    });
  });

  describe("create_pictorial", () => {
    it("사진 2장이면 거절", async () => {
      const id = uuid();
      const photos = await uploadPhotos(A, id, 2);
      const { error } = await A.c.rpc("create_pictorial", { p: { id, title: "x", photos } });
      expect(error?.message).toContain("photo_count");
    });
    it("업로드 안 된 사진 경로면 거절", async () => {
      const id = uuid();
      const photos = await uploadPhotos(A, id, 3);
      photos[2] = { ...photos[2], storage_path: `${A.id}/${id}/${uuid()}` };
      const { error } = await A.c.rpc("create_pictorial", { p: { id, title: "x", photos } });
      expect(error?.message).toContain("photo_missing");
    });
    it("남의 폴더 사진을 내 화보에 붙일 수 없다", async () => {
      const id = uuid();
      const theirs = await uploadPhotos(B, id, 3);
      const { error } = await A.c.rpc("create_pictorial", { p: { id, title: "x", photos: theirs } });
      expect(error).not.toBeNull();
    });
    it("블록 type 이 틀리면 DB 가 거절", async () => {
      const r = await createPictorial(A, { blocks: [{ type: "html", body: "<script>" }] });
      expect(r.error).not.toBeNull();
    });
    it("익명은 못 부른다", async () => {
      const { error } = await anon.rpc("create_pictorial", { p: { title: "x", photos: [] } });
      expect(error).not.toBeNull();
    });
  });

  describe("초대코드 (1회용, FR-07)", () => {
    const code = `TEST-${run.toUpperCase()}`.slice(0, 32);
    beforeAll(async () => {
      const { error } = await admin.from("invite_codes").insert({ code, partner_id: "00000000-0000-4000-8000-000000000001" });
      if (error) throw error;
    });
    it("확인은 소모하지 않는다", async () => {
      const r1 = await A.c.rpc("check_invite_code", { p_code: code.toLowerCase() });
      expect(r1.data.status).toBe("ok");
      const r2 = await A.c.rpc("check_invite_code", { p_code: code });
      expect(r2.data.status).toBe("ok");
    });
    it("만들 때 쓰면 인증 배지·파트너가 붙고, 두 번째는 거절", async () => {
      const r = await createPictorial(A, { invite_code: code, partner_consent: true });
      expect(r.error).toBeNull();
      const { data } = await A.c.from("pictorials").select("verified, partner_id, partner_consent").eq("id", r.id).single();
      expect(data).toEqual({ verified: true, partner_id: "00000000-0000-4000-8000-000000000001", partner_consent: true });
      expect((await B.c.rpc("check_invite_code", { p_code: code })).data.status).toBe("used");
      const again = await createPictorial(B, { invite_code: code });
      expect(again.error?.message).toContain("invite_code_invalid");
      // 실패하면 화보도 만들어지지 않는다 (한 트랜잭션)
      expect((await admin.from("pictorials").select("id").eq("id", again.id)).data).toEqual([]);
    });
  });

  describe("공유 링크 (NFR-03)", () => {
    let token: string;
    const resolve = (t: string, p: string | null = null) => anon.rpc("resolve_share_link", { p_token: t, p_password: p });

    it("링크 공유로 바꾸면 토큰이 생기고 익명이 열 수 있다", async () => {
      await A.c.from("pictorials").update({ visibility: "link" }).eq("id", pid);
      await A.c.rpc("ensure_share_link", { p_pictorial: pid });
      const { data } = await A.c.from("share_links").select("token, ttl_days, expires_at").eq("pictorial_id", pid).is("revoked_at", null).single();
      token = data!.token;
      expect(token.length).toBeGreaterThanOrEqual(22);
      expect(data!.ttl_days).toBe(30);
      const r = await resolve(token);
      expect(r.data.status).toBe("ok");
      expect(r.data.photos).toHaveLength(3);
      expect(r.data.author).toBe("주인");
    });
    it("링크 공유 상태여도 익명이 화보 테이블을 직접 읽지는 못한다", async () => {
      expect((await anon.from("pictorials").select("id").eq("id", pid)).data).toEqual([]);
      expect((await anon.from("share_links").select("token")).error).not.toBeNull();
      expect((await B.c.from("share_links").select("token").eq("pictorial_id", pid)).data).toEqual([]);
    });
    it("남은 링크를 만들거나 재발급할 수 없다", async () => {
      for (const fn of ["ensure_share_link", "reissue_share_link"]) {
        const { error } = await B.c.rpc(fn, { p_pictorial: pid });
        expect(error?.message, fn).toContain("not_owner");
      }
    });
    it("비밀번호: 없으면 요구, 틀리면 거절, 맞으면 열림", async () => {
      expect((await A.c.rpc("set_share_link_password", { p_pictorial: pid, p_password: "abcd" })).error).toBeNull();
      expect((await resolve(token)).data.status).toBe("password_required");
      expect((await resolve(token, "nope")).data.status).toBe("wrong_password");
      expect((await resolve(token, "abcd")).data.status).toBe("ok");
    });
    it("재발급하면 이전 토큰은 무효, 새 토큰은 같은 설정", async () => {
      await A.c.rpc("set_share_link_expiry", { p_pictorial: pid, p_days: null });
      await A.c.rpc("reissue_share_link", { p_pictorial: pid });
      const { data } = await A.c.from("share_links").select("token, ttl_days, expires_at, has_password").eq("pictorial_id", pid).is("revoked_at", null).single();
      expect(data!.token).not.toBe(token);
      expect(data!.ttl_days).toBeNull();
      expect(data!.expires_at).toBeNull();
      expect(data!.has_password).toBe(true);
      expect((await resolve(token, "abcd")).data.status).toBe("invalid");
      expect((await resolve(data!.token, "abcd")).data.status).toBe("ok");
      token = data!.token;
    });
    it("만료된 링크는 무효", async () => {
      await admin.from("share_links").update({ expires_at: new Date(Date.now() - 1000).toISOString() }).eq("token", token);
      expect((await resolve(token, "abcd")).data.status).toBe("invalid");
      await A.c.rpc("set_share_link_expiry", { p_pictorial: pid, p_days: 7 });
      expect((await resolve(token, "abcd")).data.status).toBe("ok");
    });
    it("비공개로 바꾸면 바로 무효, 다시 링크 공유로 바꾸면 같은 토큰이 살아난다", async () => {
      await A.c.from("pictorials").update({ visibility: "private" }).eq("id", pid);
      expect((await resolve(token, "abcd")).data.status).toBe("invalid");
      await A.c.from("pictorials").update({ visibility: "link" }).eq("id", pid);
      expect((await resolve(token, "abcd")).data.status).toBe("ok");
    });
    it("신고로 비노출되면 무효", async () => {
      await admin.from("pictorials").update({ hidden: true }).eq("id", pid);
      expect((await resolve(token, "abcd")).data.status).toBe("invalid");
      await admin.from("pictorials").update({ hidden: false }).eq("id", pid);
    });
    it("없는 토큰은 이유를 흘리지 않고 invalid", async () => {
      expect((await resolve("x".repeat(24))).data.status).toBe("invalid");
    });
  });

  describe("공개 (공개 + 승인 + 비노출 아님만)", () => {
    it("공개 신청하면 심사 대기, 익명은 못 본다", async () => {
      await A.c.from("pictorials").update({ visibility: "public" }).eq("id", pid);
      const { data } = await A.c.from("pictorials").select("review").eq("id", pid).single();
      expect(data!.review).toBe("pending");
      expect((await anon.from("pictorials").select("id").eq("id", pid)).data).toEqual([]);
    });
    it("승인되면 익명이 화보·사진·이름을 읽고 축소본은 서명되지만 원본은 안 된다", async () => {
      // TODO(운영 슬라이스): 운영자 화면이 하게 될 승인. 지금은 service role 로.
      await admin.from("pictorials").update({ review: "approved" }).eq("id", pid);
      expect((await anon.from("pictorials").select("id").eq("id", pid)).data).toHaveLength(1);
      expect((await anon.from("pictorial_photos").select("id").eq("pictorial_id", pid)).data).toHaveLength(3);
      const { data: prof } = await anon.from("profiles").select("display_name").eq("id", A.id).single();
      expect(prof!.display_name).toBe("주인");
      const ok = await anon.storage.from("photos").createSignedUrl(`${prefix}/display.jpg`, 60);
      expect(ok.data?.signedUrl).toBeTruthy();
      const orig = await anon.storage.from("photos").createSignedUrl(`${prefix}/original`, 60);
      expect(orig.data?.signedUrl ?? null).toBeNull();
    });
    it("남의 이름은 공개 화보가 없으면 안 보인다", async () => {
      expect((await anon.from("profiles").select("id").eq("id", B.id)).data).toEqual([]);
    });
    it("비노출이 되면 바로 안 보인다", async () => {
      await admin.from("pictorials").update({ hidden: true }).eq("id", pid);
      expect((await anon.from("pictorials").select("id").eq("id", pid)).data).toEqual([]);
      const s = await anon.storage.from("photos").createSignedUrl(`${prefix}/display.jpg`, 60);
      expect(s.data?.signedUrl ?? null).toBeNull();
      await admin.from("pictorials").update({ hidden: false }).eq("id", pid);
    });
    it("승인된 화보에 사진 행이 더해지면 승인이 풀린다 (트리거)", async () => {
      // 사용자 경로로는 막혀 있지만, 나중 편집 슬라이스·운영 도구가 써도 승인 우회가 안 되게
      const r = await createPictorial(A);
      await admin.from("pictorials").update({ visibility: "public" }).eq("id", r.id);
      await admin.from("pictorials").update({ review: "approved" }).eq("id", r.id);
      const extra = await uploadPhotos(A, r.id, 1);
      await admin.from("pictorial_photos").insert({ pictorial_id: r.id, position: 3, storage_path: extra[0].storage_path });
      expect((await admin.from("pictorials").select("review").eq("id", r.id).single()).data!.review).toBe("pending");
      await admin.from("pictorials").update({ review: "approved" }).eq("id", r.id);
      await admin.from("pictorials").update({ title: "바뀐 제목" }).eq("id", r.id);
      expect((await admin.from("pictorials").select("review").eq("id", r.id).single()).data!.review).toBe("pending");
    });
    it("공개에서 내려도 승인 상태는 유지되고, 반려 후 다시 공개하면 심사 대기", async () => {
      await A.c.from("pictorials").update({ visibility: "private" }).eq("id", pid);
      expect((await A.c.from("pictorials").select("review").eq("id", pid).single()).data!.review).toBe("approved");
      await admin.from("pictorials").update({ review: "rejected", reject_reason: "테스트" }).eq("id", pid);
      await A.c.from("pictorials").update({ visibility: "public" }).eq("id", pid);
      const { data } = await A.c.from("pictorials").select("review, reject_reason").eq("id", pid).single();
      expect(data).toEqual({ review: "pending", reject_reason: null });
    });
  });

  describe("감사 로그 (NFR-07)", () => {
    it("공개 범위 변경과 링크 재발급이 남는다", async () => {
      const { data } = await admin.from("audit_log").select("action, actor_id, detail").eq("pictorial_id", pid);
      const actions = data!.map((x) => x.action);
      expect(actions).toContain("pictorial.create");
      expect(actions).toContain("pictorial.visibility");
      expect(actions).toContain("share_link.reissue");
      expect(data!.find((x) => x.action === "share_link.reissue")!.actor_id).toBe(A.id);
    });
  });

  describe("삭제", () => {
    it("남은 못 지우고, 주인이 지우면 사진 행·링크도 같이 사라진다", async () => {
      const r = await createPictorial(A, { visibility: "link" });
      expect(r.error).toBeNull();
      expect((await B.c.from("pictorials").delete().eq("id", r.id).select()).data).toEqual([]);
      await A.c.from("pictorials").delete().eq("id", r.id);
      expect((await admin.from("pictorial_photos").select("id").eq("pictorial_id", r.id)).data).toEqual([]);
      expect((await admin.from("share_links").select("id").eq("pictorial_id", r.id)).data).toEqual([]);
      const { data } = await admin.from("audit_log").select("action").eq("pictorial_id", r.id).eq("action", "pictorial.delete");
      expect(data).toHaveLength(1);
    });
  });
});
