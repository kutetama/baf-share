// 화보 편집 화면의 순수 로직 (단위 테스트 대상)
import type { Review, Visibility } from "./constants";

/** 저장하면 사라지는 기존 사진의 storage_path. 화면에서 뺀 사진의 파일을 지울 때 쓴다. */
export function removedPhotoPaths(before: { id: string; storage_path: string }[], keepIds: string[]): string[] {
  const keep = new Set(keepIds);
  return before.filter((p) => !keep.has(p.id)).map((p) => p.storage_path);
}

/** 편집 화면 상단 안내. 공개 화보는 승인된 내용에서 바뀐 만큼만 다시 심사한다 (2026-11-28 결정). */
export function editNotice(p: { visibility: Visibility; review: Review }): string {
  if (p.visibility === "public") {
    if (p.review === "approved")
      return "지금 공개 중이에요. 내용을 바꾸면 저장한 뒤 심사 대기로 바뀌고, 승인받은 내용 그대로면 바로 공개돼요. 사진을 빼고 저장하면 이전 승인은 해제돼요.";
    if (p.review === "pending") return "지금 심사 중이에요. 저장한 내용으로 심사돼요.";
    if (p.review === "rejected") return "공개가 반려된 상태예요. 저장한 뒤 공개를 다시 신청할 수 있어요.";
    return "저장하면 공개를 신청할 수 있는 상태가 돼요.";
  }
  if (p.visibility === "link") return "링크로 공유 중이에요. 저장하면 받는 사람 화면에 바로 반영돼요.";
  return "비공개 화보예요. 저장하면 바로 반영돼요.";
}
