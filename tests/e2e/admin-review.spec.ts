// 운영 → 심사 화면 클릭 회귀 테스트 ("승인 페이지 클릭이 엉뚱한 데로 감", "체크박스를 누르면 아래 것이 체크됨")
//   npm run db:start && npm run env:local && npm run test:e2e
// 프로젝트마다(phone 390px · desktop · iphone=WebKit) 새 운영자·주인 계정과 화보를 만들고 끝나면 지운다.
import { expect, test, type Locator, type Page } from "@playwright/test";
import { anon, approve, cleanup, createPictorial, makeUser, PW, row, type U } from "./seed";

test.describe.configure({ mode: "serial" });

let M: U, O: U;
const run = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
const T = { a: `심사A ${run}`, b: `심사B ${run}`, c: `심사C ${run}`, d: `신고D ${run}`, e: `관리자E ${run}` };
const id: Record<keyof typeof T, string> = { a: "", b: "", c: "", d: "", e: "" };

test.beforeAll(async () => {
  [M, O] = await Promise.all([makeUser("admin", run, "admin"), makeUser("owner", run)]);
  id.a = await createPictorial(O, T.a, { visibility: "public" });
  id.b = await createPictorial(O, T.b, { visibility: "public", series_prev_id: id.a });
  id.c = await createPictorial(O, T.c, { visibility: "public" });
  // 주인이 관리자인 테스트 화보: 'ai' 항목 없이 5개
  id.e = await createPictorial(M, T.e, { visibility: "public" });
  // 신고 탭용: 공개·승인된 화보를 익명 독자가 신고 → 즉시 비노출
  id.d = await createPictorial(O, T.d, { visibility: "public" });
  await approve(M, id.d);
  const { error } = await anon().rpc("submit_report", { p_pictorial: id.d, p_reason: "guideline", p_detail: "e2e" });
  if (error) throw error;
});
test.afterAll(async () => cleanup([M, O]));

async function login(page: Page) {
  await page.goto("/login?next=/admin");
  await page.locator("input[name=email]").fill(M.email);
  await page.locator("input[name=password]").fill(PW);
  await page.locator("button[type=submit]").click();
  await page.waitForURL((u) => u.pathname === "/admin");
}

const card = (page: Page, title: string) => page.locator(".rcard").filter({ has: page.getByText(title, { exact: true }) });
const states = (c: Locator) => c.locator(".checklist input[type=checkbox]").evaluateAll((xs) => xs.map((x) => ((x as HTMLInputElement).checked ? "1" : "0")).join(""));
const only = (i: number, n: number) => Array.from({ length: n }, (_, k) => (k === i ? "1" : "0")).join("");

/** 카드 c 의 줄을 하나씩: 글자 → 상자 가운데 → 줄 오른쪽 빈 곳을 눌러, 매번 그 줄만 바뀌는지 본다 */
async function eachRowTogglesAlone(page: Page, c: Locator, n: number) {
  const rows = c.locator(".checklist label.check");
  await expect(rows).toHaveCount(n);
  const none = "0".repeat(n);
  for (let i = 0; i < n; i++) {
    const r = rows.nth(i);
    await r.locator("span").click();
    await expect.poll(() => states(c)).toBe(only(i, n));
    // 상자 가운데 좌표를 직접 누른다 (그려진 위치와 눌리는 위치가 어긋나 다른 줄이 눌리면 여기서 걸린다)
    await r.locator("input").scrollIntoViewIfNeeded();
    const box = (await r.locator("input").boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect.poll(() => states(c)).toBe(none);
    const rb = (await r.boundingBox())!;
    await page.mouse.click(rb.x + rb.width - 6, rb.y + rb.height / 2);
    await expect.poll(() => states(c)).toBe(only(i, n));
    await r.locator("input").uncheck();
    expect(new URL(page.url()).pathname).toBe("/admin");
  }
  // 줄마다 손가락으로 누를 만한 높이(44px)이고, 서로 겹치지 않는다
  const boxes = await rows.evaluateAll((ls) => ls.map((l) => l.getBoundingClientRect()).map((r) => ({ top: r.top, bottom: r.bottom })));
  for (const [k, bx] of boxes.entries()) {
    expect(bx.bottom - bx.top).toBeGreaterThanOrEqual(44);
    if (k) expect(bx.top).toBeGreaterThanOrEqual(boxes[k - 1].bottom - 0.5);
  }
}

test("체크리스트: 글자·상자 어디를 눌러도 그 항목만 바뀌고 다른 줄·다른 카드·주소는 그대로", async ({ page }) => {
  await login(page);
  await eachRowTogglesAlone(page, card(page, T.a), 6);
  expect(await states(card(page, T.b))).toBe("000000");
  // 관리자 테스트 화보는 'ai' 항목 없이 5개, 다섯 개만 확인하면 승인 버튼이 켜진다
  const e = card(page, T.e);
  await eachRowTogglesAlone(page, e, 5);
  await expect(e.locator('.checklist [data-key="ai"]')).toHaveCount(0);
  for (const r of await e.locator(".checklist label.check").all()) await r.click();
  await expect(e.getByRole("button", { name: "승인하고 공개" })).toBeEnabled();
});

test("화보 전체 보기: 그 화보의 심사용 열람이 열리고, 시리즈·뒤로도 운영 화면 안에서 움직인다", async ({ page }) => {
  await login(page);
  await card(page, T.b).getByRole("link", { name: "화보 전체 보기" }).click();
  await page.waitForURL((u) => u.pathname === `/admin/p/${id.b}`);
  await expect(page.locator(".banner")).toContainText("심사용 열람");
  await expect(page.getByText(T.b).first()).toBeAttached();
  // 시리즈 이전 화보(심사 대기)도 공개 뷰어(404)가 아니라 심사용 열람으로
  const prev = page.getByRole("link", { name: /이전 화보/ });
  await expect(prev).toHaveAttribute("href", `/admin/p/${id.a}`);
  await page.getByRole("link", { name: "뒤로" }).click();
  await page.waitForURL((u) => u.pathname === "/admin" && !u.searchParams.get("tab"));
  await expect(card(page, T.b)).toBeVisible();
});

test("승인·반려: 누른 카드의 화보에만 적용되고 심사 목록에 머문다", async ({ page }) => {
  await login(page);
  const a = card(page, T.a);
  for (const r of await a.locator(".checklist label.check").all()) await r.click();
  await a.getByRole("button", { name: "승인하고 공개" }).click();
  await expect(a).toHaveCount(0);
  expect((await row(id.a)).review).toBe("approved");
  expect((await row(id.b)).review).toBe("pending");
  expect((await row(id.c)).review).toBe("pending");
  expect(new URL(page.url()).pathname).toBe("/admin");

  const c = card(page, T.c);
  await c.getByLabel("반려 사유", { exact: true }).selectOption("AI 합성 의심");
  await c.getByRole("button", { name: "반려" }).click();
  await expect(c).toHaveCount(0);
  const rc = await row(id.c);
  expect(rc.review).toBe("rejected");
  expect(rc.reject_reason).toBe("AI 합성 의심");
  expect((await row(id.b)).review).toBe("pending");
  expect(new URL(page.url()).pathname).toBe("/admin");
  await expect(card(page, T.b)).toBeVisible();
});

test("신고 탭: 확인하기는 그 화보의 심사용 열람으로, 뒤로는 신고 탭으로", async ({ page }) => {
  await login(page);
  await page.locator("nav.tabs a", { hasText: "신고" }).click();
  await page.waitForURL((u) => u.searchParams.get("tab") === "reports");
  const r = page.locator(".rcard").filter({ has: page.getByText(T.d, { exact: true }) });
  await r.getByRole("link", { name: "확인하기" }).click();
  await page.waitForURL((u) => u.pathname === `/admin/p/${id.d}`);
  await expect(page.locator(".banner")).toContainText("심사용 열람");
  await page.getByRole("link", { name: "뒤로" }).click();
  await page.waitForURL((u) => u.pathname === "/admin" && u.searchParams.get("tab") === "reports");
  await expect(page.locator("nav.tabs a.on")).toContainText("신고");
});
