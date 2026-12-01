import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Shell } from "@/components/Shell";
import { ToastProvider } from "@/components/Toast";
import { fmtDayTime } from "@/lib/format";
import { getServerClient } from "@/lib/supabase/server";
import { getViewer } from "@/lib/viewer";
import { CopyButton, IssueCodeButton } from "./CodePanel";

export const metadata: Metadata = { title: "파트너 · 바프공유" };

type Lead = {
  id: string;
  name: string;
  contact: string;
  message: string;
  source: string;
  pictorial_id: string | null;
  read_at: string | null;
  created_at: string;
};

// 파트너 화면: 받은 문의(FR-11) · 고객 초대코드(FR-07). 파트너 소속 또는 운영자만.
export default async function PartnerDashboard({ searchParams }: { searchParams: Promise<{ p?: string }> }) {
  const sp = await searchParams;
  const v = await getViewer();
  if (!v.uid) redirect("/login?next=/partner");
  if (!v.isAdmin && !v.partnerIds.length) notFound();
  const supabase = await getServerClient();

  // 운영자는 모든 파트너를, 파트너 소속은 자기 파트너만 고를 수 있다
  let q = supabase.from("partners").select("id, slug, name").order("name");
  if (!v.isAdmin) q = q.in("id", v.partnerIds);
  const partners = ((await q).data ?? []) as { id: string; slug: string; name: string }[];
  const pt = partners.find((x) => x.id === sp.p) ?? partners[0];
  if (!pt) notFound();
  const member = v.partnerIds.includes(pt.id);

  const [{ data: leadRows }, { data: codeRows }, { count: shown }] = await Promise.all([
    supabase
      .from("leads")
      .select("id, name, contact, message, source, pictorial_id, read_at, created_at")
      .eq("partner_id", pt.id)
      .order("created_at", { ascending: false })
      .limit(100),
    supabase.from("invite_codes").select("code, used_at, created_at").eq("partner_id", pt.id).order("created_at", { ascending: false }),
    supabase
      .from("pictorials")
      .select("id", { count: "exact", head: true })
      .eq("partner_id", pt.id)
      .eq("partner_consent", true)
      .eq("visibility", "public")
      .eq("review", "approved")
      .eq("hidden", false),
  ]);
  const leads = (leadRows ?? []) as Lead[];
  const codes = (codeRows ?? []) as { code: string; used_at: string | null }[];
  // 출처 화보 제목 (공개 중인 것만 보인다)
  const fromIds = [...new Set(leads.map((l) => l.pictorial_id).filter((x): x is string => !!x))];
  const titles = new Map<string, string>();
  if (fromIds.length) {
    const { data } = await supabase.from("pictorials").select("id, title").in("id", fromIds);
    for (const r of (data ?? []) as { id: string; title: string }[]) titles.set(r.id, r.title);
  }
  // 파트너 본인이 열었으면 읽음 처리 (이번 화면의 '새 문의' 표시는 열기 전 상태 기준)
  if (member && leads.some((l) => !l.read_at)) await supabase.rpc("mark_leads_read", { p_partner: pt.id });

  return (
    <Shell tab="partner">
      <ToastProvider>
        <section>
          <span className="small muted">{member ? "소속 파트너 업무" : "관리자 대행 열람"}</span>
          {partners.length > 1 && (
            <nav className="chips" aria-label="파트너 고르기">
              {partners.map((x) => (
                <Link key={x.id} className={`chip${x.id === pt.id ? " on" : ""}`} href={`/partner?p=${x.id}`} prefetch={false} aria-current={x.id === pt.id ? "page" : undefined}>
                  {x.name}
                </Link>
              ))}
            </nav>
          )}
          <h1>{pt.name}</h1>
          {!member && <p className="small muted">운영자로 보고 있어요. 파트너가 아직 안 읽은 문의는 그대로 둬요.</p>}
          <div className="stats">
            <div className="stat">
              <b>{leads.length}</b>
              <span>받은 문의</span>
            </div>
            <div className="stat">
              <b>
                {codes.filter((c) => c.used_at).length}/{codes.length}
              </b>
              <span>초대코드 사용</span>
            </div>
            <div className="stat">
              <b>{shown ?? 0}</b>
              <span>노출 화보</span>
            </div>
          </div>
          <Link className="btn block" href={`/partners/${pt.slug}`}>
            내 파트너 페이지 보기
          </Link>
        </section>
        <section>
          <h2 className="h2">받은 문의</h2>
          {leads.length ? (
            <div className="list">
              {leads.map((l) => (
                <div key={l.id} className="li static">
                  <div className="body">
                    <div className="row between">
                      <span className="t">{l.name}</span>
                      {!l.read_at && <span className="pill warn">새 문의</span>}
                    </div>
                    {l.message && <span className="small" style={{ whiteSpace: "pre-wrap" }}>{l.message}</span>}
                    <span className="small muted">
                      {l.contact} ·{" "}
                      {l.source === "pictorial"
                        ? l.pictorial_id && titles.get(l.pictorial_id)
                          ? `「${titles.get(l.pictorial_id)}」에서`
                          : "화보에서"
                        : "파트너 페이지에서"}{" "}
                      · {fmtDayTime(l.created_at)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="empty">아직 받은 문의가 없어요.</div>
          )}
          {/* TODO(출시 전): 새 문의 알림(이메일·알림톡) */}
          <p className="small muted">파일럿에서는 이 화면에서 확인해요. 실서비스에서는 문의가 오면 알림으로 바로 받아요.</p>
        </section>
        <section>
          <div className="row between">
            <h2 className="h2">고객 초대코드</h2>
            <IssueCodeButton partnerId={pt.id} />
          </div>
          {codes.length ? (
            <div className="list">
              {codes.map((c) => (
                <div key={c.code} className="li static">
                  <div className="body">
                    <span className="t codeval">{c.code}</span>
                  </div>
                  {c.used_at ? <span className="pill line">사용됨</span> : <span className="pill ok">미사용</span>}
                  <CopyButton value={c.code} />
                </div>
              ))}
            </div>
          ) : (
            <div className="empty">발급한 코드가 없어요.</div>
          )}
          <p className="small muted">고객 한 명에게 코드 하나. 코드로 만든 화보에는 실제 촬영 인증 배지가 붙어요.</p>
        </section>
      </ToastProvider>
    </Shell>
  );
}
