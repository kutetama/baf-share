import Link from "next/link";
import { getServerClient } from "@/lib/supabase/server";

export const TABS = ["review", "reports", "curation", "leads", "audit"] as const;
export type Tab = (typeof TABS)[number];

/** 페이지의 관리자 검사 뒤에만 렌더한다. 사용자 Shell에는 운영 큐를 조회하지 않는다. */
export async function AdminMenu({ tab }: { tab: Tab }) {
  const supabase = await getServerClient();
  const [{ count: pending }, { count: reports }] = await Promise.all([
    supabase.from("pictorials").select("id", { count: "exact", head: true }).eq("visibility", "public").eq("review", "pending").eq("hidden", false),
    supabase.from("reports").select("id", { count: "exact", head: true }).eq("status", "open"),
  ]);
  const labels: Record<Tab, string> = {
    review: `심사 ${pending ?? 0}`,
    reports: `신고 ${reports ?? 0}`,
    curation: "큐레이션",
    leads: "리드 통계",
    audit: "감사 기록",
  };

  return (
    <nav className="tabs" aria-label="운영 메뉴">
      {TABS.map((k) => (
        <Link key={k} href={`/admin?tab=${k}`} className={tab === k ? "on" : ""} aria-current={tab === k ? "page" : undefined}>
          {labels[k]}
        </Link>
      ))}
    </nav>
  );
}
