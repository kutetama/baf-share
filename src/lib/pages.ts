// 화보 페이지 순서 (프로토타입 pagesOf 와 같음)
// 커버 → 사진 1장 → [블록 → 사진 최대 2장] 반복 → 남은 사진 → 끝 페이지
export type Page =
  | { k: "cover" }
  | { k: "photo"; i: number }
  | { k: "block"; bi: number }
  | { k: "end" };

export function pagesOf(photoCount: number, blockCount: number): Page[] {
  const pages: Page[] = [{ k: "cover" }];
  const rest: Page[] = [];
  for (let i = 1; i < photoCount; i++) rest.push({ k: "photo", i });
  let pi = 0;
  if (rest.length) pages.push(rest[pi++]);
  for (let bi = 0; bi < blockCount; bi++) {
    pages.push({ k: "block", bi });
    for (let j = 0; j < 2 && pi < rest.length; j++) pages.push(rest[pi++]);
  }
  while (pi < rest.length) pages.push(rest[pi++]);
  pages.push({ k: "end" });
  return pages;
}
