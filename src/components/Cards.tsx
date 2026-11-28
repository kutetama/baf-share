import Link from "next/link";
import type { PublicCard } from "@/lib/explore";
import { VerifiedBadge } from "./VerifiedBadge";

function Cover({ url }: { url: string | null }) {
  // eslint-disable-next-line @next/next/no-img-element
  return url ? <img className="photo" src={url} alt="" draggable={false} /> : <div className="photo missing" />;
}

export function CardGrid({ cards }: { cards: PublicCard[] }) {
  return (
    <div className="grid">
      {cards.map((p) => (
        <Link key={p.id} className="card" href={`/p/${p.id}`}>
          <div className="thumb">
            <Cover url={p.coverUrl} />
            {p.verified && <VerifiedBadge />}
          </div>
          <span className="t">{p.title}</span>
          <span className="m">{[p.author, p.theme].filter(Boolean).join(" · ")}</span>
        </Link>
      ))}
    </div>
  );
}

export function PickStrip({ cards }: { cards: PublicCard[] }) {
  return (
    <div className="picks">
      {cards.map((p) => (
        <Link key={p.id} className="pick" href={`/p/${p.id}`}>
          <Cover url={p.coverUrl} />
          {p.verified && <VerifiedBadge />}
          <div className="ov">
            {p.theme && <span className="small">{p.theme}</span>}
            <h3>{p.title}</h3>
            <p>{[p.author, p.period].filter(Boolean).join(" · ")}</p>
          </div>
        </Link>
      ))}
    </div>
  );
}
