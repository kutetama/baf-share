import { describe, expect, it } from "vitest";
import { pagesOf } from "@/lib/pages";

const keys = (photos: number, blocks: number) =>
  pagesOf(photos, blocks).map((p) => (p.k === "photo" ? `p${p.i}` : p.k === "block" ? `b${p.bi}` : p.k));

describe("pagesOf (프로토타입과 같은 순서)", () => {
  it("블록 없음: 커버 → 나머지 사진 → 끝", () => {
    expect(keys(3, 0)).toEqual(["cover", "p1", "p2", "end"]);
  });
  it("블록 사이에 사진을 최대 2장씩 끼운다", () => {
    expect(keys(5, 4)).toEqual(["cover", "p1", "b0", "p2", "p3", "b1", "p4", "b2", "b3", "end"]);
  });
  it("남은 사진은 뒤에 붙는다", () => {
    expect(keys(8, 1)).toEqual(["cover", "p1", "b0", "p2", "p3", "p4", "p5", "p6", "p7", "end"]);
  });
  it("사진 수 + 블록 수 + 끝 페이지", () => {
    expect(pagesOf(20, 5)).toHaveLength(20 + 5 + 1);
  });
});
