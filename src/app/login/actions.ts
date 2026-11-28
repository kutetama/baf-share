"use server";
import { redirect } from "next/navigation";
import { SITE_URL } from "@/lib/env";
import { safeNext } from "@/lib/safe-next";
import { getServerClient } from "@/lib/supabase/server";

// email: 오류가 나도 적은 이메일이 지워지지 않게 되돌려준다 (React 19 는 액션 뒤 폼을 defaultValue 로 되돌린다)
export type AuthState = { error?: string; info?: string; email?: string };

const email = (fd: FormData) => String(fd.get("email") ?? "").trim().toLowerCase();
const okEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
// shouldCreateUser: false 인데 계정이 없을 때 (또는 가입이 닫혀 있을 때) Auth 가 내는 오류
const isNoAccount = (e: { code?: string; message: string }) =>
  e.code === "otp_disabled" || e.code === "signup_disabled" || /signups? not allowed/i.test(e.message);

export async function signIn(_: AuthState, fd: FormData): Promise<AuthState> {
  const e = email(fd);
  const password = String(fd.get("password") ?? "");
  if (!okEmail(e) || !password) return { error: "이메일과 비밀번호를 적어주세요.", email: e };
  const supabase = await getServerClient();
  const { error } = await supabase.auth.signInWithPassword({ email: e, password });
  if (error) return { error: "이메일 또는 비밀번호가 맞지 않아요.", email: e };
  redirect(safeNext(fd.get("next")));
}

export async function sendMagicLink(_: AuthState, fd: FormData): Promise<AuthState> {
  const e = email(fd);
  if (!okEmail(e)) return { error: "이메일 주소를 확인해 주세요.", email: e };
  const next = safeNext(fd.get("next"));
  const supabase = await getServerClient();
  // 가입은 닫혀 있다 (파일럿). 없는 계정이면 Auth 가 거절하지만, 계정이 있는지 흘리지 않도록 같은 안내를 낸다.
  const { error } = await supabase.auth.signInWithOtp({
    email: e,
    options: { emailRedirectTo: `${SITE_URL}/auth/callback?next=${encodeURIComponent(next)}`, shouldCreateUser: false },
  });
  if (error && !isNoAccount(error)) return { error: "메일을 보내지 못했어요. 잠시 뒤 다시 시도해 주세요.", email: e };
  return { info: "등록된 계정이면 로그인 링크를 메일로 보냈어요. 같은 브라우저에서 열어주세요.", email: e };
}
