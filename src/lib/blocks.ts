// 이야기 블록 (FR-03). 전부 선택이고, 순서대로 화보 한 페이지씩 된다.
// 프로토타입 v2 의 blocksEditor()/cleanBlocks() 를 옮긴 것.
import { z } from "zod";

export type MetricRow = { label: string; before: string; after: string };
export type QaItem = { q: string; a: string };

export type Block =
  | { type: "metrics"; rows: MetricRow[] }
  | { type: "log"; text: string }
  | { type: "qa"; items: QaItem[] }
  | { type: "text"; title: string; body: string }
  | { type: "quote"; body: string };

export type BlockType = Block["type"];

export const BLOCK_TYPES: BlockType[] = ["metrics", "log", "qa", "text", "quote"];

export const BLOCK_LABEL: Record<BlockType, [name: string, desc: string]> = {
  metrics: ["비포 / 애프터", "원하는 기록을 시작과 촬영일로"],
  log: ["운동 기록", "루틴, 식단을 한 줄씩"],
  qa: ["인터뷰", "질문을 고르거나 직접 만들기"],
  text: ["자유 글", "제목과 글을 마음대로"],
  quote: ["한 줄 인용", "크게 보여줄 한 문장"],
};

export const QUESTION_PRESETS = [
  "시작한 계기는?",
  "가장 힘들었던 순간은?",
  "식단은 어떻게 했나요?",
  "촬영 후 달라진 것은?",
  "다음 목표는?",
];

export const METRIC_SUGGESTIONS = ["체지방률", "체중", "플랭크", "스쿼트", "5km 달리기", "수면 시간"];

// 길이 제한 (DB 는 블록 전체 크기만 본다)
export const LIMITS = {
  blocks: 20,
  metricRows: 12,
  qaItems: 12,
  label: 30,
  value: 20,
  question: 80,
  answer: 600,
  logText: 2000,
  textTitle: 40,
  textBody: 3000,
  quote: 140,
  /** 이야기 전체 글자 수 (DB 의 blocks 크기 제한 200KB 안에 넉넉히 들어가는 값) */
  storyChars: 15000,
} as const;

/** 블록 안의 글자 수 합계 (전체 길이 제한용) */
export function storyChars(blocks: Block[]): number {
  let n = 0;
  for (const b of blocks) {
    if (b.type === "metrics") for (const r of b.rows) n += r.label.length + r.before.length + r.after.length;
    else if (b.type === "qa") for (const x of b.items) n += x.q.length + x.a.length;
    else if (b.type === "log") n += b.text.length;
    else if (b.type === "text") n += b.title.length + b.body.length;
    else n += b.body.length;
  }
  return n;
}

export function emptyBlock(type: BlockType): Block {
  switch (type) {
    case "metrics":
      return { type, rows: [{ label: "", before: "", after: "" }] };
    case "qa":
      return { type, items: [] };
    case "text":
      return { type, title: "", body: "" };
    case "log":
      return { type, text: "" };
    case "quote":
      return { type, body: "" };
  }
}

const s = (v: unknown) => (typeof v === "string" ? v : "");
const t = (v: unknown, max: number) => s(v).trim().slice(0, max);

/**
 * 저장 직전 정리: 앞뒤 공백 제거, 빈 줄·빈 항목 제거, 내용 없는 블록 제거, 길이 자르기.
 * 모르는 type 이나 모양이 틀린 원소는 버린다 (서버에서도 다시 돌린다).
 */
export function cleanBlocks(input: unknown): Block[] {
  if (!Array.isArray(input)) return [];
  const out: Block[] = [];
  for (const raw of input) {
    if (!raw || typeof raw !== "object") continue;
    const b = raw as Record<string, unknown>;
    switch (b.type) {
      case "metrics": {
        const rows = (Array.isArray(b.rows) ? b.rows : [])
          .map((r: Record<string, unknown>) => ({
            label: t(r?.label, LIMITS.label),
            before: t(r?.before, LIMITS.value),
            after: t(r?.after, LIMITS.value),
          }))
          .filter((r) => r.label && (r.before || r.after))
          .slice(0, LIMITS.metricRows);
        if (rows.length) out.push({ type: "metrics", rows });
        break;
      }
      case "qa": {
        const items = (Array.isArray(b.items) ? b.items : [])
          .map((x: Record<string, unknown>) => ({ q: t(x?.q, LIMITS.question), a: t(x?.a, LIMITS.answer) }))
          .filter((x) => x.q && x.a)
          .slice(0, LIMITS.qaItems);
        if (items.length) out.push({ type: "qa", items });
        break;
      }
      case "log": {
        const text = logLines(s(b.text)).join("\n").slice(0, LIMITS.logText);
        if (text) out.push({ type: "log", text });
        break;
      }
      case "text": {
        const title = t(b.title, LIMITS.textTitle);
        const body = s(b.body).trim().slice(0, LIMITS.textBody);
        if (body) out.push({ type: "text", title, body });
        break;
      }
      case "quote": {
        const body = t(b.body, LIMITS.quote);
        if (body) out.push({ type: "quote", body });
        break;
      }
      default:
        break;
    }
  }
  return out.slice(0, LIMITS.blocks);
}

/** 운동 기록: 한 줄에 하나. 빈 줄은 버린다. */
export function logLines(text: string): string[] {
  return text
    .split("\n")
    .map((x) => x.trim())
    .filter(Boolean);
}

/** 자유 글 본문: 문단 = 빈 줄이 아닌 줄 */
export function paragraphs(text: string): string[] {
  return text
    .split("\n")
    .map((x) => x.trim())
    .filter(Boolean);
}

// 정리된 결과의 모양을 확인하는 스키마 (서버 액션에서 cleanBlocks 뒤에 한 번 더 확인)
const str = (max: number) => z.string().max(max);
export const blockSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("metrics"),
    rows: z
      .array(z.object({ label: str(LIMITS.label).min(1), before: str(LIMITS.value), after: str(LIMITS.value) }))
      .min(1)
      .max(LIMITS.metricRows),
  }),
  z.object({ type: z.literal("log"), text: str(LIMITS.logText).min(1) }),
  z.object({
    type: z.literal("qa"),
    items: z
      .array(z.object({ q: str(LIMITS.question).min(1), a: str(LIMITS.answer).min(1) }))
      .min(1)
      .max(LIMITS.qaItems),
  }),
  z.object({ type: z.literal("text"), title: str(LIMITS.textTitle), body: str(LIMITS.textBody).min(1) }),
  z.object({ type: z.literal("quote"), body: str(LIMITS.quote).min(1) }),
]);
export const blocksSchema = z.array(blockSchema).max(LIMITS.blocks);

/** DB 에서 읽은 jsonb 를 안전하게 Block[] 로 (모양이 틀린 건 버림) */
export function parseBlocks(v: unknown): Block[] {
  return cleanBlocks(v);
}

/** 후속 화보: 이전 화보의 비포/애프터 '촬영일' 값을 새 화보의 '시작' 값으로 */
export function carryOverMetrics(prev: Block[]): Block[] {
  const mb = prev.find((b): b is Extract<Block, { type: "metrics" }> => b.type === "metrics");
  if (!mb) return [];
  return [{ type: "metrics", rows: mb.rows.map((m) => ({ label: m.label, before: m.after, after: "" })) }];
}
