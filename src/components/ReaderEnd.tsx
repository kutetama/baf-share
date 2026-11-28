"use client";
import { useRouter } from "next/navigation";
import { useOptimistic, useState, useTransition } from "react";
import { reportPictorial, toggleCheer } from "@/app/actions/reader";
import { CHEERS, REPORT_REASONS, type CheerKind, type ReportReason } from "@/lib/constants";
import { useToast } from "./Toast";

/** 독자용 끝 페이지: 응원 버튼 3개 (숫자 없음) + 신고 */
export function ReaderEnd({
  pictorialId,
  token,
  initial,
  canReport,
}: {
  pictorialId: string;
  token?: string;
  initial: CheerKind[];
  canReport: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [on, setOn] = useState<CheerKind[]>(initial);
  const [shown, setShown] = useOptimistic(on);
  const [err, setErr] = useState("");
  const [reporting, setReporting] = useState(false);
  const [detail, setDetail] = useState("");

  const cheer = (k: CheerKind) =>
    start(async () => {
      setErr("");
      const next = shown.includes(k) ? shown.filter((x) => x !== k) : [...shown, k];
      setShown(next);
      const r = await toggleCheer(pictorialId, k, token);
      if (!r.ok) return setErr(r.error);
      setOn((cur) => (r.on ? [...new Set([...cur, k])] : cur.filter((x) => x !== k)));
      if (r.on) toast("응원을 보냈어요.");
    });

  const report = (reason: ReportReason) =>
    start(async () => {
      setErr("");
      const r = await reportPictorial(pictorialId, reason, detail);
      if (!r.ok) return setErr(r.error);
      router.replace("/?reported=1");
    });

  return (
    <>
      <div className="stack" style={{ gap: 6 }}>
        <b>응원 보내기</b>
        <div className="cheers" role="group" aria-label="응원">
          {CHEERS.map((c) => (
            <button
              key={c.key}
              type="button"
              className={`cheer${shown.includes(c.key) ? " on" : ""}`}
              aria-pressed={shown.includes(c.key)}
              onClick={() => cheer(c.key)}
            >
              {c.label}
            </button>
          ))}
        </div>
        <span className="small muted">숫자는 화보 주인에게만 보여요. 댓글은 없어요.</span>
      </div>
      {err && (
        <p className="err" role="alert">
          {err}
        </p>
      )}
      {canReport &&
        (reporting ? (
          <div className="sheet">
            <b>신고 사유를 골라주세요</b>
            <span className="small muted">신고하면 이 화보는 바로 비노출되고 운영자가 확인해요.</span>
            <textarea
              value={detail}
              onChange={(e) => setDetail(e.target.value)}
              maxLength={500}
              rows={2}
              placeholder="덧붙일 내용 (선택)"
              aria-label="신고 내용"
            />
            {REPORT_REASONS.map((r) => (
              <button key={r.key} className="btn" type="button" disabled={pending} onClick={() => report(r.key)}>
                {r.label}
              </button>
            ))}
            <button className="linkbtn" type="button" onClick={() => setReporting(false)}>
              취소
            </button>
          </div>
        ) : (
          <button
            className="linkbtn"
            type="button"
            style={{ color: "var(--muted)", alignSelf: "flex-start" }}
            onClick={() => setReporting(true)}
          >
            이 화보 신고하기
          </button>
        ))}
    </>
  );
}
