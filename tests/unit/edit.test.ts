import { describe, expect, it } from "vitest";
import { editNotice, removedPhotoPaths } from "@/lib/edit";

describe("화보 편집: 뺀 사진 정리", () => {
  const before = [
    { id: "a", storage_path: "u/p/a" },
    { id: "b", storage_path: "u/p/b" },
    { id: "c", storage_path: "u/p/c" },
  ];
  it("남긴 id 의 파일은 건드리지 않는다", () => {
    expect(removedPhotoPaths(before, ["a", "c"])).toEqual(["u/p/b"]);
  });
  it("모두 남기면 빈 목록", () => {
    expect(removedPhotoPaths(before, ["a", "b", "c"])).toEqual([]);
  });
  it("순서만 바뀐 경우(같은 id)에는 아무것도 지우지 않는다", () => {
    expect(removedPhotoPaths(before, ["c", "b", "a"])).toEqual([]);
  });
  it("새 사진 id 가 섞여도 기존 사진 판단만 한다", () => {
    expect(removedPhotoPaths(before, ["a", "new-1", "new-2"])).toEqual(["u/p/b", "u/p/c"]);
  });
});

describe("화보 편집: 심사 안내", () => {
  it("공개 중 승인된 화보는 바뀐 내용만 다시 심사", () => {
    expect(editNotice({ visibility: "public", review: "approved" })).toContain("심사 대기");
    expect(editNotice({ visibility: "public", review: "approved" })).toContain("승인받은 내용 그대로면 바로 공개");
  });
  it("심사 중이면 저장한 내용으로 심사", () => {
    expect(editNotice({ visibility: "public", review: "pending" })).toContain("심사 중");
  });
  it("반려 상태는 다시 신청 안내", () => {
    expect(editNotice({ visibility: "public", review: "rejected" })).toContain("다시 신청");
  });
  it("링크 공유·비공개는 바로 반영", () => {
    expect(editNotice({ visibility: "link", review: "none" })).toContain("바로 반영");
    expect(editNotice({ visibility: "private", review: "none" })).toContain("바로 반영");
    expect(editNotice({ visibility: "public", review: "none" })).toContain("공개를 신청");
  });
});
