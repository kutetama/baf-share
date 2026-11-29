"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { cleanBlocks, storyChars, type Block } from "@/lib/blocks";
import { PHOTO_MAX, SUBTITLE_MAX, TEMPLATES, TEMPLATE_KEYS, THEMES, TITLE_MAX, type Template, type Visibility } from "@/lib/constants";
import { validateStep } from "@/lib/draft";
import { ADMIN_TEST_NOTE, pledgeText } from "@/lib/guidelines";
import { prepareImage } from "@/lib/image-file";
import { getBrowserClient } from "@/lib/supabase/client";
import { checkInviteCode, createPictorial, discardPhoto, processPhoto } from "../actions";
import { BlocksEditor } from "./BlocksEditor";

type UploadPhoto = {
  id: string;
  preview: string;
  status: "uploading" | "ready" | "error";
  width: number | null;
  height: number | null;
  error?: string;
};

export type WizardPrev = { id: string; title: string; template: Template; theme: string; blocks: Block[] } | null;

type Step = 1 | 2 | 3 | 4;

export function CreateWizard({ uid, prev, isAdmin = false }: { uid: string; prev: WizardPrev; isAdmin?: boolean }) {
  const router = useRouter();
  const [draftId] = useState(() => crypto.randomUUID());
  const [step, setStep] = useState<Step>(1);
  const [template, setTemplate] = useState<Template>(prev?.template ?? "cover");
  const [photos, setPhotos] = useState<UploadPhoto[]>([]);
  const [pledge, setPledge] = useState(false);
  const [title, setTitle] = useState(prev ? `${prev.title}, 그 후`.slice(0, TITLE_MAX) : "");
  const [subtitle, setSubtitle] = useState("");
  const [theme, setTheme] = useState(prev?.theme || THEMES[3]);
  const [period, setPeriod] = useState("");
  const [blocks, setBlocks] = useState<Block[]>(prev?.blocks ?? []);
  const [code, setCode] = useState("");
  const [codeState, setCodeState] = useState<{ ok: boolean; msg: string; partner?: string; code?: string } | null>(null);
  const [consent, setConsent] = useState(false);
  const [visibility, setVisibility] = useState<Visibility>("private");
  const [err, setErr] = useState("");
  const [pending, start] = useTransition();
  const done = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const uploading = photos.filter((p) => p.status === "uploading").length;
  const ready = photos.filter((p) => p.status === "ready");

  // 사진을 올린 뒤 만들기 전에 떠나려 하면 확인
  useEffect(() => {
    const onBefore = (e: BeforeUnloadEvent) => {
      if (!done.current && photos.length) e.preventDefault();
    };
    window.addEventListener("beforeunload", onBefore);
    return () => window.removeEventListener("beforeunload", onBefore);
  }, [photos.length]);

  const patch = (id: string, p: Partial<UploadPhoto>) =>
    setPhotos((list) => list.map((x) => (x.id === id ? { ...x, ...p } : x)));

  async function uploadOne(file: File, id: string) {
    const prepared = await prepareImage(file);
    if (!prepared.ok) {
      patch(id, { status: "error", error: prepared.error });
      return;
    }
    patch(id, { preview: URL.createObjectURL(prepared.blob) });
    const supabase = getBrowserClient();
    const { error } = await supabase.storage
      .from("photos")
      .upload(`${uid}/${draftId}/${id}/original`, prepared.blob, { contentType: prepared.type, upsert: false });
    if (error) {
      patch(id, { status: "error", error: "사진을 올리지 못했어요. 다시 시도해 주세요." });
      return;
    }
    const r = await processPhoto(draftId, id);
    if (r.ok) patch(id, { status: "ready", width: r.width, height: r.height });
    else patch(id, { status: "error", error: r.error });
  }

  async function onFiles(list: FileList | null) {
    const room = PHOTO_MAX - photos.filter((p) => p.status !== "error").length;
    const files = Array.from(list ?? []).slice(0, Math.max(0, room));
    if (fileInput.current) fileInput.current.value = "";
    if (!files.length) {
      if (list?.length) setErr(`사진은 ${PHOTO_MAX}장까지 올릴 수 있어요.`);
      return;
    }
    setErr("");
    const items = files.map((f) => ({ f, id: crypto.randomUUID() }));
    setPhotos((cur) => [
      ...cur,
      ...items.map(({ id }) => ({ id, preview: "", status: "uploading" as const, width: null, height: null })),
    ]);
    // 동시에 3장씩
    let next = 0;
    const worker = async () => {
      while (next < items.length) {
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
    const p = photos[i];
    setPhotos((list) => list.filter((_, k) => k !== i));
    if (p.preview) URL.revokeObjectURL(p.preview);
    if (p.status !== "error") void discardPhoto(draftId, p.id);
  }

  function nextStep() {
    const e = validateStep({ step, photoCount: ready.length, uploading, pledge, title, storyChars: storyChars(cleanBlocks(blocks)) });
    if (!e && step === 2 && photos.some((p) => p.status === "error")) {
      setErr("올리지 못한 사진이 있어요. 빼고 다시 진행해 주세요.");
      return;
    }
    setErr(e);
    if (!e) {
      setStep((s) => Math.min(4, s + 1) as Step);
      window.scrollTo(0, 0);
    }
  }
  function prevStep() {
    setErr("");
    setStep((s) => Math.max(1, s - 1) as Step);
    window.scrollTo(0, 0);
  }

  function onCheckCode() {
    const asked = code.trim().toUpperCase();
    start(async () => {
      const r = await checkInviteCode(asked);
      if (r.ok) {
        setCode(r.code);
        setCodeState({ ok: true, partner: r.partnerName, code: r.code, msg: `${r.partnerName} 촬영으로 확인됐어요. 실제 촬영 인증 배지가 붙어요.` });
      } else {
        setCodeState({ ok: false, msg: r.error, code: asked });
        setConsent(false);
      }
    });
  }

  function finish() {
    setErr("");
    start(async () => {
      const r = await createPictorial({
        id: draftId,
        template,
        title,
        subtitle,
        theme,
        period,
        pledge: pledge as true,
        visibility,
        inviteCode: codeState?.ok ? codeState.code : undefined,
        partnerConsent: codeState?.ok ? consent : false,
        seriesPrevId: prev?.id ?? null,
        blocks: cleanBlocks(blocks),
        photos: ready.map((p) => ({ id: p.id, width: p.width, height: p.height })),
      });
      if (!r.ok) {
        setErr(r.error);
        return;
      }
      done.current = true;
      router.push(`/me/p/${r.id}?created=${visibility}`);
    });
  }

  const codeChanged = codeState && codeState.code !== code.trim().toUpperCase();

  return (
    <>
      <div className="steps" role="progressbar" aria-valuemin={1} aria-valuemax={4} aria-valuenow={step} aria-label={`${step} / 4단계`}>
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className={i <= step ? "on" : ""} />
        ))}
      </div>

      <section>
        {step === 1 && (
          <>
            <h2 className="h2">템플릿 고르기</h2>
            <div className="tpls">
              {TEMPLATE_KEYS.map((k) => (
                <button key={k} type="button" className={`tpl ${template === k ? "on" : ""}`} aria-pressed={template === k} onClick={() => setTemplate(k)}>
                  <TemplateMini k={k} />
                  <b>{TEMPLATES[k][0]}</b>
                  <span>{TEMPLATES[k][1]}</span>
                </button>
              ))}
            </div>
            {prev && (
              <p className="note">
                「{prev.title}」의 후속 화보로 연결돼요.{prev.blocks.length ? " 이전 기록의 촬영일 수치를 시작 값으로 가져왔어요." : ""}
              </p>
            )}
          </>
        )}

        {step === 2 && (
          <>
            <h2 className="h2">사진 올리기</h2>
            <p className="small muted">3장부터 20장까지. 첫 장이 커버가 돼요. 화살표로 순서를 바꿀 수 있어요.</p>
            <div className="row">
              <label className="btn filebtn">
                내 사진 선택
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
            <p className="small muted">원본은 줄인 사진을 만든 뒤 바로 지우고, 화보에는 줄인 사진만 보여요. 위치 정보(EXIF)는 지워요.</p>
            {photos.length ? (
              <div className="uploads">
                {photos.map((x, i) => (
                  <div key={x.id} className={`up ${i === 0 ? "cover" : ""} ${x.status === "uploading" ? "busy" : ""} ${x.status === "error" ? "failed" : ""}`} title={x.error}>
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
            {photos.filter((p) => p.status === "error").map((p) => (
              <p key={p.id} className="err">
                {photos.indexOf(p) + 1}번 사진 · {p.error}
              </p>
            ))}
            <p className="small" style={{ fontVariantNumeric: "tabular-nums" }}>
              {ready.length} / {PHOTO_MAX}장{uploading ? ` · ${uploading}장 올리는 중` : ""}
            </p>
            <label className="check note" style={{ color: "var(--ink)" }}>
              <input type="checkbox" checked={pledge} onChange={(e) => { setPledge(e.target.checked); if (e.target.checked) setErr(""); }} />
              <span>
                <b>본인 서약</b>
                <br />
                {pledgeText(isAdmin)}
                {isAdmin && (
                  <>
                    <br />
                    <span className="small muted">{ADMIN_TEST_NOTE}</span>
                  </>
                )}
              </span>
            </label>
          </>
        )}

        {step === 3 && (
          <>
            <h2 className="h2">이야기 쓰기</h2>
            <label className="field">
              <span>커버 문구</span>
              <input type="text" value={title} onChange={(e) => { setTitle(e.target.value); if (err) setErr(""); }} placeholder="예: 마흔하나, 처음 들어본 바벨" maxLength={TITLE_MAX} />
            </label>
            <label className="field">
              <span>
                부제 <small>선택</small>
              </span>
              <input type="text" value={subtitle} onChange={(e) => setSubtitle(e.target.value)} placeholder="한 줄로 이 기록을 소개해요" maxLength={SUBTITLE_MAX} />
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
          </>
        )}

        {step === 4 && (
          <>
            <h2 className="h2">공개 설정</h2>
            <div className="stack">
              <b>
                촬영 스튜디오 초대코드 <span className="small muted">선택</span>
              </b>
              <div className="row" style={{ flexWrap: "nowrap" }}>
                <input
                  type="text"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="예: LUMEN-7K2Q"
                  autoCapitalize="characters"
                  aria-label="초대코드"
                  maxLength={32}
                />
                <button className="btn" type="button" onClick={onCheckCode} disabled={pending || !code.trim()} style={{ flex: "none" }}>
                  확인
                </button>
              </div>
              {codeState && !codeChanged && <p className={codeState.ok ? "okmsg" : "err"}>{codeState.msg}</p>}
              {codeChanged && <p className="small muted">코드를 바꿨어요. 다시 확인해 주세요.</p>}
              <span className="small muted">초대코드는 한 번만 쓸 수 있어요. 화보를 만들 때 사용 처리돼요.</span>
              {codeState?.ok && !codeChanged && (
                <div className="rcard">
                  <div className="row between" style={{ flexWrap: "nowrap" }}>
                    <span className="small">공개 승인 후 {codeState.partner} 페이지 갤러리에 노출하는 데 동의해요</span>
                    <label className="switch" aria-label="파트너 노출 동의">
                      <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
                      <i />
                    </label>
                  </div>
                </div>
              )}
            </div>
            <div className="stack">
              <b>공개 범위</b>
              {(
                [
                  ["private", "비공개", "나만 봐요. 나중에 언제든 바꿀 수 있어요."],
                  ["link", "링크 공유", "링크를 받은 사람만 봐요. 만료일과 비밀번호를 걸 수 있어요."],
                  ["public", "공개 신청", "운영자 심사를 통과하면 둘러보기와 테마에 노출돼요."],
                ] as [Visibility, string, string][]
              ).map(([v, l, desc]) => (
                <button key={v} type="button" className={`opt ${visibility === v ? "on" : ""}`} aria-pressed={visibility === v} onClick={() => setVisibility(v)}>
                  <span className="dot" />
                  <span>
                    <b>{l}</b>
                    <span>{desc}</span>
                  </span>
                </button>
              ))}
            </div>
          </>
        )}
      </section>

      {err && (
        <p className="err" role="alert">
          {err}
        </p>
      )}
      <div className="row between">
        {step > 1 ? (
          <button className="btn" type="button" onClick={prevStep} disabled={pending}>
            이전
          </button>
        ) : (
          <span />
        )}
        {step < 4 ? (
          <button className="btn primary" type="button" onClick={nextStep}>
            다음
          </button>
        ) : (
          <button className="btn primary" type="button" onClick={finish} disabled={pending || (!!codeState?.ok && !!codeChanged)}>
            {pending ? "만드는 중…" : "화보 만들기"}
          </button>
        )}
      </div>
    </>
  );
}

function TemplateMini({ k }: { k: Template }) {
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
