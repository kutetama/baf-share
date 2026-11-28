export type Template = "cover" | "gallery" | "docu";
export type Visibility = "private" | "link" | "public";
export type Review = "none" | "pending" | "approved" | "rejected";

export const TEMPLATES: Record<Template, [name: string, desc: string]> = {
  cover: ["매거진 커버", "큰 제호 아래 사진과 커버 문구"],
  gallery: ["미니멀 갤러리", "여백 있는 액자형, 사진이 주인공"],
  docu: ["다큐 스토리", "글이 먼저, 과정과 인터뷰 중심"],
};
export const TEMPLATE_KEYS = Object.keys(TEMPLATES) as Template[];

// TODO(탐색 슬라이스): 테마 컬렉션은 운영자가 편집하게 될 것. 지금은 고정 목록.
export const THEMES = ["40대 이상 도전", "출산 후 회복", "직장인 루틴", "첫 바디프로필"];

export const VISIBILITY_LABEL: Record<Visibility, string> = {
  private: "비공개",
  link: "링크 공유",
  public: "공개",
};

export const LINK_TTL_OPTIONS: { days: number | null; label: string }[] = [
  { days: 7, label: "7일" },
  { days: 30, label: "30일" },
  { days: 90, label: "90일" },
  { days: null, label: "만료 없음" },
];

export const PHOTO_MIN = 3;
export const PHOTO_MAX = 20;
export const TITLE_MAX = 30;
export const SUBTITLE_MAX = 40;
export const PERIOD_MAX = 20;

// FR-14: 정해진 응원 버튼만. 외모 평가성 반응은 없다. 키는 DB(cheers.kind)와 같다.
export const CHEERS = [
  { key: "steady", label: "꾸준함 인정" },
  { key: "inspired", label: "자극받았어요" },
  { key: "support", label: "끝까지 응원" },
] as const;
export type CheerKind = (typeof CHEERS)[number]["key"];
export const CHEER_KEYS = CHEERS.map((c) => c.key) as CheerKind[];

// FR-08: 신고 사유. 키는 DB(reports.reason)와 같다.
export const REPORT_REASONS = [
  { key: "unauthorized", label: "내 사진이 무단으로 올라왔어요" },
  { key: "minor", label: "미성년자로 보여요" },
  { key: "guideline", label: "가이드라인 위반이에요" },
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number]["key"];

export const PARTNER_KIND: Record<string, string> = {
  studio: "바디프로필 스튜디오",
  gym: "헬스장·PT 센터",
};
