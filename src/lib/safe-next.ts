const BASE = "http://local.invalid";

/**
 * 로그인 뒤 돌아갈 주소. 같은 사이트의 상대 경로만 허용 (open redirect 방지).
 * 제어 문자·역슬래시는 거절하고, 실제로 URL 로 풀어 본 뒤 origin 이 바뀌지 않는지 확인한다
 * (예: "/\t/evil.example" 은 URL 파서가 탭을 지워 "//evil.example" 이 된다).
 */
export function safeNext(v: unknown, fallback = "/me"): string {
  if (typeof v !== "string" || !v.startsWith("/") || v.startsWith("//")) return fallback;
  if (/[\u0000-\u001f\u007f\\]/.test(v)) return fallback;
  let u: URL;
  try {
    u = new URL(v, BASE);
  } catch {
    return fallback;
  }
  if (u.origin !== BASE) return fallback;
  // 정규화 결과가 다시 프로토콜 상대 주소가 되면 거절 (예: "/a/..//evil.example" → "//evil.example")
  const out = u.pathname + u.search + u.hash;
  if (!out.startsWith("/") || out.startsWith("//") || new URL(out, BASE).origin !== BASE) return fallback;
  return out;
}
