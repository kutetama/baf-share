"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useOptimistic, useState, useTransition } from "react";
import { useToast } from "@/components/Toast";
import { LINK_TTL_OPTIONS, VISIBILITY_LABEL, type Review, type Visibility } from "@/lib/constants";
import { SITE_URL } from "@/lib/env";
import { fmtDayTime } from "@/lib/format";
import { deletePictorial, reissueLink, setLinkExpiry, setLinkPassword, setPartnerConsent, setVisibility } from "../../actions";

type Props = {
  p: { id: string; visibility: Visibility; review: Review; rejectReason: string | null; hidden: boolean; partnerConsent: boolean };
  partnerName: string | null;
  link: { token: string; ttlDays: number | null; expiresAt: string | null; hasPassword: boolean } | null;
  revokedCount: number;
};

export function ManagePanel({ p, partnerName, link, revokedCount }: Props) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [vis, setVisOptimistic] = useOptimistic(p.visibility);
  const [err, setErr] = useState("");
  const [pwOpen, setPwOpen] = useState(false);
  const [pw, setPw] = useState("");
  const [confirmDel, setConfirmDel] = useState(false);
  const [consent, setConsentOptimistic] = useOptimistic(p.partnerConsent);

  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, okMsg?: string) =>
    start(async () => {
      setErr("");
      const r = await fn();
      if (!r.ok) setErr(r.error ?? "실패했어요.");
      else {
        if (okMsg) toast(okMsg);
        router.refresh();
      }
    });

  const onVis = (v: Visibility) => {
    if (v === vis) return;
    run(
      async () => {
        setVisOptimistic(v);
        return setVisibility(p.id, v);
      },
      v === "public" && p.review !== "approved"
        ? "공개를 신청했어요. 심사 후 노출돼요."
        : `공개 범위를 ${VISIBILITY_LABEL[v]}(으)로 바꿨어요.`,
    );
  };

  let reviewLine: React.ReactNode = null;
  if (vis === "public") {
    if (p.hidden) reviewLine = <p className="err">신고가 접수돼 비노출 중이에요. 운영자가 확인하고 있어요.</p>;
    else if (p.review === "approved") reviewLine = <p className="okmsg">공개 중이에요. 누구나 둘러보기에서 볼 수 있어요.</p>;
    else if (p.review === "rejected" && p.visibility === "public")
      reviewLine = <p className="err">공개가 반려됐어요{p.rejectReason ? ` · ${p.rejectReason}` : ""}. 다시 신청하려면 비공개로 바꿨다가 공개를 누르세요.</p>;
    else
      reviewLine = (
        <p className="small" style={{ color: "var(--warn)" }}>
          운영자가 가이드라인 기준으로 심사하고 있어요. 승인되면 둘러보기에 노출돼요.
        </p>
      );
  }

  const url = link ? `${SITE_URL}/s/${link.token}` : "";
  const ttlValue = link ? (link.ttlDays === null ? "none" : String(link.ttlDays)) : "30";

  return (
    <>
      <section>
        <h2 className="h2">공개 범위</h2>
        <div className="seg" role="group" aria-label="공개 범위">
          {(["private", "link", "public"] as Visibility[]).map((v) => (
            <button key={v} type="button" className={vis === v ? "on" : ""} aria-pressed={vis === v} onClick={() => onVis(v)} disabled={pending}>
              {VISIBILITY_LABEL[v]}
            </button>
          ))}
        </div>
        <p className="small muted">
          {vis === "private"
            ? "나만 볼 수 있어요."
            : vis === "link"
              ? "링크를 받은 사람만 볼 수 있어요. 검색이나 둘러보기에는 나오지 않아요."
              : "운영자 심사를 거쳐 둘러보기와 테마에 노출돼요."}{" "}
          바꾸면 바로 반영돼요.
        </p>
        {reviewLine}
        {vis !== "public" && p.review === "approved" && (
          <p className="small muted">승인받은 내용 그대로라 다시 공개하면 심사 없이 바로 노출돼요.</p>
        )}
        {/* TODO(운영 슬라이스, FR-05): 심사 승인·반려는 운영자 화면에서. 지금은 SQL 로만 승인 가능 (README 참고) */}

        {vis === "link" && link && p.visibility === "link" && (
          <div className="rcard">
            <div className="row between">
              <b>공유 링크</b>
              <button
                className="btn sm"
                type="button"
                onClick={() =>
                  navigator.clipboard.writeText(url).then(
                    () => toast("복사했어요."),
                    () => toast(url),
                  )
                }
              >
                복사
              </button>
            </div>
            <code className="linkurl" data-testid="share-url">
              {url}
            </code>
            <label className="field">
              <span>만료</span>
              <select
                value={ttlValue}
                disabled={pending}
                onChange={(e) => {
                  const v = e.target.value;
                  const days = v === "none" ? null : Number(v);
                  const label = LINK_TTL_OPTIONS.find((o) => o.days === days)?.label;
                  run(() => setLinkExpiry(p.id, days), `링크 만료를 ${label}로 바꿨어요.`);
                }}
              >
                {LINK_TTL_OPTIONS.map((o) => (
                  <option key={o.label} value={o.days === null ? "none" : String(o.days)}>
                    {o.label}
                  </option>
                ))}
              </select>
              <small>{link.expiresAt ? `${fmtDayTime(link.expiresAt)}까지 열려요.` : "직접 무효화하기 전까지 열려요."}</small>
            </label>
            <div className="row between">
              <span>비밀번호 걸기</span>
              <label className="switch" aria-label="비밀번호 걸기">
                <input
                  type="checkbox"
                  checked={link.hasPassword || pwOpen}
                  disabled={pending}
                  onChange={(e) => {
                    if (e.target.checked) setPwOpen(true);
                    else if (link.hasPassword) {
                      setPwOpen(false);
                      run(() => setLinkPassword(p.id, null), "비밀번호를 풀었어요.");
                    } else setPwOpen(false);
                  }}
                />
                <i />
              </label>
            </div>
            {(pwOpen || link.hasPassword) && (
              <form
                className="row"
                style={{ flexWrap: "nowrap" }}
                onSubmit={(e) => {
                  e.preventDefault();
                  const v = pw;
                  run(async () => {
                    const r = await setLinkPassword(p.id, v);
                    if (r.ok) {
                      setPw("");
                      setPwOpen(false);
                    }
                    return r;
                  }, "비밀번호를 걸었어요. 링크를 받은 사람은 비밀번호를 넣어야 볼 수 있어요.");
                }}
              >
                <input
                  type="password"
                  value={pw}
                  onChange={(e) => setPw(e.target.value)}
                  placeholder={link.hasPassword ? "새 비밀번호로 바꾸기" : "비밀번호 (4자 이상)"}
                  aria-label="링크 비밀번호"
                  autoComplete="new-password"
                  minLength={4}
                  maxLength={64}
                />
                <button className="btn sm" type="submit" style={{ flex: "none" }} disabled={pending || pw.length < 4}>
                  저장
                </button>
              </form>
            )}
            {link.hasPassword && <span className="small muted">비밀번호가 걸려 있어요.</span>}
            <button
              className="btn sm"
              type="button"
              disabled={pending}
              onClick={() => run(() => reissueLink(p.id), "새 링크를 발급했어요. 이전 링크는 더 이상 열리지 않아요.")}
            >
              링크 다시 발급 (이전 링크 무효)
            </button>
            {revokedCount > 0 && <span className="small muted">무효화한 이전 링크 {revokedCount}개</span>}
          </div>
        )}
        {err && (
          <p className="err" role="alert">
            {err}
          </p>
        )}
      </section>

      {partnerName && (
        <section>
          <h2 className="h2">파트너 페이지 노출</h2>
          <div className="rcard">
            <div className="row between" style={{ flexWrap: "nowrap" }}>
              <div className="stack" style={{ gap: 2 }}>
                <b>{partnerName} 갤러리에 노출</b>
                <span className="small muted">공개 승인된 상태에서만 보여요. 끄면 바로 빠져요.</span>
              </div>
              <label className="switch" aria-label="파트너 페이지 노출 동의">
                <input
                  type="checkbox"
                  checked={consent}
                  disabled={pending}
                  onChange={(e) => {
                    const c = e.target.checked;
                    run(
                      async () => {
                        setConsentOptimistic(c);
                        return setPartnerConsent(p.id, c);
                      },
                      c ? "파트너 페이지 노출에 동의했어요." : "동의를 철회했어요. 파트너 페이지에서 바로 빠져요.",
                    );
                  }}
                />
                <i />
              </label>
            </div>
          </div>
        </section>
      )}

      <section>
        <Link className="btn block" href={`/me/new?prev=${p.id}`}>
          후속 화보 만들기 (시리즈로 연결)
        </Link>
        {confirmDel ? (
          <div className="sheet">
            <b>이 화보를 삭제할까요?</b>
            <span className="small muted">바로 비노출되고, 공유 링크가 무효화되며 사진 원본까지 지워져요. 되돌릴 수 없어요.</span>
            <div className="row">
              <button
                className="btn danger"
                type="button"
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    const r = await deletePictorial(p.id);
                    if (!r.ok) setErr(r.error);
                    else router.replace(r.cleanupFailed ? "/me?deleted=partial" : "/me?deleted=1");
                  })
                }
              >
                {pending ? "삭제하는 중…" : "삭제"}
              </button>
              <button className="btn" type="button" onClick={() => setConfirmDel(false)} disabled={pending}>
                취소
              </button>
            </div>
          </div>
        ) : (
          <button className="btn block danger" type="button" onClick={() => setConfirmDel(true)}>
            화보 삭제
          </button>
        )}
      </section>
    </>
  );
}
