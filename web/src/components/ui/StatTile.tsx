"use client";

import clsx from "clsx";
import { animate, useInView } from "framer-motion";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { EASE, useReducedMotionPref } from "./useReducedMotion";

export type Delta = { value: string; dir: "up" | "down" | "flat" };

export type StatTileProps = {
  /** Number or ready-made string. Numbers count up once when they enter the viewport. */
  value: number | string;
  unit?: string;
  label: string;
  decimals?: number;
  delta?: Delta;
  /** Small honest note, e.g. "estimado por visión". */
  note?: string;
  /** Larger display figure for hero stats. */
  size?: "md" | "lg";
  /** Live data: no count-up; every new value tweens smoothly from the previous one. */
  live?: boolean;
  className?: string;
  "data-testid"?: string;
};

function useFigure(target: number, decimals: number, enabled: boolean, live: boolean) {
  const reduced = useReducedMotionPref();
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, margin: "0px 0px -10% 0px" });
  const shown = useRef(target);
  const countUp = enabled && !live && !reduced;

  const write = useCallback(
    (v: number) => {
      shown.current = v;
      if (ref.current) ref.current.textContent = v.toFixed(decimals);
    },
    [decimals],
  );

  // Static figure (reduced motion, or before/without a count-up): always show the real value.
  useLayoutEffect(() => {
    if (enabled && !live && !countUp) write(target);
  }, [enabled, live, countUp, target, write]);

  // Once-only count-up: park at 0 (DOM only) until in view, then animate.
  useLayoutEffect(() => {
    if (countUp && !inView) write(0);
  }, [countUp, inView, write]);

  useEffect(() => {
    if (!countUp || !inView) return;
    const c = animate(0, target, { duration: 0.6, ease: EASE, onUpdate: write, onComplete: () => write(target) });
    return () => c.stop();
  }, [countUp, inView, target, write]);

  // Live: tween from whatever is on screen to the new value.
  useEffect(() => {
    if (!enabled || !live) return;
    if (reduced) { write(target); return; }
    const c = animate(shown.current, target, { duration: 0.4, ease: EASE, onUpdate: write, onComplete: () => write(target) });
    return () => c.stop();
  }, [enabled, live, reduced, target, write]);

  return { ref, text: target.toFixed(decimals) };
}

const DELTA_TONE = { up: "text-ok", down: "text-bad", flat: "text-text-2" } as const;
const DELTA_ICON = { up: "M3 9l4-5 4 5", down: "M3 5l4 5 4-5", flat: "M3 7h8" } as const;

export function StatTile({ value, unit, label, decimals = 0, delta, note, size = "md", live = false, className, ...rest }: StatTileProps) {
  const isNum = typeof value === "number";
  const { ref, text } = useFigure(isNum ? value : 0, decimals, isNum, live);
  // Numbers are written to the DOM by the tween; React only renders the first value.
  const [first] = useState(text);
  return (
    <div
      data-testid={rest["data-testid"]}
      className={clsx("flex flex-col gap-2 rounded-tile bg-surface p-4", size === "lg" && "p-6", className)}
    >
      <span className="text-caption font-medium text-text-2">{label}</span>
      {/* figure in display face; the unit is 50% of it, in the body face */}
      <div className={clsx("num flex items-baseline gap-2 font-extrabold text-text", size === "lg" ? "text-hero md:text-mega" : "text-h1")}>
        <span ref={ref} data-testid="stat-value">{isNum ? first : value}</span>
        {unit && <span className="font-body text-[0.5em] font-medium leading-none text-text-2">{unit}</span>}
      </div>
      {(delta || note) && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption">
          {delta && (
            <span className={clsx("inline-flex items-center gap-1 font-bold", DELTA_TONE[delta.dir])}>
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden>
                <path d={DELTA_ICON[delta.dir]} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span className="num text-body">{delta.value}</span>
              <span className="sr-only">{delta.dir === "up" ? "sube" : delta.dir === "down" ? "baja" : "igual"}</span>
            </span>
          )}
          {note && <span className="text-text-2">{note}</span>}
        </div>
      )}
    </div>
  );
}
