"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState, useTransition } from "react";
import { TemplateMini } from "@/components/TemplateMini";
import { cleanBlocks, LIMITS, storyChars, type Block } from "@/lib/blocks";
import {
  PHOTO_MAX,
  PHOTO_MIN,
  SUBTITLE_MAX,
  TEMPLATES,
  TEMPLATE_KEYS,
  THEMES,
  TITLE_MAX,
  type Review,
  type Template,
  type Visibility,
} from "@/lib/constants";
import { STORY_TOO_LONG } from "@/lib/draft";
import { editNotice } from "@/lib/edit";
import { prepareImage } from "@/lib/image-file";
import { getBrowserClient } from "@/lib/supabase/client";
import { discardEditPhoto, processPhoto, updatePictorial } from "../../../actions";
import { BlocksEditor } from "@/app/me/new/BlocksEditor";
import { LeaveDialog, useLeaveGuard } from "@/app/me/new/LeaveGuard";

type EditPhoto = {
  id: string;
  preview: string;
  status: "uploading" | "ready" | "error";
  width: number | null;
  height: number | null;
  /** 이번 편집에서 새로 올린 사진 (아직 화보 사진 행이 없음) */
  isNew: boolean;
  error?: string;
};

type Props = {
  uid: string;
  p: {
    id: string;
    title: string;
    subtitle: string;
    theme: string;
    period: string;
    template: Template;
    visibility: Visibility;
    review: Review;
  };
  photos: { id: string; url: string | null; width: number | null; height: number | null }[];
  blocks: Block[];
};

export function EditWizard({ uid, p, photos: initial, blocks: initialBlocks }: Props) {
  const router = useRouter();
  const [template, setTemplate] = useState<Template>(p.template);
  const [title, setTitle] = useState(p.title);
  const [subtitle, setSubtitle] = useState(p.subtitle);
  const [theme, setTheme] = useState(p.theme || THEMES[3]);
  const [period, setPeriod] = useState(p.period);
  const [blocks, setBlocks] = useState<Block[]>(initialBlocks);
  const [photos, setPhotos] = useState<EditPhoto[]>(() =>
    initial.map((x) => ({
      id: x.id,
      preview: x.url ?? "",
      status: "ready" as const,
      width: x.width,
      height: x.height,
      isNew: false,
    })),
  );
  const [err, setErr] = useState("");
  const [pending, start] = useTransition();
  const fileInput = useRef<HTMLInputElement>(null);
  // 빼거나 떠나서 더는 필요 없는 새 사진: 올리기·처리가 끝나는 대로 Storage 에서 지운다
  const dropped = useRef(new Set<string>());
  const leaving = useRef(false);
  // 이번에 고른 사진 묶음 (버튼에 'n/m' 으로 보여 줄 m)
  const [batch, setBatch] = useState(0);

  const uploading = photos.filter((x) => x.status === "uploading").length;
  const ready = useMemo(() => photos.filter((x) => x.status === "ready"), [photos]);
  if (!uploading && batch) setBatch(0);
  const busyLabel = `사진 올리는 중 ${Math.max(0, batch - uploading)}/${batch}`;

  /** 끝까지 못 올린 사진들 (떠날 때 치울 대상) */
  const unfinished = () => photos.filter((x) => x.status === "uploading").map((x) => x.id);
  const guard = useLeaveGuard({
    active: uploading > 0,
    onLeave: () => {
      leaving.current = true;
      // 아직 Storage 에 올라가는 중이면 끝나는 대로 uploadOne 이 지운다. 이미 올라간 것도 지금 한 번 지운다.
      for (const id of unfinished()) {
        dropped.current.add(id);
        void discardEditPhoto(p.id, id);
      }
    },
    onUnload: () => {
      const ids = unfinished();
      if (ids.length) navigator.sendBeacon(`/me/p/${p.id}/edit/discard`, new Blob([JSON.stringify({ ids })], { type: "application/json" }));
    },
  });

  const patch = (id: string, next: Partial<EditPhoto>) =>
    setPhotos((list) => list.map((x) => (x.id === id ? { ...x, ...next } : x)));

  async function uploadOne(file: File, id: string) {
    // 뺐거나 떠난 사진이면 여기서 그만두고 남은 파일을 지운다
    const gone = () => {
      if (!dropped.current.has(id)) return false;
      void discardEditPhoto(p.id, id);
      return true;
    };
    const prepared = await prepareImage(file);
    if (!prepared.ok) {
      patch(id, { status: "error", error: prepared.error });
      return;
    }
    if (dropped.current.has(id)) return;
    patch(id, { preview: URL.createObjectURL(prepared.blob) });
    const supabase = getBrowserClient();
    const { error } = await supabase.storage
      .from("photos")
      .upload(`${uid}/${p.id}/${id}/original`, prepared.blob, { contentType: prepared.type, upsert: false });
    if (gone()) return;
    if (error) {
      patch(id, { status: "error", error: "사진을 올리지 못했어요. 다시 시도해 주세요." });
      return;
    }
    const r = await processPhoto(p.id, id);
    if (gone()) return;
    if (r.ok) patch(id, { status: "ready", width: r.width, height: r.height });
    else patch(id, { status: "error", error: r.error });
  }

  async function onFiles(list: FileList | null) {
    const room = PHOTO_MAX - photos.filter((x) => x.status !== "error").length;
    const files = Array.from(list ?? []).slice(0, Math.max(0, room));
    if (fileInput.current) fileInput.current.value = "";
    if (!files.length) {
      if (list?.length) setErr(`사진은 ${PHOTO_MAX}장까지예요.`);
      return;
    }
    setErr("");
    const items = files.map((f) => ({ f, id: crypto.randomUUID() }));
    setBatch((b) => b + items.length);
    setPhotos((cur) => [
      ...cur,
      ...items.map(({ id }) => ({ id, preview: "", status: "uploading" as const, width: null, height: null, isNew: true })),
    ]);
    // 동시에 3장씩
    let next = 0;
    const worker = async () => {
      while (next < items.length && !leaving.current) {
        const it = items[next++];
        await uploadOne(it.f, it.id);
      }
    };
    await Promise.all([worker(), worker(), worker()]);
  }

  function move(i: number, d: number) {
    setPhotos((list) => {
      const j = i + d;
      if (j < 0 || j >= list.length) return list;
      const a = [...list];
      [a[i], a[j]] = [a[j], a[i]];
      return a;
    });
  }

  function remove(i: number) {
    const x = photos[i];
    setPhotos((list) => list.filter((_, k) => k !== i));
    if (x.preview.startsWith("blob:")) URL.revokeObjectURL(x.preview);
    // 올리는 중이면 끝나는 대로 uploadOne 이 지운다
    if (x.status === "uploading") dropped.current.add(x.id);
    // 새로 올린 사진은 저장 전에도 바로 치운다. 기존 사진 파일은 저장할 때 RPC 뒤에 지운다.
    else if (x.isNew && x.status !== "error") void discardEditPhoto(p.id, x.id);
  }

  function save() {
    setErr("");
    const e =
      uploading > 0
        ? "사진을 올리는 중이에요. 잠시만 기다려 주세요."
        : ready.length < PHOTO_MIN
          ? `사진을 ${PHOTO_MIN}장 이상 남겨주세요.`
          : ready.length > PHOTO_MAX
            ? `사진은 ${PHOTO_MAX}장까지예요.`
            : photos.some((x) => x.status === "error")
              ? "올리지 못한 사진이 있어요. 빼고 저장해 주세요."
              : !title.trim()
                ? "커버 문구를 적어주세요."
                : storyChars(cleanBlocks(blocks)) > LIMITS.storyChars
                  ? STORY_TOO_LONG
                  : "";
    setErr(e);
    if (e) return;
    start(async () => {
      const r = await updatePictorial({
        id: p.id,
        template,
        title,
        subtitle,
        theme,
        period,
        blocks: cleanBlocks(blocks),
        photos: ready.map((x) => ({ id: x.id, width: x.width, height: x.height })),
      });
      if (!r.ok) {
        setErr(r.error);
        return;
      }
      router.push(`/me/p/${p.id}?edited=${p.visibility === "public" ? r.review : "saved"}`);
    });
  }

  return (
    <>
      <LeaveDialog
        open={guard.open}
        onStay={guard.stay}
        onLeave={guard.leave}
        desc="나가면 올리던 사진은 지워져요. 나갈까요?"
        note="이미 올린 사진과 저장한 내용은 화보에 그대로 남아 있어요. 저장하지 않은 글은 반영되지 않아요."
      />

      <p className="note">{editNotice(p)}</p>

      <section>
        <h2 className="h2">사진</h2>
        <p className="small muted">3장부터 20장까지. 첫 장이 커버가 돼요. 화살표로 순서를 바꿀 수 있어요.</p>
        <div className="row">
          <label className="btn filebtn">
            사진 추가
            <input
              ref={fileInput}
              type="file"
              accept="image/*,.heic,.heif"
              multiple
              onChange={(e) => onFiles(e.target.files)}
              aria-label="사진 선택"
            />
          </label>
        </div>
        <p className="small muted">
          새로 올린 사진은 줄인 사진을 만든 뒤 원본을 바로 지워요. 뺀 사진의 파일은 저장할 때 지워요.
        </p>
        {photos.length ? (
          <div className="uploads">
            {photos.map((x, i) => (
              <div
                key={x.id}
                className={`up ${i === 0 ? "cover" : ""} ${x.status === "uploading" ? "busy" : ""} ${x.status === "error" ? "failed" : ""}`}
                title={x.error}
              >
                {x.preview ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img className="photo" src={x.preview} alt="" draggable={false} />
                ) : (
                  <div className="photo missing" />
                )}
                <span className="n">{i + 1}</span>
                <div className="ctl">
                  <button type="button" onClick={() => move(i, -1)} aria-label="앞으로">
                    ←
                  </button>
                  <button type="button" onClick={() => remove(i)} aria-label="빼기">
                    ×
                  </button>
                  <button type="button" onClick={() => move(i, 1)} aria-label="뒤로">
                    →
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="empty">아직 사진이 없어요.</div>
        )}
        {photos.filter((x) => x.status === "error").map((x) => (
          <p key={x.id} className="err">
            {photos.indexOf(x) + 1}번 사진 · {x.error}
          </p>
        ))}
        <p className="small" style={{ fontVariantNumeric: "tabular-nums" }} aria-live="polite" data-testid="photo-count">
          {ready.length} / {PHOTO_MAX}장{uploading ? ` · ${uploading}장 올리는 중` : ""}
        </p>
        {uploading > 0 && <p className="small muted">다 올라갈 때까지 이 화면에 있어 주세요.</p>}
      </section>

      <section>
        <h2 className="h2">템플릿</h2>
        <div className="tpls">
          {TEMPLATE_KEYS.map((k) => (
            <button key={k} type="button" className={`tpl ${template === k ? "on" : ""}`} aria-pressed={template === k} onClick={() => setTemplate(k)}>
              <TemplateMini k={k} />
              <b>{TEMPLATES[k][0]}</b>
              <span>{TEMPLATES[k][1]}</span>
            </button>
          ))}
        </div>
      </section>

      <section>
        <h2 className="h2">커버와 이야기</h2>
        <label className="field">
          <span>커버 문구</span>
          <input
            type="text"
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              if (err) setErr("");
            }}
            placeholder="예: 마흔하나, 처음 들어본 바벨"
            maxLength={TITLE_MAX}
          />
        </label>
        <label className="field">
          <span>
            부제 <small>선택</small>
          </span>
          <input
            type="text"
            value={subtitle}
            onChange={(e) => setSubtitle(e.target.value)}
            placeholder="한 줄로 이 기록을 소개해요"
            maxLength={SUBTITLE_MAX}
          />
        </label>
        <div className="row" style={{ flexWrap: "nowrap" }}>
          <label className="field" style={{ flex: 1, minWidth: 0 }}>
            <span>테마</span>
            <select value={theme} onChange={(e) => setTheme(e.target.value)}>
              {THEMES.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
          <label className="field" style={{ flex: 1, minWidth: 0 }}>
            <span>
              준비 기간 <small>선택</small>
            </span>
            <input type="text" value={period} onChange={(e) => setPeriod(e.target.value)} placeholder="예: 16주" maxLength={20} />
          </label>
        </div>
        <BlocksEditor blocks={blocks} onChange={setBlocks} />
      </section>

      {err && (
        <p className="err" role="alert">
          {err}
        </p>
      )}
      <div className="row between">
        <Link className="btn" href={`/me/p/${p.id}`}>
          취소
        </Link>
        <button className="btn primary" type="button" onClick={save} disabled={pending || uploading > 0}>
          {uploading ? busyLabel : pending ? "저장하는 중…" : "저장"}
        </button>
      </div>
    </>
  );
}
