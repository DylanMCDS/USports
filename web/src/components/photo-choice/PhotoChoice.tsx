"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { subscribePhotoEvents } from "@/components/kiosk-capture/events";
import type { FetchCourtEvents } from "@/lib/court-events";

export type PhotoChoiceProps = {
  courtId: string;
  /** Código del jugador (`US-XXXX`): con él se reconoce el `photo_taken` propio. */
  playerCode: string;
  /** El jugador (o la falta de tablet) lleva la foto al celular. */
  onPhone: () => void;
  /** La tablet ya subió la foto de este jugador: sigue «Leemos tu estilo». */
  onTabletPhoto: () => void;
  pollMs?: number;
  /** Para pruebas: de dónde salen los eventos de la cancha (por defecto, la RPC pública `court_events`). */
  fetchEvents?: FetchCourtEvents;
};

type TurnView = { status: "waiting" | "in_turn" | "taken" | "cancelled" | "expired"; position: number; expires_at: string };
type Phase = "checking" | "choose" | "requesting" | "waiting" | "expired";

const turnUrl = "/api/kiosk/turn";
const JSON_HEADERS = { "content-type": "application/json" };

function parseTurn(x: unknown): TurnView | null {
  const t = x as Partial<TurnView> | null;
  return t && typeof t.status === "string" && typeof t.position === "number" ? (t as TurnView) : null;
}

const before = (n: number) => (n === 1 ? "Hay 1 persona antes que tú" : `Hay ${n} personas antes que tú`);

/**
 * «¿Dónde te tomas la foto?». La tablet solo se ofrece si hay una emparejada y en línea; si no (o si no se
 * puede saber), se va directo al celular. Nunca deja al jugador atorado: siempre hay «Mejor con mi celular».
 */
export default function PhotoChoice({ courtId, playerCode, onPhone, onTabletPhoto, pollMs = 2000, fetchEvents }: PhotoChoiceProps) {
  const [phase, setPhase] = useState<Phase>("checking");
  const [turn, setTurn] = useState<TurnView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const finished = useRef(false);
  const cbs = useRef({ onPhone, onTabletPhoto });
  useEffect(() => {
    cbs.current = { onPhone, onTabletPhoto };
  });

  const goPhone = useCallback(() => {
    if (finished.current) return;
    finished.current = true;
    cbs.current.onPhone();
  }, []);
  const goTablet = useCallback(() => {
    if (finished.current) return;
    finished.current = true;
    cbs.current.onTabletPhoto();
  }, []);

  // ¿hay una tablet en línea? Si no, o si falla la consulta, directo al celular.
  useEffect(() => {
    const ctl = new AbortController();
    (async () => {
      try {
        const r = await fetch(`/api/kiosk/${encodeURIComponent(courtId)}/status`, { cache: "no-store", signal: ctl.signal });
        const s = r.ok ? ((await r.json()) as { paired?: boolean; online?: boolean }) : null;
        if (ctl.signal.aborted) return;
        if (s?.paired && s.online) setPhase("choose");
        else goPhone();
      } catch {
        if (!ctl.signal.aborted) goPhone();
      }
    })();
    return () => ctl.abort();
  }, [courtId, goPhone]);

  const waiting = phase === "waiting";

  // mientras espera: el turno se consulta cada tanto y el evento de la cancha con mi código también avanza
  useEffect(() => {
    if (!waiting) return;
    let stopped = false;
    const poll = async () => {
      try {
        const r = await fetch(`${turnUrl}?court_id=${encodeURIComponent(courtId)}`, { cache: "no-store" });
        if (stopped || !r.ok) return;
        const t = parseTurn(await r.json());
        if (!t || stopped) return;
        if (t.status === "taken") goTablet();
        else if (t.status === "expired" || t.status === "cancelled") setPhase("expired");
        else setTurn(t);
      } catch {
        /* la siguiente vuelta reintenta; el botón del celular sigue ahí */
      }
    };
    const timer = setInterval(poll, pollMs);
    const stopEvents = subscribePhotoEvents(courtId, (e) => {
      if (e.kind === "photo_taken" && e.player_code === playerCode) goTablet();
    }, { fetchEvents });
    return () => {
      stopped = true;
      clearInterval(timer);
      stopEvents();
    };
  }, [waiting, courtId, playerCode, pollMs, fetchEvents, goTablet]);

  const requestTurn = useCallback(async () => {
    setError(null);
    setPhase("requesting");
    try {
      const r = await fetch(turnUrl, { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ court_id: courtId }) });
      const t = r.ok ? parseTurn(await r.json()) : null;
      if (!t) throw new Error("turn");
      if (t.status === "taken") return goTablet();
      setTurn(t);
      setPhase(t.status === "expired" || t.status === "cancelled" ? "expired" : "waiting");
    } catch {
      setError("No pudimos pedir tu turno en la tablet. Intenta otra vez o usa tu celular.");
      setPhase("choose");
    }
  }, [courtId, goTablet]);

  const switchToPhone = useCallback(async () => {
    // libera su lugar en la fila; si falla no importa, el turno vence solo
    if (phase === "waiting") await fetch(turnUrl, { method: "DELETE" }).catch(() => undefined);
    goPhone();
  }, [phase, goPhone]);

  if (phase === "checking") {
    return (
      <main className="grid min-h-dvh place-items-center p-4" aria-busy="true">
        <p className="text-text-2">Un momento…</p>
      </main>
    );
  }

  const ahead = turn?.status === "waiting" ? turn.position : 0;
  const shell = "mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-6 p-4";

  if (phase === "waiting" || phase === "requesting") {
    return (
      <main className={shell}>
        {phase === "waiting" && (
          <p aria-hidden className="font-display text-[96px] font-extrabold leading-none text-accent tabular-nums">
            {ahead > 0 ? ahead : "1"}
          </p>
        )}
        <div role="status" aria-live="polite" className="flex flex-col gap-2">
          <h1 className="font-display text-h2 font-extrabold leading-tight">
            {phase === "requesting" ? "Pidiendo tu turno…" : ahead > 0 ? before(ahead) : "Ponte frente a la tablet · eres el siguiente"}
          </h1>
          <p className="text-text-2">
            {ahead > 0 ? "La tablet te llama cuando sea tu turno. No cierres esta pantalla." : "La tablet te tomará la foto de cuerpo entero. Esta pantalla sigue sola."}
          </p>
        </div>
        <Button variant="ghost" full size="lg" onClick={() => void switchToPhone()} disabled={phase === "requesting"}>
          Mejor con mi celular
        </Button>
      </main>
    );
  }

  if (phase === "expired") {
    return (
      <main className={shell}>
        <div role="status" aria-live="polite" className="flex flex-col gap-2">
          <h1 className="font-display text-h2 font-extrabold leading-tight">Se acabó tu turno</h1>
          <p className="text-text-2">Pide otro turno en la tablet o tómate la foto con tu celular.</p>
        </div>
        <div className="flex flex-col gap-3">
          <Button full size="lg" onClick={() => void requestTurn()}>
            Pedir turno otra vez
          </Button>
          <Button variant="ghost" full size="lg" onClick={goPhone}>
            Mejor con mi celular
          </Button>
        </div>
      </main>
    );
  }

  const option = "flex min-h-[18dvh] w-full flex-col items-start justify-center gap-2 rounded-tile px-6 py-5 text-left";
  return (
    <main className={shell}>
      <h1 className="font-display text-h2 font-extrabold leading-tight">¿Dónde te tomas la foto?</h1>
      {error && (
        <p role="alert" className="text-bad">
          {error}
        </p>
      )}
      <div className="flex flex-col gap-3">
        <button
          type="button"
          onClick={() => void requestTurn()}
          className={`${option} bg-accent text-accent-ink transition-transform duration-[160ms] active:scale-[0.97]`}
        >
          <span className="text-lead font-bold">En la tablet de la cancha</span>
          <span className="text-body">Ponte frente a ella, sin sacar tu celular</span>
        </button>
        <button
          type="button"
          onClick={goPhone}
          className={`${option} border border-line-strong bg-transparent text-text transition-transform duration-[160ms] hover:border-text hover:bg-surface active:scale-[0.97]`}
        >
          <span className="text-lead font-bold">Con mi celular</span>
          <span className="text-body text-text-2">Con la cámara de tu celular o una foto que ya tengas</span>
        </button>
      </div>
    </main>
  );
}
