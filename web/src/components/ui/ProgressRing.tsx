"use client";

import clsx from "clsx";
import type { ReactNode } from "react";

export type ProgressRingProps = {
  /** 0-100. Omit for an indeterminate ring. */
  value?: number;
  size?: number;
  stroke?: number;
  /** Center content (big figure or short label). */
  children?: ReactNode;
  /** Accessible name, e.g. "Analizando tu partido". */
  label: string;
  className?: string;
};

export function ProgressRing({ value, size = 120, stroke = 8, children, label, className }: ProgressRingProps) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const determinate = typeof value === "number";
  const pct = determinate ? Math.min(100, Math.max(0, value)) : 28;
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={determinate ? Math.round(pct) : undefined}
      className={clsx("relative inline-grid place-items-center", className)}
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className={clsx("-rotate-90", !determinate && "ring-spin")} aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--line)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--accent)"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - pct / 100)}
          style={{ transition: "stroke-dashoffset 600ms cubic-bezier(.2,.8,.2,1)" }}
        />
      </svg>
      {children !== undefined && (
        <div className="absolute inset-0 grid place-items-center text-center">{children}</div>
      )}
    </div>
  );
}
