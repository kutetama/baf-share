import { describe, expect, it } from "vitest";
import { looksHeic, sniffType } from "@/lib/image-file";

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
