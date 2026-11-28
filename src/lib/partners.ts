import "server-only";
import type { ServerClient } from "./supabase/server";

export type Partner = { id: string; slug: string; name: string; kind: string; area: string; price_range: string; intro: string };

export async function getPartnerBySlug(supabase: ServerClient, slug: string): Promise<Partner | null> {
  if (!/^[a-z0-9-]{1,64}$/.test(slug)) return null;
  const { data } = await supabase.from("partners").select("id, slug, name, kind, area, price_range, intro").eq("slug", slug).maybeSingle();
  return (data as Partner | null) ?? null;
}

/** 문의 폼의 제3자 제공 동의 문장. 동의한 문장 그대로 리드에 남긴다 (NFR-06). */
export const consentText = (partnerName: string) =>
  `입력한 이름과 연락처, 문의 내용을 ${partnerName}에 전달하는 데 동의해요. (개인정보 제3자 제공)`;
