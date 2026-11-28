import "server-only";
import { cache } from "react";
import { getServerClient } from "./supabase/server";

export type Viewer = { uid: string | null; isAdmin: boolean; partnerIds: string[] };

/** 지금 요청한 사람의 역할. 한 요청 안에서는 한 번만 묻는다. */
export const getViewer = cache(async (): Promise<Viewer> => {
  const supabase = await getServerClient();
  const { data } = await supabase.auth.getClaims();
  const uid = (data?.claims?.sub as string | undefined) ?? null;
  if (!uid) return { uid: null, isAdmin: false, partnerIds: [] };
  const [admin, members] = await Promise.all([
    supabase.rpc("is_admin"),
    supabase.from("partner_members").select("partner_id").eq("user_id", uid),
  ]);
  return {
    uid,
    isAdmin: admin.data === true,
    partnerIds: ((members.data ?? []) as { partner_id: string }[]).map((m) => m.partner_id),
  };
});
