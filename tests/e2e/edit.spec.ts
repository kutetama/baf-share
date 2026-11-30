// 화보 편집: 사진을 넣고 빼고, 커버 문구를 바꿔 저장한다. 뺀 사진 파일은 저장 뒤 Storage 에서 지워진다.
//   npm run db:start && npm run env:local && npm run test:e2e
import { expect, test } from "@playwright/test";
import sharp from "sharp";
import { cleanup, createPictorial, makeUser, PW, service, type U } from "./seed";

let O: U;
const run = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

test.beforeAll(async () => {
  O = await makeUser("edit", run);
});
test.afterAll(async () => cleanup([O]));

test("만든 화보의 사진·글을 고치고 저장하면 관리 화면과 저장소에 반영된다", async ({ page }) => {
  const id = await createPictorial(O, "편집 전 화보");
  const { data: before } = await service().from("pictorial_photos").select("id, storage_path").eq("pictorial_id", id).order("position");
  const removed = before![2];

  // 로그인 → 관리 화면 → 편집 화면
  await page.goto(`/login?next=/me/p/${id}`);
  await page.locator("input[name=email]").fill(O.email);
  await page.locator("input[name=password]").fill(PW);
  await page.locator("button[type=submit]").click();
  await page.waitForURL((u) => u.pathname === `/me/p/${id}`);
  await page.getByRole("link", { name: "내용 편집" }).click();
  await page.waitForURL((u) => u.pathname === `/me/p/${id}/edit`);
  await expect(page.getByRole("heading", { name: "커버와 이야기" })).toBeVisible();
  const count = page.getByTestId("photo-count");
  await expect(count).toHaveText("3 / 20장");

  // 커버 문구 바꾸고, 사진 한 장 추가, 기존 셋째 사진 빼기
  await page.getByLabel("커버 문구").fill("편집 후 화보");
  const extra = await sharp({ create: { width: 300, height: 375, channels: 3, background: "#654" } }).jpeg().toBuffer();
  await page.locator("input[type=file]").setInputFiles({ name: "extra.jpg", mimeType: "image/jpeg", buffer: extra });
  await expect(count).toHaveText("4 / 20장", { timeout: 30_000 });
  await page.locator(".uploads .up").nth(2).getByRole("button", { name: "빼기" }).click();
  await expect(count).toHaveText("3 / 20장");

  // 저장 → 관리 화면으로 돌아오고 안내·제목·사진 수가 바뀐다
  await page.getByRole("button", { name: "저장" }).click();
  await page.waitForURL((u) => u.pathname === `/me/p/${id}` && u.searchParams.get("edited") === "saved");
  await expect(page.locator(".toast")).toHaveText("화보 내용을 저장했어요.");
  await expect(page.locator("h1")).toHaveText("편집 후 화보");
  await expect(page.getByText("사진 3장")).toBeVisible();

  // DB: 사진 행 3개(뺀 행 없음), 뺀 사진의 파일은 Storage 에서도 사라짐
  const { data: after } = await service().from("pictorial_photos").select("id").eq("pictorial_id", id);
  expect(after).toHaveLength(3);
  expect(after!.map((x) => x.id)).not.toContain(removed.id);
  await expect
    .poll(async () => {
      const { data } = await service().storage.from("photos").list(removed.storage_path);
      return (data ?? []).map((o) => o.name).sort();
    }, { timeout: 15_000 })
    .toEqual([]);
});
