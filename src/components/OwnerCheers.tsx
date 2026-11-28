import { CHEERS } from "@/lib/constants";
import type { PictorialStats } from "@/lib/pictorials";

/** FR-16: 받은 응원·조회 수. 주인 화면에서만 쓴다. */
export function OwnerCheers({ stats }: { stats: PictorialStats }) {
  return (
    <div className="stack" style={{ gap: 6 }}>
      <b>받은 응원 (나에게만 보여요)</b>
      <div className="cheers">
        {CHEERS.map((c) => (
          <div key={c.key} className="cheer">
            {c.label}
            <br />
            <b>{stats.cheers[c.key]}</b>
          </div>
        ))}
      </div>
      <span className="small muted">조회 {stats.views}회 · 다른 사람에게는 숫자를 보여주지 않아요.</span>
    </div>
  );
}
