"use client";
import Link from "next/link";
import { useActionState } from "react";
import { submitInquiry } from "./actions";

export function InquiryForm({ slug, from, consent }: { slug: string; from: string | null; consent: string }) {
  const [state, action, pending] = useActionState(submitInquiry.bind(null, slug, from), {});
  const v = state.values;
  if (state.done)
    return (
      <section>
        <p className="okmsg" role="status">
          문의를 보냈어요. 스튜디오에서 적어주신 연락처로 연락드려요.
        </p>
        <Link className="btn block" href={`/partners/${slug}`}>
          파트너 페이지로
        </Link>
      </section>
    );
  return (
    <form action={action} className="stack" noValidate>
      <label className="field">
        <span>이름</span>
        <input type="text" name="name" required maxLength={50} autoComplete="name" defaultValue={v?.name} />
      </label>
      <label className="field">
        <span>연락처</span>
        <input type="text" name="contact" required maxLength={100} placeholder="전화번호 또는 이메일" autoComplete="tel" defaultValue={v?.contact} />
      </label>
      <label className="field">
        <span>문의 내용</span>
        <textarea name="message" maxLength={2000} placeholder="희망 촬영 시기, 궁금한 점" defaultValue={v?.message} />
      </label>
      <label className="check">
        <input type="checkbox" name="agree" defaultChecked={v?.agree} />
        <span>{consent}</span>
      </label>
      {state.error && (
        <p className="err" role="alert">
          {state.error}
        </p>
      )}
      <button className="btn primary block" type="submit" disabled={pending}>
        {pending ? "보내는 중…" : "문의 보내기"}
      </button>
    </form>
  );
}
