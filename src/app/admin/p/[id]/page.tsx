import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Shell } from "@/components/Shell";
import { StatusPill } from "@/components/StatusPill";
import { Viewer } from "@/components/Viewer";
import { isUuid } from "@/lib/photos";
import { buildViewerModel, getReadablePictorial } from "@/lib/pictorials";
import { getServerClient } from "@/lib/supabase/server";
import { getViewer } from "@/lib/viewer";

export const metadata: Metadata = { title: "심사용 열람 · 바프공유" };

// 운영자 심사용 열람. RLS 상 심사 대기·공개·신고된 화보만 읽힌다 (비공개는 운영자도 못 봄). 열람은 감사 로그에 남는다.
export default async function AdminViewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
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
    <Shell back="/admin" title="심사용 열람" wide>
      <div className="banner">
        <div>
          <b>심사용 열람</b> · 관리자 열람 기록에 남아요. <StatusPill p={p} />
        </div>
      </div>
      <Viewer model={model} mode="admin" />
    </Shell>
  );
}
