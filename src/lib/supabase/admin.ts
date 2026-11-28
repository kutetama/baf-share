import "server-only";
import { createClient } from "@supabase/supabase-js";
import { SUPABASE_URL } from "../env";

/**
 * service role 클라이언트. RLS 를 건너뛴다.
 * 쓰는 곳은 한 군데: 링크 공유본에서 resolve_share_link() 로 토큰을 검증한 뒤 축소본 서명 URL 을 만들 때.
 * 그 외 용도로 쓰지 말 것.
 */
export function getAdminClient() {
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!SUPABASE_URL || !key) throw new Error("SUPABASE_SECRET_KEY 가 없음");
  return createClient(SUPABASE_URL, key, { auth: { persistSession: false, autoRefreshToken: false } });
}
