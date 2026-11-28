"use server";
import { cookies } from "next/headers";
import { linkCookieName } from "@/app/s/[token]/cookie";
import { CHEER_KEYS, REPORT_REASONS, type CheerKind, type ReportReason } from "@/lib/constants";
import { displayPath, isUuid } from "@/lib/photos";
import { getAdminClient } from "@/lib/supabase/admin";
import { getServerClient } from "@/lib/supabase/server";
import { validVoter, VOTER_COOKIE } from "@/lib/voter";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const TOKEN = /^[A-Za-z0-9_-]{16,64}$/;

/** 독자 접근 정보: 익명 키와 (링크 공유본이면) 토큰·비밀번호 쿠키 */
async function readerArgs(token?: string | null) {
  const jar = await cookies();
  const t = token && TOKEN.test(token) ? token : null;
  return {
    p_voter: validVoter(jar.get(VOTER_COOKIE)?.value),
    p_token: t,
    p_password: t ? (jar.get(linkCookieName(t))?.value ?? null) : null,
  };
}

/** FR-14: 응원 켜기/끄기. 숫자는 돌려주지 않는다. */
export async function toggleCheer(pictorialId: string, kind: CheerKind, token?: string | null): Promise<Result<{ on: boolean }>> {
  if (!isUuid(pictorialId) || !CHEER_KEYS.includes(kind)) return { ok: false, error: "잘못된 요청이에요." };
  const args = await readerArgs(token);
  const supabase = await getServerClient();
  const { data, error } = await supabase.rpc("toggle_cheer", { p_pictorial: pictorialId, p_kind: kind, ...args });
  if (error) {
    if (error.message.includes("own_pictorial")) return { ok: false, error: "내 화보에는 응원을 보낼 수 없어요." };
    return { ok: false, error: "응원을 보내지 못했어요. 새로고침 뒤 다시 시도해 주세요." };
  }
  return { ok: true, on: data === true };
}

/**
 * FR-08: 신고하면 즉시 비노출. DB 가 신고 시점 내용을 증거(jsonb)로 남기고,
 * 여기서 축소본을 evidence 버킷(운영자만 읽음)에 복사해 화보가 지워져도 사진 증거가 남게 한다.
 */
export async function reportPictorial(pictorialId: string, reason: ReportReason, detail: string): Promise<Result> {
  if (!isUuid(pictorialId) || !REPORT_REASONS.some((r) => r.key === reason)) return { ok: false, error: "잘못된 요청이에요." };
  const d = String(detail ?? "").trim().slice(0, 500);
  const supabase = await getServerClient();
  const { data: reportId, error } = await supabase.rpc("submit_report", { p_pictorial: pictorialId, p_reason: reason, p_detail: d });
  if (error) {
    if (error.message.includes("not_reportable")) return { ok: false, error: "이미 비노출됐거나 신고할 수 없는 화보예요." };
    return { ok: false, error: "신고를 접수하지 못했어요. 잠시 뒤 다시 시도해 주세요." };
  }
  await copyEvidence(reportId as string);
  return { ok: true };
}

// service role 사용처 ②: 신고 증거 복사. 신고 행에 남은 사진 경로만 복사한다 (원본은 복사하지 않음).
async function copyEvidence(reportId: string) {
  try {
    const admin = getAdminClient();
    const { data: r } = await admin.from("reports").select("evidence").eq("id", reportId).single();
    const photos = ((r?.evidence as { photos?: string[] } | null)?.photos ?? []).filter((x) => typeof x === "string");
    const paths: string[] = [];
    for (const [i, prefix] of photos.entries()) {
      const to = `${reportId}/${String(i + 1).padStart(2, "0")}.jpg`;
      const { error } = await admin.storage.from("photos").copy(displayPath(prefix), to, { destinationBucket: "evidence" });
      if (!error) paths.push(to);
      else console.error("[reportPictorial] evidence copy failed", reportId, prefix, error.message);
    }
    if (paths.length) await admin.from("reports").update({ evidence_paths: paths }).eq("id", reportId);
  } catch (e) {
    // 신고(비노출)는 이미 됐다. 증거 사본만 실패한 것이므로 기록만 남긴다. 운영자 화면에 '사진 사본 없음'으로 보인다.
    console.error("[reportPictorial] evidence copy error", reportId, e);
  }
}
