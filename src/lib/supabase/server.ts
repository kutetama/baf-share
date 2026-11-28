import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { assertPublicEnv, SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from "../env";

/** 요청한 사용자 권한으로 도는 클라이언트. RLS 가 그대로 적용된다. */
export async function getServerClient() {
  assertPublicEnv();
  const cookieStore = await cookies();
  return createServerClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) cookieStore.set(name, value, options);
        } catch {
          // Server Component 에서 호출되면 쿠키를 못 쓴다. 세션 갱신은 proxy.ts 가 한다.
        }
      },
    },
  });
}

export type ServerClient = Awaited<ReturnType<typeof getServerClient>>;

/** 로그인한 사용자 id (JWT 서명 검증된 claims 기준). 없으면 null */
export async function getUserId(supabase?: ServerClient): Promise<string | null> {
  const sb = supabase ?? (await getServerClient());
  const { data } = await sb.auth.getClaims();
  return (data?.claims?.sub as string | undefined) ?? null;
}
