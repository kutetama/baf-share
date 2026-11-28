"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";

const Ctx = createContext<(msg: string) => void>(() => {});

export function ToastProvider({ children, initial }: { children: React.ReactNode; initial?: string }) {
  const [msg, setMsg] = useState<string | null>(initial ?? null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const show = useCallback((m: string) => {
    setMsg(m);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setMsg(null), 2800);
  }, []);
  useEffect(() => {
    if (initial) timer.current = setTimeout(() => setMsg(null), 2800);
    return () => clearTimeout(timer.current);
  }, [initial]);
  return (
    <Ctx value={show}>
      {children}
      <div className="toast" role="status" aria-live="polite" hidden={!msg}>
        {msg}
      </div>
    </Ctx>
  );
}

export const useToast = () => useContext(Ctx);
