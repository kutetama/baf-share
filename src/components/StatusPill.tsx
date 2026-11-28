import type { Review, Visibility } from "@/lib/constants";

export function StatusPill({ p }: { p: { hidden: boolean; visibility: Visibility; review: Review } }) {
  if (p.hidden) return <span className="pill danger">신고로 비노출</span>;
  if (p.visibility === "private") return <span className="pill line">비공개</span>;
  if (p.visibility === "link") return <span className="pill">링크 공유</span>;
  if (p.review === "pending") return <span className="pill warn">공개 심사 중</span>;
  if (p.review === "rejected") return <span className="pill danger">공개 반려</span>;
  return <span className="pill ok">공개 중</span>;
}
