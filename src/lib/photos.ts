import "server-only";
import sharp, { type OutputInfo } from "sharp";
import type { SupabaseClient } from "@supabase/supabase-js";

export const BUCKET = "photos";

// NFR-01: 뷰어에는 축소본만 보낸다. 원본(original)은 서명하지 않는다.
export const DISPLAY_LONG_EDGE = 1440;
export const THUMB_LONG_EDGE = 480;
export const SIGNED_URL_TTL = 60 * 60; // 1시간

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const isUuid = (v: unknown): v is string => typeof v === "string" && UUID.test(v);

export const photoPrefix = (ownerId: string, pictorialId: string, photoId: string) =>
  `${ownerId}/${pictorialId}/${photoId}`;
export const displayPath = (prefix: string) => `${prefix}/display.jpg`;
export const thumbPath = (prefix: string) => `${prefix}/thumb.jpg`;
export const originalPath = (prefix: string) => `${prefix}/original`;

export type ProcessResult = { ok: true; width: number; height: number } | { ok: false; error: string };

/**
 * 브라우저가 올린 원본을 내려받아 축소본·썸네일을 만든다.
 * - EXIF 방향대로 돌리고, 메타데이터(GPS 포함)는 모두 지운다 (sharp 기본 동작).
 * - 사용자 권한 클라이언트로 돈다: Storage RLS 상 자기 폴더만 읽고 쓸 수 있다.
 */
export async function processOriginal(supabase: SupabaseClient, prefix: string): Promise<ProcessResult> {
  const { data: blob, error } = await supabase.storage.from(BUCKET).download(originalPath(prefix));
  if (error || !blob) return { ok: false, error: "올린 사진을 찾지 못했어요. 다시 올려주세요." };

  const input = Buffer.from(await blob.arrayBuffer());
  let display: { data: Buffer; info: OutputInfo };
  let thumb: Buffer;
  try {
    const base = sharp(input, { failOn: "error", limitInputPixels: 120_000_000 }).rotate();
    display = await base
      .clone()
      .resize(DISPLAY_LONG_EDGE, DISPLAY_LONG_EDGE, { fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 80, mozjpeg: true })
      .toBuffer({ resolveWithObject: true });
    thumb = await base
      .clone()
      .resize(THUMB_LONG_EDGE, THUMB_LONG_EDGE, { fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 76, mozjpeg: true })
      .toBuffer();
  } catch {
    await supabase.storage.from(BUCKET).remove([originalPath(prefix)]);
    return { ok: false, error: "이 사진 파일은 열 수 없어요. JPG나 PNG로 바꿔서 올려주세요." };
  }

  const up = async (path: string, data: Buffer) =>
    supabase.storage.from(BUCKET).upload(path, data, { contentType: "image/jpeg", upsert: true });
  const [a, b] = await Promise.all([up(displayPath(prefix), display.data), up(thumbPath(prefix), thumb)]);
  if (a.error || b.error) return { ok: false, error: "사진을 저장하지 못했어요. 다시 시도해 주세요." };

  return { ok: true, width: display.info.width, height: display.info.height };
}

/** 화보에 딸린 Storage 객체를 모두 지운다 (원본·축소본·썸네일). */
export async function removePhotoObjects(supabase: SupabaseClient, prefixes: string[]) {
  const paths = prefixes.flatMap((p) => [originalPath(p), displayPath(p), thumbPath(p)]);
  if (!paths.length) return { error: null };
  const { error } = await supabase.storage.from(BUCKET).remove(paths);
  return { error };
}

/**
 * 서명 URL 만들기. variant 는 display | thumb 만 받는다 (original 은 타입으로 막음).
 * 반환 배열은 prefixes 와 같은 순서, 실패한 칸은 null.
 */
export async function signPhotoUrls(
  supabase: SupabaseClient,
  prefixes: string[],
  variant: "display" | "thumb",
): Promise<(string | null)[]> {
  if (!prefixes.length) return [];
  const paths = prefixes.map((p) => (variant === "display" ? displayPath(p) : thumbPath(p)));
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrls(paths, SIGNED_URL_TTL);
  if (error || !data) return prefixes.map(() => null);
  const byPath = new Map(data.map((d) => [d.path, d.error ? null : d.signedUrl]));
  return paths.map((p) => byPath.get(p) ?? null);
}
