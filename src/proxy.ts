import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { VOTER_COOKIE, VOTER_MAX_AGE, validVoter } from "@/lib/voter";

// 요청마다 Supabase 세션을 갱신해 쿠키에 다시 쓴다.
// 접근 제어는 여기서 하지 않는다. 각 페이지·액션이 getUserId() 와 RLS 로 직접 확인한다.
export async function proxy(request: NextRequest) {
  // 익명 독자 키 (응원·조회 중복 방지). 없으면 만들어 이번 요청에도 바로 보이게 한다.
  const newVoter = validVoter(request.cookies.get(VOTER_COOKIE)?.value) ? null : crypto.randomUUID();
  if (newVoter) request.cookies.set(VOTER_COOKIE, newVoter);
  const withVoter = (res: NextResponse) => {
    if (newVoter)
      res.cookies.set(VOTER_COOKIE, newVoter, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: VOTER_MAX_AGE,
      });
    return res;
  };

  // 레이아웃에는 pathname/searchParams가 없으므로 관리자 로그인 후 돌아올 주소만 전달한다.
  // 외부에서 보낸 동명 헤더는 버리고 실제 요청 URL로 덮어쓴다. 권한 검사는 여기서 하지 않는다.
  const next = () => {
    const headers = new Headers(request.headers);
    headers.delete("x-baf-admin-path");
    if (request.nextUrl.pathname === "/admin" || request.nextUrl.pathname.startsWith("/admin/")) {
      headers.set("x-baf-admin-path", request.nextUrl.pathname + request.nextUrl.search);
    }
    return NextResponse.next({ request: { headers } });
  };
  let response = next();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return withVoter(response);

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = next();
        for (const { name, value, options } of cookiesToSet) response.cookies.set(name, value, options);
        for (const [k, v] of Object.entries(headers ?? {})) response.headers.set(k, v);
      },
    },
  });
  await supabase.auth.getClaims();
  return withVoter(response);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
