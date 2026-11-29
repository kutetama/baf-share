"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { logLines, paragraphs, type Block } from "@/lib/blocks";
import { pagesOf, type Page } from "@/lib/pages";
import type { ViewerMode, ViewerModel } from "@/lib/viewer-model";
import { VerifiedBadge } from "./VerifiedBadge";

const pad = (n: number) => String(n).padStart(2, "0");

/** 사진 한 장. 축소본 서명 URL 만 받는다. 저장 방지: 드래그·길게 누르기·우클릭 막음 */
function Photo({ url }: { url: string | null | undefined }) {
  if (!url) return <div className="photo missing" role="img" aria-label="사진을 불러오지 못함" />;
  // next/image 는 서명 URL 을 서버에 캐시하므로 쓰지 않는다
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="photo" src={url} alt="" draggable={false} decoding="async" />;
}

function PageView({ m, pg, mode, end }: { m: ViewerModel; pg: Page; mode: ViewerMode; end?: React.ReactNode }) {
  const total = m.photos.length;
  if (pg.k === "cover") {
    if (m.template === "gallery")
      return (
        <div className="pg t-gallery">
          <div className="frame">
            <Photo url={m.photos[0]?.url} />
          </div>
          <h1>{m.title}</h1>
          <div className="cap">
            <span>
              {m.author}의 기록{m.period ? ` · ${m.period}` : ""}
            </span>
            {m.verified && <VerifiedBadge />}
          </div>
        </div>
      );
    if (m.template === "docu")
      return (
        <div className="pg t-docu">
          <p className="eyebrow">기록{m.period ? ` · ${m.period}` : ""}</p>
          <h1>{m.title}</h1>
          {m.subtitle && <p className="muted">{m.subtitle}</p>}
          <div className="row">
            {m.verified && <VerifiedBadge />}
            <span className="small muted">{m.author}</span>
          </div>
          <div className="strip">
            {m.photos.slice(0, 3).map((x, i) => (
              <div key={i}>
                <Photo url={x.url} />
              </div>
            ))}
          </div>
        </div>
      );
    return (
      <div className="pg">
        <Photo url={m.photos[0]?.url} />
        <div className="mast" aria-hidden>
          BAF
        </div>
        <div className="vol" aria-hidden>
          VOL.01
        </div>
        <div className="cover-text">
          {m.verified && <VerifiedBadge />}
          <h1>{m.title}</h1>
          {m.subtitle && <p>{m.subtitle}</p>}
          <p>
            {m.author}의 기록{m.period ? ` · ${m.period}` : ""}
          </p>
        </div>
      </div>
    );
  }
  if (pg.k === "photo") {
    if (m.template === "gallery")
      return (
        <div className="pg t-gallery">
          <div className="frame">
            <Photo url={m.photos[pg.i]?.url} />
          </div>
          <div className="cap">
            <span>{m.author}</span>
            <span style={{ fontVariantNumeric: "tabular-nums" }}>
              {pad(pg.i + 1)} / {pad(total)}
            </span>
          </div>
        </div>
      );
    return (
      <div className="pg">
        <Photo url={m.photos[pg.i]?.url} />
        <span className="pno">
          {pad(pg.i + 1)} / {pad(total)}
        </span>
      </div>
    );
  }
  if (pg.k === "block") return <BlockPage b={m.blocks[pg.bi]} m={m} />;
  return <EndPage m={m} mode={mode} end={end} />;
}

function BlockPage({ b, m }: { b: Block; m: ViewerModel }) {
  switch (b.type) {
    case "metrics":
      return (
        <div className="pg story">
          <p className="eyebrow">비포 / 애프터</p>
          <h2>시작한 날과 촬영한 날</h2>
          <table className="mtable">
            <thead>
              <tr>
                <th>기록</th>
                <th>시작</th>
                <th>촬영일</th>
              </tr>
            </thead>
            <tbody>
              {b.rows.map((r, i) => (
                <tr key={i}>
                  <td>{r.label}</td>
                  <td>{r.before}</td>
                  <td className="big">{r.after}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="small muted">본인의 기록이에요. 다른 사람과 비교하지 않아요.</p>
        </div>
      );
    case "log":
      return (
        <div className="pg story">
          <p className="eyebrow">준비 기록</p>
          {m.period && <div className="bigno">{m.period}</div>}
          <ol className="loglist">
            {logLines(b.text).map((l, i) => (
              <li key={i}>
                <span>{pad(i + 1)}</span>
                {l}
              </li>
            ))}
          </ol>
        </div>
      );
    case "qa":
      return (
        <div className="pg story">
          <p className="eyebrow">인터뷰</p>
          <h2>{m.author}에게 물었다</h2>
          <dl className="qa">
            {b.items.map((x, i) => (
              <div key={i}>
                <dt>{x.q}</dt>
                <dd>{x.a}</dd>
              </div>
            ))}
          </dl>
        </div>
      );
    case "text":
      return (
        <div className="pg story">
          <p className="eyebrow">이야기</p>
          {b.title && <h2>{b.title}</h2>}
          <div className="prose">
            {paragraphs(b.body).map((x, i) => (
              <p key={i}>{x}</p>
            ))}
          </div>
        </div>
      );
    case "quote":
      return (
        <div className="pg story quote">
          <blockquote>{b.body}</blockquote>
          <p className="small muted">{m.author}</p>
        </div>
      );
  }
}

function EndPage({ m, mode, end }: { m: ViewerModel; mode: ViewerMode; end?: React.ReactNode }) {
  // 운영자 심사용 열람에서는 시리즈도 심사용 열람으로 연다 (공개 뷰어는 심사 대기 화보를 못 보여줘 404 가 난다)
  const seriesHref = (id: string) => (mode === "admin" ? `/admin/p/${id}` : `/p/${id}`);
  const reader = mode === "public" || mode === "link";
  return (
    <div className="pg endpg">
      <p className="eyebrow">끝까지 봐주셔서 고마워요</p>
      {end}
      {m.partner && (
        <div className="pcard">
          <span className="small muted">이 화보를 촬영한 곳</span>
          <b>{m.partner.name}</b>
          <span className="small muted">
            {[m.partner.area, m.partner.priceRange].filter(Boolean).join(" · ")}
          </span>
          <div className="row">
            {reader && (
              <Link
                className="btn sm primary"
                href={`/partners/${m.partner.slug}/inquire${mode === "public" ? `?from=${m.id}` : ""}`}
              >
                이 스튜디오 문의
              </Link>
            )}
            <Link className="btn sm" href={`/partners/${m.partner.slug}`}>
              스튜디오 보기
            </Link>
          </div>
        </div>
      )}
      {mode !== "link" && (m.series.prev || m.series.next) && (
        <div className="stack" style={{ gap: 4 }}>
          <b className="small">시리즈</b>
          {m.series.prev && (
            <Link className="linkbtn" href={seriesHref(m.series.prev.id)}>
              ← 이전 화보 「{m.series.prev.title}」
            </Link>
          )}
          {m.series.next && (
            <Link className="linkbtn" href={seriesHref(m.series.next.id)}>
              다음 화보 「{m.series.next.title}」 →
            </Link>
          )}
        </div>
      )}
    </div>
  );
}

/** end: 끝 페이지 맨 위에 넣을 것 (독자 응원 버튼·신고, 또는 주인에게만 보이는 응원 수) */
export function Viewer({ model, mode, end }: { model: ViewerModel; mode: ViewerMode; end?: React.ReactNode }) {
  const pages = pagesOf(model.photos.length, model.blocks.length);
  const ref = useRef<HTMLDivElement>(null);
  const [idx, setIdx] = useState(0);

  const go = useCallback(
    (delta: number) => {
      const el = ref.current;
      if (!el) return;
      const i = Math.max(0, Math.min(pages.length - 1, Math.round(el.scrollLeft / el.clientWidth) + delta));
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      el.scrollTo({ left: i * el.clientWidth, behavior: reduce ? "auto" : "smooth" });
    },
    [pages.length],
  );

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onScroll = () => setIdx(Math.round(el.scrollLeft / el.clientWidth));
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, []);

  // NFR-01: 뷰어 안에서는 우클릭·드래그 저장을 막는다
  const block = (e: React.SyntheticEvent) => e.preventDefault();

  return (
    <div className="viewer nosave" onContextMenu={block} onDragStart={block}>
      <div
        className="pages"
        id="pages"
        ref={ref}
        tabIndex={0}
        aria-label="화보 페이지. 좌우로 넘겨 보세요"
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") {
            e.preventDefault();
            go(1);
          } else if (e.key === "ArrowLeft") {
            e.preventDefault();
            go(-1);
          }
        }}
      >
        {pages.map((pg, i) => (
          <PageView key={i} m={model} pg={pg} mode={mode} end={end} />
        ))}
      </div>
      <div className="pager">
        <button className="btn sm" type="button" onClick={() => go(-1)} aria-label="이전 페이지" disabled={idx <= 0}>
          이전
        </button>
        <span aria-live="polite">
          {Math.min(idx + 1, pages.length)} / {pages.length}
        </span>
        <button
          className="btn sm"
          type="button"
          onClick={() => go(1)}
          aria-label="다음 페이지"
          disabled={idx >= pages.length - 1}
        >
          다음
        </button>
      </div>
      <p className="small muted">원본은 내려받을 수 없고, 뷰어에는 줄인 이미지만 보내요. 길게 누르기·드래그 저장을 막아 두었어요.</p>
    </div>
  );
}
