// 서버·브라우저의 Intl 데이터가 달라도 같은 문자열이 나오도록 직접 만든다 (하이드레이션 불일치 방지).
// 표시는 한국 시간(UTC+9) 기준.
const kst = (iso: string) => new Date(new Date(iso).getTime() + 9 * 3600 * 1000);
const pad = (n: number) => String(n).padStart(2, "0");

/** 11월 28일 */
export function fmtDay(iso: string) {
  const d = kst(iso);
  return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일`;
}

/** 12월 28일 13:15 */
export function fmtDayTime(iso: string) {
  const d = kst(iso);
  return `${fmtDay(iso)} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}
