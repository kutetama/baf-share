// 2차 슬라이스 통합 테스트: 탐색 노출 · 응원 · 조회 · 신고 · 문의 · 초대코드 · 운영
//   npm run test:db  (로컬 Supabase 필요)
// 시점: 주인 O, 운영자 M(role=admin), 파트너 소속 P(루멘), 다른 사용자 X, 익명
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

const LUMEN = "00000000-0000-4000-8000-000000000001";
const OFFSET = "00000000-0000-4000-8000-000000000002";
const GUIDE = ["exposure", "pose", "extreme_diet", "comparison", "ai", "pledge"];
const run = Date.now().toString(36);
const PW = "test-pass-1234";
type U = { id: string; c: SupabaseClient };
const uuid = () => crypto.randomUUID();
let jpeg: Buffer;

async function makeUser(tag: string): Promise<U> {
  const email = `s2-${tag}-${run}@example.com`;
  const { data, error } = await admin.auth.admin.createUser({ email, password: PW, email_confirm: true, user_metadata: { display_name: tag } });
  if (error) throw error;
  const c = createClient(URL_, ANON, opts);
  const s = await c.auth.signInWithPassword({ email, password: PW });
  if (s.error) throw s.error;
  return { id: data.user.id, c };
}

async function createPictorial(u: U, extra: Record<string, unknown> = {}) {
  const id = uuid();
  const photos = [];
  for (let i = 0; i < 3; i++) {
    const pid = uuid();
    const prefix = `${u.id}/${id}/${pid}`;
    for (const f of ["display.jpg", "thumb.jpg"]) {
      const { error } = await u.c.storage.from("photos").upload(`${prefix}/${f}`, jpeg, { contentType: "image/jpeg" });
      if (error) throw error;
    }
    photos.push({ id: pid, storage_path: prefix, width: 8, height: 10 });
  }
  const { error } = await u.c.rpc("create_pictorial", {
    p: { id, title: "슬라이스2 화보", template: "cover", visibility: "private", blocks: [], photos, ...extra },
  });
  if (error) throw error;
  return id;
}
const hashOf = async (id: string) => (await admin.from("pictorials").select("content_hash").eq("id", id).single()).data!.content_hash as string;
const row = async (id: string) =>
  (await admin.from("pictorials").select("visibility, review, hidden, editor_pick, reject_reason").eq("id", id).single()).data!;

describe.skipIf(!ready)("2차 슬라이스", () => {
  let O: U, M: U, P: U, X: U;
  let pub: string; // 공개 + 승인, 루멘 촬영, 노출 동의
  const voterA = uuid();
  const voterB = uuid();

  beforeAll(async () => {
    jpeg = await sharp({ create: { width: 8, height: 10, channels: 3, background: "#456" } }).jpeg().toBuffer();
    [O, M, P, X] = await Promise.all([makeUser("owner"), makeUser("admin"), makeUser("partner"), makeUser("x")]);
    await admin.from("profiles").update({ role: "admin" }).eq("id", M.id);
    await admin.from("partner_members").insert({ partner_id: LUMEN, user_id: P.id });
    const code = `S2-${run.toUpperCase()}`.slice(0, 32);
    await admin.from("invite_codes").insert({ code, partner_id: LUMEN });
    pub = await createPictorial(O, { visibility: "public", invite_code: code, partner_consent: true });
    const r = await M.c.rpc("admin_review", { p_pictorial: pub, p_approve: true, p_checklist: GUIDE, p_reason: null, p_content_hash: await hashOf(pub) });
    expect(r.error).toBeNull();
  });

  afterAll(async () => {
    if (!ready) return;
    for (const u of [O, M, P, X]) if (u) await admin.auth.admin.deleteUser(u.id);
  });

  describe("운영자 심사 (FR-05)", () => {
    let pend: string;
    beforeAll(async () => {
      pend = await createPictorial(O, { visibility: "public" });
    });
    it("운영자가 아니면 못 한다", async () => {
      for (const c of [O.c, X.c, P.c]) {
        const { error } = await c.rpc("admin_review", { p_pictorial: pend, p_approve: true, p_checklist: GUIDE, p_reason: null, p_content_hash: await hashOf(pend) });
        expect(error?.message).toContain("not_admin");
      }
    });
    it("체크리스트가 하나라도 빠지면 승인 거절", async () => {
      const { error } = await M.c.rpc("admin_review", {
        p_pictorial: pend, p_approve: true, p_checklist: GUIDE.slice(1), p_reason: null, p_content_hash: await hashOf(pend),
      });
      expect(error?.message).toContain("checklist_incomplete");
      expect((await row(pend)).review).toBe("pending");
    });
    it("일반 사용자 화보는 'ai' 항목이 빠지면 승인 거절", async () => {
      expect((await M.c.rpc("admin_required_guideline_keys", { p_pictorial: pend })).data).toEqual(GUIDE);
      const { error } = await M.c.rpc("admin_review", {
        p_pictorial: pend, p_approve: true, p_checklist: GUIDE.filter((k) => k !== "ai"), p_reason: null, p_content_hash: await hashOf(pend),
      });
      expect(error?.message).toContain("checklist_incomplete");
      expect((await row(pend)).review).toBe("pending");
    });
    it("관리자 화보(테스트 업로드)는 'ai' 항목 없이 승인된다", async () => {
      const mine = await createPictorial(M, { visibility: "public" });
      const noAi = GUIDE.filter((k) => k !== "ai");
      expect((await M.c.rpc("admin_required_guideline_keys", { p_pictorial: mine })).data).toEqual(noAi);
      // 나머지 항목은 여전히 필요하고, 모르는 키는 안 된다
      const h = await hashOf(mine);
      expect((await M.c.rpc("admin_review", { p_pictorial: mine, p_approve: true, p_checklist: noAi.slice(1), p_reason: null, p_content_hash: h })).error?.message).toContain("checklist_incomplete");
      expect((await M.c.rpc("admin_review", { p_pictorial: mine, p_approve: true, p_checklist: [...noAi, "extra"], p_reason: null, p_content_hash: h })).error?.message).toContain("checklist_incomplete");
      expect((await M.c.rpc("admin_review", { p_pictorial: mine, p_approve: true, p_checklist: noAi, p_reason: null, p_content_hash: h })).error).toBeNull();
      expect((await row(mine)).review).toBe("approved");
    });
    it("필요 항목 조회는 운영자만", async () => {
      for (const c of [O.c, X.c, P.c]) {
        expect((await c.rpc("admin_required_guideline_keys", { p_pictorial: pend })).error?.message).toContain("not_admin");
      }
      expect((await anon.rpc("admin_required_guideline_keys", { p_pictorial: pend })).error).not.toBeNull();
    });
    it("본 내용이 바뀌었으면 승인 거절", async () => {
      const { error } = await M.c.rpc("admin_review", { p_pictorial: pend, p_approve: true, p_checklist: GUIDE, p_reason: null, p_content_hash: "stale" });
      expect(error?.message).toContain("content_changed");
    });
    it("운영자는 심사 대기 화보와 그 축소본은 보지만, 원본과 비공개 화보는 못 본다", async () => {
      expect((await M.c.from("pictorials").select("id").eq("id", pend)).data).toHaveLength(1);
      const { data: ph } = await M.c.from("pictorial_photos").select("storage_path").eq("pictorial_id", pend);
      expect(ph).toHaveLength(3);
      const ok = await M.c.storage.from("photos").createSignedUrl(`${ph![0].storage_path}/display.jpg`, 60);
      expect(ok.data?.signedUrl).toBeTruthy();
      // 원본은 처리 직후 지우지만, 남아 있더라도 운영자에게 서명되면 안 된다
      const origPath = `${ph![0].storage_path}/original`;
      expect((await O.c.storage.from("photos").upload(origPath, jpeg, { contentType: "image/jpeg" })).error).toBeNull();
      const orig = await M.c.storage.from("photos").createSignedUrl(origPath, 60);
      expect(orig.data?.signedUrl ?? null).toBeNull();
      await admin.storage.from("photos").remove([origPath]);
      const priv = await createPictorial(O);
      expect((await M.c.from("pictorials").select("id").eq("id", priv)).data).toEqual([]);
      expect((await X.c.from("pictorials").select("id").eq("id", pend)).data).toEqual([]);
    });
    it("반려는 사유가 있어야 하고, 사유가 주인에게 남는다", async () => {
      const h = await hashOf(pend);
      expect((await M.c.rpc("admin_review", { p_pictorial: pend, p_approve: false, p_checklist: [], p_reason: " ", p_content_hash: h })).error?.message).toContain("reason_required");
      expect((await M.c.rpc("admin_review", { p_pictorial: pend, p_approve: false, p_checklist: [], p_reason: "노출 수위 기준 초과", p_content_hash: h })).error).toBeNull();
      const { data } = await O.c.from("pictorials").select("review, reject_reason").eq("id", pend).single();
      expect(data).toEqual({ review: "rejected", reject_reason: "노출 수위 기준 초과" });
    });
    it("승인하면 공개되고 감사 로그에 체크리스트가 남는다", async () => {
      expect((await row(pub)).review).toBe("approved");
      expect((await anon.from("pictorials").select("id").eq("id", pub)).data).toHaveLength(1);
      const { data } = await M.c.from("audit_log").select("action, actor_id, detail").eq("pictorial_id", pub).eq("action", "admin.review");
      expect(data![0].actor_id).toBe(M.id);
      expect(data![0].detail.checklist).toEqual(GUIDE);
    });
    it("감사 로그는 운영자만 읽는다", async () => {
      expect((await O.c.from("audit_log").select("id").limit(1)).data).toEqual([]);
      expect((await M.c.from("audit_log").select("id").limit(1)).data!.length).toBe(1);
    });
  });

  describe("응원 (FR-14) · 조회 · 주인 통계 (FR-16)", () => {
    it("익명은 공개 화보에 응원을 켜고 끈다. 숫자는 받지 못한다", async () => {
      expect((await anon.rpc("toggle_cheer", { p_pictorial: pub, p_kind: "steady", p_voter: voterA })).data).toBe(true);
      expect((await anon.rpc("toggle_cheer", { p_pictorial: pub, p_kind: "inspired", p_voter: voterA })).data).toBe(true);
      expect((await anon.rpc("toggle_cheer", { p_pictorial: pub, p_kind: "steady", p_voter: voterB })).data).toBe(true);
      expect((await anon.rpc("my_cheers", { p_pictorial: pub, p_voter: voterA })).data).toEqual(["inspired", "steady"]);
      expect((await anon.rpc("toggle_cheer", { p_pictorial: pub, p_kind: "inspired", p_voter: voterA })).data).toBe(false);
      expect((await anon.from("cheers").select("*")).error).not.toBeNull();
      expect((await X.c.from("cheers").select("*")).error).not.toBeNull();
    });
    it("정해진 세 가지 말고는 거절, 주인은 자기 화보에 못 누른다", async () => {
      expect((await anon.rpc("toggle_cheer", { p_pictorial: pub, p_kind: "hot", p_voter: voterA })).error?.message).toContain("kind_invalid");
      expect((await O.c.rpc("toggle_cheer", { p_pictorial: pub, p_kind: "steady", p_voter: null })).error?.message).toContain("own_pictorial");
    });
    it("공개가 아닌 화보에는 못 누른다", async () => {
      const priv = await createPictorial(O);
      expect((await anon.rpc("toggle_cheer", { p_pictorial: priv, p_kind: "steady", p_voter: voterA })).error?.message).toContain("not_readable");
    });
    it("조회는 같은 사람·같은 날 한 번, 주인 본인은 세지 않는다", async () => {
      await anon.rpc("record_view", { p_pictorial: pub, p_voter: voterA });
      await anon.rpc("record_view", { p_pictorial: pub, p_voter: voterA });
      await anon.rpc("record_view", { p_pictorial: pub, p_voter: voterB });
      await O.c.rpc("record_view", { p_pictorial: pub, p_voter: null });
      const { data } = await O.c.rpc("my_pictorial_stats");
      const s = data.find((x: { pictorial_id: string }) => x.pictorial_id === pub);
      expect(s).toMatchObject({ views: 2, steady: 2, inspired: 0, support: 0 });
    });
    it("통계는 주인 것만 나온다", async () => {
      const { data } = await X.c.rpc("my_pictorial_stats");
      expect(data).toEqual([]);
      expect((await anon.rpc("my_pictorial_stats")).error).not.toBeNull();
    });
    it("링크 공유 화보는 유효한 토큰(+비밀번호)으로만 응원·조회된다", async () => {
      const lp = await createPictorial(O, { visibility: "link" });
      const { data: l } = await O.c.from("share_links").select("token").eq("pictorial_id", lp).single();
      expect((await anon.rpc("toggle_cheer", { p_pictorial: lp, p_kind: "support", p_voter: voterA })).error).not.toBeNull();
      expect((await anon.rpc("toggle_cheer", { p_pictorial: lp, p_kind: "support", p_voter: voterA, p_token: l!.token })).data).toBe(true);
      await O.c.rpc("set_share_link_password", { p_pictorial: lp, p_password: "abcd" });
      expect((await anon.rpc("toggle_cheer", { p_pictorial: lp, p_kind: "steady", p_voter: voterA, p_token: l!.token })).error).not.toBeNull();
      expect((await anon.rpc("toggle_cheer", { p_pictorial: lp, p_kind: "steady", p_voter: voterA, p_token: l!.token, p_password: "abcd" })).data).toBe(true);
      // 다른 화보의 토큰으로는 안 된다
      expect((await anon.rpc("toggle_cheer", { p_pictorial: pub, p_kind: "support", p_voter: voterA, p_token: l!.token })).data).toBe(true); // pub 은 공개라 토큰과 무관하게 됨
      const priv = await createPictorial(O);
      expect((await anon.rpc("toggle_cheer", { p_pictorial: priv, p_kind: "steady", p_voter: voterA, p_token: l!.token, p_password: "abcd" })).error).not.toBeNull();
      await anon.rpc("record_view", { p_pictorial: lp, p_voter: voterB, p_token: l!.token, p_password: "abcd" });
      const { data: v } = await admin.from("pictorial_views").select("source").eq("pictorial_id", lp);
      expect(v).toEqual([{ source: "link" }]);
    });
  });

  describe("문의 (FR-11) · 파트너 화면", () => {
    const lead = (o: Record<string, unknown>) =>
      anon.rpc("submit_lead", { p_partner: LUMEN, p_pictorial: null, p_name: "김문의", p_contact: "010-0000-0000", p_message: "촬영 문의", p_consent: true, p_consent_text: "동의", ...o });
    it("제3자 제공 동의가 없으면 거절", async () => {
      expect((await lead({ p_consent: false })).error?.message).toContain("consent_required");
    });
    it("화보에서 온 문의는 그 파트너가 촬영한 공개 화보여야 한다", async () => {
      expect((await lead({ p_partner: OFFSET, p_pictorial: pub })).error?.message).toContain("pictorial_invalid");
      const priv = await createPictorial(O);
      expect((await lead({ p_pictorial: priv })).error?.message).toContain("pictorial_invalid");
      expect((await lead({ p_pictorial: pub })).error).toBeNull();
      expect((await lead({})).error).toBeNull();
    });
    it("익명은 리드를 못 읽고, 다른 파트너·사용자도 못 읽는다", async () => {
      expect((await anon.from("leads").select("id")).error).not.toBeNull();
      expect((await X.c.from("leads").select("id")).data).toEqual([]);
      expect((await O.c.from("leads").select("id")).data).toEqual([]);
    });
    it("파트너 소속은 자기 리드를 읽고 읽음 처리한다. 운영자도 읽지만 읽음으로 바꾸지 않는다", async () => {
      const mine = (await P.c.from("leads").select("id, source, consent_text, read_at").eq("partner_id", LUMEN)).data!;
      expect(mine.length).toBeGreaterThanOrEqual(2);
      expect(mine.map((x) => x.source).sort()).toEqual(expect.arrayContaining(["partner_page", "pictorial"]));
      expect((await P.c.from("leads").select("id").eq("partner_id", OFFSET)).data).toEqual([]);
      await M.c.rpc("mark_leads_read", { p_partner: LUMEN });
      expect((await admin.from("leads").select("read_at").eq("partner_id", LUMEN).is("read_at", null)).data!.length).toBeGreaterThan(0);
      await P.c.rpc("mark_leads_read", { p_partner: LUMEN });
      expect((await admin.from("leads").select("read_at").eq("partner_id", LUMEN).is("read_at", null)).data).toEqual([]);
      expect((await P.c.rpc("mark_leads_read", { p_partner: OFFSET })).error?.message).toContain("not_partner");
    });
    it("초대코드: 파트너 소속·운영자만 발급, 1회용 확인과 이어진다", async () => {
      expect((await X.c.rpc("issue_invite_code", { p_partner: LUMEN })).error?.message).toContain("not_partner");
      const { data: code } = await P.c.rpc("issue_invite_code", { p_partner: LUMEN });
      expect(code).toMatch(/^LUMEN-[A-Z2-9]{6}$/);
      expect((await M.c.rpc("issue_invite_code", { p_partner: OFFSET })).data).toMatch(/^OFFSET-/);
      const list = (await P.c.from("invite_codes").select("code, used_at").eq("partner_id", LUMEN)).data!;
      expect(list.map((x) => x.code)).toContain(code);
      expect((await P.c.from("invite_codes").select("code").eq("partner_id", OFFSET)).data).toEqual([]);
      expect((await P.c.from("invite_codes").select("used_by")).error?.code).toBe("42501");
      expect((await X.c.rpc("check_invite_code", { p_code: code })).data.status).toBe("ok");
    });
  });

  describe("큐레이션", () => {
    it("운영자만 에디터 픽을 걸고, 공개 화보에만 걸린다", async () => {
      expect((await O.c.rpc("admin_set_pick", { p_pictorial: pub, p_pick: true })).error?.message).toContain("not_admin");
      expect((await O.c.from("pictorials").update({ editor_pick: true }).eq("id", pub)).error?.code).toBe("42501");
      expect((await M.c.rpc("admin_set_pick", { p_pictorial: pub, p_pick: true })).error).toBeNull();
      expect((await row(pub)).editor_pick).toBe(true);
      const priv = await createPictorial(O);
      expect((await M.c.rpc("admin_set_pick", { p_pictorial: priv, p_pick: true })).error?.message).toContain("not_public");
    });
    it("공개에서 내려가면 픽도 내려간다", async () => {
      await O.c.from("pictorials").update({ visibility: "private" }).eq("id", pub);
      expect((await row(pub)).editor_pick).toBe(false);
      await O.c.from("pictorials").update({ visibility: "public" }).eq("id", pub);
      expect((await row(pub)).review).toBe("approved");
    });
  });

  describe("신고 (FR-08)", () => {
    let rid: string;
    it("익명이 신고하면 즉시 비노출되고 그 시점 내용이 증거로 남는다", async () => {
      const { data, error } = await anon.rpc("submit_report", { p_pictorial: pub, p_reason: "unauthorized", p_detail: "제 사진이에요" });
      expect(error).toBeNull();
      rid = data;
      expect((await row(pub)).hidden).toBe(true);
      expect((await anon.from("pictorials").select("id").eq("id", pub)).data).toEqual([]);
      const { data: r } = await admin.from("reports").select("status, reason, evidence").eq("id", rid).single();
      expect(r!.status).toBe("open");
      expect(r!.evidence.title).toBe("슬라이스2 화보");
      expect(r!.evidence.photos).toHaveLength(3);
    });
    it("이미 비노출이거나 공개가 아닌 화보는 신고할 수 없다", async () => {
      expect((await anon.rpc("submit_report", { p_pictorial: pub, p_reason: "guideline" })).error?.message).toContain("not_reportable");
      expect((await anon.rpc("submit_report", { p_pictorial: pub, p_reason: "nope" })).error?.message).toContain("reason_invalid");
    });
    it("신고는 운영자만 읽고, 신고된 화보는 주인이 비공개로 바꿔도 운영자가 본다", async () => {
      expect((await O.c.from("reports").select("id")).data).toEqual([]);
      expect((await anon.from("reports").select("id")).error).not.toBeNull();
      await O.c.from("pictorials").update({ visibility: "private" }).eq("id", pub);
      expect((await M.c.from("pictorials").select("id").eq("id", pub)).data).toHaveLength(1);
      await O.c.from("pictorials").update({ visibility: "public" }).eq("id", pub);
    });
    it("운영자가 아니면 처리 못 하고, 복구하면 다시 노출된다", async () => {
      expect((await O.c.rpc("admin_resolve_report", { p_report: rid, p_action: "restore" })).error?.message).toContain("not_admin");
      expect((await M.c.rpc("admin_resolve_report", { p_report: rid, p_action: "restore", p_note: "본인 확인" })).error).toBeNull();
      expect((await row(pub)).hidden).toBe(false);
      expect((await anon.from("pictorials").select("id").eq("id", pub)).data).toHaveLength(1);
      expect((await M.c.rpc("admin_resolve_report", { p_report: rid, p_action: "restore" })).error?.message).toContain("not_open");
    });
    it("영구 삭제: 화보는 지워지고 신고·증거는 남으며 지울 사진 경로를 돌려준다", async () => {
      const r1 = (await anon.rpc("submit_report", { p_pictorial: pub, p_reason: "minor" })).data;
      const { data: paths, error } = await M.c.rpc("admin_resolve_report", { p_report: r1, p_action: "purge", p_note: "확인" });
      expect(error).toBeNull();
      expect(paths).toHaveLength(3);
      expect((await admin.from("pictorials").select("id").eq("id", pub)).data).toEqual([]);
      const { data: r } = await M.c.from("reports").select("status, pictorial_id, evidence").eq("id", r1).single();
      expect(r).toMatchObject({ status: "purged", pictorial_id: null });
      expect(r!.evidence.title).toBe("슬라이스2 화보");
      const { data: logs } = await M.c.from("audit_log").select("action").eq("pictorial_id", pub);
      expect(logs!.map((x) => x.action)).toEqual(expect.arrayContaining(["report.create", "admin.report_restore", "admin.report_purge", "pictorial.delete"]));
    });
  });

  describe("리드 통계", () => {
    it("운영자만, 화보에서 온 문의와 공개 조회를 센다", async () => {
      expect((await O.c.rpc("admin_lead_stats")).error?.message).toContain("not_admin");
      const { data } = await M.c.rpc("admin_lead_stats");
      expect(data.total).toBeGreaterThanOrEqual(2);
      expect(data.from_pictorial).toBeGreaterThanOrEqual(1);
      expect(data.partners.map((x: { name: string }) => x.name)).toContain("루멘 스튜디오");
    });
    it("DB 체크리스트 키와 앱 키가 같다", async () => {
      const { data } = await admin.rpc("guideline_keys");
      expect(data).toEqual(GUIDE);
    });
  });
});
