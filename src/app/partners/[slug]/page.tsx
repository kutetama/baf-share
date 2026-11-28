import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CardGrid } from "@/components/Cards";
import { Shell } from "@/components/Shell";
import { PARTNER_KIND } from "@/lib/constants";
import { listPublicCards } from "@/lib/explore";
import { getPartnerBySlug } from "@/lib/partners";
import { getServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "파트너 · 바프공유" };

// 파트너 페이지 (FR-09). 갤러리는 공개 승인 화보 중 주인이 이 페이지 노출에 동의한 것만 (FR-10).
export default async function PartnerPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const supabase = await getServerClient();
  const pt = await getPartnerBySlug(supabase, slug);
  if (!pt) notFound();
  const gallery = await listPublicCards(supabase, { partnerId: pt.id, limit: 60 });

  return (
    <Shell back="/" title="파트너 페이지">
      <section>
        <p className="eyebrow">{PARTNER_KIND[pt.kind] ?? "파트너"}</p>
        <h1>{pt.name}</h1>
        {pt.intro && <p>{pt.intro}</p>}
        <dl className="kv">
          <dt>위치</dt>
          <dd>{pt.area || "-"}</dd>
          <dt>가격대</dt>
          <dd>{pt.price_range || "-"}</dd>
          <dt>인증 화보</dt>
          <dd>{gallery.length}편</dd>
        </dl>
        <Link className="btn primary block" href={`/partners/${pt.slug}/inquire`}>
          문의하기
        </Link>
      </section>
      <section>
        <h2 className="h2">고객이 동의한 화보</h2>
        {gallery.length ? <CardGrid cards={gallery} /> : <div className="empty">아직 노출에 동의한 화보가 없어요.</div>}
        <p className="small muted">공개 승인된 화보 중 고객이 이 페이지 노출에 따로 동의한 것만 보여요. 동의를 철회하면 바로 빠져요.</p>
      </section>
    </Shell>
  );
}
