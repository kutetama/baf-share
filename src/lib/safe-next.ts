/** 로그인 뒤 돌아갈 주소. 같은 사이트의 상대 경로만 허용 (open redirect 방지) */
export function safeNext(v: unknown, fallback = "/me"): string {
  if (typeof v !== "string") return fallback;
  if (!v.startsWith("/") || v.startsWith("//") || v.startsWith("/\\")) return fallback;
  return v;
}
