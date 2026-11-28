"use server";
import { redirect } from "next/navigation";
import { SITE_URL } from "@/lib/env";
import { safeNext } from "@/lib/safe-next";
import { getServerClient } from "@/lib/supabase/server";

export type AuthState = { error?: string; info?: string };

const email = (fd: FormData) => String(fd.get("email") ?? "").trim().toLowerCase();
const okEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);

export async function signIn(_: AuthState, fd: FormData): Promise<AuthState> {
  const e = email(fd);
  const password = String(fd.get("password") ?? "");
  if (!okEmail(e) || !password) return { error: "이메일과 비밀번호를 적어주세요." };
  const supabase = await getServerClient();
  const { error } = await supabase.auth.signInWithPassword({ email: e, password });
  if (error) return { error: "이메일 또는 비밀번호가 맞지 않아요." };
  redirect(safeNext(fd.get("next")));
}

export async function signUp(_: AuthState, fd: FormData): Promise<AuthState> {
  const e = email(fd);
  const password = String(fd.get("password") ?? "");
  const displayName = String(fd.get("display_name") ?? "").trim().slice(0, 30);
  if (!okEmail(e)) return { error: "이메일 주소를 확인해 주세요." };
  if (password.length < 8) return { error: "비밀번호는 8자 이상이어야 해요." };
  const supabase = await getServerClient();
  const { data, error } = await supabase.auth.signUp({
    email: e,
    password,
    options: { data: { display_name: displayName }, emailRedirectTo: `${SITE_URL}/auth/callback` },
  });
  if (error) {
    if (/already/i.test(error.message)) return { error: "이미 가입된 이메일이에요. 로그인해 주세요." };
    return { error: "가입하지 못했어요. 잠시 뒤 다시 시도해 주세요." };
  }
  if (!data.session) return { info: "확인 메일을 보냈어요. 메일의 링크를 누르면 가입이 끝나요." };
  redirect(safeNext(fd.get("next")));
}

export async function sendMagicLink(_: AuthState, fd: FormData): Promise<AuthState> {
  const e = email(fd);
  if (!okEmail(e)) return { error: "이메일 주소를 확인해 주세요." };
  const next = safeNext(fd.get("next"));
  const supabase = await getServerClient();
  const { error } = await supabase.auth.signInWithOtp({
    email: e,
    options: { emailRedirectTo: `${SITE_URL}/auth/callback?next=${encodeURIComponent(next)}`, shouldCreateUser: true },
  });
  if (error) return { error: "메일을 보내지 못했어요. 잠시 뒤 다시 시도해 주세요." };
  return { info: "로그인 링크를 메일로 보냈어요. 같은 브라우저에서 열어주세요." };
}
