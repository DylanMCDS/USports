"use client";
import { motion } from "framer-motion";
import { EASE, useReducedMotionPref } from "@/components/ui/useReducedMotion";

/** Duración del mini revelado del avatar que llega (DESIGN: reveal 600-3000 ms; aquí 1.5 s). */
export const REVEAL_S = 1.5;

export interface ArrivalProps {
  code: string;
  name?: string | null;
  avatarUrl?: string | null;
}

/** «Llegó Valeria»: el avatar entra con un revelado de 1.5 s y su nombre reemplaza al del invitado. */
export function ArrivalCard({ code, name, avatarUrl }: ArrivalProps) {
  const reduced = useReducedMotionPref();
  const who = name?.trim() || code;
  return (
    <div
      data-testid="tv-arrival"
      role="status"
      aria-live="polite"
      className="flex items-center gap-6 rounded-tile border border-line bg-surface px-8 py-5 shadow-[var(--shadow)]"
    >
      <motion.div
        aria-hidden
        className="relative h-[120px] w-[120px] shrink-0 overflow-hidden rounded-full bg-bg ring-4 ring-glow"
        initial={reduced ? false : { clipPath: "inset(100% 0 0 0)" }}
        animate={{ clipPath: "inset(0% 0 0 0)" }}
        transition={{ duration: reduced ? 0 : REVEAL_S, ease: EASE }}
      >
        {avatarUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- PNG ya generado en el check-in
          <img src={avatarUrl} alt="" className="h-full w-full object-cover" />
        ) : (
          <span className="num flex h-full w-full items-center justify-center text-h1 font-extrabold text-glow">
            {who.slice(0, 2).toUpperCase()}
          </span>
        )}
      </motion.div>
      <motion.div
        initial={reduced ? false : { opacity: 0, x: -12 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: reduced ? 0 : 0.4, delay: reduced ? 0 : REVEAL_S * 0.6, ease: EASE }}
      >
        <p className="text-lead font-bold text-text-2">Llegó a la cancha</p>
        <p className="num text-h1 font-extrabold">{who}</p>
        {name?.trim() && <p className="num text-title font-bold text-glow">{code}</p>}
      </motion.div>
    </div>
  );
}
