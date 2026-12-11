"use client";

import clsx from "clsx";
import { AnimatePresence, motion, useDragControls } from "framer-motion";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { EASE, useReducedMotionPref } from "./useReducedMotion";

export type SheetProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  /** Sticky area under the content, usually the primary button. */
  footer?: ReactNode;
  /** false: no close button, Esc, backdrop click or drag (blocking steps). */
  dismissible?: boolean;
};

export function Sheet({ open, onClose, title, children, footer, dismissible = true }: SheetProps) {
  const titleId = useId();
  const reduced = useReducedMotionPref();
  const drag = useDragControls();
  const panel = useRef<HTMLDivElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const canClose = dismissible;
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; });

  useEffect(() => {
    if (!open) return;
    const prevFocus = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    (closeBtn.current ?? panel.current)?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && canClose) onCloseRef.current();
      if (e.key === "Tab" && panel.current) {
        const f = panel.current.querySelectorAll<HTMLElement>('button,[href],input,select,textarea,[tabindex]:not([tabindex="-1"])');
        if (!f.length) return;
        const first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
      prevFocus?.focus();
    };
  }, [open, canClose]);

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center">
          <motion.div
            className="absolute inset-0 bg-bg/70 backdrop-blur-[2px]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.32, ease: EASE }}
            onClick={canClose ? onClose : undefined}
            aria-hidden
          />
          <motion.div
            ref={panel}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            tabIndex={-1}
            className="relative flex max-h-[88dvh] outline-none w-full max-w-[560px] flex-col rounded-t-sheet border border-b-0 border-line bg-surface shadow-lift md:mb-6 md:rounded-sheet md:border-b"
            initial={reduced ? { opacity: 0 } : { y: "100%" }}
            animate={reduced ? { opacity: 1 } : { y: 0 }}
            exit={reduced ? { opacity: 0 } : { y: "100%" }}
            transition={{ duration: 0.32, ease: EASE }}
            drag={reduced || !canClose ? false : "y"}
            dragControls={drag}
            dragListener={false}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.5 }}
            onDragEnd={(_, i) => { if (canClose && (i.offset.y > 110 || i.velocity.y > 600)) onClose(); }}
          >
            <div className="flex touch-none justify-center pb-1 pt-3" onPointerDown={(e) => drag.start(e)}>
              <span className="h-1 w-10 rounded-full bg-line-strong" aria-hidden />
            </div>
            <div className="flex items-center justify-between gap-4 px-6 pb-2 pt-2">
              <h2 id={titleId} className="num text-title font-extrabold uppercase">{title}</h2>
              {canClose && (
              <button
                ref={closeBtn}
                type="button"
                onClick={onClose}
                aria-label="Cerrar"
                className="-mr-2 grid h-11 w-11 place-items-center rounded-full text-text-2 hover:bg-line hover:text-text"
              >
                <svg width="18" height="18" viewBox="0 0 16 16" fill="none" aria-hidden>
                  <path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                </svg>
              </button>
              )}
            </div>
            <div className={clsx("overflow-y-auto px-6 pt-2", footer ? "pb-4" : "pb-[max(24px,env(safe-area-inset-bottom))]")}>{children}</div>
            {footer && (
              <div className="border-t border-line px-6 pb-[max(16px,env(safe-area-inset-bottom))] pt-4">{footer}</div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
