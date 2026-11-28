"use client";
import { useActionState } from "react";
import { unlockSharedLink } from "./actions";

export function PasswordForm({ token, wrong }: { token: string; wrong: boolean }) {
  const [state, action, pending] = useActionState(unlockSharedLink.bind(null, token), {});
  const error = state.error ?? (wrong ? "비밀번호가 바뀌었어요. 다시 넣어주세요." : "");
  return (
    <form action={action} className="authcard">
      <label className="field">
        <span>비밀번호</span>
        <input type="password" name="password" required autoComplete="off" />
      </label>
      {error && (
        <p className="err" role="alert">
          {error}
        </p>
      )}
      <button className="btn primary block" type="submit" disabled={pending}>
        {pending ? "확인 중…" : "화보 열기"}
      </button>
    </form>
  );
}
