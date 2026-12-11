"use client";

import clsx from "clsx";
import { animate, useInView } from "framer-motion";
import { useEffect, useLayoutEffect, useRef } from "react";
import { EASE, useReducedMotionPref } from "./useReducedMotion";

export type Delta = { value: string; dir: "up" | "down" | "flat" };

export type StatTileProps = {
  /** Number (counts up once in view) or ready-made string. */
  value: number | string;
  unit?: string;
  label: string;
  decimals?: number;
  delta?: Delta;
  /** Small honest note, e.g. "estimado por visión". */
  note?: string;
  /** Larger display figure for hero stats. */
  size?: "md" | "lg";
  className?: string;
  "data-testid"?: string;
};

function useCountUp(target: number, decimals: number, enabled: boolean) {
  const reduced = useReducedMotionPref();
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, margin: "0px 0px -10% 0px" });
  const live = enabled && !reduced;

  // Park the figure at 0 (DOM only) until it enters the viewport, then count up once.
  useLayoutEffect(() => {
    if (live && !inView && ref.current) ref.current.textContent = (0).toFixed(decimals);
  }, [live, inView, decimals]);

  useEffect(() => {
    if (!live || !inView) return;
    const c = animate(0, target, {
      duration: 0.6,
      ease: EASE,
      onUpdate: (v) => { if (ref.current) ref.current.textContent = v.toFixed(decimals); },
      onComplete: () => { if (ref.current) ref.current.textContent = target.toFixed(decimals); },
    });
    return () => c.stop();
  }, [live, inView, target, decimals]);

  return { ref, text: target.toFixed(decimals) };
}

const DELTA_TONE = { up: "text-ok", down: "text-bad", flat: "text-text-2" } as const;
const DELTA_ICON = { up: "M3 9l4-5 4 5", down: "M3 5l4 5 4-5", flat: "M3 7h8" } as const;

export function StatTile({ value, unit, label, decimals = 0, delta, note, size = "md", className, ...rest }: StatTileProps) {
  const isNum = typeof value === "number";
  const { ref, text } = useCountUp(isNum ? value : 0, decimals, isNum);
  return (
    <div
      data-testid={rest["data-testid"]}
      className={clsx("flex flex-col gap-2 rounded-tile bg-surface p-4", size === "lg" && "p-6", className)}
    >
      <span className="text-caption font-medium text-text-2">{label}</span>
      <div className="flex items-baseline gap-2">
        <span
          ref={ref}
          data-testid="stat-value"
          className={clsx("num font-extrabold text-text", size === "lg" ? "text-hero md:text-mega" : "text-h1")}
        >
          {isNum ? text : value}
        </span>
        {unit && (
          <span className={clsx("font-medium text-text-2", size === "lg" ? "text-lead" : "text-body")}>{unit}</span>
        )}
      </div>
      {(delta || note) && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption">
          {delta && (
            <span className={clsx("inline-flex items-center gap-1 font-bold", DELTA_TONE[delta.dir])}>
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden>
                <path d={DELTA_ICON[delta.dir]} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span className="num text-[14px]">{delta.value}</span>
              <span className="sr-only">{delta.dir === "up" ? "sube" : delta.dir === "down" ? "baja" : "igual"}</span>
            </span>
          )}
          {note && <span className="text-text-2">{note}</span>}
        </div>
      )}
    </div>
  );
}
