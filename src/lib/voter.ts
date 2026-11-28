// 익명 독자 구분용 쿠키 (응원·조회 중복 방지). 파일럿은 가입이 닫혀 있어 독자 대부분이 익명이다.
// 값은 무작위 uuid 일 뿐 개인을 식별하지 않는다. proxy.ts 가 없으면 만든다.
export const VOTER_COOKIE = "bv";
export const VOTER_MAX_AGE = 60 * 60 * 24 * 365;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const validVoter = (v: string | undefined | null): string | null => (v && UUID.test(v) ? v : null);
