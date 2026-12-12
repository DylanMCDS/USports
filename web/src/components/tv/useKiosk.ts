"use client";
import { useCallback, useEffect, useState } from "react";

interface WakeLockSentinelLike {
  release(): Promise<void>;
}

/**
 * Modo kiosco de la TV: pantalla completa con un solo toque y Wake Lock para que no se apague.
 * El Wake Lock se pierde al ocultar la pestaña, así que se vuelve a pedir al regresar.
 */
export function useKiosk() {
  const [fullscreen, setFullscreen] = useState(false);

  useEffect(() => {
    const on = () => setFullscreen(Boolean(document.fullscreenElement));
    on();
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, []);

  useEffect(() => {
    let lock: WakeLockSentinelLike | null = null;
    let dead = false;
    const request = async () => {
      try {
        const wl = (navigator as Navigator & { wakeLock?: { request(t: "screen"): Promise<WakeLockSentinelLike> } }).wakeLock;
        if (!wl || document.visibilityState !== "visible") return;
        const got = await wl.request("screen");
        if (dead) void got.release().catch(() => {});
        else lock = got;
      } catch {
        // sin permiso o sin soporte: la TV sigue funcionando
      }
    };
    void request();
    document.addEventListener("visibilitychange", request);
    return () => {
      dead = true;
      document.removeEventListener("visibilitychange", request);
      void lock?.release().catch(() => {});
    };
  }, []);

  /** También reintenta el Wake Lock: un toque es un gesto de usuario válido. */
  const enter = useCallback(async () => {
    try {
      if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
    } catch {
      // el navegador lo rechazó: la pantalla se puede usar igual
    }
  }, []);

  return { fullscreen, enter };
}
