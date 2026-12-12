"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { useReducedMotionPref } from "@/components/ui/useReducedMotion";
import { toJpeg } from "@/components/checkin/image";

export type Facing = "environment" | "user";
export type Cam = { kind: "starting" } | { kind: "live" } | { kind: "denied" } | { kind: "unavailable" } | { kind: "unsupported" };

export const FRAME_ASPECT = 3 / 4;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export type CaptureSession = {
  videoRef: RefObject<HTMLVideoElement | null>;
  facing: Facing;
  setFacing: (f: Facing | ((f: Facing) => Facing)) => void;
  cam: Cam;
  /** Vuelve a pedir la cámara (tras dar permiso). */
  retryCamera: () => void;
  count: number | null;
  flash: boolean;
  busy: boolean;
  error: string | null;
  setError: (e: string | null) => void;
  /** Cuenta 3-2-1, toma el fotograma y lo entrega a `onPhoto`. */
  shoot: () => Promise<void>;
};

/**
 * Sesión de captura: abre la cámara, cuenta 3-2-1, toma el fotograma y lo entrega a `onPhoto`. No sabe a dónde
 * se sube: el celular (`CameraStep`) y la tablet de la cancha (`KioskCapture`) deciden el destino.
 * Al desmontar apaga las pistas de la cámara.
 */
export function useCaptureSession(onPhoto: (photo: Blob) => void, initialFacing: Facing = "environment"): CaptureSession {
  const videoRef = useRef<HTMLVideoElement>(null);
  const alive = useRef(true);
  const reduced = useReducedMotionPref();
  const [facing, setFacing] = useState<Facing>(initialFacing);
  const [attempt, setAttempt] = useState(0);
  const [cam, setCam] = useState<Cam>({ kind: "starting" });
  const [count, setCount] = useState<number | null>(null);
  const [flash, setFlash] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // abre la cámara; al salir (o cambiar de cámara) apaga las pistas
  useEffect(() => {
    let stream: MediaStream | null = null;
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reinicia el estado al pedir la cámara de nuevo
    setCam({ kind: "starting" });
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCam({ kind: "unsupported" });
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 1920 } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const v = videoRef.current;
        if (v) {
          v.srcObject = stream;
          await v.play().catch(() => undefined);
        }
        setCam({ kind: "live" });
      } catch (e) {
        if (cancelled) return;
        const name = e instanceof DOMException ? e.name : "";
        setCam({ kind: name === "NotAllowedError" || name === "SecurityError" ? "denied" : "unavailable" });
      }
    })();
    return () => {
      cancelled = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [facing, attempt]);

  const shoot = useCallback(async () => {
    const v = videoRef.current;
    if (!v || busy) return;
    setBusy(true);
    for (const n of [3, 2, 1]) {
      if (!alive.current) return;
      setCount(n);
      await sleep(reduced ? 700 : 900);
    }
    if (!alive.current) return;
    setCount(null);
    try {
      const blob = await toJpeg(v, { aspect: FRAME_ASPECT, maxEdge: 1600 });
      if (!reduced) {
        setFlash(true);
        await sleep(180);
      }
      if (alive.current) onPhoto(blob);
    } catch {
      if (alive.current) setError("No pudimos tomar la foto. Intenta de nuevo o sube una desde tu galería.");
    } finally {
      if (alive.current) {
        setFlash(false);
        setBusy(false);
      }
    }
  }, [busy, onPhoto, reduced]);

  const retryCamera = useCallback(() => setAttempt((a) => a + 1), []);

  return { videoRef, facing, setFacing, cam, retryCamera, count, flash, busy, error, setError, shoot };
}
