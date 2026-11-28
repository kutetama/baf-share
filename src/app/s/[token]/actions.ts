"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getServerClient } from "@/lib/supabase/server";
import { linkCookieName } from "./cookie";

export async function unlockSharedLink(token: string, _: unknown, fd: FormData): Promise<{ error?: string }> {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) return { error: "열 수 없는 링크예요." };
  const password = String(fd.get("password") ?? "");
  if (!password) return { error: "비밀번호를 넣어주세요." };
  const supabase = await getServerClient();
  const { data } = await supabase.rpc("resolve_share_link", { p_token: token, p_password: password });
  const status = (data as { status?: string } | null)?.status;
  if (status === "wrong_password") return { error: "비밀번호가 맞지 않아요." };
  if (status !== "ok") return { error: "열 수 없는 링크예요." };
  // 맞힌 비밀번호를 이 링크 경로에서만 쓰는 httpOnly 쿠키로 6시간 보관.
  // 주인이 비밀번호를 바꾸거나 링크를 재발급하면 다음 요청에서 바로 막힌다.
  (await cookies()).set(linkCookieName(token), password, {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    path: `/s/${token}`,
    maxAge: 60 * 60 * 6,
  });
  redirect(`/s/${token}`);
}
