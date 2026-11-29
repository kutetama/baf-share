"use client";
import { useRouter } from "next/navigation";
import { useOptimistic, useState, useTransition } from "react";
import { useToast } from "@/components/Toast";
import { ADMIN_TEST_NOTE, checklistComplete, GUIDELINE_KEYS, GUIDELINES, REJECT_REASONS } from "@/lib/guidelines";
import { resolveReport, reviewPictorial, setEditorPick } from "./actions";

/** 심사: 이 화보에 필요한 체크리스트(required)를 모두 확인해야 승인 버튼이 켜진다. 반려는 사유를 고르거나 적는다.
 *  주인이 관리자인 테스트 화보는 'ai' 항목이 required 에 없어 보이지 않는다. */
export function ReviewActions({ id, contentHash, required = GUIDELINE_KEYS }: { id: string; contentHash: string; required?: string[] }) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [checked, setChecked] = useState<string[]>([]);
  const [reason, setReason] = useState(REJECT_REASONS[0]);
  const [note, setNote] = useState("");
  const [err, setErr] = useState("");
  const all = checklistComplete(checked, required);

  const submit = (approve: boolean) =>
    start(async () => {
      setErr("");
      const r = await reviewPictorial(id, approve, checked, note.trim() ? `${reason} · ${note.trim()}` : reason, contentHash);
      if (!r.ok) return setErr(r.error);
      toast(approve ? "승인했어요. 둘러보기에 노출돼요." : "반려했어요. 공급자에게 사유가 보여요.");
      router.refresh();
    });

  return (
    <>
      <fieldset className="stack" style={{ gap: 8, border: 0, padding: 0, margin: 0 }}>
        <legend className="small muted" style={{ marginBottom: 6 }}>
          가이드라인 체크리스트
        </legend>
        {GUIDELINES.filter((g) => required.includes(g.key)).map((g) => (
          <label key={g.key} className="check">
            <input
              type="checkbox"
              checked={checked.includes(g.key)}
              onChange={(e) => setChecked((c) => (e.target.checked ? [...c, g.key] : c.filter((x) => x !== g.key)))}
            />
            <span>{g.label}</span>
          </label>
        ))}
      </fieldset>
      {required.length < GUIDELINE_KEYS.length && <p className="small muted">{ADMIN_TEST_NOTE} · AI 합성 항목은 확인하지 않아요.</p>}
      <div className="row">
        <button className="btn primary" type="button" disabled={!all || pending} onClick={() => submit(true)}>
          승인하고 공개
        </button>
      </div>
      {!all && <p className="small muted">체크리스트를 모두 확인하면 승인할 수 있어요.</p>}
      <div className="row" style={{ flexWrap: "nowrap" }}>
        <select value={reason} onChange={(e) => setReason(e.target.value)} aria-label="반려 사유">
          {REJECT_REASONS.map((r) => (
            <option key={r}>{r}</option>
          ))}
        </select>
        <button className="btn danger" type="button" style={{ flex: "none" }} disabled={pending} onClick={() => submit(false)}>
          반려
        </button>
      </div>
      <input type="text" value={note} onChange={(e) => setNote(e.target.value)} maxLength={150} placeholder="반려 사유 덧붙이기 (선택, 공급자에게 보여요)" aria-label="반려 사유 덧붙이기" />
      {err && (
        <p className="err" role="alert">
          {err}
        </p>
      )}
    </>
  );
}

export function ReportActions({ reportId, canView, viewHref }: { reportId: string; canView: boolean; viewHref: string }) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [note, setNote] = useState("");
  const [confirmPurge, setConfirmPurge] = useState(false);
  const [err, setErr] = useState("");
  const run = (action: "restore" | "purge") =>
    start(async () => {
      setErr("");
      const r = await resolveReport(reportId, action, note);
      if (!r.ok) return setErr(r.error);
      toast(
        action === "restore"
          ? "복구했어요. 다시 노출돼요."
          : r.cleanupFailed
            ? "영구 삭제했어요. 사진 파일 일부는 지우지 못해 정리 작업에서 지울 예정이에요."
            : "영구 삭제했어요. 신고 기록과 증거 사본은 남아요.",
      );
      router.refresh();
    });
  return (
    <>
      <input type="text" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="처리 메모 (선택, 기록에 남아요)" aria-label="처리 메모" />
      <div className="row">
        {canView && (
          <a className="btn sm" href={viewHref}>
            확인하기
          </a>
        )}
        <button className="btn sm" type="button" disabled={pending} onClick={() => run("restore")}>
          문제없음, 복구
        </button>
        {!confirmPurge && (
          <button className="btn sm danger" type="button" disabled={pending} onClick={() => setConfirmPurge(true)}>
            영구 삭제
          </button>
        )}
      </div>
      {confirmPurge && (
        <div className="sheet">
          <b>이 화보를 영구 삭제할까요?</b>
          <span className="small muted">화보와 사진 파일이 지워지고 되돌릴 수 없어요. 신고 기록과 증거 사본은 남아요.</span>
          <div className="row">
            <button className="btn danger" type="button" disabled={pending} onClick={() => run("purge")}>
              {pending ? "삭제하는 중…" : "영구 삭제"}
            </button>
            <button className="btn" type="button" disabled={pending} onClick={() => setConfirmPurge(false)}>
              취소
            </button>
          </div>
        </div>
      )}
      {err && (
        <p className="err" role="alert">
          {err}
        </p>
      )}
    </>
  );
}

export function PickToggle({ id, pick }: { id: string; pick: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [, start] = useTransition();
  const [on, setOn] = useOptimistic(pick);
  return (
    <label className="switch" aria-label="에디터 픽">
      <input
        type="checkbox"
        checked={on}
        onChange={(e) => {
          const v = e.target.checked;
          start(async () => {
            setOn(v);
            const r = await setEditorPick(id, v);
            if (!r.ok) toast(r.error);
            else toast(v ? "에디터 픽으로 걸었어요." : "에디터 픽에서 내렸어요.");
            router.refresh();
          });
        }}
      />
      <i />
    </label>
  );
}
