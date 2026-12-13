"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AvatarSpecSchema, type AvatarSpec } from "@/lib/contracts";
import defaultSpec from "@/components/avatar/fixtures/default.json";
import { AppShell, PageLayout } from "@/components/ui/AppShell";
import { Button } from "@/components/ui/Button";
import { StepHeader } from "@/components/ui/StepHeader";
import { Spinner } from "@/components/checkin/ui";
import {
  StepError,
  getClient,
  getOrCreatePlayer,
  requestAvatar,
  saveProfile,
  signIn,
  uploadSelfie,
  type Player,
} from "@/components/checkin/api";
import CornerEditor from "./CornerEditor";
import DemoProgress from "./DemoProgress";
import { DEFAULT_CORNERS, COURT_SIZE_M, type Corners } from "./calibration";
import { firstFrame } from "./frame";
import { uploadVideo, videoProblem } from "./upload";

const BodyChoice = dynamic(() => import("@/components/avatar/BodyChoice"), { ssr: false });
const AvatarReveal = dynamic(() => import("@/components/avatar/AvatarReveal"), { ssr: false, loading: () => <div className="skeleton h-full w-full" /> });

type Step = "photo" | "video" | "calibrate" | "process";
const STEP_NUMBER: Record<Step, number> = { photo: 1, video: 2, calibrate: 3, process: 3 };
const EXAMPLE_VIDEO = "/demo/fixture-court.mp4";
const FIELD = "block w-full cursor-pointer rounded-tile border border-dashed border-line-strong bg-surface p-6 text-center text-body text-text transition-colors duration-[160ms] hover:border-text focus-within:outline focus-within:outline-2 focus-within:outline-[var(--focus)]";

const msg = (e: unknown, fallback: string) => (e instanceof StepError ? e.message : fallback);

export default function DemoFlow() {
  const sb = useMemo(() => {
    try {
      return getClient();
    } catch {
      return null;
    }
  }, []);
  const [step, setStep] = useState<Step>("photo");
  const [player, setPlayer] = useState<Player | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"photo" | "body" | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [spec, setSpec] = useState<AvatarSpec | null>(null);
  const [video, setVideo] = useState<{ name: string; url: string; frame: string | null; aspect: number } | null>(null);
  const [videoError, setVideoError] = useState<string | null>(null);
  const [videoPath, setVideoPath] = useState<string | null>(null);
  const [pct, setPct] = useState<number | null>(null);
  const [corners, setCorners] = useState<Corners>(DEFAULT_CORNERS);
  const [analyzing, setAnalyzing] = useState(false);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [hasExample, setHasExample] = useState(false);
  const booted = useRef(false);
  const selfieRef = useRef<string | null>(null);

  useEffect(() => {
    if (booted.current) return; // StrictMode ejecuta el efecto dos veces: no crear dos jugadores
    booted.current = true;
    void (async () => {
      if (!sb) return setBootError("Falta configurar Supabase en este entorno.");
      try {
        const uid = await signIn(sb);
        setPlayer(await getOrCreatePlayer(sb, uid));
      } catch (e) {
        setBootError(msg(e, "No pudimos iniciar tu sesión. Recarga la página."));
      }
    })();
    void fetch(EXAMPLE_VIDEO, { method: "HEAD" }).then((r) => setHasExample(r.ok)).catch(() => setHasExample(false));
  }, [sb]);

  useEffect(() => {
    const url = video?.url;
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [video?.url]);

  const onPhoto = useCallback(
    async (file: File) => {
      if (!sb || !player) return;
      setBusy("photo");
      setPhotoError(null);
      try {
        const selfiePath = await uploadSelfie(sb, player.id, file);
        selfieRef.current = selfiePath;
        const next = await requestAvatar(sb, selfiePath);
        await saveProfile(sb, player.id, { avatar_spec: next, selfie_path: selfiePath, avatar_png_path: null }); // el worker identifica por la ropa: debe quedar guardado
        setSpec(next);
      } catch (e) {
        setPhotoError(msg(e, "No pudimos crear tu avatar. Intenta con otra foto."));
      } finally {
        setBusy(null);
      }
    },
    [sb, player],
  );

  const onVideo = useCallback(
    async (file: File) => {
      if (!sb || !player) return;
      const problem = videoProblem(file);
      setVideoError(problem);
      if (problem) return;
      setVideoPath(null);
      setPct(0);
      const url = URL.createObjectURL(file);
      setVideo({ name: file.name, url, frame: null, aspect: 16 / 9 });
      void firstFrame(file).then((f) => setVideo((v) => (v && v.url === url ? { ...v, frame: f?.url ?? null, aspect: f?.aspect ?? v.aspect } : v)));
      try {
        setVideoPath(await uploadVideo(sb, player.id, file, setPct));
      } catch (e) {
        setPct(null);
        setVideoError(msg(e, "No pudimos subir tu video. Intenta de nuevo."));
      }
    },
    [sb, player],
  );

  const loadExample = useCallback(async () => {
    if (!sb || !player) return;
    setVideoError(null);
    try {
      const res = await fetch(EXAMPLE_VIDEO);
      if (!res.ok) throw new Error("sin ejemplo");
      const blob = await res.blob();
      const parsed = AvatarSpecSchema.parse(defaultSpec);
      if (!spec) {
        await saveProfile(sb, player.id, { avatar_spec: parsed, selfie_path: null, avatar_png_path: null });
        setSpec(parsed);
      }
      setStep("video");
      await onVideo(new File([blob], "partido-ejemplo.mp4", { type: "video/mp4" }));
    } catch {
      setPhotoError("No pudimos cargar el ejemplo. Sube tu foto y tu video.");
    }
  }, [sb, player, spec, onVideo]);

  /** Guarda el cuerpo elegido en el perfil y sigue al video. */
  const continueWithBody = useCallback(async () => {
    if (!sb || !player || !spec) return;
    setBusy("body");
    setPhotoError(null);
    try {
      await saveProfile(sb, player.id, { avatar_spec: spec, selfie_path: selfieRef.current, avatar_png_path: null });
      setStep("video");
    } catch (e) {
      setPhotoError(msg(e, "No pudimos guardar tu avatar. Intenta de nuevo."));
    } finally {
      setBusy(null);
    }
  }, [sb, player, spec]);

  const analyze = useCallback(async () => {
    if (!sb || !videoPath) return;
    setAnalyzing(true);
    setAnalyzeError(null);
    try {
      const { data } = await sb.auth.getSession();
      const res = await fetch("/api/demo/process", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${data.session?.access_token ?? ""}` },
        body: JSON.stringify({ video_path: videoPath, corners, ...COURT_SIZE_M }),
      });
      const body = (await res.json().catch(() => ({}))) as { session_id?: string; error?: string };
      if (!res.ok || !body.session_id) throw new StepError(body.error ?? "No pudimos iniciar el análisis. Intenta de nuevo.");
      setSessionId(body.session_id);
      setStep("process");
    } catch (e) {
      setAnalyzeError(msg(e, "No pudimos conectar con el servidor. Intenta de nuevo."));
    } finally {
      setAnalyzing(false);
    }
  }, [sb, videoPath, corners]);

  const back = step === "video" ? () => setStep("photo") : step === "calibrate" ? () => setStep("video") : undefined;
  const ready = !!sb && !!player;

  return (
    <AppShell playerCode={player?.player_code} data-testid="demo-flow">
      <PageLayout className="flex flex-col gap-6 pb-12">
        <StepHeader step={STEP_NUMBER[step]} total={3} title="Demo" onBack={back} backHref={step === "photo" ? "/" : undefined} />

        {bootError && <p role="alert" className="text-body text-bad">{bootError}</p>}
        {!ready && !bootError && (
          <p role="status" className="flex items-center gap-3 text-body text-text-2">
            <Spinner className="h-5 w-5" /> Preparando tu ID de jugador…
          </p>
        )}

        {step === "photo" && (
          <section data-testid="demo-step-photo" className="grid gap-8 md:min-h-[60svh] md:grid-cols-2 md:items-center md:gap-16">
            {spec && player ? (
              <div className="flex flex-col items-center gap-3">
              <div data-testid="demo-reveal" className="relative h-[60dvh] w-full min-h-[420px] overflow-hidden rounded-sheet border border-line bg-surface">
                <AvatarReveal spec={spec} playerCode={player.player_code} />
                <span className="num absolute right-4 top-4 text-lead font-bold text-glow">{player.player_code}</span>
              </div>
              <BodyChoice value={spec.body ?? "blocky"} onChange={(body) => setSpec((s) => (s ? { ...s, body } : s))} />
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                <h1 className="num text-h1 font-extrabold uppercase md:text-hero">Sube tu foto</h1>
                <p className="max-w-[46ch] text-body text-text-2">Una foto de pies a cabeza con tu atuendo completo. Con ella armamos tu avatar 3D.</p>
              </div>
            )}
            <div className="flex flex-col gap-4">
              {spec ? (
                <>
                  <h2 className="num text-h2 font-extrabold uppercase">Así te ves en la cancha</h2>
                  <Button size="lg" loading={busy === "body"} onClick={() => void continueWithBody()}>Continuar</Button>
                  {photoError && <p role="alert" className="text-body text-bad">{photoError}</p>}
                </>
              ) : (
                <>
                  <label className={FIELD}>
                    {busy === "photo" ? (
                      <span role="status" className="flex items-center justify-center gap-3"><Spinner className="h-5 w-5 text-accent" /> Armando tu avatar…</span>
                    ) : (
                      <span className="flex flex-col items-center gap-3 py-4 font-bold">
                        <svg aria-hidden viewBox="0 0 48 48" className="size-12 text-glow" stroke="currentColor" strokeWidth="2" fill="none" strokeLinejoin="round">
                          <path d="M5 14h10l4-6h10l4 6h10v26H5z" />
                          <circle cx="24" cy="26" r="9" />
                          <path d="M35 19h4" />
                        </svg>
                        Elegir foto
                      </span>
                    )}
                    <input
                      data-testid="photo-input"
                      type="file"
                      accept="image/*"
                      className="sr-only"
                      disabled={!ready || busy === "photo"}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = "";
                        if (f) void onPhoto(f);
                      }}
                    />
                  </label>
                  {photoError && <p role="alert" className="text-body text-bad">{photoError}</p>}
                  {hasExample && (
                    <Button variant="ghost" onClick={() => void loadExample()} disabled={!ready}>Usar ejemplo</Button>
                  )}
                </>
              )}
            </div>
          </section>
        )}

        {step === "video" && (
          <section data-testid="demo-step-video" className="mx-auto flex w-full max-w-[640px] flex-col gap-4">
            <h1 className="num text-h1 font-extrabold uppercase">Sube el video del partido</h1>
            <p className="text-body text-text-2">MP4 o MOV, de hasta 50 MB. Mientras más fija esté la cámara, mejor sale el análisis.</p>
            <label className={FIELD}>
              <span>{video ? `Cambiar video (${video.name})` : "Elegir video"}</span>
              <input
                data-testid="video-input"
                type="file"
                accept="video/mp4,video/quicktime,.mp4,.mov"
                className="sr-only"
                disabled={!ready || (pct !== null && pct < 100 && !videoError)}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) void onVideo(f);
                }}
              />
            </label>
            {pct !== null && (
              <div className="flex flex-col gap-2">
                <div role="progressbar" aria-label="Subida del video" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} data-testid="upload-progress" className="h-3 overflow-hidden rounded-full bg-line">
                  <div className="h-full rounded-full bg-accent transition-[width] duration-[160ms]" style={{ width: `${pct}%` }} />
                </div>
                {videoPath ? <p data-testid="upload-done" className="text-body text-ok">Video subido</p> : <p className="num text-body text-text-2">Subiendo… {pct}%</p>}
              </div>
            )}
            {videoError && <p role="alert" className="text-body text-bad">{videoError}</p>}
            <Button size="lg" disabled={!videoPath} onClick={() => setStep("calibrate")}>Continuar</Button>
          </section>
        )}

        {step === "calibrate" && video && (
          <section data-testid="calibrate" className="flex flex-col gap-4">
            <h1 className="num text-h1 font-extrabold uppercase">Marca las esquinas de la cancha</h1>
            <p className="max-w-[60ch] text-body text-text-2">Arrastra cada punto hasta una esquina de la media cancha: las dos de la línea de fondo y las dos del medio campo. También puedes usar las flechas del teclado.</p>
            <CornerEditor frameUrl={video.frame} aspect={video.aspect} corners={corners} onChange={setCorners} />
            {analyzeError && <p role="alert" className="text-body text-bad">{analyzeError}</p>}
            <div className="flex gap-3">
              <Button size="lg" loading={analyzing} disabled={!videoPath} onClick={() => void analyze()}>Analizar</Button>
              <Button variant="ghost" onClick={() => setCorners(DEFAULT_CORNERS)}>Restablecer</Button>
            </div>
          </section>
        )}

        {step === "process" && sb && sessionId && spec && (
          <DemoProgress sb={sb} sessionId={sessionId} spec={spec} previewUrl={video?.url ?? null} corners={corners} onRetry={() => setStep("calibrate")} />
        )}
      </PageLayout>
    </AppShell>
  );
}
