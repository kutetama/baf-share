import { describe, expect, it } from "vitest";
import { KEEP_AS_IS_BYTES, UPLOAD_LONG_EDGE, looksHeic, planUpload, sniffType } from "@/lib/image-file";

const blob = (bytes: number[] | string) =>
  new Blob([typeof bytes === "string" ? new TextEncoder().encode(bytes) : new Uint8Array(bytes)]);

describe("sniffType", () => {
  it("JPEG / PNG / WEBP", async () => {
    expect(await sniffType(blob([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(await sniffType(blob([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]))).toBe("image/png");
    expect(await sniffType(blob("RIFF\0\0\0\0WEBPVP8 "))).toBe("image/webp");
  });
  it("HEIC 는 확장자가 아니라 내용으로 알아본다", async () => {
    expect(await sniffType(blob("\0\0\0\x18ftypheic\0\0\0\0"))).toBe("image/heic");
    expect(await sniffType(blob("\0\0\0\x18ftypmif1\0\0\0\0"))).toBe("image/heic");
  });
  it("모르는 형식은 빈 문자열", async () => {
    expect(await sniffType(blob("GIF89a........"))).toBe("");
  });
  it("looksHeic: MIME 또는 확장자", () => {
    expect(looksHeic(new File([], "IMG_0001.HEIC"))).toBe(true);
    expect(looksHeic(new File([], "a.jpg", { type: "image/heif" }))).toBe(true);
    expect(looksHeic(new File([], "a.jpg", { type: "image/jpeg" }))).toBe(false);
  });
});

describe("planUpload (올리기 전 브라우저 축소)", () => {
  it("작고 가벼운 사진은 그대로 올린다", () => {
    expect(planUpload(2000, 1500, 1_000_000)).toEqual({ keep: true });
    expect(planUpload(UPLOAD_LONG_EDGE, 100, KEEP_AS_IS_BYTES)).toEqual({ keep: true });
  });
  it("큰 사진은 긴 변을 상한에 맞춰 비율대로 줄인다", () => {
    expect(planUpload(8064, 6048, 20_000_000)).toEqual({ keep: false, width: 2560, height: 1920 });
    expect(planUpload(3000, 4000, 2_000_000)).toEqual({ keep: false, width: 1920, height: 2560 });
  });
  it("작아도 무거우면 다시 압축한다 (크기는 그대로)", () => {
    expect(planUpload(2000, 1000, KEEP_AS_IS_BYTES + 1)).toEqual({ keep: false, width: 2000, height: 1000 });
  });
  it("HEIC 는 작아도 늘 JPEG 로 바꾼다", () => {
    expect(planUpload(1200, 900, 300_000, true)).toEqual({ keep: false, width: 1200, height: 900 });
  });
});
