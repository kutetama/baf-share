"use client";
import { useActionState, useState } from "react";
import { sendMagicLink, signIn, type AuthState } from "./actions";

// 파일럿 동안 가입은 닫혀 있다 (오너 계정만). 계정 만들기는 README "오너 계정 만들기".
type Mode = "signin" | "magic";

export function LoginForm({ next }: { next: string }) {
  const [mode, setMode] = useState<Mode>("signin");
  const action = mode === "signin" ? signIn : sendMagicLink;
  return (
    <>
      <div className="seg" role="group" aria-label="로그인 방법">
        {(
          [
            ["signin", "비밀번호"],
            ["magic", "메일 링크"],
          ] as [Mode, string][]
        ).map(([m, l]) => (
          <button key={m} type="button" className={mode === m ? "on" : ""} aria-pressed={mode === m} onClick={() => setMode(m)}>
            {l}
          </button>
        ))}
      </div>
      {/* key 로 모드마다 폼 상태를 새로 */}
      <AuthForm key={mode} mode={mode} action={action} next={next} />
      <p className="small muted">지금은 파일럿 기간이라 새 가입을 받지 않아요.</p>
    </>
  );
}

function AuthForm({
  mode,
  action,
  next,
}: {
  mode: Mode;
  action: (s: AuthState, fd: FormData) => Promise<AuthState>;
  next: string;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  return (
    <form action={formAction} className="authcard" noValidate>
      <input type="hidden" name="next" value={next} />
      <label className="field">
        <span>이메일</span>
        <input type="email" name="email" required autoComplete="email" inputMode="email" defaultValue={state.email} />
      </label>
      {mode === "signin" && (
        <label className="field">
          <span>비밀번호</span>
          <input type="password" name="password" required autoComplete="current-password" />
        </label>
      )}
      {state.error && (
        <p className="err" role="alert">
          {state.error}
        </p>
      )}
      {state.info && (
        <p className="okmsg" role="status">
          {state.info}
        </p>
      )}
      <button className="btn primary block" type="submit" disabled={pending}>
        {pending ? "잠시만요…" : mode === "signin" ? "로그인" : "로그인 링크 받기"}
      </button>
      {mode === "magic" && <p className="small muted">비밀번호 없이, 메일로 받은 링크를 누르면 로그인돼요.</p>}
    </form>
  );
}
