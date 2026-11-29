import { describe, expect, it } from "vitest";
import { DRAFT_TTL_MS, DRAFT_VERSION, draftKey, parseDraft, resumeStep } from "@/lib/wizard-draft";

const uid = "11111111-1111-4111-8111-111111111111";
const now = 1_800_000_000_000;
const base = {
  v: DRAFT_VERSION,
  uid,
  draftId: "22222222-2222-4222-8222-222222222222",
  savedAt: now - 1000,
  step: 3,
  template: "gallery",
  prev: null,
  photos: [
    { id: "33333333-3333-4333-8333-333333333333", width: 1440, height: 1800 },
    { id: "44444444-4444-4444-8444-444444444444", width: null, height: null },
  ],
  pledge: true,
  title: "마흔하나",
  subtitle: "",
  theme: "직장인 루틴",
  period: "16주",
  blocks: [{ type: "quote", body: "  해냈다  " }, { type: "log", text: "" }],
  visibility: "link",
};
const raw = (o: object) => JSON.stringify(o);

describe("parseDraft", () => {
  it("저장한 값을 그대로 읽고, 이야기 블록은 정리한다", () => {
    const d = parseDraft(raw(base), uid, now)!;
    expect(d.draftId).toBe(base.draftId);
    expect(d.photos.map((p) => p.id)).toEqual(base.photos.map((p) => p.id));
    expect(d.template).toBe("gallery");
    expect(d.blocks).toEqual([{ type: "quote", body: "해냈다" }]);
  });
  it("다른 사용자·깨진 값·다른 버전·오래된 값은 버린다", () => {
    expect(parseDraft(raw(base), "55555555-5555-4555-8555-555555555555", now)).toBeNull();
    expect(parseDraft("{", uid, now)).toBeNull();
    expect(parseDraft(null, uid, now)).toBeNull();
    expect(parseDraft(raw({ ...base, v: 99 }), uid, now)).toBeNull();
    expect(parseDraft(raw({ ...base, savedAt: now - DRAFT_TTL_MS - 1 }), uid, now)).toBeNull();
    expect(parseDraft(raw({ ...base, photos: [{ id: "x", width: 1, height: 1 }] }), uid, now)).toBeNull();
    expect(parseDraft(raw({ ...base, template: "nope" }), uid, now)).toBeNull();
  });
  it("키는 사용자별", () => {
    expect(draftKey(uid)).toContain(uid);
  });
});

describe("resumeStep", () => {
  it("1·2단계는 그대로", () => {
    expect(resumeStep({ step: 1, pledge: false }, 0, 3)).toBe(1);
    expect(resumeStep({ step: 2, pledge: false }, 0, 3)).toBe(2);
  });
  it("사진이 모자라거나 서약이 없으면 사진 단계로", () => {
    expect(resumeStep({ step: 4, pledge: true }, 2, 3)).toBe(2);
    expect(resumeStep({ step: 3, pledge: false }, 5, 3)).toBe(2);
    expect(resumeStep({ step: 4, pledge: true }, 3, 3)).toBe(4);
  });
});
