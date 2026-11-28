"use server";
import { revalidatePath } from "next/cache";
import { GUIDELINE_KEYS } from "@/lib/guidelines";
import { isUuid, removePhotoObjects } from "@/lib/photos";
import { getAdminClient } from "@/lib/supabase/admin";
import { getServerClient } from "@/lib/supabase/server";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

const ERR: Record<string, string> = {
  not_admin: "운영자만 할 수 있어요.",
  not_pending: "이미 처리됐거나 심사 대기가 아닌 화보예요. 새로고침해 주세요.",
  content_changed: "심사하는 사이 내용이 바뀌었어요. 화보를 다시 보고 심사해 주세요.",
  checklist_incomplete: "체크리스트를 모두 확인해야 승인할 수 있어요.",
  reason_required: "반려 사유를 적어주세요.",
  not_open: "이미 처리된 신고예요. 새로고침해 주세요.",
  not_public: "공개 중인 화보만 에디터 픽으로 걸 수 있어요.",
};
const fail = (message: string, fallback: string) => {
  const k = Object.keys(ERR).find((x) => message.includes(x));
  return { ok: false as const, error: k ? ERR[k] : fallback };
};

// FR-05: 승인은 체크리스트 전부 + 운영자가 본 내용 지문이 그대로일 때만 (DB 가 다시 확인)
export async function reviewPictorial(
  id: string,
  approve: boolean,
  checklist: string[],
  reason: string,
  contentHash: string,
): Promise<Result> {
  if (!isUuid(id)) return { ok: false, error: "잘못된 요청이에요." };
  const checks = (Array.isArray(checklist) ? checklist : []).filter((k) => GUIDELINE_KEYS.includes(k));
  const supabase = await getServerClient();
  const { error } = await supabase.rpc("admin_review", {
    p_pictorial: id,
    p_approve: !!approve,
    p_checklist: checks,
    p_reason: approve ? null : String(reason ?? "").slice(0, 200),
    p_content_hash: String(contentHash ?? ""),
  });
  if (error) return fail(error.message, "심사를 저장하지 못했어요.");
  revalidatePath("/admin");
  return { ok: true };
}

// FR-08: restore = 문제없음·다시 노출, purge = 화보 영구 삭제 (증거 사본·신고 기록은 남김)
export async function resolveReport(reportId: string, action: "restore" | "purge", note: string): Promise<Result<{ cleanupFailed: boolean }>> {
  if (!isUuid(reportId) || !["restore", "purge"].includes(action)) return { ok: false, error: "잘못된 요청이에요." };
  const supabase = await getServerClient();
  const { data, error } = await supabase.rpc("admin_resolve_report", {
    p_report: reportId,
    p_action: action,
    p_note: String(note ?? "").slice(0, 500),
  });
  if (error) return fail(error.message, "신고를 처리하지 못했어요.");
  let cleanupFailed = false;
  const prefixes = (data ?? []) as string[];
  if (action === "purge" && prefixes.length) {
    // service role 사용처 ③: 운영자 권한을 DB 가 확인하고 돌려준 경로만 지운다 (남의 폴더라 운영자 계정으로는 못 지움)
    const rm = await removePhotoObjects(getAdminClient(), prefixes);
    if (rm.error) {
      cleanupFailed = true;
      console.error("[resolveReport] storage cleanup failed", reportId, prefixes, rm.error.message);
    }
  }
  revalidatePath("/admin");
  return { ok: true, cleanupFailed };
}

export async function setEditorPick(id: string, pick: boolean): Promise<Result> {
  if (!isUuid(id)) return { ok: false, error: "잘못된 요청이에요." };
  const supabase = await getServerClient();
  const { error } = await supabase.rpc("admin_set_pick", { p_pictorial: id, p_pick: !!pick });
  if (error) return fail(error.message, "에디터 픽을 바꾸지 못했어요.");
  revalidatePath("/admin");
  revalidatePath("/");
  return { ok: true };
}
