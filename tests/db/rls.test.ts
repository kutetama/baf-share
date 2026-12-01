// RLS·Storage·RPC 통합 테스트. 로컬 Supabase 가 떠 있어야 한다 (npm run db:start && npm run env:local).
//   npm run test:db
// 사용자 A(주인), B(남), 익명(anon) 세 시점에서 같은 데이터를 확인한다.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { processOriginal } from "@/lib/photos";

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

/** 사진 n장을 올리고(축소본·썸네일. 원본은 처리 직후 지워지므로 남지 않는다) create_pictorial 용 photos 배열을 돌려준다 */
async function uploadPhotos(u: U, pid: string, n: number) {
  const photos = [];
  for (let i = 0; i < n; i++) {
    const id = uuid();
    const prefix = `${u.id}/${pid}/${id}`;
    for (const f of ["display.jpg", "thumb.jpg"]) {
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

  describe("사진 처리 (원본은 남기지 않음)", () => {
    it("초안 폴더에 원본을 올리고 처리하면 축소본·썸네일만 남는다", async () => {
      const draft = uuid();
      const pre = `${A.id}/${draft}/${uuid()}`;
      const big = await sharp({ create: { width: 2000, height: 1000, channels: 3, background: "#789" } }).jpeg().toBuffer();
      expect((await A.c.storage.from("photos").upload(`${pre}/original`, big, { contentType: "image/jpeg" })).error).toBeNull();
      const r = await processOriginal(A.c, pre);
      expect(r).toEqual({ ok: true, width: 1440, height: 720 });
      const { data } = await admin.storage.from("photos").list(pre);
      expect((data ?? []).map((o) => o.name).sort()).toEqual(["display.jpg", "thumb.jpg"]);
      await admin.storage.from("photos").remove([`${pre}/display.jpg`, `${pre}/thumb.jpg`]);
    });
  });

  describe("컬럼 권한", () => {
    it("주인도 verified·review·hidden·partner_id 는 못 바꾼다", async () => {
      for (const patch of [{ verified: true }, { review: "approved" }, { hidden: true }, { partner_id: "00000000-0000-4000-8000-000000000001" }]) {
        const { error } = await A.c.from("pictorials").update(patch).eq("id", pid);
        expect(error?.code, JSON.stringify(patch)).toBe("42501");
      }
    });
    it("만든 뒤에도 주인은 글·블록·템플릿을 바꿀 수 있다 (편집)", async () => {
      const r = await createPictorial(A);
      const { error } = await A.c
        .from("pictorials")
        .update({ title: "바꿈", blocks: [{ type: "quote", body: "x" }], template: "docu" })
        .eq("id", r.id);
      expect(error).toBeNull();
      const { data } = await A.c.from("pictorials").select("title, template, blocks").eq("id", r.id).single();
      expect(data).toEqual({ title: "바꿈", template: "docu", blocks: [{ type: "quote", body: "x" }] });
    });
    it("주인은 사진 순서를 바꾸고 뺄 수 있다", async () => {
      const r = await createPictorial(A);
      const { data: ph } = await A.c.from("pictorial_photos").select("id").eq("pictorial_id", r.id).order("position");
      expect((await A.c.from("pictorial_photos").update({ position: 10 }).eq("id", ph![0].id)).error).toBeNull();
      const d = await A.c.from("pictorial_photos").delete().eq("id", ph![2].id).select();
      expect(d.error).toBeNull();
      expect(d.data).toHaveLength(1);
    });
    it("남은 사진 행을 바꾸거나 뺄 수 없다", async () => {
      const { data: ph } = await admin.from("pictorial_photos").select("id").eq("pictorial_id", pid).order("position");
      expect((await B.c.from("pictorial_photos").update({ position: 10 }).eq("id", ph![0].id).select()).data).toEqual([]);
      expect((await B.c.from("pictorial_photos").delete().eq("id", ph![0].id).select()).data).toEqual([]);
    });
    it("만들어진 화보의 사진 파일은 주인도 덮어쓰거나 지울 수 없다", async () => {
      const up = await A.c.storage.from("photos").upload(`${prefix}/display.jpg`, jpeg, { contentType: "image/jpeg", upsert: true });
      expect(up.error).not.toBeNull();
      await A.c.storage.from("photos").remove([`${prefix}/display.jpg`]);
      const { data } = await admin.storage.from("photos").list(prefix);
      expect(data!.map((o) => o.name)).toContain("display.jpg");
    });
    it("편집에서 뺀 사진 행을 지우면 그 파일은 주인이 지울 수 있다", async () => {
      const r = await createPictorial(A);
      const { data: ph } = await admin.from("pictorial_photos").select("id, storage_path").eq("pictorial_id", r.id).order("position");
      expect((await A.c.from("pictorial_photos").delete().eq("id", ph![0].id)).error).toBeNull();
      const rm = await A.c.storage.from("photos").remove([`${ph![0].storage_path}/display.jpg`, `${ph![0].storage_path}/thumb.jpg`]);
      expect(rm.error).toBeNull();
      const { data } = await admin.storage.from("photos").list(ph![0].storage_path);
      expect(data ?? []).toEqual([]);
    });
    it("편집에서 새 사진은 만들어진 화보 폴더에 올려 처리할 수 있다", async () => {
      const r = await createPictorial(A);
      const pre = `${A.id}/${r.id}/${uuid()}`;
      const big = await sharp({ create: { width: 2000, height: 1000, channels: 3, background: "#789" } }).jpeg().toBuffer();
      expect((await A.c.storage.from("photos").upload(`${pre}/original`, big, { contentType: "image/jpeg" })).error).toBeNull();
      expect(await processOriginal(A.c, pre)).toEqual({ ok: true, width: 1440, height: 720 });
      const { data } = await admin.storage.from("photos").list(pre);
      expect((data ?? []).map((o) => o.name).sort()).toEqual(["display.jpg", "thumb.jpg"]);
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

  describe("편집 (update_pictorial)", () => {
    /** 사진 목록을 RPC 입력 모양으로 */
    const list = (rows: { id: string; storage_path: string }[]) =>
      rows.map((x) => ({ id: x.id, storage_path: x.storage_path, width: 8, height: 10 }));
    const edit = (id: string, photos: ReturnType<typeof list>, extra: Record<string, unknown> = {}) =>
      A.c.rpc("update_pictorial", { p: { id, title: "편집한 화보", template: "cover", blocks: [], photos, ...extra } });

    for (const variant of ["display.jpg", "thumb.jpg"]) {
      it(`승인 사진 행 삭제 → ${variant} 바꿔치기 → 같은 경로 복원으로 심사를 우회할 수 없다`, async () => {
        const r = await createPictorial(A, { visibility: "public", title: "원래" });
        expect(r.error).toBeNull();
        expect((await admin.from("pictorials").update({ review: "approved" }).eq("id", r.id)).error).toBeNull();
        const original = (await admin.from("pictorials").select("content_hash").eq("id", r.id).single()).data!.content_hash;
        const { data: rows } = await A.c.from("pictorial_photos").select("*").eq("pictorial_id", r.id).order("position");
        const photo = rows![1];
        expect((await A.c.from("pictorial_photos").delete().eq("id", photo.id)).error).toBeNull();
        const changed = await sharp({ create: { width: 8, height: 10, channels: 3, background: "#f00" } }).jpeg().toBuffer();
        expect((await A.c.storage.from("photos").upload(`${photo.storage_path}/${variant}`, changed, { contentType: "image/jpeg", upsert: true })).error).toBeNull();
        const { id, pictorial_id, position, storage_path, width, height } = photo;
        expect((await A.c.from("pictorial_photos").insert({ id, pictorial_id, position, storage_path, width, height })).error).toBeNull();
        const restored = (await admin.from("pictorials").select("content_hash, approved_content_hash, approved_at, review").eq("id", r.id).single()).data!;
        expect(restored.content_hash).toBe(original); // same paths, different image bytes
        expect(restored.review).toBe("pending");
        expect(restored.approved_content_hash).toBeNull();
        expect(restored.approved_at).toBeNull();
        expect((await anon.from("pictorials").select("id").eq("id", r.id)).data).toEqual([]);
        // A fresh review can publish the new bytes normally.
        expect((await admin.from("pictorials").update({ review: "approved" }).eq("id", r.id)).error).toBeNull();
        expect((await anon.from("pictorials").select("id").eq("id", r.id)).data).toHaveLength(1);
      });
    }

    it("비공개로 내린 뒤 사진을 삭제해도 이전 승인을 잊고, 다시 공개할 때 재심사한다", async () => {
      const r = await createPictorial(A, { visibility: "public", title: "원래" });
      expect((await admin.from("pictorials").update({ review: "approved" }).eq("id", r.id)).error).toBeNull();
      expect((await A.c.from("pictorials").update({ visibility: "private" }).eq("id", r.id)).error).toBeNull();
      const { data: ph } = await A.c.from("pictorial_photos").select("id, storage_path").eq("pictorial_id", r.id).order("position");
      const extra = await uploadPhotos(A, r.id, 1);
      expect((await edit(r.id, list([ph![0], ph![1], extra[0]]), { title: "원래" })).error).toBeNull();
      expect((await admin.from("pictorials").select("approved_content_hash").eq("id", r.id).single()).data!.approved_content_hash).toBeNull();
      expect((await edit(r.id, list(ph!), { title: "원래" })).error).toBeNull();
      expect((await A.c.from("pictorials").update({ visibility: "public" }).eq("id", r.id)).error).toBeNull();
      expect((await admin.from("pictorials").select("review").eq("id", r.id).single()).data!.review).toBe("pending");
    });

    it("주인은 글·블록·사진 순서를 한 번에 바꾸고, 사진을 넣고 뺄 수 있다", async () => {
      const r = await createPictorial(A);
      const { data: ph } = await A.c.from("pictorial_photos").select("id, storage_path").eq("pictorial_id", r.id).order("position");
      const extra = await uploadPhotos(A, r.id, 1);
      const order = [ph![2], ph![0], extra[0]]; // 둘째 사진은 뺀다
      const { error } = await edit(r.id, list(order), {
        title: "편집한 화보",
        subtitle: "부제",
        theme: "테마",
        period: "8주",
        template: "docu",
        blocks: [{ type: "quote", body: "한 줄" }],
      });
      expect(error).toBeNull();
      const { data: p } = await A.c.from("pictorials").select("title, subtitle, theme, period, template, blocks").eq("id", r.id).single();
      expect(p).toMatchObject({ title: "편집한 화보", subtitle: "부제", theme: "테마", period: "8주", template: "docu" });
      expect(p!.blocks).toEqual([{ type: "quote", body: "한 줄" }]);
      const { data: after } = await A.c.from("pictorial_photos").select("id").eq("pictorial_id", r.id).order("position");
      expect(after!.map((x) => x.id)).toEqual(order.map((x) => x.id));
      expect((await admin.from("pictorial_photos").select("id").eq("id", ph![1].id)).data).toEqual([]);
    });

    it("사진 3장 미만이거나 남의 사진이면 거절하고, 실패하면 아무것도 바뀌지 않는다", async () => {
      const r = await createPictorial(A, { title: "원래" });
      const { data: ph } = await A.c.from("pictorial_photos").select("id, storage_path").eq("pictorial_id", r.id).order("position");
      expect((await edit(r.id, list(ph!.slice(0, 2)))).error?.message).toContain("photo_count");
      const theirs = await uploadPhotos(B, r.id, 1);
      expect((await edit(r.id, [...list(ph!), ...list(theirs)])).error?.message).toMatch(/photo_path|photo_missing|photo_duplicate/);
      const { data: p } = await A.c.from("pictorials").select("title").eq("id", r.id).single();
      expect(p!.title).toBe("원래");
      expect((await admin.from("pictorial_photos").select("id").eq("pictorial_id", r.id)).data).toHaveLength(3);
    });

    it("남은 부를 수 없고, 남의 사진 행은 못 바꾸거나 뺀다", async () => {
      const r = await createPictorial(A);
      const { data: ph } = await admin.from("pictorial_photos").select("id, storage_path").eq("pictorial_id", r.id).order("position");
      const { error } = await B.c.rpc("update_pictorial", {
        p: { id: r.id, title: "탈취", template: "cover", blocks: [], photos: list(ph!) },
      });
      expect(error?.message).toContain("not_owner");
      expect((await B.c.from("pictorial_photos").update({ position: 10 }).eq("id", ph![0].id).select()).data).toEqual([]);
      expect((await B.c.from("pictorial_photos").delete().eq("id", ph![0].id).select()).data).toEqual([]);
    });

    it("축소본이 없는 새 사진은 거절", async () => {
      const r = await createPictorial(A);
      const { data: ph } = await A.c.from("pictorial_photos").select("id, storage_path").eq("pictorial_id", r.id).order("position");
      const ghost = uuid();
      const photos = [...list(ph!.slice(0, 2)), { id: ghost, storage_path: `${A.id}/${r.id}/${ghost}`, width: 8, height: 10 }];
      expect((await edit(r.id, photos)).error?.message).toContain("photo_missing");
    });

    it("공개 중 승인된 화보도 편집하면 재심사, 승인된 내용으로 되돌리면 바로 공개", async () => {
      const r = await createPictorial(A, { visibility: "public", title: "원래" });
      await admin.from("pictorials").update({ review: "approved" }).eq("id", r.id);
      const { data: ph } = await A.c.from("pictorial_photos").select("id, storage_path").eq("pictorial_id", r.id).order("position");
      const review = async () => (await admin.from("pictorials").select("review").eq("id", r.id).single()).data!.review;
      expect((await edit(r.id, list(ph!), { title: "바뀜" })).error).toBeNull();
      expect(await review()).toBe("pending");
      expect((await anon.from("pictorials").select("id").eq("id", r.id)).data).toEqual([]);
      expect((await edit(r.id, list(ph!), { title: "원래" })).error).toBeNull();
      expect(await review()).toBe("approved");
      expect((await anon.from("pictorials").select("id").eq("id", r.id)).data).toHaveLength(1);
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
      // 원본은 처리 직후 지우지만, 남아 있더라도(처리 중·예전 데이터) 서명되면 안 된다
      const up = await A.c.storage.from("photos").upload(`${prefix}/original`, jpeg, { contentType: "image/jpeg" });
      expect(up.error).toBeNull();
      const orig = await anon.storage.from("photos").createSignedUrl(`${prefix}/original`, 60);
      expect(orig.data?.signedUrl ?? null).toBeNull();
      await admin.storage.from("photos").remove([`${prefix}/original`]);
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

  describe("다시 공개할 때의 심사 (승인 뒤 내용이 바뀐 경우만 재심사)", () => {
    const review = async (id: string) =>
      (await admin.from("pictorials").select("review, content_hash, approved_content_hash, approved_at").eq("id", id).single()).data!;
    let id: string;
    beforeAll(async () => {
      const r = await createPictorial(A, { visibility: "public" });
      expect(r.error).toBeNull();
      id = r.id;
      await admin.from("pictorials").update({ review: "approved" }).eq("id", id);
    });

    it("승인하면 그 시점 내용 지문과 승인 시각이 남는다", async () => {
      const r = await review(id);
      expect(r.review).toBe("approved");
      expect(r.content_hash).toMatch(/^[0-9a-f]{64}$/);
      expect(r.approved_content_hash).toBe(r.content_hash);
      expect(r.approved_at).not.toBeNull();
    });
    it("사용자는 지문·승인 칸을 못 쓴다", async () => {
      for (const patch of [{ approved_content_hash: "x" }, { content_hash: "x" }, { approved_at: new Date().toISOString() }]) {
        const { error } = await A.c.from("pictorials").update(patch).eq("id", id);
        expect(error?.code, JSON.stringify(patch)).toBe("42501");
      }
    });
    it("내용이 그대로면 내렸다 다시 공개해도 바로 노출된다", async () => {
      await A.c.from("pictorials").update({ visibility: "private" }).eq("id", id);
      expect((await review(id)).review).toBe("approved");
      await A.c.from("pictorials").update({ visibility: "public" }).eq("id", id);
      expect((await review(id)).review).toBe("approved");
      expect((await anon.from("pictorials").select("id").eq("id", id)).data).toHaveLength(1);
    });
    it("공개를 내린 사이 블록이 바뀌면 다시 공개할 때 심사 대기", async () => {
      await A.c.from("pictorials").update({ visibility: "private" }).eq("id", id);
      await admin.from("pictorials").update({ blocks: [{ type: "quote", body: "바뀐 한 줄" }] }).eq("id", id);
      expect((await review(id)).review).toBe("none");
      await A.c.from("pictorials").update({ visibility: "public" }).eq("id", id);
      expect((await review(id)).review).toBe("pending");
      expect((await anon.from("pictorials").select("id").eq("id", id)).data).toEqual([]);
    });
    it("승인된 내용으로 되돌리면 다시 심사 없이 노출된다", async () => {
      await admin.from("pictorials").update({ blocks: [] }).eq("id", id);
      expect((await review(id)).review).toBe("approved");
    });
    it("커버(제목·템플릿)가 바뀌면 공개 중이어도 바로 심사 대기로 내려간다", async () => {
      await admin.from("pictorials").update({ template: "docu" }).eq("id", id);
      expect((await review(id)).review).toBe("pending");
      await admin.from("pictorials").update({ template: "cover" }).eq("id", id);
      expect((await review(id)).review).toBe("approved");
      await admin.from("pictorials").update({ subtitle: "새 부제" }).eq("id", id);
      expect((await review(id)).review).toBe("pending");
      await admin.from("pictorials").update({ subtitle: "" }).eq("id", id);
      expect((await review(id)).review).toBe("approved");
    });
    it("사진 순서 복원은 승인 유지, 사진 행을 삭제했다 복원하면 재심사", async () => {
      const { data: ph } = await admin.from("pictorial_photos").select("id, position").eq("pictorial_id", id).order("position");
      // 첫 사진(커버)과 둘째 자리를 맞바꾼다
      await admin.from("pictorial_photos").update({ position: 19 }).eq("id", ph![0].id);
      await admin.from("pictorial_photos").update({ position: 0 }).eq("id", ph![1].id);
      await admin.from("pictorial_photos").update({ position: 1 }).eq("id", ph![0].id);
      expect((await review(id)).review).toBe("pending");
      await admin.from("pictorial_photos").update({ position: 19 }).eq("id", ph![1].id);
      await admin.from("pictorial_photos").update({ position: 0 }).eq("id", ph![0].id);
      await admin.from("pictorial_photos").update({ position: 1 }).eq("id", ph![1].id);
      expect((await review(id)).review).toBe("approved");
      const { data: removed } = await admin.from("pictorial_photos").delete().eq("id", ph![2].id).select();
      expect((await review(id)).review).toBe("pending");
      await admin.from("pictorial_photos").insert(removed![0]);
      expect((await review(id)).review).toBe("pending");
      expect((await review(id)).approved_content_hash).toBeNull();
      // Deletion unlocked the image bytes, so only a new review can approve.
      await admin.from("pictorials").update({ review: "approved" }).eq("id", id);
      expect((await review(id)).review).toBe("approved");
    });
    it("공개 범위·파트너 동의·비노출은 내용이 아니라 재심사하지 않는다", async () => {
      await A.c.from("pictorials").update({ partner_consent: true }).eq("id", id);
      await admin.from("pictorials").update({ hidden: true }).eq("id", id);
      await admin.from("pictorials").update({ hidden: false }).eq("id", id);
      expect((await review(id)).review).toBe("approved");
    });
    it("운영자가 반려하면 승인 지문이 지워져 같은 내용이어도 다시 심사", async () => {
      await admin.from("pictorials").update({ subtitle: "고침" }).eq("id", id);
      await admin.from("pictorials").update({ review: "rejected", reject_reason: "테스트" }).eq("id", id);
      expect((await review(id)).approved_content_hash).toBeNull();
      await admin.from("pictorials").update({ subtitle: "" }).eq("id", id);
      expect((await review(id)).review).toBe("pending");
    });
  });

  describe("가입 닫힘 (파일럿)", () => {
    it("익명이 이메일로 가입할 수 없다", async () => {
      const c = createClient(URL_, ANON, opts);
      const { data, error } = await c.auth.signUp({ email: `new-${run}@example.com`, password: PW });
      expect(error).not.toBeNull();
      expect(data.user).toBeNull();
    });
    it("메일 링크로도 새 계정이 생기지 않는다", async () => {
      const c = createClient(URL_, ANON, opts);
      const { error } = await c.auth.signInWithOtp({ email: `otp-${run}@example.com`, options: { shouldCreateUser: true } });
      expect(error).not.toBeNull();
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
