"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AvatarSpecSchema, type AvatarSpec } from "@/lib/contracts";
import { AppShell } from "@/components/ui/AppShell";
import { Button } from "@/components/ui/Button";
import { StepHeader } from "@/components/ui/StepHeader";
import {
  StepError,
  withTimeout,
  courtExists,
  createSession,
  findActiveSession,
  getClient,
  getOrCreatePlayer,
  AVATAR_TIMEOUT_MS,
  saveProfile,
  signIn,
  uploadAvatarPng,
  uploadSelfie,
  type Player,
  type SessionRow,
} from "./api";
import CameraStep from "./CameraStep";
import OnCourt from "./OnCourt";
import { BottomBar, Spinner } from "./ui";
import { StyleRead } from "@/components/style-read/StyleRead";
import { StyleReadSkeleton } from "@/components/style-read/StyleReadSkeleton";

/** Pide el avatar a /api/avatar y dice si es la respuesta grabada del modo ejemplo (`demo_data: true`). */
async function requestAvatarResult(selfiePath: string): Promise<{ spec: AvatarSpec; demoData: boolean }> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), AVATAR_TIMEOUT_MS);
  try {
    const res = await fetch("/api/avatar", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ selfie_path: selfiePath }),
      signal: ctl.signal,
    });
    const body = (await res.json().catch(() => ({}))) as { avatar_spec?: unknown; demo_data?: boolean; error?: string; retryable?: boolean };
    if (!res.ok) {
      throw new StepError(body.error ?? "No pudimos crear tu avatar. Intenta de nuevo.", body.retryable ?? res.status >= 500);
    }
    const parsed = AvatarSpecSchema.safeParse(body.avatar_spec);
    if (!parsed.success) throw new StepError("Recibimos un avatar incompleto. Intenta de nuevo.");
    return { spec: parsed.data, demoData: body.demo_data === true };
  } catch (e) {
    if (e instanceof StepError) throw e;
    if (e instanceof DOMException && e.name === "AbortError") throw new StepError("Crear tu avatar tardó demasiado. Intenta de nuevo.");
    throw new StepError("No pudimos conectar con el servidor. Revisa tu conexión e intenta de nuevo.");
  } finally {
    clearTimeout(timer);
  }
}

const AvatarReveal = dynamic(() => import("@/components/avatar/AvatarReveal"), { ssr: false, loading: () => <div className="skeleton h-full w-full" /> });

type Step = "boot" | "camera" | "review" | "analyzing" | "style" | "reveal" | "oncourt" | "error";
type Failure = { message: string; action: "boot" | "analyze"; canRetake: boolean; halfBody?: boolean };

/** El 422 de /api/avatar (sin cuerpo entero) llega como StepError no reintentable con este mensaje del servidor. */
const HALF_BODY = /cuerpo entero/i;
const HALF_BODY_COPY = "Aléjate un poco, queremos verte de cuerpo entero";

const STEP_NUMBER: Record<Step, number> = { boot: 1, camera: 1, review: 2, analyzing: 2, style: 3, reveal: 3, oncourt: 4, error: 2 };

/** Como `requestAvatar` de api.ts, pero dice si la respuesta es la grabada del modo ejemplo (`demo_data: true`). */
async function requestAvatarResult(selfiePath: string): Promise<{ spec: AvatarSpec; demoData: boolean }> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), AVATAR_TIMEOUT_MS);
  try {
    const res = await fetch("/api/avatar", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ selfie_path: selfiePath }),
      signal: ctl.signal,
    });
    const body = (await res.json().catch(() => ({}))) as { avatar_spec?: unknown; demo_data?: boolean; error?: string; retryable?: boolean };
    if (!res.ok) throw new StepError(body.error ?? "No pudimos crear tu avatar. Intenta de nuevo.", body.retryable ?? res.status >= 500);
    const parsed = AvatarSpecSchema.safeParse(body.avatar_spec);
    if (!parsed.success) throw new StepError("Recibimos un avatar incompleto. Intenta de nuevo.");
    return { spec: parsed.data, demoData: body.demo_data === true };
  } catch (e) {
    if (e instanceof StepError) throw e;
    if (e instanceof DOMException && e.name === "AbortError") throw new StepError("Crear tu avatar tardó demasiado. Intenta de nuevo.");
    throw new StepError("No pudimos conectar con el servidor. Revisa tu conexión e intenta de nuevo.");
  } finally {
    clearTimeout(timer);
  }
}

export default function CheckinFlow({ courtId }: { courtId: string }) {
  const sb = useMemo(() => {
    try {
      return getClient();
    } catch {
      return null;
    }
  }, []);
  const [step, setStep] = useState<Step>("boot");
  const [failure, setFailure] = useState<Failure | null>(null);
  const [player, setPlayer] = useState<Player | null>(null);
  const [photo, setPhoto] = useState<{ blob: Blob; url: string } | null>(null);
  const [phase, setPhase] = useState<"upload" | "analyze">("upload");
  const [spec, setSpec] = useState<AvatarSpec | null>(null);
  const [demoData, setDemoData] = useState(false);
  const [session, setSession] = useState<SessionRow | null>(null);
  const [entering, setEntering] = useState(false);
  const [enterError, setEnterError] = useState<string | null>(null);
  // lo ya hecho sobrevive a los reintentos: la foto no se vuelve a subir, el PNG tampoco.
  const done = useRef<{ selfiePath?: string; pngPath?: string | null; profileSaved?: boolean }>({});

  const toError = useCallback((e: unknown, action: Failure["action"]) => {
    const err = e instanceof StepError ? e : new StepError("Algo salió mal. Intenta de nuevo.");
    const halfBody = action === "analyze" && !err.retryable && HALF_BODY.test(err.message);
    setFailure({ message: halfBody ? HALF_BODY_COPY : err.message, action, canRetake: !err.retryable, halfBody });
    setStep("error");
  }, []);

  const booting = useRef(false); // StrictMode ejecuta el efecto dos veces: no crear dos jugadores
  const boot = useCallback(async () => {
    if (booting.current) return;
    booting.current = true;
    setStep("boot");
    setFailure(null);
    if (!sb) {
      toError(new StepError("Falta configurar Supabase en este entorno.", false), "boot");
      booting.current = false;
      return;
    }
    try {
      const uid = await signIn(sb);
      if (!(await courtExists(sb, courtId))) {
        toError(new StepError("No encontramos esta cancha. Escanea de nuevo el QR de la cancha.", false), "boot");
        return;
      }
      const p = await getOrCreatePlayer(sb, uid);
      setPlayer(p);
      const parsed = AvatarSpecSchema.safeParse(p.avatar_spec);
      const active = await findActiveSession(sb, uid, courtId);
      if (parsed.success && active) {
        // ya hizo check-in en esta cancha: volver directo a su pantalla en vivo
        setSpec(parsed.data);
        setSession(active);
        setStep("oncourt");
        return;
      }
      setStep("camera");
    } catch (e) {
      toError(e, "boot");
    } finally {
      booting.current = false;
    }
  }, [sb, courtId, toError]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- arranque asíncrono del flujo
    void boot();
  }, [boot]);

  useEffect(() => {
    const url = photo?.url;
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [photo?.url]);

  const onPhoto = useCallback((blob: Blob) => {
    done.current = {}; // otra foto: se vuelve a subir y a analizar
    setPhoto({ blob, url: URL.createObjectURL(blob) });
    setStep("review");
  }, []);

  const retake = useCallback(() => {
    setPhoto(null);
    setFailure(null);
    setStep("camera");
  }, []);

  const analyzing = useRef(false);
  const analyze = useCallback(
    async (blob: Blob) => {
      if (!sb || !player || analyzing.current) return; // doble toque
      analyzing.current = true;
      setStep("analyzing");
      setFailure(null);
      try {
        if (!done.current.selfiePath) {
          setPhase("upload");
          done.current.selfiePath = await uploadSelfie(sb, player.id, blob);
        }
        setPhase("analyze");
        const next = await requestAvatarResult(done.current.selfiePath);
        setSpec(next.spec);
        setDemoData(next.demoData);
        setEnterError(null);
        setStep("style");
      } catch (e) {
        toError(e, "analyze");
      } finally {
        analyzing.current = false;
      }
    },
    [sb, player, toError],
  );

  const showReveal = useCallback(() => setStep((s) => (s === "style" ? "reveal" : s)), []);

  /** Guarda avatar_spec y PNG, registra la sesión `checked_in` y pasa a la pantalla en vivo. */
  const enterCourt = useCallback(async () => {
    if (!sb || !player || !spec) return;
    setEntering(true);
    setEnterError(null);
    try {
      if (done.current.pngPath === undefined) {
        try {
          const { toPng } = await import("@/components/avatar/toPng");
          const png = await withTimeout(toPng(spec, { size: 768, pose: "celebrate" }), "Generar la imagen de tu avatar", 10_000);
          done.current.pngPath = await uploadAvatarPng(sb, player.id, png);
        } catch (e) {
          console.warn("[checkin] se sigue sin PNG del avatar", e);
          done.current.pngPath = null; // la imagen es para compartir: no bloquea el check-in
        }
      }
      if (!done.current.profileSaved) {
        await saveProfile(sb, player.id, { avatar_spec: spec, selfie_path: done.current.selfiePath ?? null, avatar_png_path: done.current.pngPath ?? null });
        done.current.profileSaved = true;
      }
      const row = (await findActiveSession(sb, player.id, courtId)) ?? (await createSession(sb, courtId));
      setSession(row);
      setStep("oncourt");
    } catch (e) {
      setEnterError(e instanceof StepError ? e.message : "No pudimos registrarte en la cancha. Intenta de nuevo.");
    } finally {
      setEntering(false);
    }
  }, [sb, player, spec, courtId]);

  const chip = player ? (
    <span data-testid="player-code" className="num inline-flex min-h-8 items-center rounded-full border border-line-strong bg-surface px-3 text-lead font-bold">
      {player.player_code}
    </span>
  ) : undefined;
  const back = step === "review" || (step === "error" && photo) ? retake : undefined;
  const header = (
    <StepHeader step={STEP_NUMBER[step]} total={4} title="Check-in" onBack={back} backHref={step === "camera" || step === "boot" ? "/" : undefined} right={chip} />
  );

  return (
    <AppShell noNav header={header} data-testid="checkin-flow">
      {step === "boot" && (
        <div data-testid="step-boot" role="status" className="flex flex-1 flex-col items-center justify-center gap-3 text-text-2">
          <Spinner className="h-8 w-8" />
          <p className="text-body">Preparando tu ID de jugador…</p>
        </div>
      )}

      {step === "camera" && <CameraStep onPhoto={onPhoto} />}

      {step === "review" && photo && (
        <div data-testid="step-review" className="flex flex-1 flex-col">
          <div className="px-4 pb-2">
            <h1 className="num text-title font-extrabold uppercase">¿Te ves de pies a cabeza?</h1>
            <p className="text-body text-text-2">Se tiene que ver tu atuendo completo para armar tu avatar.</p>
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element -- blob local, no optimizable */}
          <img src={photo.url} alt="Tu foto" data-testid="photo-preview" className="mx-auto max-h-[56dvh] w-[min(calc(100%-32px),420px)] rounded-sheet border border-line-strong bg-surface object-contain" />
          <BottomBar>
            <Button size="lg" full onClick={() => void analyze(photo.blob)}>Usar esta foto</Button>
            <Button variant="ghost" full onClick={retake}>Repetir</Button>
          </BottomBar>
        </div>
      )}

      {step === "analyzing" && (
        <div data-testid="step-analyzing" role="status" className="flex flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
          {phase === "upload" && <Spinner className="h-10 w-10 text-accent" />}
          <h1 className="num text-title font-extrabold uppercase">{phase === "upload" ? "Subiendo tu foto" : "Leyendo tu estilo"}</h1>
          <p className="max-w-[32ch] text-body text-text-2">{phase === "upload" ? "Un momento, va directo y seguro." : "Leemos tu atuendo para vestir a tu avatar. Tarda unos segundos."}</p>
          {phase === "analyze" && <StyleReadSkeleton />}
        </div>
      )}

      {step === "style" && spec && <StyleRead spec={spec} onDone={showReveal} />}

      {step === "reveal" && spec && player && (
        <div data-testid="step-reveal" className="flex flex-1 flex-col">
          <div className="relative h-[64dvh] min-h-[420px]">
            {demoData && (
              <span data-testid="demo-data-badge" className="num absolute left-4 top-4 z-10 inline-flex min-h-8 items-center rounded-full border border-line-strong bg-surface px-3 text-body font-bold uppercase text-text-2">
                Datos de ejemplo
              </span>
            )}
            <AvatarReveal spec={spec} playerCode={player.player_code} />
          </div>
          <BottomBar>
            {enterError && <p role="alert" className="text-center text-body text-bad">{enterError}</p>}
            <Button size="lg" full loading={entering} onClick={() => void enterCourt()}>
              {enterError ? "Reintentar" : "Entrar a la cancha"}
            </Button>
          </BottomBar>
        </div>
      )}

      {step === "oncourt" && sb && spec && session && player && <OnCourt sb={sb} session={session} spec={spec} playerCode={player.player_code} />}

      {step === "error" && failure && (
        <div data-testid="step-error" className="flex flex-1 flex-col">
          <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
            <h1 className="num text-title font-extrabold uppercase">{failure.halfBody ? "Necesitamos verte completo" : "Algo no salió bien"}</h1>
            <p role="alert" className="max-w-[34ch] text-body text-text-2">{failure.message}</p>
          </div>
          <BottomBar>
            {!(failure.canRetake && photo) && <Button size="lg" full onClick={() => (failure.action === "analyze" && photo ? void analyze(photo.blob) : void boot())}>Reintentar</Button>}
            {photo && (
              <Button variant={failure.canRetake ? "primary" : "ghost"} size={failure.canRetake ? "lg" : "md"} full onClick={retake}>Tomar otra foto</Button>
            )}
          </BottomBar>
        </div>
      )}
    </AppShell>
  );
}
