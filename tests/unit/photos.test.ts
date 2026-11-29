import type { SupabaseClient } from "@supabase/supabase-js";
import sharp from "sharp";
import { beforeAll, describe, expect, it } from "vitest";
import { displayPath, originalPath, processOriginal, removePhotoObjects, thumbPath } from "@/lib/photos";

// Storage 를 메모리 Map 으로 흉내 낸다 (download · upload · remove 만)
function fakeStorage(init: Record<string, Buffer>, failUpload = false) {
  const objects = new Map(Object.entries(init));
  const removed: string[][] = [];
  const bucket = {
    async download(path: string) {
      const b = objects.get(path);
      return b ? { data: new Blob([new Uint8Array(b)]), error: null } : { data: null, error: new Error("not found") };
    },
    async upload(path: string, data: Buffer) {
      if (failUpload) return { data: null, error: new Error("boom") };
      objects.set(path, data);
      return { data: { path }, error: null };
    },
    async remove(paths: string[]) {
      removed.push(paths);
      for (const p of paths) objects.delete(p);
      return { data: [], error: null };
    },
  };
  const client = { storage: { from: () => bucket } } as unknown as SupabaseClient;
  return { client, objects, removed };
}

const prefix = "u/p/ph";
let jpeg: Buffer;
beforeAll(async () => {
  jpeg = await sharp({ create: { width: 3000, height: 2000, channels: 3, background: "#456" } }).jpeg().toBuffer();
});

describe("processOriginal: 원본은 남기지 않는다", () => {
  it("성공하면 축소본·썸네일만 남고 원본은 지워진다", async () => {
    const s = fakeStorage({ [originalPath(prefix)]: jpeg });
    const r = await processOriginal(s.client, prefix);
    expect(r).toEqual({ ok: true, width: 1440, height: 960 });
    expect([...s.objects.keys()].sort()).toEqual([displayPath(prefix), thumbPath(prefix)].sort());
  });
  it("열 수 없는 파일이면 원본을 지우고 실패", async () => {
    const s = fakeStorage({ [originalPath(prefix)]: Buffer.from("not an image") });
    const r = await processOriginal(s.client, prefix);
    expect(r.ok).toBe(false);
    expect(s.objects.size).toBe(0);
  });
  it("축소본 저장에 실패하면 원본까지 치우고 실패", async () => {
    const s = fakeStorage({ [originalPath(prefix)]: jpeg }, true);
    const r = await processOriginal(s.client, prefix);
    expect(r.ok).toBe(false);
    expect(s.objects.size).toBe(0);
  });
  it("원본이 없으면 실패", async () => {
    const s = fakeStorage({});
    expect((await processOriginal(s.client, prefix)).ok).toBe(false);
  });
});

describe("removePhotoObjects", () => {
  it("축소본·썸네일과 남아 있을지 모를 원본까지 한 번에 지운다", async () => {
    const s = fakeStorage({});
    await removePhotoObjects(s.client, ["a/b/c", "a/b/d"]);
    expect(s.removed).toHaveLength(1);
    expect(s.removed[0].sort()).toEqual(
      ["a/b/c", "a/b/d"].flatMap((p) => [originalPath(p), displayPath(p), thumbPath(p)]).sort(),
    );
  });
});
