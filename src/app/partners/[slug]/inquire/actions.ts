"use server";
import { z } from "zod";
import { isUuid } from "@/lib/photos";
import { consentText, getPartnerBySlug } from "@/lib/partners";
import { getServerClient } from "@/lib/supabase/server";

// values: 오류가 나도 입력이 지워지지 않게 되돌려준다 (React 19 는 액션 뒤 폼을 defaultValue 로 되돌린다)
export type InquiryValues = { name: string; contact: string; message: string; agree: boolean };
export type InquiryState = { error?: string; done?: boolean; values?: InquiryValues };

const schema = z.object({
  name: z.string().trim().min(1, "이름을 적어주세요.").max(50, "이름은 50자까지예요."),
  contact: z.string().trim().min(1, "연락처를 적어주세요.").max(100, "연락처는 100자까지예요."),
  message: z.string().trim().max(2000, "문의 내용은 2000자까지예요."),
  agree: z.literal("on", { error: "연락처 전달에 동의해야 문의를 보낼 수 있어요." }),
});

// FR-11: 문의 → 리드 저장. 파트너는 파트너 화면에서 바로 확인한다.
export async function submitInquiry(slug: string, from: string | null, _: InquiryState, fd: FormData): Promise<InquiryState> {
  const raw = {
    name: String(fd.get("name") ?? ""),
    contact: String(fd.get("contact") ?? ""),
    message: String(fd.get("message") ?? ""),
    agree: String(fd.get("agree") ?? ""),
  };
  const values: InquiryValues = { name: raw.name, contact: raw.contact, message: raw.message, agree: raw.agree === "on" };
  const parsed = schema.safeParse(raw);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "입력을 확인해 주세요.", values };
  const supabase = await getServerClient();
  const pt = await getPartnerBySlug(supabase, slug);
  if (!pt) return { error: "파트너를 찾을 수 없어요.", values };
  const d = parsed.data;
  const { error } = await supabase.rpc("submit_lead", {
    p_partner: pt.id,
    p_pictorial: from && isUuid(from) ? from : null,
    p_name: d.name,
    p_contact: d.contact,
    p_message: d.message,
    p_consent: true,
    p_consent_text: consentText(pt.name),
  });
  if (error) {
    if (error.message.includes("pictorial_invalid")) return { error: "이 화보에서는 문의할 수 없어요. 파트너 페이지에서 문의해 주세요.", values };
    console.error("[submitInquiry] rpc failed", error.code, error.message);
    return { error: "문의를 보내지 못했어요. 잠시 뒤 다시 시도해 주세요.", values };
  }
  return { done: true };
}
