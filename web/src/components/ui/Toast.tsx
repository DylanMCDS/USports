"use client";

import clsx from "clsx";
import { AnimatePresence, motion } from "framer-motion";
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { EASE, useReducedMotionPref } from "./useReducedMotion";

export type ToastTone = "info" | "ok" | "warn" | "bad";
export type ToastInput = { message: string; tone?: ToastTone; actionLabel?: string; onAction?: () => void; duration?: number };
type Item = ToastInput & { id: number };

const ICON: Record<ToastTone, { d: string; cls: string }> = {
  info: { d: "M12 8v.01M12 12v5", cls: "bg-text-2 text-bg" },
  ok: { d: "M7 12.5l3.5 3.5L17 9", cls: "bg-ok text-ok-ink" },
  warn: { d: "M12 7v6M12 17v.01", cls: "bg-warn text-warn-ink" },
  bad: { d: "M8 8l8 8M16 8l-8 8", cls: "bg-bad text-bad-ink" },
};

/** Visual only. Pass `live` to expose it to screen readers. */
export function ToastView({
  message, tone = "info", actionLabel, onAction, onDismiss,
}: ToastInput & { onDismiss?: () => void }) {
  const ic = ICON[tone];
  return (
    <div
      className="pointer-events-auto flex w-full max-w-[440px] items-center gap-3 rounded-tile border border-line bg-surface py-2 pl-3 pr-2 shadow-lift"
    >
      <span className={clsx("grid h-7 w-7 shrink-0 place-items-center rounded-full", ic.cls)} aria-hidden>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
          <path d={ic.d} />
        </svg>
      </span>
      <span className="min-w-0 flex-1 py-1 text-body font-medium">{message}</span>
      {actionLabel && (
        <button type="button" onClick={onAction} className="min-h-11 rounded-control px-3 font-bold text-text underline decoration-text-2 underline-offset-4 hover:bg-line">
          {actionLabel}
        </button>
      )}
      {onDismiss && (
        <button type="button" onClick={onDismiss} aria-label="Descartar aviso" className="grid h-11 w-11 place-items-center rounded-control text-text-2 hover:bg-line hover:text-text">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden>
            <path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </button>
      )}
    </div>
  );
}

const Ctx = createContext<(t: ToastInput) => void>(() => {});
export const useToast = () => useContext(Ctx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Item[]>([]);
  const seq = useRef(0);
  const reduced = useReducedMotionPref();

  const dismiss = useCallback((id: number) => setItems((l) => l.filter((t) => t.id !== id)), []);
  const push = useCallback(
    (t: ToastInput) => {
      const id = ++seq.current;
      setItems((l) => [...l.slice(-2), { ...t, id }]);
      setTimeout(() => dismiss(id), t.duration ?? 4000);
    },
    [dismiss],
  );
  const value = useMemo(() => push, [push]);

  return (
    <Ctx.Provider value={value}>
      {children}
      {/* persistent live region: mounted once so screen readers announce every toast */}
      <div
        role="status"
        aria-live="polite"
        aria-atomic="false"
        className="pointer-events-none fixed inset-x-0 bottom-0 z-[60] flex flex-col items-center gap-2 px-4 pb-[max(16px,env(safe-area-inset-bottom))]"
      >
        <AnimatePresence initial={false}>
          {items.map((t) => (
            <motion.div
              key={t.id}
              layout={!reduced}
              initial={reduced ? { opacity: 0 } : { opacity: 0, y: 24, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, transition: { duration: 0.16 } }}
              transition={{ duration: 0.32, ease: EASE }}
              className="flex w-full justify-center"
            >
              <ToastView {...t} onDismiss={() => dismiss(t.id)} />
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </Ctx.Provider>
  );
}
