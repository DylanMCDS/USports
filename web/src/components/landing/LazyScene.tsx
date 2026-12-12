"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";

function hasWebGL(): boolean {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

/**
 * Monta una escena 3D solo cuando entra en pantalla y el navegador tiene WebGL.
 * Mientras tanto (o sin WebGL) muestra `fallback`, para que la landing cargue ligera y sin errores.
 */
export function LazyScene({ children, fallback, className, rootMargin = "200px" }: { children: ReactNode; fallback?: ReactNode; className?: string; rootMargin?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [live, setLive] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || !hasWebGL()) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setLive(true);
          io.disconnect();
        }
      },
      { rootMargin },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [rootMargin]);

  return (
    <div ref={ref} className={className} style={{ position: "relative" }}>
      {live ? children : fallback}
    </div>
  );
}
