// 화보 편집: 사진을 넣고 빼고, 커버 문구를 바꿔 저장한다. 뺀 사진 파일은 저장 뒤 Storage 에서 지워진다.
//   npm run db:start && npm run env:local && npm run test:e2e
import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";
import { cleanup, createPictorial, makeUser, PW, service, type U } from "./seed";

let O: U;
let B: U;
const run = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

test.beforeAll(async () => {
  O = await makeUser("edit", run);
  B = await makeUser("edit-other", run);
});
test.afterAll(async () => cleanup([O, B]));

async function openEditor(page: Page, id: string) {
  await page.goto(`/login?next=/me/p/${id}/edit`);
  await page.locator("input[name=email]").fill(O.email);
  await page.locator("input[name=password]").fill(PW);
  await page.locator("button[type=submit]").click();
  await page.waitForURL((u) => u.pathname === `/me/p/${id}/edit`);
  await expect(page.getByTestId("photo-count")).toHaveText("3 / 20장");
}

async function addPhoto(page: Page) {
  const buffer = await sharp({ create: { width: 300, height: 375, channels: 3, background: "#654" } }).jpeg().toBuffer();
  await page.locator("input[type=file]").setInputFiles({ name: "extra.jpg", mimeType: "image/jpeg", buffer });
}

async function attached(id: string) {
  const { data, error } = await service().from("pictorial_photos").select("id, storage_path").eq("pictorial_id", id).order("position");
  expect(error).toBeNull();
  return data!;
}

async function objectNames(prefix: string) {
  const { data, error } = await service().storage.from("photos").list(prefix);
  expect(error).toBeNull();
  return (data ?? []).map((o) => o.name).sort();
}

test("업로드 완료 후 취소하면 새 사진만 지우고 원래 사진·글을 보존한다", async ({ page }) => {
  const id = await createPictorial(O, "취소 전 원래 글");
  const before = await attached(id);
  await openEditor(page, id);
  await page.getByLabel("커버 문구").fill("저장하지 않은 글");
  await addPhoto(page);
  await expect(page.getByTestId("photo-count")).toHaveText("4 / 20장", { timeout: 30_000 });
  const folders = await objectNames(`${O.id}/${id}`);
  const added = folders.find((pid) => !before.some((p) => p.id === pid))!;
  expect(added).toBeTruthy();
  await page.getByRole("link", { name: "취소", exact: true }).click();
  // Works on the old editor too, so this regression fails on leaked objects.
  const leave = page.getByRole("button", { name: "나가기", exact: true });
  if (await leave.isVisible()) await leave.click();
  await page.waitForURL((u) => u.pathname === `/me/p/${id}`);
  await expect.poll(() => objectNames(`${O.id}/${id}/${added}`)).toEqual([]);
  expect(await attached(id)).toEqual(before);
  for (const photo of before) expect(await objectNames(photo.storage_path)).toEqual(["display.jpg", "thumb.jpg"]);
  expect((await service().from("pictorials").select("title").eq("id", id).single()).data!.title).toBe("취소 전 원래 글");
});

test("업로드 중 화면에서 뺀 사진도 이탈할 때 정리한다", async ({ page }) => {
  const id = await createPictorial(O, "업로드 제거");
  await openEditor(page, id);
  let uploaded!: () => void;
  const didUpload = new Promise<void>((resolve) => { uploaded = resolve; });
  let release!: () => void;
  const hold = new Promise<void>((resolve) => { release = resolve; });
  let prefix = "";
  await page.route("**/storage/v1/object/photos/**/original", async (route) => {
    prefix = new URL(route.request().url()).pathname.split("/photos/")[1].replace(/\/original$/, "");
    const response = await route.fetch(); // The object exists, but the UI is still uploading.
    uploaded();
    await hold;
    await route.fulfill({ response }).catch(() => {});
  });
  try {
    await addPhoto(page);
    await didUpload;
    // The busy overlay covers pointer input, but the existing control is keyboard accessible.
    const remove = page.locator(".uploads .up").last().getByRole("button", { name: "빼기" });
    await remove.focus();
    await remove.press("Enter");
    await page.getByRole("link", { name: "취소", exact: true }).click();
    const leave = page.getByRole("button", { name: "나가기", exact: true });
    if (await leave.isVisible()) await leave.click();
    await page.waitForURL((u) => u.pathname === `/me/p/${id}`);
    await expect.poll(() => objectNames(prefix)).toEqual([]);
    expect(await attached(id)).toHaveLength(3);
  } finally {
    release();
  }
});

test("새로고침 beacon과 지연된 정리 재시도는 저장된 사진을 지키고 미저장 사진만 지운다", async ({ page }) => {
  const id = await createPictorial(O, "새로고침 정리");
  const before = await attached(id);
  await openEditor(page, id);
  await addPhoto(page);
  await expect(page.getByTestId("photo-count")).toHaveText("4 / 20장", { timeout: 30_000 });
  const added = (await objectNames(`${O.id}/${id}`)).find((pid) => !before.some((p) => p.id === pid))!;
  page.once("dialog", (dialog) => dialog.accept());
  await page.reload();
  await expect(page.getByTestId("photo-count")).toHaveText("3 / 20장");
  await expect.poll(() => objectNames(`${O.id}/${id}/${added}`)).toEqual([]);
  // Simulate a missed cleanup from a previous page, plus a response-lost save:
  // the journal can contain a committed id and the server must keep it.
  const ghost = crypto.randomUUID();
  const prefix = `${O.id}/${id}/${ghost}`;
  expect((await service().storage.from("photos").upload(`${prefix}/original`, Buffer.from("abandoned"), { contentType: "image/jpeg" })).error).toBeNull();
  await page.evaluate(({ key, ids }) => {
    localStorage.setItem(key, JSON.stringify(Object.fromEntries(ids.map((id) => [id, Date.now() - 120_000]))));
  }, { key: `baf:edit-cleanup:${O.id}:${id}`, ids: [before[0].id, ghost] });
  await page.reload();
  await expect.poll(() => objectNames(prefix)).toEqual([]);
  expect(await objectNames(before[0].storage_path)).toEqual(["display.jpg", "thumb.jpg"]);
});

test("정리 엔드포인트는 남의 화보·저장된 사진과 다른 출처 요청을 거절한다", async ({ page }) => {
  const id = await createPictorial(O, "정리 권한");
  const otherId = await createPictorial(B, "남의 화보");
  const original = (await attached(id))[0];
  const foreign = (await attached(otherId))[0];
  await openEditor(page, id);
  expect((await page.request.post(`/me/p/${id}/edit/discard`, {
    headers: { origin: "https://another-origin.invalid" }, data: { ids: [original.id] },
  })).status()).toBe(403);
  expect((await page.request.post(`/me/p/${otherId}/edit/discard`, { data: { ids: [foreign.id] } })).status()).toBe(204);
  expect((await page.request.post(`/me/p/${id}/edit/discard`, { data: { ids: [original.id] } })).status()).toBe(204);
  for (const photo of [original, foreign]) expect(await objectNames(photo.storage_path)).toEqual(["display.jpg", "thumb.jpg"]);
});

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
  for (const photo of await attached(id)) expect(await objectNames(photo.storage_path)).toEqual(["display.jpg", "thumb.jpg"]);
  await expect
    .poll(async () => {
      const { data } = await service().storage.from("photos").list(removed.storage_path);
      return (data ?? []).map((o) => o.name).sort();
    }, { timeout: 15_000 })
    .toEqual([]);
});
