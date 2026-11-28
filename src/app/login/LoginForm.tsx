"use client";
import { useActionState, useState } from "react";
import { sendMagicLink, signIn, signUp, type AuthState } from "./actions";

type Mode = "signin" | "signup" | "magic";

export function LoginForm({ next }: { next: string }) {
  const [mode, setMode] = useState<Mode>("signin");
  const action = mode === "signin" ? signIn : mode === "signup" ? signUp : sendMagicLink;
  return (
    <>
      <div className="seg" role="group" aria-label="로그인 방법">
        {(
          [
            ["signin", "로그인"],
            ["signup", "가입"],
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
      {mode === "signup" && (
        <label className="field">
          <span>
            이름 <small>화보에 표시돼요 · 선택</small>
          </span>
          <input type="text" name="display_name" maxLength={30} autoComplete="nickname" />
        </label>
      )}
      <label className="field">
        <span>이메일</span>
        <input type="email" name="email" required autoComplete="email" inputMode="email" />
      </label>
      {mode !== "magic" && (
        <label className="field">
          <span>
            비밀번호 {mode === "signup" && <small>8자 이상</small>}
          </span>
          <input type="password" name="password" required autoComplete={mode === "signup" ? "new-password" : "current-password"} />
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
        {pending ? "잠시만요…" : mode === "signin" ? "로그인" : mode === "signup" ? "가입하기" : "로그인 링크 받기"}
      </button>
      {mode === "magic" && <p className="small muted">비밀번호 없이, 메일로 받은 링크를 누르면 로그인돼요.</p>}
    </form>
  );
}
