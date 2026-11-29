// 새 화보 만들기: 사진을 올리는 중에 다른 버튼을 눌러도 올리던 사진이 사라지지 않게 ("올리다 다른 버튼 누르면 이동하고 업로드가 안 됨")
//   npm run db:start && npm run env:local && npm run test:e2e
// Storage 업로드 요청을 붙잡아 두는 것으로 느린 망을 흉내 낸다. 프로젝트마다 새 계정을 만들고 끝나면 지운다.
import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";
import { cleanup, makeUser, PW, service, type U } from "./seed";

test.describe.configure({ mode: "serial" });

let O: U;
const run = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
let jpegs: Buffer[] = [];

test.beforeAll(async () => {
  O = await makeUser("upload", run);
  jpegs = await Promise.all(
    ["#456", "#654", "#465", "#546"].map((bg) => sharp({ create: { width: 600, height: 750, channels: 3, background: bg } }).jpeg().toBuffer()),
  );
});
test.afterAll(async () => cleanup([O]));

/** Storage 로 원본을 올리는 요청을 release() 할 때까지 붙잡는다 */
async function holdUploads(page: Page) {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  let held = 0;
  await page.route(/\/storage\/v1\/object\/photos\//, async (route) => {
    if (route.request().method() === "POST") {
      held++;
      await gate;
    }
    await route.continue();
  });
  return {
    // 붙잡은 요청이 다 풀리면 이 route 는 그냥 통과시킨다 (unroute 하면 붙잡힌 요청과 겹쳐 오류가 난다)
    release,
    held: () => held,
  };
}

const files = (from: number, n: number) =>
  jpegs.slice(from, from + n).map((buffer, i) => ({ name: `p${from + i}.jpg`, mimeType: "image/jpeg", buffer }));

const dialog = (page: Page) => page.getByRole("dialog", { name: "사진을 올리는 중이에요" });
const count = (page: Page) => page.getByTestId("photo-count");
const tab = (page: Page, name: string) => page.locator("nav.nav").getByRole("link", { name });

/** 확인 창이 떠 있는 동안 아래 탭 자리를 눌러도 탭이 아니라 창(배경)이 받는지 */
async function tabCovered(page: Page, name: string) {
  const box = (await tab(page, name).boundingBox())!;
  return page.evaluate(
    ([x, y]) => {
      const el = document.elementFromPoint(x, y);
      return !!el && !el.closest("nav.nav") && !!el.closest("dialog[open]");
    },
    [box.x + box.width / 2, box.y + box.height / 2],
  );
}

async function draftFolders(draftId: string) {
  const { data } = await service().storage.from("photos").list(`${O.id}/${draftId}`, { limit: 100 });
  return (data ?? []).map((x) => x.name).sort();
}

test("올리는 중 이동을 막고, 다 올린 사진은 이어서 만들 수 있다", async ({ page }) => {
  await page.goto("/login?next=/me/new");
  await page.locator("input[name=email]").fill(O.email);
  await page.locator("input[name=password]").fill(PW);
  await page.locator("button[type=submit]").click();
  await page.waitForURL((u) => u.pathname === "/me/new");
  await page.getByRole("button", { name: "다음" }).click();
  await expect(page.getByRole("heading", { name: "사진 올리기" })).toBeVisible();

  // 1) 3장을 올리는 중: 다음·이전은 잠기고 'n/m' 이 보인다
  const hold = await holdUploads(page);
  await page.locator("input[type=file]").setInputFiles(files(0, 3));
  await expect(page.getByRole("button", { name: "사진 올리는 중 0/3" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "이전" })).toBeDisabled();
  await expect.poll(hold.held).toBe(3);

  // 2) 아래 탭을 누르면 확인 창. 창이 떠 있는 동안 탭은 눌리지 않는다. '계속 올리기'면 그대로 머문다.
  await tab(page, "둘러보기").click();
  await expect(dialog(page)).toBeVisible();
  await expect(dialog(page)).toContainText("나가면 올리던 사진이 사라져요. 나갈까요?");
  expect(await tabCovered(page, "둘러보기")).toBe(true);
  await dialog(page).getByRole("button", { name: "계속 올리기" }).click();
  await expect(dialog(page)).toBeHidden();
  expect(new URL(page.url()).pathname).toBe("/me/new");

  // 상단 '← 뒤로' 링크와 브라우저 뒤로가기도 같은 창
  await page.getByRole("link", { name: "뒤로" }).click();
  await expect(dialog(page)).toBeVisible();
  await page.keyboard.press("Escape"); // Esc = 계속 올리기
  await expect(dialog(page)).toBeHidden();
  await page.evaluate(() => history.back());
  await expect(dialog(page)).toBeVisible();
  await dialog(page).getByRole("button", { name: "계속 올리기" }).click();
  await expect(dialog(page)).toBeHidden();
  expect(new URL(page.url()).pathname).toBe("/me/new");

  // 3) 올리기가 끝나면 3장 모두 준비되고 버튼이 풀린다
  hold.release();
  await expect(count(page)).toHaveText("3 / 20장", { timeout: 30_000 });
  await expect(page.getByRole("button", { name: "다음" })).toBeEnabled();
  const draftId = await page.evaluate((uid) => JSON.parse(localStorage.getItem(`baf:new-draft:${uid}`) ?? "{}").draftId as string, O.id);
  expect(draftId).toMatch(/^[0-9a-f-]{36}$/);
  const finished = await draftFolders(draftId);
  expect(finished).toHaveLength(3);

  // 4) 한 장 더 올리는 중에 '내 화보' 탭 → 나가기: 이동하고, 끝까지 못 올린 사진은 Storage 에서 치운다
  const hold2 = await holdUploads(page);
  await page.locator("input[type=file]").setInputFiles(files(3, 1));
  await expect(page.getByRole("button", { name: "사진 올리는 중 0/1" })).toBeDisabled();
  await expect.poll(hold2.held).toBe(1);
  await tab(page, "내 화보").click();
  await expect(dialog(page)).toBeVisible();
  await dialog(page).getByRole("button", { name: "나가기" }).click();
  await page.waitForURL((u) => u.pathname === "/me");
  const uploaded = page.waitForResponse((r) => /\/storage\/v1\/object\/photos\//.test(r.url()) && r.request().method() === "POST");
  hold2.release();
  // 붙잡혀 있던 업로드가 (떠난 뒤에) 끝나도 4번째 사진 폴더는 남지 않는다
  expect((await uploaded).ok()).toBe(true);
  await expect.poll(() => draftFolders(draftId), { timeout: 15_000 }).toEqual(finished);

  // 5) 다시 '새 화보 만들기' → 이어서 만들기: 다 올린 3장이 그대로
  await page.getByRole("link", { name: "새 화보 만들기" }).click();
  await expect(page.getByRole("heading", { name: "만들던 화보가 있어요" })).toBeVisible();
  await expect(page.getByText("다 올린 사진 3장")).toBeVisible();
  await page.getByRole("button", { name: "이어서 만들기" }).click();
  await expect(page.getByRole("heading", { name: "사진 올리기" })).toBeVisible();
  await expect(count(page)).toHaveText("3 / 20장");
  await expect(page.locator(".uploads .up")).toHaveCount(3);
  await expect(page.locator(".uploads .up.failed")).toHaveCount(0);
  for (const img of await page.locator(".uploads img.photo").all())
    await expect.poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);

  // 다 올렸으니 이제는 막지 않는다
  await tab(page, "둘러보기").click();
  await page.waitForURL((u) => u.pathname === "/");
  await expect(dialog(page)).toHaveCount(0);
});

test("올리는 중에 창을 닫으면 경고하고, 끝까지 못 올린 사진 파일은 치운다", async ({ page, context }) => {
  await page.goto("/login?next=/me/new");
  await page.locator("input[name=email]").fill(O.email);
  await page.locator("input[name=password]").fill(PW);
  await page.locator("button[type=submit]").click();
  await page.waitForURL((u) => u.pathname === "/me/new");
  // 지난 테스트의 중간 저장이 있으면 새로 시작
  const fresh = page.getByRole("button", { name: "새로 만들기" });
  if (await fresh.isVisible().catch(() => false)) await fresh.click();
  await page.getByRole("button", { name: "다음" }).click();

  // 원본은 Storage 에 다 올라가고, 축소본 만들기(서버 액션)에서 붙잡힌 상태를 만든다
  let held = 0;
  await page.route(/\/me\/new(\?.*)?$/, async (route) => {
    if (route.request().method() === "POST" && route.request().headers()["next-action"]) {
      held++;
      return; // 응답하지 않는다: 창을 닫을 때 끊긴다
    }
    await route.continue();
  });
  const original = page.waitForResponse((r) => /\/storage\/v1\/object\/photos\/.+\/original$/.test(r.url()) && r.request().method() === "POST");
  await page.locator("input[type=file]").setInputFiles(files(0, 1));
  const path = decodeURIComponent(new URL((await original).url()).pathname).split("/object/photos/")[1];
  const [, draftId] = path.split("/");
  await expect.poll(() => held).toBe(1);
  expect(await draftFolders(draftId)).toHaveLength(1);

  // 창 닫기: beforeunload 경고가 뜨고(수락하면 닫힘), 닫힐 때 남은 파일을 지우라고 알린다
  let warned = false;
  page.on("dialog", (d) => {
    if (d.type() === "beforeunload") warned = true;
    void d.accept();
  });
  const other = await context.newPage(); // 컨텍스트를 살려 둔다
  await page.close({ runBeforeUnload: true });
  await expect.poll(() => warned).toBe(true);
  await expect.poll(() => draftFolders(draftId), { timeout: 15_000 }).toEqual([]);
  await other.close();
});
