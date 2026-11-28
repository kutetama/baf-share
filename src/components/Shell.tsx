import Link from "next/link";
import { getUserId } from "@/lib/supabase/server";

type Props = {
  children: React.ReactNode;
  /** 있으면 왼쪽에 '← 뒤로' 와 화면 제목 */
  back?: string;
  title?: string;
  wide?: boolean;
};

/** 프로토타입의 상단 바 + 한 열 레이아웃 */
export async function Shell({ children, back, title, wide }: Props) {
  const uid = await getUserId();
  return (
    <div className={`app${wide ? " wide" : ""}`}>
      <header className="top">
        {back ? (
          <>
            <Link className="iconbtn" href={back} aria-label="뒤로">
              ← 뒤로
            </Link>
            <span className="ttl">{title}</span>
          </>
        ) : (
          <>
            <Link className="brand" href="/">
              바프공유<small>가제</small>
            </Link>
            <span className="spacer" />
          </>
        )}
        {uid ? (
          <>
            {back ? null : (
              <Link className="iconbtn" href="/me">
                내 화보
              </Link>
            )}
            <form action="/auth/signout" method="post">
              <button className="iconbtn" type="submit">
                로그아웃
              </button>
            </form>
          </>
        ) : (
          <Link className="iconbtn" href="/login">
            로그인
          </Link>
        )}
      </header>
      <main className="main">{children}</main>
    </div>
  );
}
