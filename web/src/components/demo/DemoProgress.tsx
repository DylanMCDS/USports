"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AvatarSpec } from "@/lib/contracts";
import { withTimeout, type SessionRow } from "@/components/checkin/api";
import { TrackedVideo } from "@/components/tracking/TrackedVideo";
import type { Tracks } from "@/lib/contracts";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ProgressRing } from "@/components/ui/ProgressRing";
import type { Corners } from "./calibration";
import { humanStage } from "./stages";

const Avatar3D = dynamic(() => import("@/components/avatar/Avatar3D"), { ssr: false, loading: () => <div className="skeleton h-full w-full" /> });

const POLL_MS = 3000; // red de seguridad si Realtime se cae
const COLS = "id, status, stage, progress, error, tracks_path";

async function fetchRow(sb: SupabaseClient, id: string): Promise<Row | null> {
  const { data, error } = await withTimeout(sb.from("sessions").select(COLS).eq("id", id), "Leer tu sesión");
  return error ? null : ((data?.[0] as Row | undefined) ?? null);
}

type Row = SessionRow & { tracks_path?: string | null };

type Props = {
  sb: SupabaseClient;
  sessionId: string;
  spec: AvatarSpec;
  /** Video local para la vista previa (object URL) y las esquinas elegidas. */
  previewUrl: string | null;
  corners: Corners;
  onRetry: () => void;
};

/** Etapas con nombre humano, avatar driblando, anillo de progreso por Realtime y vista previa; al terminar abre `/s/[id]`. */
export default function DemoProgress({ sb, sessionId, spec, previewUrl, corners, onRetry }: Props) {
  const router = useRouter();
  const [row, setRow] = useState<Row>({ id: sessionId, status: "processing", stage: null, progress: 0, error: null });
  const navigated = useRef(false);
  const [tracks, setTracks] = useState<Tracks | null>(null);
  const tracksPath = row.tracks_path ?? null;

  // la vista previa del tracking aparece en cuanto el worker sube tracks.json
  useEffect(() => {
    if (!tracksPath) return;
    let stop = false;
    void (async () => {
      try {
        const { data } = await sb.auth.getSession();
        const res = await fetch(`/api/demo/tracks?session_id=${sessionId}`, { headers: { authorization: `Bearer ${data.session?.access_token ?? ""}` } });
        if (!res.ok) return;
        const body = (await res.json()) as { tracks?: Tracks };
        if (!stop && body.tracks) setTracks(body.tracks);
      } catch {
        /* la vista previa es opcional: sin ella se sigue con el video local */
      }
    })();
    return () => {
      stop = true;
    };
  }, [sb, sessionId, tracksPath]);

  useEffect(() => {
    let stop = false;
    let finished = false;
    const apply = (next: Partial<Row> | null | undefined) => {
      if (stop || !next?.status) return;
      if (next.status === "failed" || next.status === "ready") finished = true;
      setRow((prev) => ({ ...prev, ...next, progress: Math.max(prev.progress, next.progress ?? 0) }));
    };
    const channel = sb
      .channel(`demo-session-${sessionId}`)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "sessions", filter: `id=eq.${sessionId}` }, (p) => apply(p.new as Row))
      .subscribe();
    let inflight = false;
    const poll = setInterval(() => {
      if (finished) return clearInterval(poll);
      if (inflight) return;
      inflight = true;
      void fetchRow(sb, sessionId)
        .then(apply)
        .finally(() => {
          inflight = false;
        });
    }, POLL_MS);
    return () => {
      stop = true;
      clearInterval(poll);
      void sb.removeChannel(channel);
    };
  }, [sb, sessionId]);

  useEffect(() => {
    if (row.status === "ready" && !navigated.current) {
      navigated.current = true;
      router.push(`/s/${sessionId}`);
    }
  }, [row.status, sessionId, router]);

  const failed = row.status === "failed";
  const ready = row.status === "ready";
  const points = corners.map((c) => `${c.x * 100},${c.y * 100}`).join(" ");

  return (
    <div data-testid="demo-progress" className="grid gap-8 md:grid-cols-2 md:items-center">
      <div className="relative mx-auto h-[360px] w-full max-w-[420px] md:h-[460px]">
        <Avatar3D spec={spec} pose={failed ? "idle" : "dribble"} />
        {!failed && (
          <div className="absolute right-2 top-2">
            <ProgressRing label="Analizando tu partido" value={ready ? 100 : row.progress} size={84} stroke={8}>
              <span className="num text-lead font-extrabold">{Math.round(ready ? 100 : row.progress)}</span>
            </ProgressRing>
          </div>
        )}
      </div>
      <div className="flex flex-col gap-4">
        <h1 className="num text-h1 font-extrabold uppercase" aria-live="polite">
          {failed ? "No pudimos analizar tu partido" : ready ? "Tu resumen está listo" : "Analizando tu partido"}
        </h1>
        <div role="status" className="flex flex-col gap-3">
          <Badge tone={failed ? "bad" : ready ? "ok" : "accent"} solid={!failed && !ready}>
            {failed ? "Con error" : ready ? "Listo" : "Procesando"}
          </Badge>
          {failed ? (
            <p data-testid="demo-error" className="max-w-[44ch] text-body text-bad">
              {row.error ?? "Algo salió mal al analizar el video."}
            </p>
          ) : (
            <p data-testid="demo-stage" className="num text-title font-bold">
              {ready ? "Abriendo tu resumen…" : humanStage(row.stage)}
            </p>
          )}
          {!failed && !ready && <p className="max-w-[44ch] text-body text-text-2">Puede tardar unos minutos. No cierres esta pantalla.</p>}
        </div>
        {previewUrl && !failed && (
          <figure data-testid="demo-preview" className="relative overflow-hidden rounded-tile border border-line bg-black">
            {tracks ? (
              <TrackedVideo sources={[{ src: previewUrl, type: "video/mp4" }]} tracks={tracks} calibration={corners} loop autoPlay label="Vista previa del tracking" />
            ) : (
              <video src={previewUrl} muted loop autoPlay playsInline className="aspect-video w-full object-contain" aria-label="Vista previa de tu video" />
            )}
            <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
              <polygon points={points} fill="color-mix(in srgb, var(--glow) 12%, transparent)" stroke="var(--glow)" strokeWidth="0.5" vectorEffect="non-scaling-stroke" />
            </svg>
            <figcaption className="absolute bottom-2 left-2">
              <Badge tone={tracks ? "ok" : "neutral"}>{tracks ? "Tracking listo" : "Tu cancha marcada"}</Badge>
            </figcaption>
          </figure>
        )}
        {failed && (
          <div className="flex flex-wrap gap-3">
            <Button size="lg" onClick={onRetry}>Volver a intentar</Button>
          </div>
        )}
        {ready && <Button size="lg" href={`/s/${sessionId}`}>Ver mi resumen</Button>}
      </div>
    </div>
  );
}
