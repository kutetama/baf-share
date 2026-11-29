import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Shell } from "@/components/Shell";
import { ToastProvider } from "@/components/Toast";
import { VerifiedBadge } from "@/components/VerifiedBadge";
import { auditText } from "@/lib/audit-text";
import { REPORT_REASONS } from "@/lib/constants";
import { fmtDayTime } from "@/lib/format";
import { signPhotoUrls } from "@/lib/photos";
import { getServerClient, type ServerClient } from "@/lib/supabase/server";
import { getViewer } from "@/lib/viewer";
import { PickToggle, ReportActions, ReviewActions } from "./AdminCards";

export const metadata: Metadata = { title: "운영 · 바프공유" };

const TABS = ["review", "reports", "curation", "leads", "audit"] as const;
type Tab = (typeof TABS)[number];

type PRow = {
  id: string;
  owner_id: string;
  title: string;
  theme: string;
  verified: boolean;
  content_hash: string;
  editor_pick: boolean;
  updated_at: string;
  approved_at: string | null;
  pictorial_photos: { storage_path: string; position: number }[];
};
const PCOLS = "id, owner_id, title, theme, verified, content_hash, editor_pick, updated_at, approved_at, pictorial_photos(storage_path, position)";

async function withCovers(supabase: ServerClient, rows: PRow[]) {
  const covers = rows.map((r) => [...r.pictorial_photos].sort((a, b) => a.position - b.position)[0]?.storage_path ?? "");
  const owners = [...new Set(rows.map((r) => r.owner_id))];
  const [urls, { data: profiles }] = await Promise.all([
    signPhotoUrls(supabase, covers.filter(Boolean), "thumb"),
    owners.length ? supabase.from("profiles").select("id, display_name").in("id", owners) : Promise.resolve({ data: [] }),
  ]);
  const names = new Map(((profiles ?? []) as { id: string; display_name: string }[]).map((p) => [p.id, p.display_name]));
  let k = 0;
  return rows.map((r, i) => ({ ...r, cover: covers[i] ? urls[k++] : null, author: names.get(r.owner_id) || "익명" }));
}

function Thumb({ url }: { url: string | null }) {
  return (
    <div className="thumb">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {url ? <img className="photo" src={url} alt="" draggable={false} /> : <div className="photo missing" />}
    </div>
  );
}

// 운영 (FR-05 심사 · FR-08 신고 · FR-12 큐레이션·리드 통계 · NFR-07 기록). 운영자 = profiles.role = 'admin'
export default async function AdminPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const sp = await searchParams;
  const v = await getViewer();
  if (!v.uid) redirect("/login?next=/admin");
  if (!v.isAdmin) notFound();
  const tab: Tab = TABS.includes(sp.tab as Tab) ? (sp.tab as Tab) : "review";
  const supabase = await getServerClient();

  const [{ count: pendN }, { count: openN }] = await Promise.all([
    supabase.from("pictorials").select("id", { count: "exact", head: true }).eq("visibility", "public").eq("review", "pending").eq("hidden", false),
    supabase.from("reports").select("id", { count: "exact", head: true }).eq("status", "open"),
  ]);
  const labels: Record<Tab, string> = {
    review: `심사 ${pendN ?? 0}`,
    reports: `신고 ${openN ?? 0}`,
    curation: "큐레이션",
    leads: "리드 통계",
    audit: "기록",
  };

  let body: React.ReactNode;
  if (tab === "review") body = await ReviewTab(supabase);
  else if (tab === "reports") body = await ReportsTab(supabase);
  else if (tab === "curation") body = await CurationTab(supabase);
  else if (tab === "leads") body = await LeadsTab(supabase);
  else body = await AuditTab(supabase);

  return (
    <Shell tab="admin" wide>
      <ToastProvider>
        <section>
          <h1>운영</h1>
          <nav className="tabs" aria-label="운영 메뉴">
            {TABS.map((k) => (
              <Link key={k} href={`/admin?tab=${k}`} className={tab === k ? "on" : ""} aria-current={tab === k ? "page" : undefined}>
                {labels[k]}
              </Link>
            ))}
          </nav>
        </section>
        <section>{body}</section>
      </ToastProvider>
    </Shell>
  );
}

async function ReviewTab(supabase: ServerClient) {
  const { data } = await supabase
    .from("pictorials")
    .select(PCOLS)
    .eq("visibility", "public")
    .eq("review", "pending")
    .eq("hidden", false)
    .order("updated_at", { ascending: true });
  const rows = await withCovers(supabase, (data ?? []) as PRow[]);
  if (!rows.length) return <div className="empty">심사를 기다리는 화보가 없어요.</div>;
  // 화보마다 확인해야 하는 체크리스트 (주인이 관리자면 'ai' 항목 제외). 못 받아오면 전체 항목을 요구한다.
  const required = await Promise.all(
    rows.map(async (r) => ((await supabase.rpc("admin_required_guideline_keys", { p_pictorial: r.id })).data as string[] | null) ?? undefined),
  );
  return rows.map((p, i) => (
    <div key={p.id} className="rcard">
      <div className="rhead">
        <Thumb url={p.cover} />
        <div className="stack" style={{ gap: 4, minWidth: 0 }}>
          <b>{p.title}</b>
          <span className="small muted">
            {p.author} · 사진 {p.pictorial_photos.length}장 · {fmtDayTime(p.updated_at)} 신청
          </span>
          <div className="row">{p.verified && <VerifiedBadge />}</div>
        </div>
      </div>
      {/* 열람은 감사 기록에 남는다. 나중에 loading.tsx 가 생겨도 미리 불러오기가 열람으로 기록되지 않게 끈다 */}
      <Link className="btn sm" href={`/admin/p/${p.id}`} prefetch={false}>
        화보 전체 보기
      </Link>
      <ReviewActions id={p.id} contentHash={p.content_hash} required={required[i]} />
    </div>
  ));
}

type Report = {
  id: string;
  pictorial_id: string | null;
  reason: string;
  detail: string;
  status: string;
  evidence: { title?: string; photos?: string[] };
  evidence_paths: string[];
  resolution_note: string;
  created_at: string;
  handled_at: string | null;
};

async function ReportsTab(supabase: ServerClient) {
  const [{ data: open }, { data: closed }] = await Promise.all([
    supabase.from("reports").select("*").eq("status", "open").order("created_at", { ascending: false }),
    supabase.from("reports").select("*").neq("status", "open").order("handled_at", { ascending: false }).limit(20),
  ]);
  const reports = (open ?? []) as Report[];
  const evidence = await Promise.all(
    reports.map(async (r) => {
      const paths = r.evidence_paths.slice(0, 3);
      if (!paths.length) return [];
      const { data } = await supabase.storage.from("evidence").createSignedUrls(paths, 600);
      return (data ?? []).map((x) => (x.error ? null : x.signedUrl));
    }),
  );
  const reason = (k: string) => REPORT_REASONS.find((x) => x.key === k)?.label ?? k;
  const STATUS: Record<string, string> = { restored: "문제없음 · 복구", purged: "영구 삭제" };
  return (
    <>
      {reports.length ? (
        reports.map((r, i) => (
          <div key={r.id} className="rcard">
            <div className="stack" style={{ gap: 4, minWidth: 0 }}>
              <b>{r.evidence.title ?? "삭제된 화보"}</b>
              <span className="small">{reason(r.reason)}</span>
              {r.detail && <span className="small" style={{ whiteSpace: "pre-wrap" }}>“{r.detail}”</span>}
              <span className="small muted">{fmtDayTime(r.created_at)} 접수</span>
            </div>
            <div className="row">
              <span className="pill danger">비노출 중</span>
              <span className="pill line">{r.evidence_paths.length ? `증거 사진 ${r.evidence_paths.length}장 보존` : "증거: 내용 사본만"}</span>
              {!r.pictorial_id && <span className="pill line">주인이 삭제함</span>}
            </div>
            {evidence[i].length > 0 && (
              <div className="evidence nosave">
                {evidence[i].map((u, j) =>
                  // eslint-disable-next-line @next/next/no-img-element
                  u ? <img key={j} src={u} alt="" draggable={false} /> : <div key={j} className="photo missing" />,
                )}
              </div>
            )}
            <ReportActions reportId={r.id} canView={!!r.pictorial_id} viewHref={`/admin/p/${r.pictorial_id}?from=reports`} />
          </div>
        ))
      ) : (
        <div className="empty">처리할 신고가 없어요.</div>
      )}
      {(closed ?? []).length > 0 && (
        <>
          <h2 className="h2">처리한 신고</h2>
          <div className="list">
            {((closed ?? []) as Report[]).map((r) => (
              <div key={r.id} className="li static">
                <div className="body">
                  <span className="small">
                    「{r.evidence.title ?? "화보"}」 · {reason(r.reason)}
                  </span>
                  <span className="small muted">
                    {STATUS[r.status] ?? r.status}
                    {r.resolution_note ? ` · ${r.resolution_note}` : ""} · {r.handled_at ? fmtDayTime(r.handled_at) : ""}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </>
  );
}

async function CurationTab(supabase: ServerClient) {
  const { data } = await supabase
    .from("pictorials")
    .select(PCOLS)
    .eq("visibility", "public")
    .eq("review", "approved")
    .eq("hidden", false)
    .order("approved_at", { ascending: false })
    .limit(100);
  const rows = await withCovers(supabase, (data ?? []) as PRow[]);
  return (
    <>
      <p className="small muted">에디터 픽은 둘러보기 맨 위에 걸려요. 테마는 화보를 만들 때 고른 값으로 묶여요. 공개에서 내려가면 픽도 자동으로 내려가요.</p>
      {rows.length ? (
        <div className="list">
          {rows.map((p) => (
            <div key={p.id} className="li static">
              <Thumb url={p.cover} />
              <div className="body">
                <Link className="t" href={`/p/${p.id}`} style={{ color: "inherit" }}>
                  {p.title}
                </Link>
                <span className="small muted">
                  {[p.author, p.theme, p.approved_at ? `${fmtDayTime(p.approved_at)} 승인` : ""].filter(Boolean).join(" · ")}
                </span>
              </div>
              <PickToggle id={p.id} pick={p.editor_pick} />
            </div>
          ))}
        </div>
      ) : (
        <div className="empty">공개 중인 화보가 없어요.</div>
      )}
    </>
  );
}

async function LeadsTab(supabase: ServerClient) {
  const { data, error } = await supabase.rpc("admin_lead_stats");
  if (error || !data) return <p className="err">통계를 불러오지 못했어요.</p>;
  const s = data as {
    total: number;
    from_pictorial: number;
    public_views: number;
    link_views: number;
    partners: { id: string; name: string; leads: number; from_pictorial: number; gallery_views: number }[];
  };
  const rate = s.public_views ? ((s.from_pictorial / s.public_views) * 100).toFixed(2) : "0";
  const max = Math.max(1, ...s.partners.map((p) => p.leads));
  return (
    <>
      <div className="stats">
        <div className="stat">
          <b>{s.total}</b>
          <span>전체 문의</span>
        </div>
        <div className="stat">
          <b>{s.from_pictorial}</b>
          <span>화보에서 온 문의</span>
        </div>
        <div className="stat">
          <b>{rate}%</b>
          <span>조회 대비 전환</span>
        </div>
      </div>
      <p className="small muted">
        조회 대비 전환 = 화보에서 온 문의 ÷ 공개 화보 조회. 요구사항의 검증 지표(목표 1% 이상)와 같은 계산이에요. 공개 화보 조회{" "}
        {s.public_views.toLocaleString("ko-KR")}회, 링크 공유본 조회 {s.link_views.toLocaleString("ko-KR")}회 기준 (같은 사람은 하루 한 번).
      </p>
      <div className="stack">
        {s.partners.map((p) => (
          <div key={p.id} className="stack" style={{ gap: 4 }}>
            <div className="row between small">
              <span>{p.name}</span>
              <b style={{ fontVariantNumeric: "tabular-nums" }}>
                {p.leads}건 <span className="muted" style={{ fontWeight: 400 }}>(화보에서 {p.from_pictorial} · 갤러리 조회 {p.gallery_views})</span>
              </b>
            </div>
            <div className="bar">
              <i style={{ width: `${(p.leads / max) * 100}%` }} />
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

async function AuditTab(supabase: ServerClient) {
  const { data } = await supabase.from("audit_log").select("id, at, actor_id, pictorial_id, action, detail").order("at", { ascending: false }).limit(150);
  const rows = (data ?? []) as { id: number; at: string; actor_id: string | null; pictorial_id: string | null; action: string; detail: Record<string, unknown> }[];
  const actors = [...new Set(rows.map((r) => r.actor_id).filter((x): x is string => !!x))];
  const { data: profiles } = actors.length ? await supabase.from("profiles").select("id, display_name").in("id", actors) : { data: [] };
  const names = new Map(((profiles ?? []) as { id: string; display_name: string }[]).map((p) => [p.id, p.display_name]));
  return (
    <>
      <p className="small muted">공개 상태 변경, 심사, 신고 처리, 관리자 열람을 모두 남겨요. 최근 150건.</p>
      <ul className="audit">
        {rows.map((r) => (
          <li key={r.id}>
            <time>{fmtDayTime(r.at)}</time>
            <span>
              {auditText(r)}
              <span className="muted"> · {r.actor_id ? names.get(r.actor_id) || "사용자" : "익명·시스템"}</span>
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}
