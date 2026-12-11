import clsx from "clsx";
import type { ReactNode } from "react";

export type BadgeProps = {
  tone?: "neutral" | "accent" | "ok" | "warn" | "bad";
  /** solid = filled with the state color; soft = hairline with a state dot. */
  solid?: boolean;
  children: ReactNode;
  className?: string;
};

const SOLID = {
  neutral: "bg-line text-text",
  accent: "bg-accent text-accent-ink",
  ok: "bg-ok text-ok-ink",
  warn: "bg-warn text-warn-ink",
  bad: "bg-bad text-bad-ink",
} as const;

const DOT = { neutral: "bg-text-2", accent: "bg-accent", ok: "bg-ok", warn: "bg-warn", bad: "bg-bad" } as const;

export function Badge({ tone = "neutral", solid, children, className }: BadgeProps) {
  return (
    <span
      className={clsx(
        "inline-flex min-h-7 items-center gap-2 rounded-full px-3 text-caption font-bold",
        solid ? SOLID[tone] : "border border-line bg-surface text-text",
        className,
      )}
    >
      {!solid && <span className={clsx("h-2 w-2 rounded-full", DOT[tone])} aria-hidden />}
      {children}
    </span>
  );
}
