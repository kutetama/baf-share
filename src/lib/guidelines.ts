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

/** 모든 항목을 확인했는지 (승인 버튼 활성화 조건) */
export function checklistComplete(checked: Iterable<string>) {
  const s = new Set(checked);
  return GUIDELINE_KEYS.every((k) => s.has(k)) && s.size === GUIDELINE_KEYS.length;
}
