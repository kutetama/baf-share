import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { OwnerCheers } from "@/components/OwnerCheers";
import { ReaderEnd } from "@/components/ReaderEnd";
import { Shell } from "@/components/Shell";
import { ToastProvider } from "@/components/Toast";
import { Viewer } from "@/components/Viewer";
import type { CheerKind } from "@/lib/constants";
import { isUuid } from "@/lib/photos";
import { buildViewerModel, getMyStats, getReadablePictorial, isPublicRow } from "@/lib/pictorials";
import { getServerClient, getUserId } from "@/lib/supabase/server";
import { validVoter, VOTER_COOKIE } from "@/lib/voter";

export const metadata: Metadata = { title: "화보 · 바프공유" };

// 내 화보 미리보기, 또는 공개(승인·비노출 아님) 화보 열람. 그 외는 404.
// (운영자는 RLS 상 심사 대기 화보도 읽을 수 있지만, 그건 열람 기록이 남는 /admin/p/[id] 에서만 본다)
export default async function PictorialPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const supabase = await getServerClient();
  const [uid, p] = await Promise.all([getUserId(supabase), getReadablePictorial(supabase, id)]);
  if (!p) notFound();
  const mode = p.owner_id === uid ? "owner" : "public";
  if (mode === "public" && !isPublicRow(p)) notFound();

  const voter = validVoter((await cookies()).get(VOTER_COOKIE)?.value);
  const [model, end] = await Promise.all([
    buildViewerModel(supabase, p),
    mode === "owner"
      ? getMyStats(supabase).then((m) => (
          <OwnerCheers stats={m.get(p.id) ?? { views: 0, cheers: { steady: 0, inspired: 0, support: 0 } }} />
        ))
      : Promise.all([
          supabase.rpc("record_view", { p_pictorial: p.id, p_voter: voter }),
          supabase.rpc("my_cheers", { p_pictorial: p.id, p_voter: voter }),
        ]).then(([, mine]) => <ReaderEnd pictorialId={p.id} initial={(mine.data ?? []) as CheerKind[]} canReport />),
  ]);

  return (
    <Shell back={mode === "owner" ? `/me/p/${p.id}` : "/"} title="화보" wide>
      <ToastProvider>
        {mode === "owner" && (
          <div className="banner">
            <div>
              <b>내 화보 미리보기</b> ·{" "}
              {isPublicRow(p) ? "공개 중이라 누구나 이렇게 봐요. 응원 수는 나에게만 보여요." : "지금은 나만 볼 수 있어요."}
            </div>
          </div>
        )}
        <Viewer model={model} mode={mode} end={end} />
      </ToastProvider>
    </Shell>
  );
}
