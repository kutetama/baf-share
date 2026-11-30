import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { blocksSchema, cleanBlocks, LIMITS, storyChars } from "@/lib/blocks";
import { PERIOD_MAX, PHOTO_MAX, PHOTO_MIN, SUBTITLE_MAX, TEMPLATE_KEYS, THEMES, TITLE_MAX } from "@/lib/constants";
import * as photos from "@/lib/photos";
import * as seed from "../../scripts/seed-test-pictorials.mjs";

describe("seed-test-pictorials", () => {
  it("사진 처리 설정이 앱(src/lib/photos.ts)과 같다", () => {
    expect(seed.BUCKET).toBe(photos.BUCKET);
    expect(seed.DISPLAY_LONG_EDGE).toBe(photos.DISPLAY_LONG_EDGE);
    expect(seed.THUMB_LONG_EDGE).toBe(photos.THUMB_LONG_EDGE);
    expect(seed.SHARP_INPUT).toEqual(photos.SHARP_INPUT);
    expect(seed.DISPLAY_JPEG).toEqual(photos.DISPLAY_JPEG);
    expect(seed.THUMB_JPEG).toEqual(photos.THUMB_JPEG);
  });

  it("화보 내용이 만들기 화면의 검증(createPictorial)을 그대로 통과한다", () => {
    for (const p of seed.PICTORIALS) {
      expect(TEMPLATE_KEYS).toContain(p.template);
      expect(THEMES).toContain(p.theme);
      expect(p.title.trim().length).toBeGreaterThan(0);
      expect(p.title.length).toBeLessThanOrEqual(TITLE_MAX);
      expect(p.subtitle.length).toBeLessThanOrEqual(SUBTITLE_MAX);
      expect(p.period.length).toBeLessThanOrEqual(PERIOD_MAX);
      expect(p.shots.length).toBeGreaterThanOrEqual(PHOTO_MIN);
      expect(p.shots.length).toBeLessThanOrEqual(PHOTO_MAX);
      // 정리해도 그대로여야 한다 (잘리거나 버려지는 칸 없음)
      expect(cleanBlocks(p.blocks)).toEqual(p.blocks);
      expect(blocksSchema.safeParse(p.blocks).success).toBe(true);
      expect(storyChars(cleanBlocks(p.blocks))).toBeLessThanOrEqual(LIMITS.storyChars);
      const types = p.blocks.map((b: { type: string }) => b.type);
      expect(types).toEqual(expect.arrayContaining(["metrics", "log", "qa"]));
    }
    const all = seed.PICTORIALS.flatMap((p: { blocks: { type: string }[] }) => p.blocks.map((b) => b.type));
    expect(all).toContain("text");
    expect(all).toContain("quote");
  });

  it("시드 id 는 고정이고 서로 겹치지 않는다", () => {
    expect(seed.seedUuid("a")).toBe(seed.seedUuid("a"));
    expect(photos.isUuid(seed.seedUuid("a"))).toBe(true);
    const ids = seed.PICTORIALS.flatMap((p: { key: string; shots: string[] }) => [
      seed.seedUuid(p.key),
      ...p.shots.map((s) => seed.seedUuid(`${p.key}/photo/${s}`)),
    ]);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("사진 파일을 컷 순서대로 찾고, 빠진 컷은 따로 알려준다", () => {
    const dir = mkdtempSync(join(tmpdir(), "seed-"));
    const p = seed.PICTORIALS[0];
    mkdirSync(join(dir, p.folder));
    for (const f of [`03-${p.shots[2]}-s1.png`, `01-${p.shots[0]}-s1.png`, "notes.txt"]) writeFileSync(join(dir, p.folder, f), "");
    const r = seed.findPhotos(dir, p);
    expect(r.found.map((x: { shot: string }) => x.shot)).toEqual([p.shots[0], p.shots[2]]);
    expect(r.missing).toEqual(p.shots.filter((_: string, i: number) => i !== 0 && i !== 2));
    writeFileSync(join(dir, p.folder, `09-${p.shots[0]}-s2.png`), "");
    expect(() => seed.findPhotos(dir, p)).toThrow(/여러 개/);
  });
});
