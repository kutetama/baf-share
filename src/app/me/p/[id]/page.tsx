import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Shell } from "@/components/Shell";
import { StatusPill } from "@/components/StatusPill";
import { ToastProvider } from "@/components/Toast";
import { VerifiedBadge } from "@/components/VerifiedBadge";
import { TEMPLATES } from "@/lib/constants";
import { isUuid, signPhotoUrls } from "@/lib/photos";
import { OwnerCheers } from "@/components/OwnerCheers";
import { getActiveShareLink, getMyStats, getPhotos, getReadablePictorial } from "@/lib/pictorials";
import { getServerClient, getUserId } from "@/lib/supabase/server";
import { ManagePanel } from "./ManagePanel";

const CREATED: Record<string, string> = {
  private: "화보를 만들었어요.",
  link: "화보를 만들고 공유 링크를 발급했어요.",
  public: "화보를 만들고 공개를 신청했어요. 심사 후 노출돼요.",
};

const EDITED: Record<string, string> = {
  saved: "화보 내용을 저장했어요.",
  none: "화보 내용을 저장했어요.",
  pending: "화보 내용을 저장했어요. 바뀐 내용은 심사 후 공개돼요.",
  approved: "화보 내용을 저장했어요. 승인받은 내용 그대로라 바로 공개돼요.",
  rejected: "화보 내용을 저장했어요. 공개하려면 공개를 다시 신청해 주세요.",
};

export default async function ManagePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ created?: string; edited?: string }>;
}) {
  const { id } = await params;
  const { created, edited } = await searchParams;
  const supabase = await getServerClient();
  const uid = await getUserId(supabase);
  if (!uid) redirect(`/login?next=/me/p/${id}`);
  if (!isUuid(id)) notFound();
  const p = await getReadablePictorial(supabase, id);
  if (!p || p.owner_id !== uid) notFound();

  const [photos, { link, revokedCount }, partner, stats] = await Promise.all([
    getPhotos(supabase, id),
    getActiveShareLink(supabase, id),
    p.partner_id ? supabase.from("partners").select("name").eq("id", p.partner_id).maybeSingle() : Promise.resolve({ data: null }),
    getMyStats(supabase),
  ]);
  const [cover] = await signPhotoUrls(supabase, photos.slice(0, 1).map((x) => x.storage_path), "thumb");

  return (
    <Shell back="/me" title="화보 관리">
      <ToastProvider initial={created ? CREATED[created] : edited ? EDITED[edited] : undefined}>
        <section>
          <div className="rhead">
            <div className="thumb" style={{ width: 84 }}>
              {cover ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img className="photo" src={cover} alt="" draggable={false} />
              ) : (
                <div className="photo missing" />
              )}
            </div>
            <div className="stack" style={{ gap: 6, minWidth: 0 }}>
              <h1 style={{ fontSize: 20 }}>{p.title}</h1>
              <div className="row">
                <StatusPill p={p} />
                {p.verified && <VerifiedBadge />}
              </div>
              <span className="small muted">
                {TEMPLATES[p.template][0]} · 사진 {photos.length}장
              </span>
            </div>
          </div>
          <div className="row">
            <Link className="btn primary" href={`/p/${p.id}`}>
              화보 보기
            </Link>
            <Link className="btn" href={`/me/p/${p.id}/edit`}>
              내용 편집
            </Link>
            {p.visibility === "link" && link && (
              <Link className="btn" href={`/s/${link.token}`} target="_blank" rel="noreferrer">
                받는 사람 화면
              </Link>
            )}
          </div>
        </section>
        <section>
          <OwnerCheers stats={stats.get(p.id) ?? { views: 0, cheers: { steady: 0, inspired: 0, support: 0 } }} />
        </section>
        <ManagePanel
          p={{
            id: p.id,
            visibility: p.visibility,
            review: p.review,
            rejectReason: p.reject_reason,
            hidden: p.hidden,
            partnerConsent: p.partner_consent,
          }}
          partnerName={(partner.data as { name: string } | null)?.name ?? null}
          link={link ? { token: link.token, ttlDays: link.ttl_days, expiresAt: link.expires_at, hasPassword: link.has_password } : null}
          revokedCount={revokedCount}
        />
      </ToastProvider>
    </Shell>
  );
}
