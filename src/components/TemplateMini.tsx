import type { Template } from "@/lib/constants";

/** 템플릿 고르기 카드의 작은 미리보기 (만들기·편집 화면 공용) */
export function TemplateMini({ k }: { k: Template }) {
  const ph = (a: string, b: string) => (
    <div className="photo ph" style={{ "--a": a, "--b": b, "--x": "48%" } as React.CSSProperties} />
  );
  if (k === "cover")
    return (
      <div className="mini">
        {ph("#2D4A42", "#C8B6A2")}
        <span className="mt">BAF</span>
      </div>
    );
  if (k === "gallery") return <div className="mini gal">{ph("#3A3247", "#D6A78A")}</div>;
  return (
    <div className="mini doc">
      <i />
      <i />
      {ph("#1E3A4C", "#9DC2BF")}
    </div>
  );
}
