import Link from "next/link";
import { redirect } from "next/navigation";
import { Shell } from "@/components/Shell";
import { StatusPill } from "@/components/StatusPill";
import { TEMPLATES } from "@/lib/constants";
import { fmtDay } from "@/lib/format";
import { getMyStats, listMyPictorials } from "@/lib/pictorials";
import { getServerClient, getUserId } from "@/lib/supabase/server";


export default async function MinePage({ searchParams }: { searchParams: Promise<{ deleted?: string }> }) {
  const { deleted } = await searchParams;
  const supabase = await getServerClient();
  const uid = await getUserId(supabase);
  if (!uid) redirect("/login?next=/me");
  const [mine, stats] = await Promise.all([listMyPictorials(supabase, uid), getMyStats(supabase)]);
  const all = [...stats.values()];
  const views = all.reduce((a, s) => a + s.views, 0);
  const cheers = all.reduce((a, s) => a + s.cheers.steady + s.cheers.inspired + s.cheers.support, 0);

  return (
    <Shell tab="mine">
      {deleted === "partial" && (
        <p className="err" role="alert">
          화보를 지웠어요. 다만 사진 파일 일부를 저장소에서 지우지 못했어요. 화면에는 나오지 않으며 정리 작업에서 지울 예정이에요.
        </p>
      )}
      {deleted === "1" && (
        <p className="okmsg" role="status">
          화보와 사진 원본까지 모두 지웠어요.
        </p>
      )}
      <section>
        <div className="row between">
          <h1>내 화보</h1>
          <Link className="btn primary" href="/me/new">
            새 화보 만들기
          </Link>
        </div>
        <div className="stats">
          <div className="stat">
            <b>{mine.length}</b>
            <span>화보</span>
          </div>
          <div className="stat">
            <b>{views}</b>
            <span>조회</span>
          </div>
          <div className="stat">
            <b>{cheers}</b>
            <span>받은 응원</span>
          </div>
        </div>
        <p className="small muted">조회와 응원 수는 나에게만 보여요. 다른 사람과 숫자를 비교하지 않도록 공개하지 않아요.</p>
      </section>
      <section>
        {mine.length ? (
          <div className="list">
            {mine.map((p) => (
              <Link key={p.id} className="li" href={`/me/p/${p.id}`}>
                <div className="thumb">
                  {p.coverUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img className="photo" src={p.coverUrl} alt="" draggable={false} />
                  ) : (
                    <div className="photo missing" />
                  )}
                </div>
                <div className="body">
                  <span className="t">{p.title}</span>
                  <div className="row">
                    <StatusPill p={p} />
                    {p.verified && <span className="pill line">촬영 인증</span>}
                  </div>
                  <span className="small muted">
                    {TEMPLATES[p.template][0]} · 사진 {p.photoCount}장 · {fmtDay(p.created_at)}
                  </span>
                </div>
              </Link>
            ))}
          </div>
        ) : (
          <div className="empty">아직 만든 화보가 없어요. 사진 3장부터 시작할 수 있어요.</div>
        )}
      </section>
    </Shell>
  );
}
