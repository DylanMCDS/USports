"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AvatarSpec } from "@/lib/contracts";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ProgressRing } from "@/components/ui/ProgressRing";
import { fetchSession, type SessionRow } from "./api";
import EnableNotifications from "@/components/ready-notify/EnableNotifications";
import { notifyReady } from "@/components/ready-notify/notifyReady";
import { BottomBar } from "./ui";

const Avatar3D = dynamic(() => import("@/components/avatar/Avatar3D"), { ssr: false, loading: () => <div className="skeleton h-full w-full" /> });

const POLL_MS = 3000; // red de seguridad si Realtime se cae
const POLL_MAX_MS = 30_000; // tope del retroceso cuando las lecturas fallan
const GO_TO_SUMMARY_MS = 1500; // deja ver «Listo» antes de abrir el resumen

/** «Estás en cancha»: estado en vivo de la sesión (Realtime + sondeo) hasta que el resumen está listo. */
export default function OnCourt({ sb, session, spec, playerCode }: { sb: SupabaseClient; session: SessionRow; spec: AvatarSpec; playerCode: string }) {
  const router = useRouter();
  const [row, setRow] = useState<SessionRow>(session);
  const navigated = useRef(false);

  useEffect(() => {
    let stop = false;
    let finished = false; // failed o ready: ya no hay nada que sondear
    const apply = (next: Partial<SessionRow> | null | undefined) => {
      if (stop || !next?.status) return;
      if (next.status === "failed" || next.status === "ready") finished = true;
      setRow((prev) => ({ ...prev, ...next }));
    };
    const channel = sb
      .channel(`checkin-session-${session.id}`)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "sessions", filter: `id=eq.${session.id}` }, (p) => apply(p.new as SessionRow))
      .subscribe();
    // Sondeo de respaldo con retroceso: duplica la espera mientras las lecturas fallan y vuelve a POLL_MS al acertar.
    let delay = POLL_MS;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = () => {
      if (stop || finished) return;
      fetchSession(sb, session.id)
        .then((next) => {
          delay = next ? POLL_MS : Math.min(delay * 2, POLL_MAX_MS);
          apply(next);
        })
        .catch(() => {
          delay = Math.min(delay * 2, POLL_MAX_MS);
        })
        .finally(() => {
          if (!stop && !finished) timer = setTimeout(tick, delay);
        });
    };
    timer = setTimeout(tick, delay);
    return () => {
      stop = true;
      clearTimeout(timer);
      void sb.removeChannel(channel);
    };
  }, [sb, session.id]);

  useEffect(() => {
    if (row.status !== "ready" || navigated.current) return;
    navigated.current = true;
    const open = () => router.push(`/s/${session.id}`);
    notifyReady({ onOpen: open });
    setTimeout(open, GO_TO_SUMMARY_MS);
  }, [row.status, session.id, router]);

  const processing = row.status === "processing";
  const failed = row.status === "failed";
  const ready = row.status === "ready";
  const title = failed ? "No pudimos procesar tu partido" : ready ? "Tu resumen está listo" : processing ? "Procesando tu partido" : "Estás en cancha";
  const statusText = failed
    ? "Algo salió mal al analizar el video."
    : ready
      ? "Abriendo tu resumen…"
      : processing
        ? "Estamos analizando tu video. No cierres esta pantalla."
        : "Guarda el teléfono y juega normal. Te avisamos aquí cuando termine.";

  return (
    <div data-testid="step-oncourt" className="flex flex-1 flex-col">
      <div className="relative mx-auto h-[360px] w-full max-w-[420px]">
        <Avatar3D spec={spec} pose={processing ? "dribble" : "idle"} />
        {processing && (
          <div className="absolute right-4 top-4">
            <ProgressRing label="Procesando tu partido" value={row.progress} size={76} stroke={7}>
              <span className="num text-lead font-extrabold">{Math.round(row.progress)}</span>
            </ProgressRing>
          </div>
        )}
      </div>
      <div className="flex flex-col items-center gap-3 px-4 text-center">
        <h1 className="num relative z-10 pt-2 text-h1 font-extrabold uppercase" style={{ lineHeight: 1.15 }} aria-live="polite">{title}</h1>
        <div data-testid="oncourt-status" role="status" className="flex flex-col items-center gap-2">
          <Badge tone={failed ? "bad" : processing ? "accent" : "ok"} solid={processing}>
            {failed ? "Con error" : ready ? "Listo" : processing ? "Procesando" : row.status === "recording" ? "Grabando" : "En cancha"}
          </Badge>
          <p className="max-w-[34ch] text-body text-text-2">{statusText}</p>
          {processing && row.stage && <p className="text-body text-text">{row.stage}</p>}
          {failed && row.error && <p className="max-w-[34ch] text-body text-bad">{row.error}</p>}
        </div>
        <span className="num text-lead font-bold text-glow">{playerCode}</span>
        {!ready && !failed && <EnableNotifications />}
      </div>
      {ready && (
        <BottomBar>
          <Button size="lg" full href={`/s/${session.id}`}>Ver mi resumen</Button>
        </BottomBar>
      )}
    </div>
  );
}
