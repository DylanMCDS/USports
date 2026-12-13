"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { AppShell } from "@/components/ui/AppShell";
import { StepHeader } from "@/components/ui/StepHeader";
import { recordSegments, SEGMENT_MS } from "./recorder";
import { SegmentUploader, type UploadState } from "./uploader";

type Corner = { x: number; y: number };
type Cam = "starting" | "live" | "denied" | "unavailable" | "unsupported";

const IDLE: UploadState = { phase: "idle", queued: 0, uploaded: 0, dropped: 0, latencyMs: null };

declare global {
  interface Window {
    /** solo para pruebas en el navegador */
    __station?: { recorded: number; recording: boolean } & UploadState;
  }
}

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

/** La estación de respaldo: un celular o laptop apuntando a la cancha hace de cámara fija. */
export default function StationCamera({ courtId, corners }: { courtId: string; corners: Corner[] }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const stopRef = useRef<(() => void) | null>(null);
  const uploaderRef = useRef<SegmentUploader | null>(null);
  const recorded = useRef(0);
  const [cam, setCam] = useState<Cam>("starting");
  const [recording, setRecording] = useState(false);
  const [upload, setUpload] = useState<UploadState>(IDLE);
  const [aspect, setAspect] = useState(16 / 9);

  const publish = useCallback((state: UploadState, rec: boolean) => {
    window.__station = { recorded: recorded.current, recording: rec, ...state };
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
        setCam("unsupported");
        return;
      }
      const portrait = window.innerHeight > window.innerWidth;
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: portrait
            ? { facingMode: { ideal: "environment" }, width: { ideal: 720 }, height: { ideal: 1280 } }
            : { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const v = videoRef.current;
        if (v) {
          v.srcObject = stream;
          await v.play().catch(() => undefined);
        }
        setCam("live");
      } catch (e) {
        if (!cancelled) setCam((e as DOMException)?.name === "NotAllowedError" ? "denied" : "unavailable");
      }
    })();
    return () => {
      cancelled = true;
      stopRef.current?.();
      uploaderRef.current?.stop();
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const segmentMs = (() => {
    // `?segment_ms=` solo para pruebas; por defecto 2 s
    if (typeof window === "undefined") return SEGMENT_MS;
    const n = Number(new URLSearchParams(window.location.search).get("segment_ms"));
    return Number.isFinite(n) && n >= 300 && n <= 10_000 ? n : SEGMENT_MS;
  })();

  const start = () => {
    const stream = streamRef.current;
    if (!stream || recording) return;
    const uploader = new SegmentUploader(courtId, {
      onChange: (s) => {
        if (s.phase === "rejected") {
          // la cancha no existe: se corta la grabación en cuanto el servidor la rechaza
          stopRef.current?.();
          stopRef.current = null;
          setRecording(false);
        }
        setUpload(s);
        publish(s, stopRef.current !== null);
      },
    });
    uploaderRef.current = uploader;
    stopRef.current = recordSegments(stream, segmentMs, (segment) => {
      recorded.current += 1;
      uploader.push(segment);
    });
    setRecording(true);
    publish(uploader.snapshot, true);
  };

  const stop = () => {
    stopRef.current?.();
    stopRef.current = null;
    setRecording(false);
    publish(uploaderRef.current?.snapshot ?? IDLE, false);
  };

  const rejected = upload.phase === "rejected";

  const status = (() => {
    if (rejected) return <Badge tone="bad">Esta cancha no existe</Badge>;
    if (!recording) return <Badge>En pausa</Badge>;
    if (upload.phase === "offline") return <Badge tone="warn">Sin red · {upload.queued} en espera</Badge>;
    return <Badge tone="ok">Subiendo</Badge>;
  })();

  const points = corners.map((c) => `${c.x},${c.y}`).join(" ");
  const blocked = cam === "denied" || cam === "unavailable" || cam === "unsupported";

  const action = recording ? (
    <Button variant="ghost" size="lg" full onClick={stop} data-testid="station-stop">
      Detener
    </Button>
  ) : (
    <Button size="lg" full disabled={cam !== "live" || rejected} onClick={start} data-testid="station-start">
      Empezar a transmitir
    </Button>
  );

  return (
    <AppShell
      data-testid="station"
      noNav
      header={<StepHeader step={1} total={1} title="Cámara de respaldo" backHref="/" />}
      action={action}
    >
      <div className="mx-auto flex w-full max-w-[1200px] flex-1 flex-col gap-4 px-4 pb-4 md:px-8">
        <p className="max-w-[56ch] text-body text-text-2">
          Apunta el celular a la cancha para que el polígono quede sobre las líneas. Déjalo fijo y con la pantalla encendida.
        </p>

        <div
          className="relative mx-auto w-full overflow-hidden rounded-tile border border-line bg-surface"
          style={{ aspectRatio: aspect, maxHeight: "62dvh", maxWidth: `calc(62dvh * ${aspect})` }}
        >
          <video
            ref={videoRef}
            muted
            playsInline
            className="absolute inset-0 h-full w-full object-fill"
            onLoadedMetadata={(e) => {
              const { videoWidth: w, videoHeight: h } = e.currentTarget;
              if (w && h) setAspect(w / h);
            }}
            data-testid="station-video"
          />
          <svg viewBox="0 0 1 1" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden>
            <polygon
              points={points}
              fill="none"
              stroke="var(--glow)"
              strokeWidth="3"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
              data-testid="court-polygon"
            />
          </svg>
          {blocked && (
            <p role="alert" className="absolute inset-0 flex items-center justify-center overflow-auto bg-surface p-5 text-center text-body text-balance md:text-lead">
              {cam === "denied"
                ? "Necesitamos permiso para usar la cámara. Actívalo en los ajustes del navegador y recarga."
                : cam === "unsupported"
                  ? "Este navegador no puede grabar video. Prueba con Chrome o Safari actualizados."
                  : "No encontramos una cámara disponible."}
            </p>
          )}
        </div>

        <section aria-label="Estado de la subida" className="flex flex-col gap-2" data-testid="station-status" data-phase={upload.phase}>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {status}
            <span className="text-body text-text" data-testid="station-latency">
              {upload.latencyMs === null ? "Esperando el primer tramo" : `Latencia ${seconds(upload.latencyMs)}`}
            </span>
            {upload.uploaded > 0 && (
              <span className="text-body text-text-2" data-testid="station-count">
                {upload.uploaded} {upload.uploaded === 1 ? "tramo subido" : "tramos subidos"}
              </span>
            )}
          </div>
          {upload.dropped > 0 && <p className="text-body text-text-2">Se omitieron {upload.dropped} tramos por falta de red.</p>}
          <p className="text-body text-text-2" data-testid="station-privacy">
            El video no se guarda: cada tramo se borra en cuanto se analiza.
          </p>
        </section>
      </div>
    </AppShell>
  );
}
