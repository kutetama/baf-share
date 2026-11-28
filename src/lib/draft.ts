// 새 화보 만들기 4단계의 단계별 검증 (프로토타입 validate() 와 같은 문구)
import { LIMITS } from "./blocks";
import { PHOTO_MAX, PHOTO_MIN, TITLE_MAX } from "./constants";

export type DraftCheck = {
  step: 1 | 2 | 3 | 4;
  photoCount: number;
  uploading: number;
  pledge: boolean;
  title: string;
  /** 이야기 블록 전체 글자 수 (storyChars) */
  storyChars?: number;
};

export const STORY_TOO_LONG = `이야기가 너무 길어요. 블록 글자 수를 모두 합쳐 ${LIMITS.storyChars.toLocaleString("en-US")}자까지 쓸 수 있어요.`;

export function validateStep(d: DraftCheck): string {
  if (d.step === 2) {
    if (d.uploading > 0) return "사진을 올리는 중이에요. 잠시만 기다려 주세요.";
    if (d.photoCount < PHOTO_MIN) return `사진을 ${PHOTO_MIN}장 이상 올려주세요.`;
    if (d.photoCount > PHOTO_MAX) return `사진은 ${PHOTO_MAX}장까지 올릴 수 있어요.`;
    if (!d.pledge) return "본인 서약에 동의해야 다음으로 넘어갈 수 있어요.";
  }
  if (d.step === 3) {
    if (!d.title.trim()) return "커버 문구를 적어주세요.";
    if (d.title.trim().length > TITLE_MAX) return `커버 문구는 ${TITLE_MAX}자까지예요.`;
    if ((d.storyChars ?? 0) > LIMITS.storyChars) return STORY_TOO_LONG;
  }
  return "";
}
