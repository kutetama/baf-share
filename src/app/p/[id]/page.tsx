import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Shell } from "@/components/Shell";
import { Viewer } from "@/components/Viewer";
import { isUuid } from "@/lib/photos";
import { buildViewerModel, getReadablePictorial } from "@/lib/pictorials";
import { getServerClient, getUserId } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "화보 · 바프공유" };

// 내 화보 미리보기, 또는 공개(승인·비노출 아님) 화보 열람. 그 외는 RLS 가 막아 404.
export default async function PictorialPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const supabase = await getServerClient();
  const [uid, p] = await Promise.all([getUserId(supabase), getReadablePictorial(supabase, id)]);
  if (!p) notFound();
  const mode = p.owner_id === uid ? "owner" : "public";
  const model = await buildViewerModel(supabase, p);
  // TODO(통계 슬라이스, FR-16): 독자 열람이면 조회 수 +1

  return (
    <Shell back={mode === "owner" ? `/me/p/${p.id}` : "/"} title="화보" wide>
      {mode === "owner" && (
        <div className="banner">
          <div>
            <b>내 화보 미리보기</b> · {p.visibility === "public" && p.review === "approved" ? "공개 중이라 누구나 이렇게 봐요." : "지금은 나만 볼 수 있어요."}
          </div>
        </div>
      )}
      <Viewer model={model} mode={mode} />
    </Shell>
  );
}
