import Link from "next/link";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { safeNext } from "@/lib/safe-next";
import { getViewer } from "@/lib/viewer";

/** 모든 관리자 화면의 서버 진입 경계. 각 페이지·액션·RPC/RLS 검사도 계속 필요하다. */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const v = await getViewer();
  if (!v.uid) {
    const requested = safeNext((await headers()).get("x-baf-admin-path"), "/admin");
    const path = /^\/admin(?:\/|\?|$)/.test(requested) ? requested : "/admin";
    redirect(`/login?next=${encodeURIComponent(path)}`);
  }
  if (!v.isAdmin) notFound();

  return (
    <div className="app wide admin-app">
      <header className="top">
        <Link className="brand" href="/admin">운영 콘솔</Link>
        <span className="spacer" />
        <Link className="iconbtn surface-switch" href="/">사용자 화면으로</Link>
        <form action="/auth/signout" method="post">
          <button className="iconbtn" type="submit">로그아웃</button>
        </form>
      </header>
      <main className="main">
        <div className="row between">
          <span className="small muted">관리자 전용</span>
          {/* 소속 없는 관리자 열람은 문의를 읽음 처리하지 않는다. 자동 열람도 하지 않는다. */}
          <Link className="iconbtn" href="/partner" prefetch={false}>파트너 대행 업무</Link>
        </div>
        {children}
      </main>
    </div>
  );
}
