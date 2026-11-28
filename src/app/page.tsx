import type { Metadata } from "next";
import Link from "next/link";
import { CardGrid, PickStrip } from "@/components/Cards";
import { Shell } from "@/components/Shell";
import { PARTNER_KIND, THEMES } from "@/lib/constants";
import { listPublicCards } from "@/lib/explore";
import { getServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "둘러보기 · 바프공유" };

// 둘러보기 (FR-13): 에디터 픽 · 테마 컬렉션 · 최신순. 공개 + 승인 + 비노출 아님만.
export default async function Explore({ searchParams }: { searchParams: Promise<{ theme?: string; reported?: string }> }) {
  const sp = await searchParams;
  const theme = THEMES.includes(sp.theme ?? "") ? sp.theme! : "";
  const supabase = await getServerClient();
  const [picks, list, { data: partners }] = await Promise.all([
    listPublicCards(supabase, { picks: true, limit: 8, variant: "display" }),
    listPublicCards(supabase, { theme: theme || undefined, limit: 30 }),
    supabase.from("partners").select("slug, name, kind, area").order("name"),
  ]);

  return (
    <Shell tab="explore">
      {sp.reported === "1" && (
        <p className="okmsg" role="status">
          신고가 접수됐어요. 이 화보는 바로 비노출됐고 운영자가 확인해요.
        </p>
      )}
      <section>
        <p className="eyebrow">이번 주 에디터 픽</p>
        {picks.length ? <PickStrip cards={picks} /> : <div className="empty">아직 에디터 픽이 없어요.</div>}
      </section>
      <section>
        <h2 className="h2">{theme ? `테마 · ${theme}` : "최신 화보"}</h2>
        <nav className="chips" aria-label="테마 컬렉션">
          {["", ...THEMES].map((t) => (
            <Link
              key={t || "all"}
              className={`chip${t === theme ? " on" : ""}`}
              href={t ? `/?theme=${encodeURIComponent(t)}` : "/"}
              aria-current={t === theme ? "page" : undefined}
              scroll={false}
            >
              {t || "전체"}
            </Link>
          ))}
        </nav>
        {list.length ? (
          <CardGrid cards={list} />
        ) : (
          <div className="empty">{theme ? "이 테마에는 아직 공개된 화보가 없어요." : "아직 공개된 화보가 없어요."}</div>
        )}
        <p className="small muted">운영자 심사를 거친 공개 화보만 보여요. 순위나 인기순은 없어요.</p>
      </section>
      <section>
        <h2 className="h2">파트너 스튜디오·센터</h2>
        <div className="list">
          {((partners ?? []) as { slug: string; name: string; kind: string; area: string }[]).map((pt) => (
            <Link key={pt.slug} className="li" href={`/partners/${pt.slug}`}>
              <div className="body">
                <span className="t">{pt.name}</span>
                <span className="small muted">
                  {[PARTNER_KIND[pt.kind], pt.area].filter(Boolean).join(" · ")}
                </span>
              </div>
              <span className="small muted">보기</span>
            </Link>
          ))}
        </div>
      </section>
    </Shell>
  );
}
