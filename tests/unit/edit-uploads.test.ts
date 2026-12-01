import { describe, expect, it } from "vitest";
import { CLEANUP_RETRY_DELAY, EditUploads, queueEditCleanup, readEditCleanup } from "@/lib/edit-uploads";

describe("편집 업로드 생명주기", () => {
  it("업로드 완료 사진도 저장하지 않고 이탈하면 정리한다", () => {
    const uploads = new EditUploads();
    uploads.add("new-ready");
    expect(uploads.abandon()).toEqual(["new-ready"]);
    expect(uploads.isDropped("new-ready")).toBe(true);
  });
  it("화면 목록에서 뺀 업로드도 이탈 목록과 늦은 완료 정리에 남긴다", () => {
    const uploads = new EditUploads();
    uploads.add("removed-uploading");
    uploads.drop("removed-uploading");
    expect(uploads.abandon()).toEqual(["removed-uploading"]);
    expect(uploads.isDropped("removed-uploading")).toBe(true);
  });
  it("커밋된 사진은 지키고 저장 목록에서 빠진 업로드만 정리한다", () => {
    const uploads = new EditUploads();
    uploads.add("saved");
    uploads.add("removed");
    uploads.drop("removed");
    uploads.commit(["original", "saved"]);
    expect(uploads.abandon()).toEqual(["removed"]);
    expect(uploads.isDropped("saved")).toBe(false);
  });
  it("실패한 저장은 커밋하지 않아 완료·처리 중·제거한 새 사진 모두 정리한다", () => {
    const uploads = new EditUploads();
    for (const id of ["ready", "uploading", "removed"]) uploads.add(id);
    uploads.drop("removed");
    expect(uploads.abandon()).toEqual(["ready", "uploading", "removed"]);
  });
});

describe("놓친 정리 요청 재시도", () => {
  const a = "00000000-0000-4000-8000-000000000001";
  const b = "00000000-0000-4000-8000-000000000002";
  it("이전 정리 의도를 보존하고 중복 이탈로 재시도 시각을 늦추지 않는다", () => {
    const first = queueEditCleanup(null, [a], 100);
    const retry = queueEditCleanup(JSON.stringify(first), [a, b], 200);
    expect(retry).toEqual({ [a]: 100, [b]: 200 });
    expect(readEditCleanup(JSON.stringify(retry))).toEqual(retry);
    expect(CLEANUP_RETRY_DELAY).toBe(60_000);
  });
  it("손상된 브라우저 저장소를 무시한다", () => {
    for (const raw of ["bad json", "null", "[]", '{"wrong":123}']) expect(readEditCleanup(raw)).toEqual({});
  });
});
