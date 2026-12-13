"use client";
/**
 * Tablet de la cancha (CS-052): QR grande en reposo, pantalla siempre encendida (Wake Lock), pantalla completa,
 * latido al servidor y reconexión automática. Se empareja una vez con el código de un solo uso (CS-051).
 * La captura de foto (CS-053) se monta en `capture` cuando exista.
 */
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import ArrivalsQueue from "@/components/arrivals/ArrivalsQueue";

export const TOKEN_KEY = "usports.tablet.token";
const HEARTBEAT_MS = 20_000;
const RETRY_MS = 3_000;

type WakeSentinel = { release: () => Promise<void> };
type WakeNav = Navigator & { wakeLock?: { request: (type: "screen") => Promise<WakeSentinel> } };

/** Mantiene la pantalla encendida; la vuelve a pedir al regresar a la pestaña (el sistema la suelta al ocultarse). */
function useWakeLock() {
  useEffect(() => {
    let sentinel: WakeSentinel | null = null;
    let alive = true;
    const acquire = async () => {
      const wl = (navigator as WakeNav).wakeLock;
      if (!wl || document.visibilityState === "hidden") return;
      try {
        const s = await wl.request("screen");
        if (alive) sentinel = s;
        else void s.release();
      } catch {
        /* sin permiso o sin batería: la tablet sigue funcionando */
      }
    };
    void acquire();
    document.addEventListener("visibilitychange", acquire);
    return () => {
      alive = false;
      document.removeEventListener("visibilitychange", acquire);
      void sentinel?.release().catch(() => {});
    };
  }, []);
}

/** Latido con reintento corto si falla y de inmediato al volver la red. `online` = el último latido llegó. */
function useHeartbeat(courtId: string, token: string | null, onRevoked: () => void) {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    if (!token) return;
    let timer: ReturnType<typeof setTimeout>;
    let alive = true;
    const beat = async () => {
      clearTimeout(timer);
      let ok = false;
      try {
        const res = await fetch(`/api/kiosk/${courtId}/heartbeat`, { method: "POST", headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
        if (res.status === 401) return alive ? onRevoked() : undefined;
        ok = res.ok;
      } catch {
        ok = false;
      }
      if (!alive) return;
      setOnline(ok);
      timer = setTimeout(beat, ok ? HEARTBEAT_MS : RETRY_MS);
    };
    const wake = () => void beat();
    void beat();
    window.addEventListener("online", wake);
    return () => {
      alive = false;
      clearTimeout(timer);
      window.removeEventListener("online", wake);
    };
  }, [courtId, token, onRevoked]);
  return online;
}

function PairForm({ courtId, onPaired }: { courtId: string; onPaired: (token: string) => void }) {
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/kiosk/pair", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code }) });
      const body = (await res.json().catch(() => ({}))) as { token?: string; court_id?: string };
      if (!res.ok || !body.token) setError("Código inválido o vencido. Pide uno nuevo al organizador.");
      else if (body.court_id !== courtId) setError("Ese código es de otra cancha.");
      else onPaired(body.token);
    } catch {
      setError("Sin conexión. Reintenta en un momento.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="flex w-full max-w-md flex-col gap-5 text-center">
      <h1 className="num text-h1 font-extrabold uppercase md:text-hero">Empareja esta tablet</h1>
      <p className="text-text-2">Escribe el código de un solo uso que te dio el organizador.</p>
      <input
        data-testid="pair-code"
        value={code}
        onChange={(e) => setCode(e.target.value.toUpperCase())}
        autoComplete="off"
        autoCapitalize="characters"
        aria-label="Código de emparejamiento"
        placeholder="XXXX-XXXX"
        className="num mt-3 min-w-0 rounded-control border border-line-strong bg-surface px-3 py-5 text-center text-h2 tracking-widest placeholder:text-text-2 focus:border-glow"
      />
      {error && <p role="alert" className="text-body text-bad">{error}</p>}
      <Button type="submit" size="lg" disabled={busy || code.trim().length < 8}>
        {busy ? "Emparejando…" : "Emparejar"}
      </Button>
    </form>
  );
}

export default function TabletScreen({ courtId, url, svg, capture }: { courtId: string; url: string; svg: string; capture?: ReactNode }) {
  const [token, setToken] = useState<string | null | undefined>(undefined); // undefined = aún leyendo el almacenamiento
  useEffect(() => {
    queueMicrotask(() => setToken(localStorage.getItem(TOKEN_KEY)));
  }, []);
  const revoke = useCallback(() => {
    localStorage.removeItem(TOKEN_KEY);
    setToken(null);
  }, []);
  const paired = (t: string) => {
    localStorage.setItem(TOKEN_KEY, t);
    setToken(t);
  };

  useWakeLock();
  const online = useHeartbeat(courtId, token ?? null, revoke);
  const goFullscreen = () => void document.documentElement.requestFullscreen?.().catch(() => {});

  return (
    <main className="relative isolate flex min-h-dvh flex-col items-center justify-center gap-8 overflow-hidden bg-bg px-6 py-12 text-center">
      <div
        aria-hidden
        className="breathe absolute inset-0 -z-10"
        style={{ background: "radial-gradient(ellipse 60% 55% at 50% 42%, color-mix(in srgb, var(--glow) 24%, transparent), transparent 70%)" }} // design-lint: ok — foco de luz de la firma, igual que /qr y /tv
      />
      {token === undefined ? <p role="status" className="text-lead text-text-2">Preparando la tablet…</p> : token === null ? (
        <PairForm courtId={courtId} onPaired={paired} />
      ) : (
        <>
          <h1 className="num text-h1 font-extrabold uppercase md:text-hero">Escanea y entra a la cancha</h1>
          <div
            data-testid="qr-code"
            role="img"
            aria-label="Código QR para hacer check-in en esta cancha"
            className="rise w-[min(78vw,62dvh)] rounded-sheet bg-text p-4 shadow-[0_0_80px_-10px_color-mix(in_srgb,var(--glow)_55%,transparent)] [&>svg]:h-auto [&>svg]:w-full" // design-lint: ok — fondo y brillo del QR, igual que /qr (mismo valor que --text)
            dangerouslySetInnerHTML={{ __html: svg }}
          />
          <p className="text-lead text-text-2">Apunta la cámara de tu celular. Tu avatar te espera.</p>
          <p data-testid="qr-url" className="text-body text-text-2">{url}</p>
          {capture}
          <button type="button" onClick={goFullscreen} className="absolute bottom-4 right-4 min-h-11 rounded-sheet border border-line px-4 py-2 text-caption text-text-2">
            Pantalla completa
          </button>
          {!online && (
            <p data-testid="tablet-offline" role="status" className="absolute inset-x-4 top-4 rounded-sheet border border-line bg-surface px-4 py-3 text-center text-caption text-text">
              Sin conexión. Reconectando…
            </p>
          )}
          <ArrivalsQueue courtId={courtId} qr={<div className="[&>svg]:h-auto [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: svg }} />} />
        </>
      )}
    </main>
  );
}
