// 브라우저에서 고른 사진을 올릴 수 있는 형태로 맞춘다.
// HEIC(아이폰 기본 포맷): 브라우저가 직접 열 수 있으면(Safari 등) JPEG 로 바꾸고, 못 열면 분명한 문구로 거절한다.
// 서버(sharp)는 HEIC 를 못 읽으므로 Storage 에는 JPEG/PNG/WEBP 만 올린다.
// 큰 사진은 올리기 전에 브라우저에서 긴 변 UPLOAD_LONG_EDGE 로 줄여 JPEG 로 바꾼다. 원본은 서버가 축소본(1440px)을
// 만든 뒤 바로 지우는 임시 파일이라, 화질을 잃지 않는 선에서 작게 올리면 전송·Storage 부담만 준다.

export const MAX_FILE_BYTES = 30 * 1024 * 1024;
/** 올릴 때 긴 변 상한. 화면용 축소본(1440px)보다 넉넉하게 둔다. */
export const UPLOAD_LONG_EDGE = 2560;
const UPLOAD_QUALITY = 0.9;
/** 이 크기 이하이면서 이미 작은 사진은 다시 압축하지 않고 그대로 올린다. */
export const KEEP_AS_IS_BYTES = 3 * 1024 * 1024;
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

/**
 * 브라우저에서 다시 그릴지 정한다. 긴 변이 상한 안이고 파일도 가벼우면 그대로(keep),
 * 아니면 긴 변을 상한에 맞춘 크기로 다시 그린다. HEIC 처럼 서버가 못 읽는 형식은 늘 다시 그린다(mustEncode).
 */
export function planUpload(
  w: number,
  h: number,
  bytes: number,
  mustEncode = false,
): { keep: true } | { keep: false; width: number; height: number } {
  const long = Math.max(w, h);
  if (!mustEncode && long <= UPLOAD_LONG_EDGE && bytes <= KEEP_AS_IS_BYTES) return { keep: true };
  const scale = Math.min(1, UPLOAD_LONG_EDGE / long);
  return { keep: false, width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
}

/**
 * 줄여서 JPEG 로 바꾼다. 브라우저가 못 열면 null.
 * EXIF 방향은 그릴 때 반영되고, 캔버스로 다시 그린 JPEG 에는 EXIF(위치 정보 포함)가 남지 않는다.
 */
async function toUploadJpeg(file: Blob, mustEncode: boolean): Promise<{ blob: Blob } | { keep: true } | null> {
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    return null;
  }
  try {
    const plan = planUpload(bmp.width, bmp.height, file.size, mustEncode);
    if (plan.keep) return { keep: true };
    const canvas = document.createElement("canvas");
    canvas.width = plan.width;
    canvas.height = plan.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    // PNG 투명 영역이 검게 나오지 않게 흰 바탕을 깐다
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, plan.width, plan.height);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bmp, 0, 0, plan.width, plan.height);
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", UPLOAD_QUALITY));
    canvas.width = canvas.height = 0; // iOS Safari 캔버스 메모리 바로 돌려주기
    return blob ? { blob } : null;
  } catch {
    return null;
  } finally {
    bmp.close();
  }
}

export async function prepareImage(file: File): Promise<Prepared> {
  if (file.size > MAX_FILE_BYTES) return { ok: false, error: "사진 한 장은 30MB까지 올릴 수 있어요." };
  const sniffed = await sniffType(file);
  if (sniffed === "image/heic" || (!sniffed && looksHeic(file))) {
    const r = await toUploadJpeg(file, true);
    return r && "blob" in r ? { ok: true, blob: r.blob, type: "image/jpeg" } : { ok: false, error: HEIC_REJECT };
  }
  if (!OK_TYPES.includes(sniffed)) return { ok: false, error: "JPG, PNG, WEBP 사진만 올릴 수 있어요." };
  const r = await toUploadJpeg(file, false);
  // 줄인 게 오히려 크면(이미 잘 압축된 사진) 그대로 올린다. 브라우저가 못 열면 서버(sharp)에 맡긴다.
  if (r && "blob" in r && r.blob.size < file.size) return { ok: true, blob: r.blob, type: "image/jpeg" };
  return { ok: true, blob: file, type: sniffed };
}
