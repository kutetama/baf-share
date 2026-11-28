// 브라우저에서 고른 사진을 올릴 수 있는 형태로 맞춘다.
// HEIC(아이폰 기본 포맷): 브라우저가 직접 열 수 있으면(Safari 등) JPEG 로 바꾸고, 못 열면 분명한 문구로 거절한다.
// 서버(sharp)는 HEIC 를 못 읽으므로 Storage 에는 JPEG/PNG/WEBP 만 올린다.

export const MAX_FILE_BYTES = 30 * 1024 * 1024;
const OK_TYPES = ["image/jpeg", "image/png", "image/webp"];

export const HEIC_REJECT =
  "이 브라우저는 HEIC 사진을 열지 못해요. 아이폰에서 바로 올리거나, 사진 앱의 공유 > 옵션에서 '가장 호환성 높은 형식'을 고른 뒤 다시 올려주세요.";

export type Prepared = { ok: true; blob: Blob; type: string } | { ok: false; error: string };

export async function sniffType(file: Blob): Promise<string> {
  const b = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  if (b[0] === 0xff && b[1] === 0xd8) return "image/jpeg";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  const ascii = String.fromCharCode(...b);
  if (ascii.startsWith("RIFF") && ascii.slice(8, 12) === "WEBP") return "image/webp";
  if (ascii.slice(4, 8) === "ftyp" && /^(heic|heix|hevc|hevx|heim|heis|mif1|msf1)$/.test(ascii.slice(8, 12)))
    return "image/heic";
  return "";
}

export function looksHeic(file: File) {
  return /image\/hei[cf]/i.test(file.type) || /\.(heic|heif)$/i.test(file.name);
}

async function heicToJpeg(file: File): Promise<Blob | null> {
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 4096 / Math.max(bmp.width, bmp.height));
    const w = Math.round(bmp.width * scale);
    const h = Math.round(bmp.height * scale);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(bmp, 0, 0, w, h);
    bmp.close();
    return await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", 0.92));
  } catch {
    return null;
  }
}

export async function prepareImage(file: File): Promise<Prepared> {
  if (file.size > MAX_FILE_BYTES) return { ok: false, error: "사진 한 장은 30MB까지 올릴 수 있어요." };
  const sniffed = await sniffType(file);
  if (sniffed === "image/heic" || (!sniffed && looksHeic(file))) {
    const jpeg = await heicToJpeg(file);
    return jpeg ? { ok: true, blob: jpeg, type: "image/jpeg" } : { ok: false, error: HEIC_REJECT };
  }
  if (OK_TYPES.includes(sniffed)) return { ok: true, blob: file, type: sniffed };
  return { ok: false, error: "JPG, PNG, WEBP 사진만 올릴 수 있어요." };
}
