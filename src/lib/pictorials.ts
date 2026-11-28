import "server-only";
import { parseBlocks } from "./blocks";
import type { Review, Template, Visibility } from "./constants";
import { signPhotoUrls } from "./photos";
import type { ServerClient } from "./supabase/server";
import type { ViewerModel } from "./viewer-model";

export type PictorialRow = {
  id: string;
  owner_id: string;
  title: string;
  subtitle: string;
  theme: string;
  period: string;
  template: Template;
  visibility: Visibility;
  review: Review;
  reject_reason: string | null;
  hidden: boolean;
  partner_id: string | null;
  verified: boolean;
  partner_consent: boolean;
  series_prev_id: string | null;
  blocks: unknown;
  created_at: string;
  content_hash: string;
  editor_pick: boolean;
};

export const isPublicRow = (p: Pick<PictorialRow, "visibility" | "review" | "hidden">) =>
  p.visibility === "public" && p.review === "approved" && !p.hidden;

export type CheerCounts = { steady: number; inspired: number; support: number };
export type PictorialStats = { views: number; cheers: CheerCounts };

/** FR-16: 내 화보별 조회·응원 수 (주인에게만). id → 통계 */
export async function getMyStats(supabase: ServerClient): Promise<Map<string, PictorialStats>> {
  const { data, error } = await supabase.rpc("my_pictorial_stats");
  if (error) throw error;
  const rows = (data ?? []) as { pictorial_id: string; views: number; steady: number; inspired: number; support: number }[];
  return new Map(
    rows.map((r) => [
      r.pictorial_id,
      { views: Number(r.views), cheers: { steady: Number(r.steady), inspired: Number(r.inspired), support: Number(r.support) } },
    ]),
  );
}

export type PhotoRow = { id: string; position: number; storage_path: string; width: number | null; height: number | null };

const PICTORIAL_COLS =
  "id, owner_id, title, subtitle, theme, period, template, visibility, review, reject_reason, hidden, partner_id, verified, partner_consent, series_prev_id, blocks, created_at, content_hash, editor_pick";

export async function listMyPictorials(supabase: ServerClient, uid: string) {
  const { data, error } = await supabase
    .from("pictorials")
    .select(`${PICTORIAL_COLS}, pictorial_photos(storage_path, position)`)
    .eq("owner_id", uid)
    .order("created_at", { ascending: false });
  if (error) throw error;
  const rows = (data ?? []) as (PictorialRow & { pictorial_photos: { storage_path: string; position: number }[] })[];
  const covers = rows.map((r) => [...r.pictorial_photos].sort((a, b) => a.position - b.position)[0]?.storage_path ?? "");
  const urls = await signPhotoUrls(supabase, covers.filter(Boolean), "thumb");
  let k = 0;
  return rows.map((r, i) => ({
    ...r,
    photoCount: r.pictorial_photos.length,
    coverUrl: covers[i] ? urls[k++] : null,
  }));
}

/** RLS 를 통과하는 화보만 (내 것 또는 공개+승인+비노출 아님). 없으면 null */
export async function getReadablePictorial(supabase: ServerClient, id: string) {
  const { data, error } = await supabase.from("pictorials").select(PICTORIAL_COLS).eq("id", id).maybeSingle();
  if (error) throw error;
  return (data as PictorialRow | null) ?? null;
}

export async function getPhotos(supabase: ServerClient, pictorialId: string): Promise<PhotoRow[]> {
  const { data, error } = await supabase
    .from("pictorial_photos")
    .select("id, position, storage_path, width, height")
    .eq("pictorial_id", pictorialId)
    .order("position");
  if (error) throw error;
  return (data ?? []) as PhotoRow[];
}

export async function getActiveShareLink(supabase: ServerClient, pictorialId: string) {
  const { data, error } = await supabase
    .from("share_links")
    .select("id, token, ttl_days, expires_at, has_password, created_at")
    .eq("pictorial_id", pictorialId)
    .is("revoked_at", null)
    .maybeSingle();
  if (error) throw error;
  const { count } = await supabase
    .from("share_links")
    .select("id", { count: "exact", head: true })
    .eq("pictorial_id", pictorialId)
    .not("revoked_at", "is", null);
  return { link: data as null | { id: string; token: string; ttl_days: number | null; expires_at: string | null; has_password: boolean }, revokedCount: count ?? 0 };
}

/** 주인 미리보기·공개 열람용 뷰어 모델. 사진은 요청자 권한으로 서명한다 (Storage RLS 통과분만). */
export async function buildViewerModel(supabase: ServerClient, p: PictorialRow): Promise<ViewerModel> {
  const [photos, author, partner, prev, next] = await Promise.all([
    getPhotos(supabase, p.id),
    supabase.from("profiles").select("display_name").eq("id", p.owner_id).maybeSingle(),
    p.partner_id
      ? supabase.from("partners").select("slug, name, area, price_range").eq("id", p.partner_id).maybeSingle()
      : Promise.resolve({ data: null }),
    p.series_prev_id
      ? supabase.from("pictorials").select("id, title").eq("id", p.series_prev_id).maybeSingle()
      : Promise.resolve({ data: null }),
    supabase.from("pictorials").select("id, title").eq("series_prev_id", p.id).order("created_at").limit(1).maybeSingle(),
  ]);
  const urls = await signPhotoUrls(supabase, photos.map((x) => x.storage_path), "display");
  const pt = partner.data as { slug: string; name: string; area: string; price_range: string } | null;
  return {
    id: p.id,
    title: p.title,
    subtitle: p.subtitle,
    period: p.period,
    template: p.template,
    verified: p.verified,
    author: (author.data as { display_name: string } | null)?.display_name || "익명",
    blocks: parseBlocks(p.blocks),
    photos: photos.map((x, i) => ({ url: urls[i], width: x.width, height: x.height })),
    partner: pt ? { slug: pt.slug, name: pt.name, area: pt.area, priceRange: pt.price_range } : null,
    series: {
      prev: (prev.data as { id: string; title: string } | null) ?? null,
      next: (next.data as { id: string; title: string } | null) ?? null,
    },
  };
}
