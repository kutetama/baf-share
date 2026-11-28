import { redirect } from "next/navigation";
import { Shell } from "@/components/Shell";
import { safeNext } from "@/lib/safe-next";
import { getUserId } from "@/lib/supabase/server";
import { LoginForm } from "./LoginForm";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const sp = await searchParams;
  const next = safeNext(sp.next);
  if (await getUserId()) redirect(next);
  // TODO(소셜 로그인): 카카오·네이버·구글 버튼 자리
  // TODO(출시 전): 성인인증, 약관·개인정보 동의
  return (
    <Shell>
      <section>
        <p className="eyebrow">바프공유</p>
        <h1>바디프로필을 잡지처럼</h1>
        <p className="muted">사진 3장과 하고 싶은 이야기만 있으면 화보 한 권이 돼요. 공개 범위는 내가 정해요.</p>
      </section>
      <section>
        {sp.error && (
          <p className="err" role="alert">
            로그인 링크가 만료됐거나 잘못됐어요. 다시 받아주세요.
          </p>
        )}
        <LoginForm next={next} />
      </section>
    </Shell>
  );
}
