"use client";
/**
 * Sesión de fotos de la tablet de la cancha (CS-053). En reposo pinta `children` (el QR). Cuando llega
 * `photo_requested` toma la pantalla: cámara frontal, silueta, 3-2-1 y flash; sube la foto con el token de la
 * tablet, la muestra 2 s («¿Repetir?») y la borra. No guarda nada en el dispositivo: la foto vive solo en memoria.
 */
import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { Silhouette } from "@/components/checkin/ui";
import type { FetchCourtEvents } from "@/lib/court-events";
import { rpcPhotoEvents, subscribePhotoEvents, type PhotoEvent } from "./events";
import { uploadTabletPhoto, type UploadPhoto } from "./upload";
import { useCaptureSession } from "./useCaptureSession";

export const REVIEW_MS = 2000; // la foto se ve 2 s
const START_DELAY_MS = 1500; // tiempo para acomodarse antes del 3-2-1
const DENIED_MS = 10_000;
const UPLOAD_TRIES = 3;

type Turn = { code: string; alias: string };
type Action = { type: "requested" | "taken"; ev: PhotoEvent } | { type: "done"; code: string };

/** Fila de turnos: el primero es el que está frente a la tablet. */
function queue(q: Turn[], a: Action): Turn[] {
  if (a.type === "requested") return q.some((t) => t.code === a.ev.player_code) ? q : [...q, { code: a.ev.player_code, alias: a.ev.alias }];
  if (a.type === "done") return q.filter((t) => t.code !== a.code);
  return q.filter((t) => t.code !== a.ev.player_code);
}

export default function KioskCapture({
  courtId,
  token,
  children,
  fetchEvents: fetchEventsProp,
  supabase,
  upload = uploadTabletPhoto,
}: {
  courtId: string;
  token: string;
  /** Lo que se ve en reposo (el QR). */
  children: ReactNode;
  fetchEvents?: FetchCourtEvents;
  /** Credenciales explícitas (ruta de prueba); si faltan, se leen de NEXT_PUBLIC_SUPABASE_*. */
  supabase?: { url: string; anonKey: string };
  upload?: UploadPhoto;
}) {
  const url = supabase?.url;
  const anonKey = supabase?.anonKey;
  const fetchEvents = useMemo(() => fetchEventsProp ?? (url && anonKey ? rpcPhotoEvents({ url, anonKey }) : undefined), [fetchEventsProp, url, anonKey]);
  const [turns, dispatch] = useReducer(queue, [] as Turn[]);

  useEffect(
    () =>
      subscribePhotoEvents(
        courtId,
        (ev) => dispatch({ type: ev.kind === "photo_requested" ? "requested" : "taken", ev }),
        { fetchEvents },
      ),
    [courtId, fetchEvents],
  );

  const current = turns[0];
  const done = useCallback((code: string) => dispatch({ type: "done", code }), []);
  if (!current) return <>{children}</>;
  return <Session key={current.code} turn={current} courtId={courtId} token={token} upload={upload} onDone={done} />;
}

type Phase = "capture" | "review" | "sending" | "failed";

function Session({
  turn,
  courtId,
  token,
  upload,
  onDone,
}: {
  turn: Turn;
  courtId: string;
  token: string;
  upload: UploadPhoto;
  onDone: (code: string) => void;
}) {
  const [phase, setPhase] = useState<Phase>("capture");
  const [photo, setPhoto] = useState<{ blob: Blob; url: string } | null>(null);
  const [round, setRound] = useState(0); // cada «¿Repetir?» abre una ronda nueva
  const [failure, setFailure] = useState<string | null>(null);
  const { videoRef, cam, count, flash, busy, shoot } = useCaptureSession(
    useCallback((blob: Blob) => {
      setPhoto({ blob, url: URL.createObjectURL(blob) });
      setPhase("review");
    }, []),
    "user",
  );

  // la foto solo existe en memoria: al salir se libera
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo.url); }, [photo]);

  const live = cam.kind === "live";
  const shootRef = useRef(shoot);
  useEffect(() => {
    shootRef.current = shoot;
  });

  // arranca solo: quien posa de cuerpo entero no alcanza la pantalla
  useEffect(() => {
    if (!live || phase !== "capture") return;
    const t = setTimeout(() => void shootRef.current(), START_DELAY_MS);
    return () => clearTimeout(t);
  }, [live, phase, round]);

  // 2 s de foto; luego se borra de la pantalla y se sube
  const sending = useRef<Blob | null>(null);
  useEffect(() => {
    if (phase !== "review" || !photo) return;
    const t = setTimeout(() => {
      sending.current = photo.blob;
      setPhoto(null);
      setPhase("sending");
    }, REVIEW_MS);
    return () => clearTimeout(t);
  }, [phase, photo]);

  useEffect(() => {
    if (phase !== "sending") return;
    const blob = sending.current;
    if (!blob) return;
    let cancelled = false;
    (async () => {
      let status = 0;
      for (let i = 0; i < UPLOAD_TRIES && !cancelled; i++) {
        status = await upload({ courtId, token, playerCode: turn.code, photo: blob }).catch(() => 0);
        if (status === 200 || (status >= 400 && status < 500)) break;
        await new Promise((r) => setTimeout(r, 1000));
      }
      if (cancelled) return;
      sending.current = null;
      if (status === 200) onDone(turn.code);
      else {
        setFailure(status === 410 ? "Tu turno venció." : "No pudimos guardar tu foto.");
        setPhase("failed");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [phase, upload, courtId, token, turn.code, onDone]);

  // mensajes de fallo se van solos para dar paso al siguiente
  const camFailed = cam.kind === "denied" || cam.kind === "unavailable" || cam.kind === "unsupported";
  useEffect(() => {
    if (!camFailed && phase !== "failed") return;
    const t = setTimeout(() => onDone(turn.code), DENIED_MS);
    return () => clearTimeout(t);
  }, [camFailed, phase, onDone, turn.code]);

  const title = `${turn.alias.trim().toUpperCase() || "JUGADOR"} · ${turn.code} · PONTE DE CUERPO ENTERO`;

  if (camFailed || phase === "failed") {
    return (
      <main data-testid="kiosk-session" className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-6 bg-bg px-8 text-center">
        <Silhouette className="h-48 opacity-70" />
        <div data-testid="camera-denied" role="alert" className="flex max-w-[44ch] flex-col gap-2">
          <h1 className="num text-h1 font-extrabold uppercase">
            {phase === "failed" ? failure : "Esta tablet no tiene permiso de cámara"}
          </h1>
          <p className="text-lead text-text-2">
            {phase === "failed"
              ? `${turn.alias.trim() || "Jugador"}, usa tu celular para tomarte la foto: abre el check-in y elige tu cámara.`
              : `${turn.alias.trim() || "Jugador"}, usa la cámara de tu celular: abre el check-in y elige tomarte la foto ahí.`}
          </p>
        </div>
        <Button variant="ghost" onClick={() => onDone(turn.code)}>Seguir con el siguiente</Button>
      </main>
    );
  }

  return (
    <main data-testid="kiosk-session" className="fixed inset-0 z-50 flex flex-col items-center gap-4 bg-bg px-4 py-4 md:px-6">
      <h1 data-testid="kiosk-title" className="num text-center text-title md:text-h2 font-extrabold uppercase">{title}</h1>
      <div
        data-testid="camera-frame"
        className="capture-frame relative overflow-hidden rounded-sheet border border-line-strong bg-surface"
        style={{ aspectRatio: "1 / 1", height: "min(calc(100dvh - 96px), 100%)", maxWidth: "100%" }}
      >
        <video
          ref={videoRef}
          data-testid="camera-video"
          className="absolute inset-0 h-full w-full object-cover"
          style={{ transform: "scaleX(-1)" }}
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
          <div className="absolute inset-x-0 bottom-6 grid place-items-center" aria-live="assertive">
            <span key={count} data-testid="countdown" className="num rise rounded-full bg-bg/85 px-8 text-mega font-extrabold leading-tight text-text">{count}</span>
          </div>
        )}
        {flash && <div className="absolute inset-0 bg-text" data-testid="flash" />}
        {photo && (
          <div className="absolute inset-0 bg-bg">
            {/* eslint-disable-next-line @next/next/no-img-element -- foto en memoria (blob:), se libera al borrarla */}
            <img data-testid="kiosk-photo-preview" src={photo.url} alt="Tu foto" className="h-full w-full object-cover" />
            <div className="absolute inset-x-0 bottom-0 flex flex-col gap-2 bg-bg/90 p-4">
              <p role="status" className="text-center text-body text-text">Foto lista · se borra en 2 s</p>
              <Button
                full
                variant="ghost"
                onClick={() => {
                  setPhoto(null);
                  setPhase("capture");
                  setRound((r) => r + 1);
                }}
              >
                ¿Repetir?
              </Button>
            </div>
          </div>
        )}
      </div>
      {phase === "sending" && <p role="status" className="text-lead text-text-2">Guardando tu foto…</p>}
      {phase === "capture" && !busy && live && <p className="text-lead text-text-2">Quédate a unos pasos. Contamos 3, 2, 1.</p>}
    </main>
  );
}
