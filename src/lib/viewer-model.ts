import type { Block } from "./blocks";
import type { Template } from "./constants";

// 뷰어에 넘기는 값. 사진은 서명된 '축소본' URL 만 들어간다.
// admin: 운영자 심사용 열람 (응원·문의 버튼 없음)
export type ViewerMode = "owner" | "public" | "link" | "admin";

export type ViewerModel = {
  id: string;
  title: string;
  subtitle: string;
  period: string;
  template: Template;
  verified: boolean;
  author: string;
  blocks: Block[];
  photos: { url: string | null; width: number | null; height: number | null }[];
  partner: { slug: string; name: string; area: string; priceRange: string } | null;
  series: { prev: { id: string; title: string } | null; next: { id: string; title: string } | null };
};
