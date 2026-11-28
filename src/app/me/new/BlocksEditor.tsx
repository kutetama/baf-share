"use client";
import { useState } from "react";
import {
  BLOCK_LABEL,
  BLOCK_TYPES,
  emptyBlock,
  LIMITS,
  METRIC_SUGGESTIONS,
  QUESTION_PRESETS,
  type Block,
} from "@/lib/blocks";

type Props = { blocks: Block[]; onChange: (b: Block[]) => void };

/** 프로토타입 v2 blocksEditor(): 블록 추가·빼기·순서 바꾸기, 블록별 입력 */
export function BlocksEditor({ blocks, onChange }: Props) {
  const set = (bi: number, b: Block) => onChange(blocks.map((x, i) => (i === bi ? b : x)));
  const move = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= blocks.length) return;
    const a = [...blocks];
    [a[i], a[j]] = [a[j], a[i]];
    onChange(a);
  };
  const remove = (i: number) => onChange(blocks.filter((_, k) => k !== i));

  return (
    <div className="stack">
      <div className="stack" style={{ gap: 2 }}>
        <b>이야기 블록</b>
        <span className="small muted">전부 선택이에요. 넣고 싶은 것만, 원하는 순서로 넣으세요. 블록 하나가 화보 한 페이지가 돼요.</span>
      </div>
      {blocks.length ? (
        blocks.map((b, bi) => (
          <div className="rcard" key={bi}>
            <div className="row between">
              <b>{BLOCK_LABEL[b.type][0]}</b>
              <div className="row" style={{ gap: 2 }}>
                <button type="button" className="iconbtn" onClick={() => move(bi, -1)} aria-label="위로" disabled={bi === 0}>
                  ↑
                </button>
                <button type="button" className="iconbtn" onClick={() => move(bi, 1)} aria-label="아래로" disabled={bi === blocks.length - 1}>
                  ↓
                </button>
                <button type="button" className="iconbtn" onClick={() => remove(bi)} aria-label="블록 빼기">
                  ×
                </button>
              </div>
            </div>
            <BlockFields b={b} onChange={(nb) => set(bi, nb)} />
          </div>
        ))
      ) : (
        <div className="empty">아직 블록이 없어요. 사진만으로 만들어도 괜찮아요.</div>
      )}
      <div className="stack" style={{ gap: 6 }}>
        <span className="small" style={{ fontWeight: 500 }}>
          블록 추가
        </span>
        <div className="addblocks">
          {BLOCK_TYPES.map((k) => (
            <button
              key={k}
              type="button"
              className="tpl"
              onClick={() => onChange([...blocks, emptyBlock(k)])}
              disabled={blocks.length >= LIMITS.blocks}
            >
              <b>+ {BLOCK_LABEL[k][0]}</b>
              <span>{BLOCK_LABEL[k][1]}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function BlockFields({ b, onChange }: { b: Block; onChange: (b: Block) => void }) {
  const [customQ, setCustomQ] = useState("");
  switch (b.type) {
    case "metrics": {
      const setRow = (ri: number, k: "label" | "before" | "after", v: string) =>
        onChange({ ...b, rows: b.rows.map((r, i) => (i === ri ? { ...r, [k]: v } : r)) });
      const addRow = (label: string) => {
        const empty = b.rows.findIndex((r) => !r.label.trim() && !r.before && !r.after);
        if (empty >= 0 && label) setRow(empty, "label", label);
        else if (b.rows.length < LIMITS.metricRows) onChange({ ...b, rows: [...b.rows, { label, before: "", after: "" }] });
      };
      return (
        <>
          <div className="mrow small muted">
            <span>항목</span>
            <span>시작</span>
            <span>촬영일</span>
            <span />
          </div>
          {b.rows.map((m, ri) => (
            <div className="mrow" key={ri}>
              <input type="text" value={m.label} onChange={(e) => setRow(ri, "label", e.target.value)} placeholder="항목" aria-label="항목" maxLength={LIMITS.label} />
              <input type="text" value={m.before} onChange={(e) => setRow(ri, "before", e.target.value)} placeholder="시작" aria-label="시작" maxLength={LIMITS.value} />
              <input type="text" value={m.after} onChange={(e) => setRow(ri, "after", e.target.value)} placeholder="촬영일" aria-label="촬영일" maxLength={LIMITS.value} />
              <button type="button" className="iconbtn" onClick={() => onChange({ ...b, rows: b.rows.filter((_, i) => i !== ri) })} aria-label="기록 빼기">
                ×
              </button>
            </div>
          ))}
          <div className="chips" style={{ flexWrap: "wrap" }}>
            {METRIC_SUGGESTIONS.map((l) => (
              <button key={l} type="button" className="chip" onClick={() => addRow(l)}>
                + {l}
              </button>
            ))}
            <button type="button" className="chip" onClick={() => addRow("")}>
              + 직접 입력
            </button>
          </div>
          <span className="small muted">어떤 기록이든 괜찮아요. 수치는 본인 기록으로만 보이고 비교에 쓰이지 않아요.</span>
        </>
      );
    }
    case "log":
      return (
        <textarea
          value={b.text}
          onChange={(e) => onChange({ ...b, text: e.target.value })}
          placeholder={"한 줄에 하나씩\n주 4회 근력, 주 2회 걷기"}
          aria-label="운동 기록"
          maxLength={LIMITS.logText}
        />
      );
    case "qa": {
      const toggle = (q: string) => {
        const i = b.items.findIndex((x) => x.q === q);
        if (i >= 0) onChange({ ...b, items: b.items.filter((_, k) => k !== i) });
        else if (b.items.length < LIMITS.qaItems) onChange({ ...b, items: [...b.items, { q, a: "" }] });
      };
      const add = () => {
        const q = customQ.trim();
        if (!q || b.items.length >= LIMITS.qaItems) return;
        onChange({ ...b, items: [...b.items, { q, a: "" }] });
        setCustomQ("");
      };
      const full = b.items.length >= LIMITS.qaItems;
      const setItem = (qi: number, k: "q" | "a", v: string) =>
        onChange({ ...b, items: b.items.map((x, i) => (i === qi ? { ...x, [k]: v } : x)) });
      return (
        <>
          <div className="chips" style={{ flexWrap: "wrap" }}>
            {QUESTION_PRESETS.map((q) => {
              const on = b.items.some((x) => x.q === q);
              return (
                <button
                  key={q}
                  type="button"
                  className={`chip ${on ? "on" : ""}`}
                  aria-pressed={on}
                  onClick={() => toggle(q)}
                  disabled={!on && full}
                >
                  {q}
                </button>
              );
            })}
          </div>
          <div className="row" style={{ flexWrap: "nowrap" }}>
            <input
              type="text"
              value={customQ}
              onChange={(e) => setCustomQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  add();
                }
              }}
              placeholder="질문 직접 쓰기"
              aria-label="직접 쓴 질문"
              maxLength={LIMITS.question}
            />
            <button type="button" className="btn sm" onClick={add} style={{ flex: "none" }} disabled={full}>
              추가
            </button>
          </div>
          {full && <span className="small muted">질문은 {LIMITS.qaItems}개까지 넣을 수 있어요.</span>}
          {b.items.map((x, qi) => (
            <div className="qa-item" key={qi}>
              <div className="row" style={{ flexWrap: "nowrap" }}>
                <input type="text" value={x.q} onChange={(e) => setItem(qi, "q", e.target.value)} aria-label="질문" maxLength={LIMITS.question} />
                <button type="button" className="iconbtn" onClick={() => onChange({ ...b, items: b.items.filter((_, i) => i !== qi) })} aria-label="질문 빼기">
                  ×
                </button>
              </div>
              <textarea value={x.a} onChange={(e) => setItem(qi, "a", e.target.value)} placeholder="답을 적어주세요" aria-label="답" maxLength={LIMITS.answer} />
            </div>
          ))}
        </>
      );
    }
    case "text":
      return (
        <>
          <input type="text" value={b.title} onChange={(e) => onChange({ ...b, title: e.target.value })} placeholder="제목 (선택)" aria-label="제목" maxLength={LIMITS.textTitle} />
          <textarea value={b.body} onChange={(e) => onChange({ ...b, body: e.target.value })} placeholder="쓰고 싶은 이야기를 자유롭게" aria-label="본문" maxLength={LIMITS.textBody} />
        </>
      );
    case "quote":
      return (
        <textarea
          value={b.body}
          onChange={(e) => onChange({ ...b, body: e.target.value })}
          placeholder="화보 한 페이지에 크게 들어갈 한 문장"
          aria-label="인용 문장"
          maxLength={LIMITS.quote}
        />
      );
  }
}
