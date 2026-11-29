// 공개 심사 체크리스트 (요구사항 5장). 키는 DB public.guideline_keys() 와 같아야 한다 (tests/db 에서 확인).
export const GUIDELINES = [
  { key: "exposure", label: "노출은 스포츠웨어·수영복·속옷 수준까지" },
  { key: "pose", label: "성적 행위를 연상시키는 포즈·연출 없음" },
  { key: "extreme_diet", label: "단수·초절식 등 극단 감량을 미화하는 문구 없음" },
  { key: "comparison", label: "타인과의 비교·순위 없음 (수치는 본인 기록만)" },
  { key: "ai", label: "AI로 생성·합성한 몸 사진 아님" },
  { key: "pledge", label: "업로드 시 본인 서약 확인됨" },
] as const;
export const GUIDELINE_KEYS = GUIDELINES.map((g) => g.key) as string[];

export const REJECT_REASONS = ["노출 수위 기준 초과", "극단 감량 미화 문구", "AI 합성 의심", "기타 가이드라인 위반"];

/** 필요한 항목을 모두, 그 밖의 항목 없이 확인했는지 (승인 버튼 활성화 조건). required 는 DB admin_required_guideline_keys() 값 */
export function checklistComplete(checked: Iterable<string>, required: readonly string[] = GUIDELINE_KEYS) {
  const s = new Set(checked);
  return required.every((k) => s.has(k)) && s.size === required.length;
}

// 관리자 테스트 업로드 예외 (2026-11-29 오너 결정): 관리자 계정은 테스트 목적으로 AI 생성 이미지를 올릴 수 있다.
// 주인이 관리자인 화보는 'ai' 항목이 필요 없다 (DB admin_required_guideline_keys() 가 정함).
export const ADMIN_TEST_NOTE = "관리자 테스트 업로드: AI 생성 이미지 허용";

/** 업로드 본인 서약 문구 (FR-06). 관리자만 AI 생성·합성 문장이 빠진다. */
export function pledgeText(isAdmin: boolean) {
  const base = "올리는 사진은 모두 본인이 찍힌 사진이며, 공개할 권한이 있습니다.";
  return isAdmin ? base : `${base} AI로 생성하거나 합성한 사진이 아닙니다.`;
}
