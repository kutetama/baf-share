import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Shell } from "@/components/Shell";
import { isUuid } from "@/lib/photos";
import { consentText, getPartnerBySlug } from "@/lib/partners";
import { getServerClient } from "@/lib/supabase/server";
import { InquiryForm } from "./InquiryForm";

export const metadata: Metadata = { title: "문의 · 바프공유" };

export default async function InquirePage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ from?: string }>;
}) {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  const supabase = await getServerClient();
  const pt = await getPartnerBySlug(supabase, slug);
  if (!pt) notFound();
  // 화보에서 왔으면 그 화보가 이 파트너의 공개 화보일 때만 출처로 붙인다 (최종 확인은 submit_lead)
  let from: { id: string; title: string } | null = null;
  if (sp.from && isUuid(sp.from)) {
    const { data } = await supabase
      .from("pictorials")
      .select("id, title")
      .eq("id", sp.from)
      .eq("partner_id", pt.id)
      .eq("visibility", "public")
      .eq("review", "approved")
      .eq("hidden", false)
      .maybeSingle();
    from = (data as { id: string; title: string } | null) ?? null;
  }
  return (
    <Shell back={from ? `/p/${from.id}` : `/partners/${pt.slug}`} title="문의">
      <section>
        <p className="eyebrow">문의</p>
        <h1>{pt.name}에 문의하기</h1>
        {from && <p className="small muted">「{from.title}」을 보고 문의해요.</p>}
      </section>
      <InquiryForm slug={pt.slug} from={from?.id ?? null} consent={consentText(pt.name)} />
    </Shell>
  );
}
