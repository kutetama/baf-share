import "server-only";
import { createClient } from "@supabase/supabase-js";
import { SUPABASE_URL } from "../env";

/**
 * service role 클라이언트. RLS 를 건너뛴다. 쓰는 곳은 세 군데뿐이고, 모두 DB 가 먼저 권한을 확인한 뒤다.
 *   ① 링크 공유본: resolve_share_link() 로 토큰을 검증한 뒤 축소본 서명 URL 만들기 (s/[token]/page.tsx)
 *   ② 신고: submit_report() 가 접수한 신고의 축소본을 evidence 버킷에 복사 (actions/reader.ts)
 *   ③ 영구 삭제: admin_resolve_report() 가 운영자 확인 뒤 돌려준 경로의 사진 파일 지우기 (admin/actions.ts)
 * 그 외 용도로 쓰지 말 것.
 */
export function getAdminClient() {
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!SUPABASE_URL || !key) throw new Error("SUPABASE_SECRET_KEY 가 없음");
  return createClient(SUPABASE_URL, key, { auth: { persistSession: false, autoRefreshToken: false } });
}
