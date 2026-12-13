"use client";
import { useRef } from "react";
import { BODIES } from "@/lib/contracts";
import type { Body } from "./bodies";

const LABEL: Record<Body, string> = { blocky: "Bloques", round: "Redondo" };

export interface BodyChoiceProps {
  value: Body;
  onChange: (body: Body) => void;
  disabled?: boolean;
  className?: string;
}

/** Selector de cuerpo (segmented control de dos opciones, 44 px). Flechas cambian de opción; `aria-pressed` marca la activa. */
export default function BodyChoice({ value, onChange, disabled, className }: BodyChoiceProps) {
  const refs = useRef<Partial<Record<Body, HTMLButtonElement | null>>>({});
  const move = (dir: 1 | -1) => {
    const next = BODIES[(BODIES.indexOf(value) + dir + BODIES.length) % BODIES.length];
    onChange(next);
    refs.current[next]?.focus();
  };
  return (
    <div
      role="group"
      aria-label="Cuerpo del avatar"
      data-testid="body-choice"
      className={`inline-flex gap-1 rounded-control border border-line-strong bg-surface p-1 ${className ?? ""}`}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight" || e.key === "ArrowDown") {
          e.preventDefault();
          move(1);
        }
        if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
          e.preventDefault();
          move(-1);
        }
      }}
    >
      {BODIES.map((b) => (
        <button
          key={b}
          ref={(el) => {
            refs.current[b] = el;
          }}
          type="button"
          disabled={disabled}
          aria-pressed={b === value}
          data-body={b}
          onClick={() => onChange(b)}
          className={`min-h-11 min-w-28 rounded-control focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent px-5 text-body font-bold disabled:cursor-not-allowed disabled:opacity-60 transition-colors duration-150 ${
            b === value ? "bg-text text-bg" : "text-text hover:bg-line"
          }`}
        >
          {LABEL[b]}
        </button>
      ))}
    </div>
  );
}
