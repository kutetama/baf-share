"use server";
import { revalidatePath } from "next/cache";
import { isUuid } from "@/lib/photos";
import { getServerClient } from "@/lib/supabase/server";

// FR-07: 고객 초대코드 발급 (1회용). 권한은 DB 가 확인한다 (파트너 소속 또는 운영자).
export async function issueCode(partnerId: string): Promise<{ ok: true; code: string } | { ok: false; error: string }> {
  if (!isUuid(partnerId)) return { ok: false, error: "잘못된 요청이에요." };
  const supabase = await getServerClient();
  const { data, error } = await supabase.rpc("issue_invite_code", { p_partner: partnerId });
  if (error) return { ok: false, error: error.message.includes("not_partner") ? "이 파트너의 코드를 발급할 권한이 없어요." : "코드를 발급하지 못했어요." };
  revalidatePath("/partner");
  return { ok: true, code: data as string };
}
