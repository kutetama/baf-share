"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { blocksSchema, cleanBlocks, LIMITS, storyChars } from "@/lib/blocks";
import { STORY_TOO_LONG } from "@/lib/draft";
import { PERIOD_MAX, PHOTO_MAX, PHOTO_MIN, SUBTITLE_MAX, TEMPLATE_KEYS, TITLE_MAX, type Review } from "@/lib/constants";
import { removedPhotoPaths } from "@/lib/edit";
import { BUCKET, isUuid, photoPrefix, processOriginal, removePhotoObjects, signPhotoUrls } from "@/lib/photos";
import { getServerClient, getUserId } from "@/lib/supabase/server";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

async function requireUser() {
  const supabase = await getServerClient();
  const uid = await getUserId(supabase);
  return { supabase, uid };
}

const AUTH_ERR = { ok: false as const, error: "로그인이 필요해요. 다시 로그인해 주세요." };

// ---------------------------------------------------------------------------
// 사진: 브라우저가 원본을 Storage 에 올린 뒤 부른다 → 축소본·썸네일 생성
// ---------------------------------------------------------------------------
export async function processPhoto(draftId: string, photoId: string): Promise<Result<{ width: number; height: number }>> {
  if (!isUuid(draftId) || !isUuid(photoId)) return { ok: false, error: "잘못된 요청이에요." };
  const { supabase, uid } = await requireUser();
  if (!uid) return AUTH_ERR;
  const r = await processOriginal(supabase, photoPrefix(uid, draftId, photoId));
  return r.ok ? { ok: true, width: r.width, height: r.height } : r;
}

/** 만들기 전에 뺀 사진의 Storage 객체 지우기 */
export async function discardPhoto(draftId: string, photoId: string): Promise<Result> {
  if (!isUuid(draftId) || !isUuid(photoId)) return { ok: false, error: "잘못된 요청이에요." };
  const { supabase, uid } = await requireUser();
  if (!uid) return AUTH_ERR;
  // 이미 화보에 묶인 사진이면 건드리지 않는다
  const { data } = await supabase.from("pictorials").select("id").eq("id", draftId).maybeSingle();
  if (data) return { ok: true };
  await removePhotoObjects(supabase, [photoPrefix(uid, draftId, photoId)]);
  return { ok: true };
}

// ---------------------------------------------------------------------------
// 중간 저장 (브라우저에 적어 둔 draft): 이어서 만들기 · 버리기
// ---------------------------------------------------------------------------

/** draft 폴더(내 uid/draftId) 아래 사진 폴더 id 목록. 화보가 이미 있으면 null */
async function draftFolders(draftId: string) {
  const { supabase, uid } = await requireUser();
  if (!uid) return { auth: false as const };
  const { data: made } = await supabase.from("pictorials").select("id").eq("id", draftId).maybeSingle();
  if (made) return { auth: true as const, supabase, uid, made: true as const, ids: [] as string[] };
  const { data } = await supabase.storage.from(BUCKET).list(`${uid}/${draftId}`, { limit: 1000 });
  const ids = (data ?? []).map((x) => x.name).filter(isUuid);
  return { auth: true as const, supabase, uid, made: false as const, ids };
}

/**
 * 이어서 만들기: keep 중 축소본이 남아 있는 사진만 썸네일 URL 과 함께 돌려준다.
 * keep 에 없는 폴더(끝까지 못 올리고 떠난 사진의 원본·반쯤 만든 축소본)는 이때 지운다.
 * 이미 그 id 로 화보를 만들었으면 made=true (브라우저의 중간 저장만 지우면 된다).
 */
export async function resumeDraft(
  draftId: string,
  keep: string[],
): Promise<Result<{ made: boolean; photos: { id: string; url: string }[] }>> {
  if (!isUuid(draftId) || !Array.isArray(keep) || keep.length > PHOTO_MAX || !keep.every(isUuid))
    return { ok: false, error: "잘못된 요청이에요." };
  const f = await draftFolders(draftId);
  if (!f.auth) return AUTH_ERR;
  if (f.made) return { ok: true, made: true, photos: [] };
  const present = new Set(f.ids);
  const stray = f.ids.filter((id) => !keep.includes(id));
  if (stray.length) await removePhotoObjects(f.supabase, stray.map((id) => photoPrefix(f.uid, draftId, id)));
  const alive = keep.filter((id) => present.has(id));
  const urls = await signPhotoUrls(f.supabase, alive.map((id) => photoPrefix(f.uid, draftId, id)), "thumb");
  return {
    ok: true,
    made: false,
    photos: alive.flatMap((id, i) => (urls[i] ? [{ id, url: urls[i] }] : [])),
  };
}

/** 중간 저장 버리기: 아직 화보로 만들지 않은 draft 폴더의 사진을 모두 지운다 */
export async function discardDraft(draftId: string): Promise<Result> {
  if (!isUuid(draftId)) return { ok: false, error: "잘못된 요청이에요." };
  const f = await draftFolders(draftId);
  if (!f.auth) return AUTH_ERR;
  if (!f.made && f.ids.length) await removePhotoObjects(f.supabase, f.ids.map((id) => photoPrefix(f.uid, draftId, id)));
  return { ok: true };
}

// ---------------------------------------------------------------------------
// 초대코드 확인 (소모하지 않음)
// ---------------------------------------------------------------------------
export async function checkInviteCode(code: string): Promise<Result<{ partnerName: string; code: string }>> {
  const c = String(code ?? "").trim().toUpperCase();
  if (!c) return { ok: false, error: "초대코드를 적어주세요." };
  const { supabase, uid } = await requireUser();
  if (!uid) return AUTH_ERR;
  const { data, error } = await supabase.rpc("check_invite_code", { p_code: c });
  if (error) return { ok: false, error: "코드를 확인하지 못했어요. 잠시 뒤 다시 시도해 주세요." };
  const r = data as { status: string; partner?: { name: string } };
  if (r.status === "used") return { ok: false, error: "이미 사용된 코드예요. 코드는 고객 한 명당 한 번만 쓸 수 있어요." };
  if (r.status !== "ok" || !r.partner)
    return { ok: false, error: "코드를 찾을 수 없어요. 스튜디오에서 받은 코드를 확인해 주세요." };
  return { ok: true, partnerName: r.partner.name, code: c };
}

// ---------------------------------------------------------------------------
// 화보 만들기
// ---------------------------------------------------------------------------
const createSchema = z.object({
  id: z.uuid(),
  template: z.enum(TEMPLATE_KEYS as [string, ...string[]]),
  title: z.string().trim().min(1, "커버 문구를 적어주세요.").max(TITLE_MAX),
  subtitle: z.string().trim().max(SUBTITLE_MAX),
  theme: z.string().trim().max(30),
  period: z.string().trim().max(PERIOD_MAX),
  pledge: z.literal(true, { error: "본인 서약에 동의해야 화보를 만들 수 있어요." }),
  visibility: z.enum(["private", "link", "public"]),
  inviteCode: z.string().trim().toUpperCase().max(32).optional(),
  partnerConsent: z.boolean().optional(),
  seriesPrevId: z.uuid().nullable().optional(),
  blocks: z.unknown(),
  photos: z
    .array(z.object({ id: z.uuid(), width: z.number().int().nullable(), height: z.number().int().nullable() }))
    .min(PHOTO_MIN, `사진을 ${PHOTO_MIN}장 이상 올려주세요.`)
    .max(PHOTO_MAX, `사진은 ${PHOTO_MAX}장까지 올릴 수 있어요.`),
});
export type CreateInput = z.input<typeof createSchema>;

const RPC_ERRORS: Record<string, string> = {
  invite_code_invalid: "초대코드를 쓸 수 없어요. 이미 사용됐거나 잘못된 코드예요.",
  photo_missing: "올리지 못한 사진이 있어요. 사진 단계에서 다시 올려주세요.",
  photo_count: `사진은 ${PHOTO_MIN}장부터 ${PHOTO_MAX}장까지예요.`,
};

export async function createPictorial(input: CreateInput): Promise<Result<{ id: string }>> {
  const parsed = createSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "입력을 확인해 주세요." };
  const d = parsed.data;
  const blocks = cleanBlocks(d.blocks);
  if (!blocksSchema.safeParse(blocks).success) return { ok: false, error: "이야기 블록을 확인해 주세요." };
  if (storyChars(blocks) > LIMITS.storyChars) return { ok: false, error: STORY_TOO_LONG };

  const { supabase, uid } = await requireUser();
  if (!uid) return AUTH_ERR;

  const { data, error } = await supabase.rpc("create_pictorial", {
    p: {
      id: d.id,
      title: d.title,
      subtitle: d.subtitle,
      theme: d.theme,
      period: d.period,
      template: d.template,
      visibility: d.visibility,
      blocks,
      series_prev_id: d.seriesPrevId ?? null,
      invite_code: d.inviteCode || null,
      partner_consent: !!d.partnerConsent,
      photos: d.photos.map((x) => ({
        id: x.id,
        storage_path: photoPrefix(uid, d.id, x.id),
        width: x.width,
        height: x.height,
      })),
    },
  });
  if (error) {
    const key = Object.keys(RPC_ERRORS).find((k) => error.message.includes(k));
    if (!key && error.code === "23514") return { ok: false, error: STORY_TOO_LONG };
    if (!key) console.error("[createPictorial] rpc failed", error.code, error.message);
    return { ok: false, error: key ? RPC_ERRORS[key] : "화보를 만들지 못했어요. 잠시 뒤 다시 시도해 주세요." };
  }
  revalidatePath("/me");
  return { ok: true, id: data as string };
}

// ---------------------------------------------------------------------------
// 관리: 공개 범위 · 공유 링크 · 파트너 노출 동의 · 삭제
// ---------------------------------------------------------------------------
async function ownPictorial(id: string) {
  if (!isUuid(id)) return null;
  const { supabase, uid } = await requireUser();
  if (!uid) return null;
  const { data } = await supabase.from("pictorials").select("id, owner_id, visibility").eq("id", id).eq("owner_id", uid).maybeSingle();
  return data ? { supabase, uid, p: data as { id: string; owner_id: string; visibility: string } } : null;
}

const NOT_FOUND = { ok: false as const, error: "화보를 찾을 수 없어요." };

// ---------------------------------------------------------------------------
// 편집: 글·블록·템플릿·사진 구성 (승인 뒤 내용이 바뀌면 트리거가 재심사)
// ---------------------------------------------------------------------------
const editSchema = z.object({
  id: z.uuid(),
  template: z.enum(TEMPLATE_KEYS as [string, ...string[]]),
  title: z.string().trim().min(1, "커버 문구를 적어주세요.").max(TITLE_MAX),
  subtitle: z.string().trim().max(SUBTITLE_MAX),
  theme: z.string().trim().max(30),
  period: z.string().trim().max(PERIOD_MAX),
  blocks: z.unknown(),
  photos: z
    .array(z.object({ id: z.uuid(), width: z.number().int().nullable(), height: z.number().int().nullable() }))
    .min(PHOTO_MIN, `사진을 ${PHOTO_MIN}장 이상 남겨주세요.`)
    .max(PHOTO_MAX, `사진은 ${PHOTO_MAX}장까지예요.`),
});
export type EditInput = z.input<typeof editSchema>;

const EDIT_RPC_ERRORS: Record<string, string> = {
  not_owner: "화보를 찾을 수 없어요.",
  photo_missing: "새로 올린 사진을 찾지 못했어요. 사진을 다시 올려주세요.",
  photo_count: `사진은 ${PHOTO_MIN}장부터 ${PHOTO_MAX}장까지예요.`,
  photo_path: "사진 경로가 올바르지 않아요. 사진을 다시 올려주세요.",
  photo_duplicate: "같은 사진이 두 번 들어갔어요. 사진을 다시 골라주세요.",
};

export async function updatePictorial(input: EditInput): Promise<Result<{ review: Review }>> {
  const parsed = editSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "입력을 확인해 주세요." };
  const d = parsed.data;
  const blocks = cleanBlocks(d.blocks);
  if (!blocksSchema.safeParse(blocks).success) return { ok: false, error: "이야기 블록을 확인해 주세요." };
  if (storyChars(blocks) > LIMITS.storyChars) return { ok: false, error: STORY_TOO_LONG };

  const own = await ownPictorial(d.id);
  if (!own) return NOT_FOUND;

  // RPC 가 지우는 사진 행의 파일은 커밋 뒤에 서버가 지운다 (그때 Storage 잠금이 풀려 있다)
  const { data: before } = await own.supabase.from("pictorial_photos").select("id, storage_path").eq("pictorial_id", d.id);

  const { error } = await own.supabase.rpc("update_pictorial", {
    p: {
      id: d.id,
      title: d.title,
      subtitle: d.subtitle,
      theme: d.theme,
      period: d.period,
      template: d.template,
      blocks,
      photos: d.photos.map((x) => ({
        id: x.id,
        storage_path: photoPrefix(own.uid, d.id, x.id),
        width: x.width,
        height: x.height,
      })),
    },
  });
  if (error) {
    const key = Object.keys(EDIT_RPC_ERRORS).find((k) => error.message.includes(k));
    if (!key && error.code === "23514") return { ok: false, error: "커버 문구나 이야기 블록을 확인해 주세요." };
    if (!key) console.error("[updatePictorial] rpc failed", error.code, error.message);
    return { ok: false, error: key ? EDIT_RPC_ERRORS[key] : "화보를 저장하지 못했어요. 잠시 뒤 다시 시도해 주세요." };
  }

  const removed = removedPhotoPaths((before ?? []) as { id: string; storage_path: string }[], d.photos.map((x) => x.id));
  if (removed.length) {
    const rm = await removePhotoObjects(own.supabase, removed);
    if (rm.error) console.error("[updatePictorial] storage cleanup failed", d.id, removed, rm.error.message);
  }

  const { data } = await own.supabase.from("pictorials").select("review").eq("id", d.id).single();
  revalidatePath(`/me/p/${d.id}`);
  revalidatePath(`/p/${d.id}`);
  revalidatePath("/me");
  return { ok: true, review: (data as { review: Review } | null)?.review ?? "none" };
}

/** 편집 화면에서 새로 올렸다가 뺀 사진의 Storage 객체 지우기 (아직 화보 사진 행이 없는 것만) */
export async function discardEditPhoto(pictorialId: string, photoId: string): Promise<Result> {
  if (!isUuid(pictorialId) || !isUuid(photoId)) return { ok: false, error: "잘못된 요청이에요." };
  const { supabase, uid } = await requireUser();
  if (!uid) return AUTH_ERR;
  const { data: owned, error: ownedError } = await supabase.from("pictorials").select("id").eq("id", pictorialId).eq("owner_id", uid).maybeSingle();
  if (ownedError) return { ok: false, error: "화보를 확인하지 못했어요. 잠시 뒤 다시 시도해 주세요." };
  if (!owned) return { ok: true };
  // 이미 화보에 들어간 사진 행은 건드리지 않는다 (지우기는 저장할 때 RPC 가 한다)
  const { data: row, error: rowError } = await supabase
    .from("pictorial_photos")
    .select("id")
    .eq("id", photoId)
    .eq("pictorial_id", pictorialId)
    .maybeSingle();
  if (rowError) return { ok: false, error: "사진을 확인하지 못했어요. 잠시 뒤 다시 시도해 주세요." };
  if (row) return { ok: true };
  const { error } = await removePhotoObjects(supabase, [photoPrefix(uid, pictorialId, photoId)]);
  if (error) return { ok: false, error: "사진을 지우지 못했어요. 잠시 뒤 다시 시도해 주세요." };
  return { ok: true };
}

export async function setVisibility(id: string, visibility: "private" | "link" | "public"): Promise<Result> {
  if (!["private", "link", "public"].includes(visibility)) return { ok: false, error: "잘못된 요청이에요." };
  const own = await ownPictorial(id);
  if (!own) return NOT_FOUND;
  // 링크를 먼저 준비한다. 실패하면 공개 범위도 바꾸지 않는다.
  if (visibility === "link") {
    const r = await own.supabase.rpc("ensure_share_link", { p_pictorial: id });
    if (r.error) return { ok: false, error: "공유 링크를 만들지 못해 공개 범위를 바꾸지 않았어요. 다시 시도해 주세요." };
  }
  const { error } = await own.supabase.from("pictorials").update({ visibility }).eq("id", id);
  if (error) return { ok: false, error: "공개 범위를 바꾸지 못했어요." };
  revalidatePath(`/me/p/${id}`);
  revalidatePath("/me");
  return { ok: true };
}

export async function reissueLink(id: string): Promise<Result> {
  const own = await ownPictorial(id);
  if (!own) return NOT_FOUND;
  const { error } = await own.supabase.rpc("reissue_share_link", { p_pictorial: id });
  if (error) return { ok: false, error: "링크를 다시 발급하지 못했어요." };
  revalidatePath(`/me/p/${id}`);
  return { ok: true };
}

export async function setLinkExpiry(id: string, days: number | null): Promise<Result> {
  if (days !== null && ![7, 30, 90].includes(days)) return { ok: false, error: "잘못된 요청이에요." };
  const own = await ownPictorial(id);
  if (!own) return NOT_FOUND;
  const { error } = await own.supabase.rpc("set_share_link_expiry", { p_pictorial: id, p_days: days });
  if (error) return { ok: false, error: "만료를 바꾸지 못했어요." };
  revalidatePath(`/me/p/${id}`);
  return { ok: true };
}

export async function setLinkPassword(id: string, password: string | null): Promise<Result> {
  if (password !== null && (password.length < 4 || password.length > 64))
    return { ok: false, error: "비밀번호는 4~64자로 정해주세요." };
  const own = await ownPictorial(id);
  if (!own) return NOT_FOUND;
  const { error } = await own.supabase.rpc("set_share_link_password", { p_pictorial: id, p_password: password });
  if (error) return { ok: false, error: "비밀번호를 바꾸지 못했어요." };
  revalidatePath(`/me/p/${id}`);
  return { ok: true };
}

export async function setPartnerConsent(id: string, consent: boolean): Promise<Result> {
  const own = await ownPictorial(id);
  if (!own) return NOT_FOUND;
  const { error } = await own.supabase.from("pictorials").update({ partner_consent: !!consent }).eq("id", id);
  if (error) return { ok: false, error: "동의 상태를 바꾸지 못했어요." };
  revalidatePath(`/me/p/${id}`);
  return { ok: true };
}

/**
 * NFR-04: 삭제하면 바로 비노출. 행을 먼저 지워(공유 링크·사진 행은 cascade) 즉시 안 보이게 하고,
 * 그다음 Storage 객체(원본 포함)를 지운다.
 * TODO(출시 전): CDN 캐시 무효화, 백업 포함 30일 내 파기 절차 문서화
 */
export async function deletePictorial(id: string): Promise<Result<{ cleanupFailed: boolean }>> {
  const own = await ownPictorial(id);
  if (!own) return NOT_FOUND;
  const { data: photos } = await own.supabase.from("pictorial_photos").select("storage_path").eq("pictorial_id", id);
  const { error } = await own.supabase.from("pictorials").delete().eq("id", id);
  if (error) return { ok: false, error: "삭제하지 못했어요." };
  const prefixes = (photos ?? []).map((x: { storage_path: string }) => x.storage_path);
  // 화보는 이미 안 보이므로 실패해도 되돌리지 않는다. 한 번 더 시도하고, 그래도 안 되면 사용자에게 알린다.
  let rm = await removePhotoObjects(own.supabase, prefixes);
  if (rm.error) rm = await removePhotoObjects(own.supabase, prefixes);
  if (rm.error) console.error("[deletePictorial] storage cleanup failed", id, prefixes, rm.error.message);
  // TODO(출시 전): 화보 행이 없는 Storage 폴더를 주기적으로 지우는 정리 작업 (업로드 이탈분과 함께)
  revalidatePath("/me");
  return { ok: true, cleanupFailed: Boolean(rm.error) };
}
