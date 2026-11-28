// 감사 로그 한 줄을 사람이 읽는 문장으로 (운영 화면 '기록' 탭)
import { VISIBILITY_LABEL, type Visibility } from "./constants";

export type AuditRow = { action: string; detail: Record<string, unknown> | null; title?: string | null };

const REVIEW: Record<string, string> = { none: "심사 없음", pending: "심사 대기", approved: "승인", rejected: "반려" };
const REASON: Record<string, string> = { unauthorized: "무단 업로드", minor: "미성년자 의심", guideline: "가이드라인 위반" };

export function auditText({ action, detail, title }: AuditRow): string {
  const d = detail ?? {};
  const t = String(d.title ?? title ?? "") || "화보";
  const q = `「${t}」`;
  const vis = (v: unknown) => VISIBILITY_LABEL[v as Visibility] ?? String(v ?? "");
  switch (action) {
    case "pictorial.create":
      return `화보 생성 · ${q}`;
    case "pictorial.delete":
      return `화보 삭제 · ${q}`;
    case "pictorial.visibility":
      return `공개 범위 변경 · ${q} ${vis(d.from)} → ${vis(d.to)}${d.to === "public" ? ` (${REVIEW[String(d.review)] ?? ""})` : ""}`;
    case "pictorial.review":
      return `심사 상태 · ${q} ${REVIEW[String(d.from)] ?? d.from} → ${REVIEW[String(d.to)] ?? d.to}`;
    case "pictorial.partner_consent":
      return `파트너 노출 ${d.consent ? "동의" : "철회"} · ${q}`;
    case "pictorial.hidden":
      return d.hidden ? `비노출 · ${q}` : `다시 노출 · ${q}`;
    case "pictorial.editor_pick":
      return `큐레이션 · ${q} 에디터 픽 ${d.pick ? "지정" : "해제"}`;
    case "share_link.create":
      return "공유 링크 발급";
    case "share_link.reissue":
      return "공유 링크 재발급 (이전 링크 무효)";
    case "share_link.expiry":
      return `공유 링크 만료 변경 · ${d.ttl_days ? `${d.ttl_days}일` : "만료 없음"}`;
    case "share_link.password":
      return `공유 링크 비밀번호 ${d.on ? "설정" : "해제"}`;
    case "invite_code.redeem":
      return "초대코드 사용 · 촬영 인증 배지";
    case "invite_code.issue":
      return `초대코드 발급 · ${String(d.code ?? "")}`;
    case "report.create":
      return `신고 접수 · ${q} 즉시 비노출 (${REASON[String(d.reason)] ?? d.reason})`;
    case "admin.review":
      return d.decision === "approved" ? `심사 승인 · ${q}` : `심사 반려 · ${q} ${String(d.reason ?? "")}`.trim();
    case "admin.report_restore":
      return `신고 처리 · ${q} 문제없음, 복구`;
    case "admin.report_purge":
      return `신고 처리 · ${q} 영구 삭제`;
    case "admin.view":
      return `관리자 열람 · ${q}`;
    default:
      return action;
  }
}
