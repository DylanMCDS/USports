"use client";

import { useRef } from "react";
import { Button } from "@/components/ui/Button";
import { useCaptureSession } from "@/components/kiosk-capture/useCaptureSession";
import { toJpeg } from "./image";
import { BottomBar, Silhouette } from "./ui";

const MAX_FILE_BYTES = 10 * 1024 * 1024; // límite del bucket selfies

export default function CameraStep({ onPhoto }: { onPhoto: (photo: Blob) => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const { videoRef, facing, setFacing, cam, retryCamera, count, flash, busy, error: fileError, setError: setFileError, shoot } =
    useCaptureSession(onPhoto, "environment");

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
          <Silhouette className="h-40 text-glow" />
          <div data-testid="camera-denied" className="flex max-w-[34ch] flex-col gap-2">
            <h1 className="num mb-2 text-title font-extrabold uppercase md:text-h2">No pudimos abrir la cámara</h1>
            <p className="text-body text-text-2">{help}</p>
            {fileError && <p role="alert" className="text-body text-bad">{fileError}</p>}
          </div>
        </div>
        <BottomBar>
          {fileInput}
          <Button size="lg" full onClick={() => fileRef.current?.click()}>Subir una foto</Button>
          {cam.kind === "denied" && (
            <Button variant="ghost" full onClick={() => retryCamera()}>Reintentar con la cámara</Button>
          )}
        </BottomBar>
      </div>
    );
  }

  const live = cam.kind === "live";
  return (
    <div data-testid="step-camera" className="flex flex-1 flex-col">
      <div className="mx-auto w-full max-w-[560px] px-4 pb-4 text-center">
        <h1 className="num mb-2 text-title font-extrabold uppercase md:text-h2">Foto de cuerpo entero</h1>
        <p className="text-body text-text-2">De pies a cabeza, con buena luz. Nosotros contamos 3, 2, 1.</p>
      </div>
      <div className="capture-frame relative mx-auto overflow-hidden rounded-sheet border border-line-strong bg-surface" style={{ aspectRatio: "3 / 4", width: "min(calc(100% - 32px), calc(58dvh * 0.75))" }} data-testid="camera-frame">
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
        {flash && <div className="absolute inset-0 bg-text" data-testid="flash" />}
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
