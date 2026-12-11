"use client";

import clsx from "clsx";
import Link from "next/link";
import type { ReactNode } from "react";

export type StepHeaderProps = {
  /** 1-based current step. */
  step: number;
  total: number;
  title?: string;
  /** Provide one of these to render the back button. */
  onBack?: () => void;
  backHref?: string;
  /** Right slot, e.g. a "Saltar" ghost button. */
  right?: ReactNode;
  className?: string;
};

function Chevron() {
  return (
    <svg width="22" height="22" viewBox="0 0 22 22" fill="none" aria-hidden>
      <path d="M13.5 5l-6 6 6 6" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const BTN =
  "grid h-11 w-11 place-items-center rounded-full text-text transition-colors duration-[160ms] hover:bg-surface active:bg-line";

export function StepHeader({ step, total, title, onBack, backHref, right, className }: StepHeaderProps) {
  return (
    <header className={clsx("grid h-14 grid-cols-[1fr_auto_1fr] items-center gap-2", className)}>
      <div className="flex justify-start">
        {backHref ? (
          <Link href={backHref} className={BTN} aria-label="Volver">
            <Chevron />
          </Link>
        ) : onBack ? (
          <button type="button" onClick={onBack} className={BTN} aria-label="Volver">
            <Chevron />
          </button>
        ) : null}
      </div>
      <div className="flex flex-col items-center gap-2">
        {title && <span className="text-body font-bold leading-none">{title}</span>}
        <ol className="flex items-center gap-2" aria-label={`Paso ${step} de ${total}`}>
          {Array.from({ length: total }, (_, i) => (
            <li
              key={i}
              aria-current={i + 1 === step ? "step" : undefined}
              className={clsx(
                "h-1.5 rounded-full transition-[width,background-color] duration-[320ms] ease-[cubic-bezier(.2,.8,.2,1)]",
                i + 1 === step ? "w-7 bg-text" : i + 1 < step ? "w-1.5 bg-text-2" : "w-1.5 bg-line-strong",
              )}
            />
          ))}
        </ol>
      </div>
      <div className="flex justify-end">{right}</div>
    </header>
  );
}
