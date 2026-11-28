import { createHash } from "node:crypto";

// 링크 비밀번호를 맞힌 브라우저에만 남기는 쿠키 이름 (토큰 자체는 이름에 넣지 않음)
export const linkCookieName = (token: string) =>
  `sl_${createHash("sha256").update(token).digest("hex").slice(0, 16)}`;
