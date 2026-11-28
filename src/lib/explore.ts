import "server-only";
import { signPhotoUrls } from "./photos";
import type { ServerClient } from "./supabase/server";

export type PublicCard = {
  id: string;
  title: string;
  theme: string;
  period: string;
  verified: boolean;
  author: string;
  coverUrl: string | null;
};

type Opts = { theme?: string; partnerId?: string; picks?: boolean; limit?: number; variant?: "thumb" | "display" };

/**
 * 공개 + 승인 + 비노출 아님만 (FR-13). RLS 만 믿지 않고 조건을 직접 건다:
 * 로그인한 주인·운영자에게는 RLS 가 자기 비공개·심사 대기 화보도 보여주기 때문.
 * partnerId 를 주면 그 파트너가 촬영했고 주인이 노출에 동의한 화보만 (FR-10).
 */
export async function listPublicCards(supabase: ServerClient, o: Opts = {}): Promise<PublicCard[]> {
  let q = supabase
    .from("pictorials")
    .select("id, owner_id, title, theme, period, verified, approved_at, picked_at, pictorial_photos(storage_path, position)")
    .eq("visibility", "public")
    .eq("review", "approved")
    .eq("hidden", false);
  if (o.theme) q = q.eq("theme", o.theme);
  if (o.partnerId) q = q.eq("partner_id", o.partnerId).eq("partner_consent", true);
  if (o.picks) q = q.eq("editor_pick", true).order("picked_at", { ascending: false });
  else q = q.order("approved_at", { ascending: false, nullsFirst: false });
  const { data, error } = await q.limit(o.limit ?? 30);
  if (error) throw error;
  type Row = {
    id: string;
    owner_id: string;
    title: string;
    theme: string;
    period: string;
    verified: boolean;
    pictorial_photos: { storage_path: string; position: number }[];
  };
  const rows = (data ?? []) as Row[];
  if (!rows.length) return [];
  const owners = [...new Set(rows.map((r) => r.owner_id))];
  const covers = rows.map((r) => [...r.pictorial_photos].sort((a, b) => a.position - b.position)[0]?.storage_path ?? "");
  const [{ data: profiles }, urls] = await Promise.all([
    supabase.from("profiles").select("id, display_name").in("id", owners),
    signPhotoUrls(supabase, covers.filter(Boolean), o.variant ?? "thumb"),
  ]);
  const names = new Map(((profiles ?? []) as { id: string; display_name: string }[]).map((p) => [p.id, p.display_name]));
  let k = 0;
  return rows.map((r, i) => ({
    id: r.id,
    title: r.title,
    theme: r.theme,
    period: r.period,
    verified: r.verified,
    author: names.get(r.owner_id) || "익명",
    coverUrl: covers[i] ? urls[k++] : null,
  }));
}
