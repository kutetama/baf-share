// 새 화보 만들기 중간 저장 (브라우저 localStorage, 사용자별 키).
// 다 올리고 처리까지 끝난 사진(Storage 의 display/thumb)은 서버에 이미 있으니, 여기에는 그 사진 id·순서와
// 템플릿·서약·이야기 같은 입력만 적는다. 다시 '새 화보 만들기'를 열면 이어서 만들지 묻는다.
// DB 테이블을 새로 두지 않은 이유: 화보 행은 만들기를 누를 때 한 번에 생기고(create_pictorial),
// 중간 상태는 같은 기기에서 이어 쓰는 용도라 마이그레이션 없이 충분하다.
import { z } from "zod";
import { blocksSchema, cleanBlocks, type Block } from "./blocks";
import { PERIOD_MAX, PHOTO_MAX, SUBTITLE_MAX, TEMPLATE_KEYS, TITLE_MAX, type Template, type Visibility } from "./constants";

export const DRAFT_VERSION = 1;
/** 이보다 오래된 중간 저장은 묻지 않고 버린다 */
export const DRAFT_TTL_MS = 14 * 24 * 60 * 60 * 1000;

const uuid = z.uuid();

const draftSchema = z.object({
  v: z.literal(DRAFT_VERSION),
  uid: uuid,
  draftId: uuid,
  savedAt: z.number(),
  step: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  template: z.enum(TEMPLATE_KEYS as [Template, ...Template[]]),
  prev: z.object({ id: uuid, title: z.string().max(200) }).nullable(),
  photos: z
    .array(z.object({ id: uuid, width: z.number().int().nullable(), height: z.number().int().nullable() }))
    .max(PHOTO_MAX),
  pledge: z.boolean(),
  title: z.string().max(TITLE_MAX),
  subtitle: z.string().max(SUBTITLE_MAX),
  theme: z.string().max(30),
  period: z.string().max(PERIOD_MAX),
  blocks: z.unknown(),
  visibility: z.enum(["private", "link", "public"]),
});

export type WizardDraft = Omit<z.infer<typeof draftSchema>, "blocks" | "visibility"> & {
  blocks: Block[];
  visibility: Visibility;
};

export const draftKey = (uid: string) => `baf:new-draft:${uid}`;

/** 저장된 문자열을 읽는다. 형식이 틀렸거나, 다른 사용자 것이거나, 오래됐으면 null */
export function parseDraft(raw: string | null, uid: string, now = Date.now()): WizardDraft | null {
  if (!raw) return null;
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return null;
  }
  const r = draftSchema.safeParse(json);
  if (!r.success || r.data.uid !== uid) return null;
  if (now - r.data.savedAt > DRAFT_TTL_MS) return null;
  const blocks = cleanBlocks(r.data.blocks);
  return { ...r.data, blocks: blocksSchema.safeParse(blocks).success ? blocks : [] };
}

/** 이어서 만들 때 돌아갈 단계. 남은 사진이 모자라거나 서약이 없으면 사진 단계로 */
export function resumeStep(d: Pick<WizardDraft, "step" | "pledge">, photoCount: number, min: number): 1 | 2 | 3 | 4 {
  if (d.step <= 2) return d.step;
  if (photoCount < min || !d.pledge) return 2;
  return d.step;
}

// --- 브라우저 저장소. 개인 정보 보호 모드 등에서 막혀 있으면 조용히 건너뛴다 ---

export function loadDraft(uid: string): WizardDraft | null {
  try {
    return parseDraft(window.localStorage.getItem(draftKey(uid)), uid);
  } catch {
    return null;
  }
}

export function saveDraft(d: Omit<WizardDraft, "v" | "savedAt">) {
  try {
    window.localStorage.setItem(draftKey(d.uid), JSON.stringify({ ...d, v: DRAFT_VERSION, savedAt: Date.now() }));
  } catch {
    // 저장소가 꽉 찼거나 막힘: 이어서 만들기만 안 될 뿐 만들기에는 지장 없다
  }
}

export function clearDraft(uid: string) {
  try {
    window.localStorage.removeItem(draftKey(uid));
  } catch {
    // 무시
  }
}
