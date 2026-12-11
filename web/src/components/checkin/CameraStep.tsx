"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { useReducedMotionPref } from "@/components/ui/useReducedMotion";
import { toJpeg } from "./image";
import { BottomBar, Silhouette } from "./ui";

type Facing = "environment" | "user";
type Cam = { kind: "starting" } | { kind: "live" } | { kind: "denied" } | { kind: "unavailable" } | { kind: "unsupported" };

const FRAME_ASPECT = 3 / 4;
const MAX_FILE_BYTES = 10 * 1024 * 1024; // límite del bucket selfies
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export default function CameraStep({ onPhoto }: { onPhoto: (photo: Blob) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const alive = useRef(true);
  const reduced = useReducedMotionPref();
  const [facing, setFacing] = useState<Facing>("environment");
  const [attempt, setAttempt] = useState(0);
  const [cam, setCam] = useState<Cam>({ kind: "starting" });
  const [count, setCount] = useState<number | null>(null);
  const [flash, setFlash] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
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
      if (alive.current) setFileError("No pudimos tomar la foto. Intenta de nuevo o sube una desde tu galería.");
    } finally {
      if (alive.current) {
        setFlash(false);
        setBusy(false);
      }
    }
  }, [busy, onPhoto, reduced]);

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setFileError(null);
    if (!file.type.startsWith("image/")) {
      setFileError("Elige una imagen (JPG, PNG o WebP).");
      return;
    }
    try {
      onPhoto(await toJpeg(file, { maxEdge: 1600 }));
    } catch {
      // no se pudo decodificar aquí: se sube tal cual si cabe en el bucket
      if (file.size <= MAX_FILE_BYTES && /^image\/(jpeg|png|webp)$/.test(file.type)) onPhoto(file);
      else setFileError("No pudimos leer esa imagen. Prueba con otra foto.");
    }
  };

  const fileInput = (
    <input
      ref={fileRef}
      type="file"
      accept="image/*"
      className="sr-only"
      tabIndex={-1}
      data-testid="file-input"
      aria-label="Subir una foto"
      onChange={(e) => {
        void onFile(e.target.files?.[0]);
        e.target.value = "";
      }}
    />
  );
  const failed = cam.kind === "denied" || cam.kind === "unavailable" || cam.kind === "unsupported";

  if (failed) {
    const help =
      cam.kind === "denied"
        ? "Le falta permiso a la cámara. Toca el candado junto a la dirección, permite la cámara y vuelve a intentar. O sube una foto tuya de cuerpo entero."
        : cam.kind === "unsupported"
          ? "Este navegador no deja abrir la cámara desde aquí. Sube una foto tuya de cuerpo entero y seguimos."
          : "No encontramos una cámara disponible. Sube una foto tuya de cuerpo entero y seguimos.";
    return (
      <div data-testid="step-camera" className="flex flex-1 flex-col">
        <div className="flex flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
          <Silhouette className="h-40 opacity-70" />
          <div data-testid="camera-denied" className="flex max-w-[34ch] flex-col gap-2">
            <h1 className="num text-title font-extrabold uppercase">No pudimos abrir la cámara</h1>
            <p className="text-body text-text-2">{help}</p>
            {fileError && <p role="alert" className="text-body text-bad">{fileError}</p>}
          </div>
        </div>
        <BottomBar>
          {fileInput}
          <Button size="lg" full onClick={() => fileRef.current?.click()}>Subir una foto</Button>
          {cam.kind === "denied" && (
            <Button variant="ghost" full onClick={() => setAttempt((a) => a + 1)}>Reintentar con la cámara</Button>
          )}
        </BottomBar>
      </div>
    );
  }

  const live = cam.kind === "live";
  return (
    <div data-testid="step-camera" className="flex flex-1 flex-col">
      <div className="px-4 pb-2">
        <h1 className="num text-title font-extrabold uppercase">Foto de cuerpo entero</h1>
        <p className="text-body text-text-2">De pies a cabeza, con buena luz. Nosotros contamos 3, 2, 1.</p>
      </div>
      <div className="relative mx-auto overflow-hidden rounded-sheet border border-line-strong bg-surface" style={{ aspectRatio: "3 / 4", width: "min(calc(100% - 32px), calc(58dvh * 0.75))" }} data-testid="camera-frame">
        <video
          ref={videoRef}
          data-testid="camera-video"
          className="absolute inset-0 h-full w-full object-cover"
          style={{ transform: facing === "user" ? "scaleX(-1)" : undefined }}
          playsInline
          muted
          autoPlay
          aria-label="Vista previa de la cámara"
        />
        {!live && (
          <div className="skeleton absolute inset-0 grid place-items-center text-body text-text-2" role="status">
            Abriendo la cámara…
          </div>
        )}
        <Silhouette className="pointer-events-none absolute inset-0 m-auto h-[88%] opacity-80" />
        {count !== null && (
          <div className="absolute inset-0 grid place-items-center bg-bg/40" aria-live="assertive">
            <span key={count} data-testid="countdown" className="num rise text-[160px] font-extrabold text-glow">{count}</span>
          </div>
        )}
        {flash && <div className="absolute inset-0 bg-white" data-testid="flash" />}
      </div>
      {fileError && <p role="alert" className="px-4 pt-2 text-center text-body text-bad">{fileError}</p>}
      <BottomBar>
        {fileInput}
        <Button size="lg" full disabled={!live || busy} loading={busy && count === null} onClick={() => void shoot()}>Tomar foto</Button>
        <div className="flex gap-3">
          <Button variant="ghost" full disabled={busy} onClick={() => fileRef.current?.click()}>Subir una foto</Button>
          <Button variant="ghost" full disabled={busy} onClick={() => setFacing((f) => (f === "user" ? "environment" : "user"))}>Otra cámara</Button>
        </div>
      </BottomBar>
    </div>
  );
}
