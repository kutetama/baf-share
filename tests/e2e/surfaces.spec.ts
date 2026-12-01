// 사용자·파트너·운영 탐색과 직접 접근의 회귀. 반드시 격리된 로컬 Supabase에서 실행한다.
import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";
import { anon, approve, cleanup, createPictorial, makeUser, PW, service, type U } from "./seed";

test.describe.configure({ mode: "serial" });
const LUMEN = "00000000-0000-4000-8000-000000000001";
const OFFSET = "00000000-0000-4000-8000-000000000002";
const FITROAD = "00000000-0000-4000-8000-000000000003";
const run = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
let owner: U, partner: U, admin: U, mixed: U;
let publicId: string, privateId: string, rejectedId: string, hiddenId: string, sharedToken: string;
const leads: string[] = [];

async function lead(partnerId: string, tag: string) {
  const { data, error } = await anon().rpc("submit_lead", {
    p_partner: partnerId, p_pictorial: null, p_name: `검증 ${tag}`, p_contact: "qa@example.com",
    p_message: "격리 환경 검증 문의", p_consent: true, p_consent_text: "검증 문의의 제3자 제공에 동의합니다.",
  });
  if (error) throw error;
  leads.push(data as string);
  return data as string;
}

const readAt = async (id: string) => (await service().from("leads").select("read_at").eq("id", id).single()).data!.read_at;

async function login(page: Page, user: U, next = "/me") {
  await page.goto(`/login?next=${encodeURIComponent(next)}`);
  await page.locator("input[name=email]").fill(user.email);
  await page.locator("input[name=password]").fill(PW);
  await page.locator("button[type=submit]").click();
  await page.waitForURL((url) => `${url.pathname}${url.search}` === next);
}

test.beforeAll(async () => {
  [owner, partner, admin, mixed] = await Promise.all([
    makeUser("surfaces-owner", run), makeUser("surfaces-partner", run),
    makeUser("surfaces-admin", run, "admin"), makeUser("surfaces-mixed", run, "admin"),
  ]);
  const { error } = await service().from("partner_members").insert([
    { user_id: partner.id, partner_id: LUMEN }, { user_id: partner.id, partner_id: FITROAD },
    { user_id: mixed.id, partner_id: LUMEN },
  ]);
  if (error) throw error;
  const code = `SURFACES-${run.toUpperCase()}`;
  const inserted = await service().from("invite_codes").insert({ code, partner_id: LUMEN });
  if (inserted.error) throw inserted.error;
  publicId = await createPictorial(owner, "함께 남기는 기록", { visibility: "public", invite_code: code, partner_consent: true });
  await approve(admin, publicId);
  privateId = await createPictorial(owner, "다음 기록 미리보기", { series_prev_id: publicId });
  rejectedId = await createPictorial(owner, "반려 안내 확인", { visibility: "public" });
  const { data: rejected } = await service().from("pictorials").select("content_hash").eq("id", rejectedId).single();
  const rejection = await admin.c.rpc("admin_review", {
    p_pictorial: rejectedId, p_approve: false, p_checklist: [], p_reason: "검증용 반려 사유", p_content_hash: rejected!.content_hash,
  });
  if (rejection.error) throw rejection.error;
  hiddenId = await createPictorial(owner, "신고 안내 확인", { visibility: "public" });
  await approve(admin, hiddenId);
  const report = await anon().rpc("submit_report", { p_pictorial: hiddenId, p_reason: "guideline", p_detail: "격리 검증" });
  if (report.error) throw report.error;
  const sharedId = await createPictorial(owner, "링크로 나누는 기록", { visibility: "link" });
  const link = await owner.c.rpc("ensure_share_link", { p_pictorial: sharedId });
  if (link.error) throw link.error;
  sharedToken = (await owner.c.from("share_links").select("token").eq("pictorial_id", sharedId).is("revoked_at", null).single()).data!.token;
});

test.afterAll(async () => {
  if (leads.length) await service().from("leads").delete().in("id", leads);
  await cleanup([owner, partner, admin, mixed]);
});

test("공개 방문자는 공개·공유 URL을 열고 운영 직접 URL에서는 로그인으로 이동한다", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("nav.nav")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "운영으로 전환" })).toHaveCount(0);
  for (const url of ["/admin?tab=reports", `/admin/p/${publicId}?from=reports`, "/partner"]) {
    await page.goto(url);
    await expect(page).toHaveURL(/\/login\?next=/);
    expect(new URL(page.url()).searchParams.get("next")).toBe(url);
    await expect(page.getByRole("navigation", { name: "운영 메뉴" })).toHaveCount(0);
  }
  const spoofed = await page.request.get("/admin?tab=leads", {
    headers: { "x-baf-admin-path": "//example.com" }, maxRedirects: 0,
  });
  expect(spoofed.status()).toBe(307);
  expect(new URL(spoofed.headers().location, page.url()).searchParams.get("next")).toBe("/admin?tab=leads");
  expect((await page.goto(`/p/${publicId}`))!.status()).toBe(200);
  expect((await page.goto(`/s/${sharedToken}`))!.status()).toBe(200);
  await expect(page.getByText("열 수 없는 링크예요")).toHaveCount(0);
  await page.goto(`/partners/lumen/inquire?from=${publicId}`);
  await expect(page.getByText("「함께 남기는 기록」을 보고 문의해요.")).toBeVisible();
  await expect(page.getByRole("link", { name: "뒤로" })).toHaveAttribute("href", `/p/${publicId}`);
});

test("일반 회원은 사용자 메뉴만 보며 관리자·파트너 URL과 운영 데이터에 접근하지 못한다", async ({ page }) => {
  await login(page, owner);
  await expect(page.locator("nav.nav a")).toHaveText(["둘러보기", "내 화보"]);
  await expect(page.getByRole("link", { name: "운영으로 전환" })).toHaveCount(0);
  for (const url of ["/admin", "/admin?tab=audit", `/admin/p/${publicId}`, "/partner"]) {
    expect((await page.goto(url))!.status()).toBe(404);
    await expect(page.getByRole("navigation", { name: "운영 메뉴" })).toHaveCount(0);
  }
  expect((await owner.c.rpc("admin_lead_stats")).error?.message).toContain("not_admin");
  expect((await owner.c.rpc("issue_invite_code", { p_partner: LUMEN })).error?.message).toContain("not_partner");
  expect((await owner.c.from("reports").select("id")).data).toEqual([]);
  expect((await owner.c.from("leads").select("id")).data).toEqual([]);
});

test("파트너는 운영 전환 없이 자기 사업장을 선택하고 문의를 읽고 코드를 발급한다", async ({ page }) => {
  const id = await lead(LUMEN, "소속 문의");
  await login(page, partner);
  await expect(page.locator("nav.nav a")).toHaveCount(3);
  await expect(page.getByRole("link", { name: "운영으로 전환" })).toHaveCount(0);
  await page.locator("nav.nav").getByRole("link", { name: "파트너" }).click();
  const picker = page.getByRole("navigation", { name: "파트너 고르기" });
  await expect(picker.getByRole("link")).toHaveCount(2);
  await expect(picker.getByRole("link", { name: "오프셋 포토" })).toHaveCount(0);
  await picker.getByRole("link", { name: "루멘 스튜디오" }).click();
  await expect(page).toHaveURL(new RegExp(`p=${LUMEN}`));
  await expect(page.getByText("소속 파트너 업무", { exact: true })).toBeVisible();
  await expect.poll(() => readAt(id)).not.toBeNull();
  const before = (await partner.c.from("invite_codes").select("code").eq("partner_id", LUMEN)).data!.length;
  await page.getByRole("button", { name: "코드 발급", exact: true }).click();
  await expect.poll(async () => (await partner.c.from("invite_codes").select("code").eq("partner_id", LUMEN)).data!.length).toBe(before + 1);
  await page.goto(`/partner?p=${OFFSET}`);
  await expect(page.getByRole("heading", { name: "오프셋 포토", exact: true })).toHaveCount(0);
  expect((await partner.c.from("leads").select("id").eq("partner_id", OFFSET)).data).toEqual([]);
  expect((await partner.c.rpc("issue_invite_code", { p_partner: OFFSET })).error?.message).toContain("not_partner");
  expect((await page.goto("/admin?tab=leads"))!.status()).toBe(404);
});

test("관리자는 사용자 화면에서 명시적으로 운영으로 전환하고 업무 메뉴만 사용한다", async ({ page }) => {
  await login(page, admin);
  await expect(page.locator("nav.nav a")).toHaveText(["둘러보기", "내 화보"]);
  await expect(page.locator("nav.nav .n")).toHaveCount(0);
  const viewport = page.viewportSize()!;
  await page.setViewportSize({ width: 320, height: 844 });
  const header = page.getByRole("banner");
  await expect(header.getByRole("link", { name: "운영으로 전환" })).toBeVisible();
  expect((await header.boundingBox())!.height).toBeLessThanOrEqual(72);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.setViewportSize(viewport);
  const enter = page.getByRole("link", { name: "운영으로 전환" });
  await enter.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.locator("nav.nav")).toHaveCount(0);
  const menu = page.getByRole("navigation", { name: "운영 메뉴" });
  await expect(menu.getByRole("link")).toHaveCount(5);
  for (const [tab, name] of [["reports", "신고"], ["curation", "큐레이션"], ["leads", "리드 통계"], ["audit", "감사 기록"]]) {
    await menu.getByRole("link", { name: new RegExp(name) }).click();
    await expect(page).toHaveURL(new RegExp(`tab=${tab}`));
    await expect(menu.locator('[aria-current="page"]')).toContainText(name);
    await expect(page.locator("nav.nav")).toHaveCount(0);
  }
  await page.getByRole("link", { name: "사용자 화면으로", exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator("nav.nav a")).toHaveText(["둘러보기", "내 화보"]);
  await expect(page.getByRole("navigation", { name: "운영 메뉴" })).toHaveCount(0);
});

test("소속 없는 관리자의 파트너 대행 열람은 새 문의를 읽음으로 바꾸지 않는다", async ({ page }) => {
  const id = await lead(OFFSET, "대행 문의");
  await login(page, admin, "/admin?tab=reports");
  await page.getByRole("link", { name: "파트너 대행 업무" }).click();
  await page.getByRole("navigation", { name: "파트너 고르기" }).getByRole("link", { name: "오프셋 포토" }).click();
  await expect(page).toHaveURL(new RegExp(`p=${OFFSET}`));
  await expect(page.getByText("관리자 대행 열람", { exact: true })).toBeVisible();
  await expect(page.getByText("운영자로 보고 있어요.", { exact: false })).toBeVisible();
  expect(await readAt(id)).toBeNull();
  await expect(page.getByRole("button", { name: "코드 발급", exact: true })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "운영 메뉴" })).toHaveCount(0);
});

test("사진을 올리는 중 운영으로 전환하면 기존 이탈 확인을 거친다", async ({ page }) => {
  await login(page, admin, "/me/new");
  await page.getByRole("button", { name: "다음", exact: true }).click();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  let held = false;
  await page.route(/\/storage\/v1\/object\/photos\//, async (route) => {
    if (route.request().method() === "POST") {
      held = true;
      await gate;
    }
    await route.continue();
  });
  try {
    const buffer = await sharp({ create: { width: 40, height: 50, channels: 3, background: "#456" } }).jpeg().toBuffer();
    await page.locator("input[type=file]").setInputFiles({ name: "surface.jpg", mimeType: "image/jpeg", buffer });
    await expect.poll(() => held).toBe(true);
    await page.getByRole("link", { name: "운영으로 전환" }).click();
    const dialog = page.getByRole("dialog", { name: "사진을 올리는 중이에요" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "계속 올리기" }).click();
    await expect(page).toHaveURL(/\/me\/new$/);
    release();
    await expect(page.getByTestId("photo-count")).toHaveText("1 / 20장");
    await page.getByRole("link", { name: "운영으로 전환" }).click();
    await expect(page).toHaveURL(/\/admin$/);
    await expect(page.locator("nav.nav")).toHaveCount(0);
  } finally {
    release();
  }
});

test("관리자·파트너 겸임 계정은 소속 업무와 대행 열람을 구분한다", async ({ page }) => {
  const own = await lead(LUMEN, "겸임 소속 문의");
  const delegated = await lead(OFFSET, "겸임 대행 문의");
  await login(page, mixed);
  await expect(page.locator("nav.nav a")).toHaveCount(3);
  await expect(page.getByRole("link", { name: "운영으로 전환" })).toBeVisible();
  await page.goto(`/partner?p=${LUMEN}`);
  await expect(page.getByText("소속 파트너 업무", { exact: true })).toBeVisible();
  await expect.poll(() => readAt(own)).not.toBeNull();
  await page.getByRole("navigation", { name: "파트너 고르기" }).getByRole("link", { name: "오프셋 포토" }).click();
  await expect(page.getByText("관리자 대행 열람", { exact: true })).toBeVisible();
  expect(await readAt(delegated)).toBeNull();
  await page.getByRole("link", { name: "운영으로 전환" }).click();
  await expect(page.locator("nav.nav")).toHaveCount(0);
});

test("작성자의 반려·신고 안내와 미리보기·후속 기록 연결은 사용자 화면에 남는다", async ({ page }) => {
  await login(page, owner);
  await page.goto(`/me/p/${rejectedId}`);
  await expect(page.getByText("검증용 반려 사유", { exact: false })).toBeVisible();
  await page.goto(`/me/p/${hiddenId}`);
  await expect(page.getByText(/신고.*비노출|신고.*숨/).first()).toBeVisible();
  await page.goto(`/p/${privateId}`);
  await expect(page.locator(".banner")).toContainText("내 화보 미리보기");
  await expect(page.getByRole("link", { name: /이전 화보/ })).toHaveAttribute("href", `/p/${publicId}`);
  await page.goto(`/me/p/${publicId}`);
  await expect(page.getByRole("link", { name: /후속 화보 만들기/ })).toHaveAttribute("href", `/me/new?prev=${publicId}`);
  await expect(page.getByRole("navigation", { name: "운영 메뉴" })).toHaveCount(0);
});
