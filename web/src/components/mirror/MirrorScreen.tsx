"use client";
/**
 * Pantalla Espejo (CS-079): como un Kinect, cada persona frente a la cámara sale en la cancha virtual como su avatar
 * y se mueve al mismo tiempo. La pose se detecta en este equipo; el video no se graba ni se sube.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import clsx from "clsx";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { MirrorEngine } from "./engine";
import MirrorStage, { type MirrorStats } from "./MirrorStage";
import { fakeFrame, fakeSource, loadDetector, type Detector } from "./poseSource";
import { pickCamera, wantedCamera } from "./camera";

type Status = "camera" | "loading" | "running" | "denied" | "nocamera" | "error";

/** Cada cuánto se detecta la pose (ms): ~20 Hz; el render va a 60 fps y suaviza entre detecciones. */
const DETECT_MS = 50;
/** Tamaño del cuadro reducido del que se lee el color de la ropa. */
const COLOR_W = 160;
const COLOR_H = 90;

const MESSAGES: Record<Exclude<Status, "running">, { title: string; body: string; retry: boolean }> = {
  camera: { title: "Pidiendo la cámara…", body: "Acepta el permiso para que tu avatar copie tus movimientos.", retry: false },
  loading: { title: "Preparando el espejo…", body: "Cargando el detector de movimiento.", retry: false },
  denied: {
    title: "Sin permiso de cámara",
    body: "Permite la cámara en el navegador (el ícono junto a la dirección) y vuelve a intentar.",
    retry: true,
  },
  nocamera: { title: "No encontramos una cámara", body: "Conecta una webcam y vuelve a intentar.", retry: true },
  error: { title: "No pudimos cargar el detector", body: "Revisa la conexión a internet y vuelve a intentar.", retry: true },
};

export default function MirrorScreen() {
  const [status, setStatus] = useState<Status>("camera");
  const [attempt, setAttempt] = useState(0);
  const [stats, setStats] = useState<MirrorStats>({ people: 0, ready: false });
  const [showVideo, setShowVideo] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [engine] = useState(() => new MirrorEngine());

  useEffect(() => {
    const video = videoRef.current;
    let cancelled = false;
    let raf = 0;
    let stream: MediaStream | null = null;
    let detector: Detector | null = null;
    const loop = (tick: (now: number) => void) => {
      let last = -Infinity;
      const step = (now: number) => {
        if (cancelled) return;
        if (now - last >= DETECT_MS) {
          last = now;
          tick(now);
        }
        raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    };

    (async () => {
      setStats({ people: 0, ready: false });
      const fake = fakeSource();
      if (fake) {
        setShowVideo(false);
        setStatus("running");
        const t0 = performance.now();
        loop((now) => {
          const src = fakeSource();
          const t = (now - t0) / 1000;
          engine.ingest(src ? fakeFrame(src, t) : [], t, { aspect: 16 / 9, colors: src?.colors });
        });
        return;
      }

      setStatus("camera");
      if (!navigator.mediaDevices?.getUserMedia) {
        setStatus("nocamera");
        return;
      }
      try {
        const size = { width: { ideal: 1280 }, height: { ideal: 720 } };
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", ...size }, audio: false });
        // Con ?camara=droidcam se cambia a esa cámara (los nombres solo se ven ya con permiso).
        const deviceId = pickCamera(await navigator.mediaDevices.enumerateDevices(), wantedCamera());
        if (deviceId && stream.getVideoTracks()[0]?.getSettings().deviceId !== deviceId) {
          stream.getTracks().forEach((t) => t.stop());
          stream = await navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: deviceId }, ...size }, audio: false });
        }
      } catch (e) {
        const name = (e as DOMException | null)?.name;
        if (!cancelled) setStatus(name === "NotFoundError" || name === "OverconstrainedError" ? "nocamera" : "denied");
        return;
      }
      if (cancelled || !video) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      video.srcObject = stream;
      await video.play().catch(() => undefined);
      setShowVideo(true);
      setStatus("loading");
      try {
        detector = await loadDetector();
      } catch {
        if (!cancelled) setStatus("error");
        return;
      }
      if (cancelled) {
        detector.close();
        return;
      }
      setStatus("running");
      const canvas = document.createElement("canvas");
      canvas.width = COLOR_W;
      canvas.height = COLOR_H;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      const t0 = performance.now();
      loop((now) => {
        if (video.readyState < 2 || !detector) return;
        const found = detector.detect(video, now);
        let img: ImageData | null = null;
        // solo se leen pixeles mientras alguien espera su color, y nunca salen de este equipo
        if (ctx && (engine.needsColor() || found.length > engine.people.size)) {
          ctx.drawImage(video, 0, 0, COLOR_W, COLOR_H);
          img = ctx.getImageData(0, 0, COLOR_W, COLOR_H);
        }
        engine.ingest(found, (now - t0) / 1000, { aspect: video.videoWidth / (video.videoHeight || 1) || 16 / 9, img });
      });
    })();

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
      if (video) video.srcObject = null;
      detector?.close();
      engine.reset();
    };
  }, [attempt, engine]);

  const onStats = useCallback((s: MirrorStats) => setStats(s), []);
  const running = status === "running";
  const message = running ? null : MESSAGES[status];

  return (
    <main
      data-testid="mirror"
      data-ready={String(running && stats.ready)}
      data-people={stats.people}
      className="relative isolate h-dvh overflow-hidden bg-bg text-text"
    >
      {running && <MirrorStage engine={engine} onStats={onStats} />}

      <header className="pointer-events-none absolute left-0 top-0 flex flex-col gap-1 p-6 md:p-8">
        <div className="flex items-center gap-4">
          <h1 className="num text-h1 font-extrabold uppercase md:text-hero">Espejo</h1>
          {running && (
            <Badge tone="accent" className="text-lead">
              En vivo
            </Badge>
          )}
        </div>
        <p className="text-lead text-text-2">El video no sale de este equipo</p>
      </header>

      {message && (
        <section aria-live="polite" className="absolute inset-0 flex flex-col items-center justify-center gap-4 px-6 text-center">
          <h2 className="text-h1 font-extrabold">{message.title}</h2>
          <p className="max-w-[36ch] text-lead text-text-2">{message.body}</p>
          {message.retry && (
            <Button size="lg" onClick={() => setAttempt((a) => a + 1)}>
              Reintentar
            </Button>
          )}
        </section>
      )}

      {running && stats.ready && stats.people === 0 && (
        <section aria-live="polite" className="pointer-events-none absolute inset-x-0 top-1/3 flex flex-col items-center gap-2 px-6 text-center">
          <h2 className="rise text-h1 font-extrabold uppercase md:text-hero">Párate frente a la cámara</h2>
          <p className="text-lead text-text-2">De cuerpo entero, a 2 o 3 metros. Hasta 4 personas.</p>
        </section>
      )}

      <video
        ref={videoRef}
        muted
        playsInline
        aria-label="Vista de la cámara"
        className={clsx(
          "absolute bottom-6 right-6 w-[min(28vw,320px)] -scale-x-100 rounded-sheet border border-line object-cover md:bottom-8 md:right-8",
          !(showVideo && (status === "running" || status === "loading")) && "hidden",
        )}
      />
    </main>
  );
}
