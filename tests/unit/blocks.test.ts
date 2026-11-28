import { describe, expect, it } from "vitest";
import { blocksSchema, carryOverMetrics, cleanBlocks, emptyBlock, LIMITS, logLines, storyChars } from "@/lib/blocks";

describe("cleanBlocks", () => {
  it("빈 블록은 모두 빠진다 (새로 추가만 하고 안 채운 블록)", () => {
    const blocks = (["metrics", "log", "qa", "text", "quote"] as const).map(emptyBlock);
    expect(cleanBlocks(blocks)).toEqual([]);
  });

  it("순서를 지킨다", () => {
    const out = cleanBlocks([
      { type: "quote", body: "한 문장" },
      { type: "log", text: "a" },
      { type: "text", title: "", body: "본문" },
    ]);
    expect(out.map((b) => b.type)).toEqual(["quote", "log", "text"]);
  });

  it("비포/애프터: 항목 이름이 있고 값이 하나라도 있는 줄만 남긴다", () => {
    const out = cleanBlocks([
      {
        type: "metrics",
        rows: [
          { label: " 체지방률 ", before: " 27% ", after: "21%" },
          { label: "체중", before: "", after: "" }, // 값 없음
          { label: "", before: "1", after: "2" }, // 이름 없음
          { label: "플랭크", before: "", after: "2분" }, // 하나만 있어도 됨
        ],
      },
    ]);
    expect(out).toEqual([
      {
        type: "metrics",
        rows: [
          { label: "체지방률", before: "27%", after: "21%" },
          { label: "플랭크", before: "", after: "2분" },
        ],
      },
    ]);
  });

  it("어떤 라벨이든 받는다 (체지방 필드 필수 아님)", () => {
    const out = cleanBlocks([{ type: "metrics", rows: [{ label: "계단 5층", before: "숨참", after: "한 번에" }] }]);
    expect(out).toHaveLength(1);
  });

  it("인터뷰: 질문과 답이 모두 있는 것만", () => {
    const out = cleanBlocks([
      {
        type: "qa",
        items: [
          { q: "시작한 계기는?", a: "건강검진" },
          { q: "다음 목표는?", a: "   " },
          { q: "직접 만든 질문", a: "답" },
        ],
      },
    ]);
    expect(out).toEqual([
      {
        type: "qa",
        items: [
          { q: "시작한 계기는?", a: "건강검진" },
          { q: "직접 만든 질문", a: "답" },
        ],
      },
    ]);
  });

  it("운동 기록: 빈 줄과 앞뒤 공백 제거", () => {
    const out = cleanBlocks([{ type: "log", text: "\n  주 4회 근력 \n\n 저녁 탄수화물 절반\n" }]);
    expect(out).toEqual([{ type: "log", text: "주 4회 근력\n저녁 탄수화물 절반" }]);
    expect(logLines("a\n\n b ")).toEqual(["a", "b"]);
  });

  it("자유 글: 제목만 있고 본문이 없으면 빠진다", () => {
    expect(cleanBlocks([{ type: "text", title: "제목만", body: " " }])).toEqual([]);
    expect(cleanBlocks([{ type: "text", title: "", body: "본문" }])).toEqual([{ type: "text", title: "", body: "본문" }]);
  });

  it("모르는 type, 객체가 아닌 값, 배열이 아닌 입력은 버린다", () => {
    expect(cleanBlocks("nope")).toEqual([]);
    expect(cleanBlocks(null)).toEqual([]);
    expect(cleanBlocks([1, "x", null, { type: "script", body: "<x>" }, { type: "quote", body: "ok" }])).toEqual([
      { type: "quote", body: "ok" },
    ]);
  });

  it("모양이 틀린 필드(문자열 대신 숫자·객체)에도 터지지 않는다", () => {
    expect(
      cleanBlocks([
        { type: "metrics", rows: "x" },
        { type: "qa", items: [{ q: 1, a: {} }] },
        { type: "log", text: 42 },
        { type: "quote", body: ["a"] },
      ]),
    ).toEqual([]);
  });

  it("길이 제한으로 자르고 블록 수도 제한한다", () => {
    const long = "가".repeat(500);
    const [q] = cleanBlocks([{ type: "quote", body: long }]);
    expect(q.type === "quote" && q.body.length).toBe(LIMITS.quote);
    const many = Array.from({ length: 40 }, () => ({ type: "quote", body: "a" }));
    expect(cleanBlocks(many)).toHaveLength(LIMITS.blocks);
  });

  it("정리 결과는 항상 스키마를 통과한다", () => {
    const out = cleanBlocks([
      { type: "metrics", rows: [{ label: "x".repeat(100), before: "y".repeat(100), after: "" }] },
      { type: "qa", items: Array.from({ length: 30 }, (_, i) => ({ q: `q${i}`, a: "a" })) },
      { type: "text", title: "t".repeat(200), body: "b".repeat(9000) },
    ]);
    expect(blocksSchema.safeParse(out).success).toBe(true);
  });
});

describe("carryOverMetrics (후속 화보)", () => {
  it("이전 화보의 촬영일 값을 새 화보의 시작 값으로", () => {
    expect(
      carryOverMetrics([
        { type: "quote", body: "x" },
        { type: "metrics", rows: [{ label: "벽 서기", before: "1분", after: "5분" }] },
      ]),
    ).toEqual([{ type: "metrics", rows: [{ label: "벽 서기", before: "5분", after: "" }] }]);
  });
  it("비포/애프터가 없으면 빈 배열", () => {
    expect(carryOverMetrics([{ type: "log", text: "a" }])).toEqual([]);
  });
});

describe("전체 길이 한도와 DB 크기 제한", () => {
  it("한도 안의 최악 입력(한글, 줄바꿈 많음)도 DB 제한 200KB 안에 든다", () => {
    // 한글 3바이트 + 줄바꿈 이스케이프(\n → 2바이트)를 섞어 storyChars 한도까지 채움
    const chunk = "가\n".repeat(LIMITS.textBody / 2);
    const blocks = [];
    let left = LIMITS.storyChars;
    while (left > 0) {
      const body = chunk.slice(0, Math.min(left, LIMITS.textBody));
      blocks.push({ type: "text" as const, title: "", body });
      left -= body.length;
    }
    const cleaned = cleanBlocks(blocks);
    expect(storyChars(cleaned)).toBeLessThanOrEqual(LIMITS.storyChars);
    expect(Buffer.byteLength(JSON.stringify(cleaned))).toBeLessThan(200_000);
  });
  it("editor 최대치(블록 20개 × 3,000자)는 storyChars 한도로 걸러진다", () => {
    const blocks = Array.from({ length: 20 }, () => ({ type: "text" as const, title: "", body: "가".repeat(LIMITS.textBody) }));
    expect(storyChars(cleanBlocks(blocks))).toBeGreaterThan(LIMITS.storyChars);
  });
});
