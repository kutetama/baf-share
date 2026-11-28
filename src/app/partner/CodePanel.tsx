"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useToast } from "@/components/Toast";
import { issueCode } from "./actions";

export function IssueCodeButton({ partnerId }: { partnerId: string }) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [err, setErr] = useState("");
  return (
    <>
      <button
        className="btn sm primary"
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            setErr("");
            const r = await issueCode(partnerId);
            if (!r.ok) return setErr(r.error);
            toast(`초대코드 ${r.code}를 발급했어요.`);
            router.refresh();
          })
        }
      >
        {pending ? "발급 중…" : "코드 발급"}
      </button>
      {err && (
        <p className="err" role="alert">
          {err}
        </p>
      )}
    </>
  );
}

export function CopyButton({ value }: { value: string }) {
  const toast = useToast();
  return (
    <button
      className="btn sm"
      type="button"
      onClick={() =>
        navigator.clipboard.writeText(value).then(
          () => toast("복사했어요."),
          () => toast(value),
        )
      }
    >
      복사
    </button>
  );
}
