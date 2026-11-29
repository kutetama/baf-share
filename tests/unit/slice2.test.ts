import { describe, expect, it } from "vitest";
import { auditText } from "@/lib/audit-text";
import { CHEER_KEYS, REPORT_REASONS } from "@/lib/constants";
import { checklistComplete, GUIDELINE_KEYS, GUIDELINES, pledgeText } from "@/lib/guidelines";
import { validVoter } from "@/lib/voter";

describe("심사 체크리스트", () => {
  it("모두 확인해야 완료", () => {
    expect(checklistComplete(GUIDELINE_KEYS)).toBe(true);
    expect(checklistComplete(GUIDELINE_KEYS.slice(1))).toBe(false);
    expect(checklistComplete([])).toBe(false);
  });
  it("모르는 키가 섞이면 완료 아님", () => {
    expect(checklistComplete([...GUIDELINE_KEYS, "extra"])).toBe(false);
  });
  it("일반 화보는 'AI 합성 아님' 항목이 있어야 완료", () => {
    expect(GUIDELINES.find((g) => g.key === "ai")?.label).toBe("AI로 생성·합성한 몸 사진 아님");
    expect(checklistComplete(GUIDELINE_KEYS.filter((k) => k !== "ai"))).toBe(false);
  });
  it("관리자 테스트 화보는 'ai' 항목 없이 완료", () => {
    const required = GUIDELINE_KEYS.filter((k) => k !== "ai");
    expect(checklistComplete(required, required)).toBe(true);
    expect(checklistComplete(required.slice(1), required)).toBe(false);
  });
});

describe("본인 서약 문구 (FR-06)", () => {
  it("일반 사용자는 AI 생성·합성 아님 문장까지 서약", () => {
    expect(pledgeText(false)).toBe("올리는 사진은 모두 본인이 찍힌 사진이며, 공개할 권한이 있습니다. AI로 생성하거나 합성한 사진이 아닙니다.");
  });
  it("관리자는 AI 문장이 빠진다", () => {
    expect(pledgeText(true)).toBe("올리는 사진은 모두 본인이 찍힌 사진이며, 공개할 권한이 있습니다.");
    expect(pledgeText(true)).not.toContain("AI");
  });
});

describe("고정 값 (DB check 제약과 같아야 함)", () => {
  it("응원 3종, 신고 사유 3종", () => {
    expect(CHEER_KEYS).toEqual(["steady", "inspired", "support"]);
    expect(REPORT_REASONS.map((r) => r.key)).toEqual(["unauthorized", "minor", "guideline"]);
  });
});

describe("익명 독자 키", () => {
  it("uuid 만 받는다", () => {
    expect(validVoter("6f1c9a7e-1b2c-4d3e-8f90-123456789abc")).toBe("6f1c9a7e-1b2c-4d3e-8f90-123456789abc");
    expect(validVoter("x")).toBeNull();
    expect(validVoter(undefined)).toBeNull();
    expect(validVoter("6F1C9A7E-1B2C-4D3E-8F90-123456789ABC")).toBeNull();
  });
});

describe("감사 로그 문장", () => {
  it("주요 동작을 읽을 수 있게 바꾼다", () => {
    expect(auditText({ action: "pictorial.visibility", detail: { from: "private", to: "public", review: "pending", title: "가" } })).toBe(
      "공개 범위 변경 · 「가」 비공개 → 공개 (심사 대기)",
    );
    expect(auditText({ action: "admin.review", detail: { decision: "approved", title: "가" } })).toBe("심사 승인 · 「가」");
    expect(auditText({ action: "admin.review", detail: { decision: "rejected", reason: "AI 합성 의심", title: "가" } })).toBe(
      "심사 반려 · 「가」 AI 합성 의심",
    );
    expect(auditText({ action: "report.create", detail: { reason: "minor", title: "가" } })).toBe("신고 접수 · 「가」 즉시 비노출 (미성년자 의심)");
    expect(auditText({ action: "admin.view", detail: {}, title: "나" })).toBe("관리자 열람 · 「나」");
    expect(auditText({ action: "share_link.reissue", detail: null })).toBe("공유 링크 재발급 (이전 링크 무효)");
  });
  it("모르는 동작은 키 그대로", () => {
    expect(auditText({ action: "x.y", detail: {} })).toBe("x.y");
  });
});
