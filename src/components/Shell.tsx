import Link from "next/link";
import { getServerClient } from "@/lib/supabase/server";
import { getViewer } from "@/lib/viewer";

type Tab = "explore" | "mine" | "partner" | "admin";

type Props = {
  children: React.ReactNode;
  /** 있으면 왼쪽에 '← 뒤로' 와 화면 제목 */
  back?: string;
  title?: string;
  wide?: boolean;
  /** 아래 탭 중 지금 화면 */
  tab?: Tab;
};

const ICONS: Record<Tab, React.ReactNode> = {
  explore: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
      <rect x="4" y="3" width="16" height="18" rx="2" />
      <path d="M8 7h8M8 11h5" />
      <rect x="8" y="14" width="8" height="4" rx="1" />
    </svg>
  ),
  mine: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
      <circle cx="12" cy="8" r="3.5" />
      <path d="M5 20c1.2-3.6 3.9-5.5 7-5.5s5.8 1.9 7 5.5" />
    </svg>
  ),
  partner: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
      <path d="M4 10l8-6 8 6v10H4z" />
      <circle cx="12" cy="14" r="2.5" />
    </svg>
  ),
  admin: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
      <path d="M12 3l7 3v6c0 4-3 7.5-7 9-4-1.5-7-5-7-9V6z" />
      <path d="M9 12l2 2 4-4" />
    </svg>
  ),
};

/** 아래 탭에 붙일 숫자: 파트너는 안 읽은 문의, 운영자는 심사 대기 + 열린 신고 */
async function badges(isAdmin: boolean, partnerIds: string[]) {
  const supabase = await getServerClient();
  const [leads, pending, reports] = await Promise.all([
    partnerIds.length
      ? supabase.from("leads").select("id", { count: "exact", head: true }).in("partner_id", partnerIds).is("read_at", null)
      : null,
    isAdmin
      ? supabase.from("pictorials").select("id", { count: "exact", head: true }).eq("visibility", "public").eq("review", "pending").eq("hidden", false)
      : null,
    isAdmin ? supabase.from("reports").select("id", { count: "exact", head: true }).eq("status", "open") : null,
  ]);
  return { partner: leads?.count ?? 0, admin: (pending?.count ?? 0) + (reports?.count ?? 0) };
}

/** 프로토타입의 상단 바 + 한 열 레이아웃 + 역할별 아래 탭 */
export async function Shell({ children, back, title, wide, tab }: Props) {
  const v = await getViewer();
  const isPartner = v.partnerIds.length > 0 || v.isAdmin;
  const tabs: { k: Tab; href: string; label: string }[] = v.uid
    ? [
        { k: "explore", href: "/", label: "둘러보기" },
        { k: "mine", href: "/me", label: "내 화보" },
        ...(isPartner ? [{ k: "partner" as const, href: "/partner", label: "파트너" }] : []),
        ...(v.isAdmin ? [{ k: "admin" as const, href: "/admin", label: "운영" }] : []),
      ]
    : [];
  const n = tabs.length ? await badges(v.isAdmin, v.partnerIds) : { partner: 0, admin: 0 };

  return (
    <div className={`app${wide ? " wide" : ""}${tabs.length ? " hasnav" : ""}`}>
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
        {v.uid ? (
          <form action="/auth/signout" method="post">
            <button className="iconbtn" type="submit">
              로그아웃
            </button>
          </form>
        ) : (
          <Link className="iconbtn" href="/login">
            로그인
          </Link>
        )}
      </header>
      <main className="main">{children}</main>
      {tabs.length > 0 && (
        <nav className="nav" aria-label="메뉴">
          <div className="in" style={{ gridTemplateColumns: `repeat(${tabs.length}, 1fr)` }}>
            {tabs.map((t) => {
              const badge = t.k === "partner" ? n.partner : t.k === "admin" ? n.admin : 0;
              return (
                <Link key={t.k} href={t.href} className={tab === t.k ? "on" : ""} aria-current={tab === t.k ? "page" : undefined}>
                  {ICONS[t.k]}
                  {t.label}
                  {badge > 0 && (
                    <span className="n" aria-label={`새 항목 ${badge}개`}>
                      {badge}
                    </span>
                  )}
                </Link>
              );
            })}
          </div>
        </nav>
      )}
    </div>
  );
}
