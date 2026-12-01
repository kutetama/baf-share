import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { StatusPill } from "@/components/StatusPill";
import { Viewer } from "@/components/Viewer";
import { isUuid } from "@/lib/photos";
import { buildViewerModel, getReadablePictorial } from "@/lib/pictorials";
import { getServerClient } from "@/lib/supabase/server";
import { getViewer } from "@/lib/viewer";
import { AdminMenu } from "../../AdminMenu";

export const metadata: Metadata = { title: "심사용 열람 · 바프공유" };

// 운영자 심사용 열람. RLS 상 심사 대기·공개·신고된 화보만 읽힌다 (비공개는 운영자도 못 봄). 열람은 감사 로그에 남는다.
// 뒤로 가기는 들어온 운영 탭으로 (신고 탭에서 '확인하기'로 왔으면 신고 탭으로 돌아간다)
const BACK_TABS = ["review", "reports", "curation"] as const;

export default async function AdminViewPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ from?: string }>;
}) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const from = BACK_TABS.find((t) => t === sp.from) ?? "review";
  const back = from === "review" ? "/admin" : `/admin?tab=${from}`;
  const v = await getViewer();
  if (!v.uid) redirect(`/login?next=/admin/p/${id}`);
  if (!v.isAdmin || !isUuid(id)) notFound();
  const supabase = await getServerClient();
  const p = await getReadablePictorial(supabase, id);
  if (!p) notFound();
  const { error } = await supabase.rpc("admin_log_view", { p_pictorial: id });
  if (error) notFound();
  const model = await buildViewerModel(supabase, p);
  return (
    <>
      <section>
        <Link className="iconbtn" href={back} aria-label="뒤로">← 뒤로</Link>
        <AdminMenu tab={from} />
      </section>
      <div className="banner">
        <div>
          <b>심사용 열람</b> · 관리자 열람 기록에 남아요. <StatusPill p={p} />
        </div>
      </div>
      <Viewer model={model} mode="admin" />
    </>
  );
}
