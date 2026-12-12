"use client";

import { useCallback, useEffect, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";

type Tablet = { kind: "checking" } | { kind: "online" } | { kind: "offline" } | { kind: "unknown" };
type Code = { code: string; expiresAt: string };

const STATUS_EVERY_MS = 10_000;

/** Emparejar la tablet (CS-051): código de un solo uso y si la tablet está en línea. */
export default function TabletPanel({ courtId }: { courtId: string }) {
  const [tablet, setTablet] = useState<Tablet>({ kind: "checking" });
  const [code, setCode] = useState<Code | null>(null);
  const [busy, setBusy] = useState(false);
  const [codeError, setCodeError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const r = await fetch(`/api/kiosk/${encodeURIComponent(courtId)}/status`, { cache: "no-store" });
      if (!r.ok) throw new Error(String(r.status));
      const j = (await r.json()) as { online?: boolean };
      setTablet({ kind: j.online ? "online" : "offline" });
    } catch {
      setTablet({ kind: "unknown" });
    }
  }, [courtId]);

  useEffect(() => {
    const first = setTimeout(refresh, 0);
    const every = setInterval(refresh, STATUS_EVERY_MS);
    return () => {
      clearTimeout(first);
      clearInterval(every);
    };
  }, [refresh]);

  const generate = async () => {
    setBusy(true);
    setCodeError(null);
    try {
      const r = await fetch(`/api/kiosk/${encodeURIComponent(courtId)}/pairing-code`, { method: "POST" });
      if (!r.ok) throw new Error(String(r.status));
      const j = (await r.json()) as { code: string; expires_at: string };
      setCode({ code: j.code, expiresAt: j.expires_at });
    } catch {
      setCodeError("No pudimos generar el código. Inténtalo de nuevo.");
    } finally {
      setBusy(false);
    }
  };

  const label =
    tablet.kind === "online" ? "Tablet en línea" : tablet.kind === "offline" ? "Tablet sin conexión" : tablet.kind === "unknown" ? "No pudimos consultar la tablet" : "Buscando la tablet…";

  return (
    <section aria-labelledby="tablet-h" className="rounded-tile border border-line bg-surface p-4">
      <h2 id="tablet-h" className="font-display text-lead font-bold">Tablet de la cancha</h2>
      <div data-testid="tablet-status" className="mt-2">
        <Badge tone={tablet.kind === "online" ? "ok" : tablet.kind === "offline" ? "warn" : "neutral"}>{label}</Badge>
      </div>
      <div className="mt-4">
        {code ? (
          <div>
            <p className="text-body text-text-2">Escribe este código en la tablet. Sirve una sola vez.</p>
            <p data-testid="pairing-code" className="num mt-2 font-display text-[50px] leading-none font-extrabold tracking-wider text-glow">{code.code}</p>
          </div>
        ) : (
          <Button variant="primary" loading={busy} onClick={generate}>Generar código</Button>
        )}
        {codeError && <p role="alert" className="mt-2 text-body text-bad">{codeError}</p>}
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button href={`/court/${courtId}/tablet`} variant="ghost">Abrir la tablet</Button>
        <Button href={`/court/${courtId}/camera`} variant="ghost">Abrir la estación de respaldo</Button>
      </div>
    </section>
  );
}
