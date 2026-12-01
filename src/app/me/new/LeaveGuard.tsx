"use client";
// 사진을 올리는 동안 화면을 떠나지 않게 막는다.
// - 화면 안 이동(아래 탭·상단 링크·모든 <a>, 로그아웃 같은 폼 제출): 클릭을 가로채 확인 창을 띄운다.
//   window 캡처 단계에서 먼저 받아 Next <Link> 의 onClick 까지 가지 않게 막는다.
// - 브라우저 뒤로가기: 같은 주소의 기록을 하나 더 쌓아 두고, 뒤로가면(popstate) 확인 창을 띄운다.
// - 새로고침·창 닫기: beforeunload (브라우저 기본 경고). 이때 끝까지 못 올린 사진은 onUnload 로 치운다.
// 확인 창은 <dialog>.showModal() 로 띄워 아래 탭 등 나머지 화면이 눌리지 않는다(top layer + inert).
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

type Options = {
  /** 막을지 (올리는 중) */
  active: boolean;
  /** 사용자가 '나가기'를 골랐을 때, 이동 직전에 부른다 */
  onLeave: () => void;
  /** 새로고침·창 닫기로 실제로 떠날 때 (pagehide) */
  onUnload?: () => void;
};

export function useLeaveGuard({ active, onLeave, onUnload }: Options) {
  const router = useRouter();
  const [pending, setPending] = useState<(() => void) | null>(null);
  const allow = useRef(false); // '나가기'를 고른 뒤로는 더 막지 않는다
  const sentinel = useRef(false); // 뒤로가기용으로 쌓아 둔 기록이 맨 위에 있는지
  const cb = useRef({ onLeave, onUnload });
  useEffect(() => {
    cb.current = { onLeave, onUnload };
  });

  const ask = (go: () => void) => setPending(() => go);

  // 링크·폼 가로채기
  useEffect(() => {
    if (!active) return;
    const onClick = (e: MouseEvent) => {
      if (allow.current || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
      const url = new URL(a.href, window.location.href);
      const here = window.location;
      if (url.origin === here.origin && url.pathname === here.pathname && url.search === here.search) return; // 같은 화면 안 #앵커
      e.preventDefault();
      e.stopPropagation();
      ask(() =>
        url.origin === here.origin ? router.push(url.pathname + url.search + url.hash) : window.location.assign(url.href),
      );
    };
    const onSubmit = (e: SubmitEvent) => {
      if (allow.current) return;
      const form = e.target as HTMLFormElement;
      e.preventDefault();
      e.stopPropagation();
      const by = e.submitter;
      ask(() => form.requestSubmit(by instanceof HTMLElement && by.closest("form") === form ? by : undefined));
    };
    window.addEventListener("click", onClick, true);
    window.addEventListener("submit", onSubmit, true);
    return () => {
      window.removeEventListener("click", onClick, true);
      window.removeEventListener("submit", onSubmit, true);
    };
  }, [active, router]);

  // 새로고침·창 닫기
  useEffect(() => {
    if (!active) return;
    const onBefore = (e: BeforeUnloadEvent) => {
      if (allow.current) return;
      e.preventDefault();
      e.returnValue = ""; // 예전 Safari·Chrome
    };
    const onHide = (e: PageTransitionEvent) => {
      if (!e.persisted) cb.current.onUnload?.();
    };
    window.addEventListener("beforeunload", onBefore);
    window.addEventListener("pagehide", onHide);
    return () => {
      window.removeEventListener("beforeunload", onBefore);
      window.removeEventListener("pagehide", onHide);
    };
  }, [active]);

  // 뒤로가기: 같은 주소 기록을 하나 쌓고, 뒤로가면 그 기록이 빠지면서 popstate 가 온다
  useEffect(() => {
    if (!active) return;
    if (!sentinel.current) {
      window.history.pushState({ bafUploadGuard: true }, "");
      sentinel.current = true;
    }
    const onPop = () => {
      if (allow.current) return;
      sentinel.current = false;
      ask(() => window.history.back());
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [active]);

  // 다 올렸으면 쌓아 둔 기록을 걷어서 뒤로가기 한 번에 원래대로 나가게 한다.
  // (이 popstate 는 위 리스너가 이미 빠진 뒤라 확인 창을 띄우지 않는다.
  //  언마운트 때는 하지 않는다: 이미 다른 화면으로 옮겨 간 뒤라 뒤로 가 버린다)
  const wasActive = useRef(active);
  useEffect(() => {
    if (wasActive.current && !active && sentinel.current && !allow.current) {
      sentinel.current = false;
      window.history.back();
    }
    wasActive.current = active;
  }, [active]);

  function stay() {
    setPending(null);
    if (active && !sentinel.current && !allow.current) {
      window.history.pushState({ bafUploadGuard: true }, "");
      sentinel.current = true;
    }
  }
  function leave() {
    const go = pending;
    setPending(null);
    allow.current = true;
    cb.current.onLeave();
    go?.();
  }

  // 고르기 전에 올리기가 끝나면 창을 닫고 그대로 머문다 (잃을 사진이 없으니 다시 누르면 바로 이동)
  useEffect(() => {
    if (!active && pending && !allow.current) setPending(null);
  }, [active, pending]);

  return { open: !!pending, stay, leave };
}

export function LeaveDialog({
  open,
  onStay,
  onLeave,
  title = "사진을 올리는 중이에요",
  desc = "나가면 올리던 사진이 사라져요. 나갈까요?",
  note = "다 올린 사진은 남아 있어서 다음에 이어서 만들 수 있어요.",
}: {
  open: boolean;
  onStay: () => void;
  onLeave: () => void;
  title?: string;
  desc?: string;
  note?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      className="confirm"
      aria-labelledby="leave-title"
      aria-describedby="leave-desc"
      onCancel={(e) => {
        e.preventDefault(); // Esc = 계속 올리기
        onStay();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onStay(); // 바깥(어두운 곳)을 누르면 계속 올리기
      }}
    >
      <div className="in">
        <b id="leave-title">{title}</b>
        <p id="leave-desc">{desc}</p>
        <p className="small muted">{note}</p>
        <div className="row">
          <button className="btn primary" type="button" onClick={onStay} autoFocus>
            계속 올리기
          </button>
          <button className="btn" type="button" onClick={onLeave}>
            나가기
          </button>
        </div>
      </div>
    </dialog>
  );
}
