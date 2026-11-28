import { describe, expect, it } from "vitest";
import { validateStep } from "@/lib/draft";
import { safeNext } from "@/lib/safe-next";

const base = { step: 2 as const, photoCount: 3, uploading: 0, pledge: true, title: "" };

describe("validateStep", () => {
  it("1·4단계는 막지 않는다", () => {
    expect(validateStep({ ...base, step: 1, photoCount: 0 })).toBe("");
    expect(validateStep({ ...base, step: 4 })).toBe("");
  });
  it("사진 3~20장 (FR-02)", () => {
    expect(validateStep({ ...base, photoCount: 2 })).toMatch(/3장 이상/);
    expect(validateStep({ ...base, photoCount: 21 })).toMatch(/20장까지/);
    expect(validateStep({ ...base, photoCount: 20 })).toBe("");
  });
  it("본인 서약 필수 (FR-06)", () => {
    expect(validateStep({ ...base, pledge: false })).toMatch(/본인 서약/);
  });
  it("올리는 중이면 기다린다", () => {
    expect(validateStep({ ...base, uploading: 1 })).toMatch(/올리는 중/);
  });
  it("커버 문구만 필수", () => {
    expect(validateStep({ ...base, step: 3, title: "  " })).toMatch(/커버 문구/);
    expect(validateStep({ ...base, step: 3, title: "첫 바프" })).toBe("");
  });
});

describe("safeNext", () => {
  it("같은 사이트 상대 경로만", () => {
    expect(safeNext("/me/new")).toBe("/me/new");
    expect(safeNext("//evil.com")).toBe("/me");
    expect(safeNext("/\\evil.com")).toBe("/me");
    expect(safeNext("https://evil.com")).toBe("/me");
    expect(safeNext(undefined)).toBe("/me");
  });
});
