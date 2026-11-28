import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Shell } from "@/components/Shell";
import { Viewer } from "@/components/Viewer";
import { parseBlocks } from "@/lib/blocks";
import type { Template } from "@/lib/constants";
import { signPhotoUrls } from "@/lib/photos";
import { getAdminClient } from "@/lib/supabase/admin";
import { getServerClient } from "@/lib/supabase/server";
import type { ViewerModel } from "@/lib/viewer-model";
import { linkCookieName } from "./cookie";
import { PasswordForm } from "./PasswordForm";

export const metadata: Metadata = { title: "공유받은 화보 · 바프공유", robots: { index: false, follow: false } };

type Resolved =
  | { status: "invalid" | "password_required" | "wrong_password" }
  | {
      status: "ok";
      pictorial: { id: string; title: string; subtitle: string; period: string; template: Template; verified: boolean; blocks: unknown };
      author: string | null;
      partner: { name: string; area: string; price_range: string } | null;
      photos: { id: string; storage_path: string; width: number | null; height: number | null }[];
    };

// 링크 공유본 (NFR-03). 토큰이 살아 있고 화보가 '링크 공유' 상태일 때만 열린다.
export default async function SharedPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const valid = /^[A-Za-z0-9_-]{16,64}$/.test(token);
  const supabase = await getServerClient();
  const jar = await cookies();
  const password = jar.get(linkCookieName(token))?.value ?? null;

  let r: Resolved = { status: "invalid" };
  if (valid) {
    const { data, error } = await supabase.rpc("resolve_share_link", { p_token: token, p_password: password });
    if (!error && data) r = data as Resolved;
  }

  if (r.status !== "ok") {
    return (
      <Shell>
        {r.status === "invalid" ? (
          <section>
            <h1>열 수 없는 링크예요</h1>
            <p className="muted">링크가 만료됐거나, 새 링크로 바뀌었거나, 화보 주인이 공유를 멈췄어요. 보낸 분께 새 링크를 받아주세요.</p>
          </section>
        ) : (
          <section>
            <h1>비밀번호가 걸린 화보예요</h1>
            <p className="muted">보낸 분께 받은 비밀번호를 넣어주세요.</p>
            <PasswordForm token={token} wrong={r.status === "wrong_password"} />
          </section>
        )}
      </Shell>
    );
  }

  // 토큰을 검증했으니 서버가 축소본만 서명한다 (원본은 서명하지 않음)
  const urls = await signPhotoUrls(getAdminClient(), r.photos.map((x) => x.storage_path), "display");
  const model: ViewerModel = {
    title: r.pictorial.title,
    subtitle: r.pictorial.subtitle,
    period: r.pictorial.period,
    template: r.pictorial.template,
    verified: r.pictorial.verified,
    author: r.author || "익명",
    blocks: parseBlocks(r.pictorial.blocks),
    photos: r.photos.map((x, i) => ({ url: urls[i], width: x.width, height: x.height })),
    partner: r.partner ? { name: r.partner.name, area: r.partner.area, priceRange: r.partner.price_range } : null,
    series: { prev: null, next: null },
  };

  return (
    <Shell wide>
      <div className="banner">
        <div>
          <b>링크로 공유받은 화보</b> · 받은 사람만 볼 수 있어요. 다른 곳에 옮기지 말아 주세요.
        </div>
      </div>
      {/* TODO(출시 전, NFR-02): 열람자 식별 워터마크 */}
      <Viewer model={model} mode="link" />
    </Shell>
  );
}
