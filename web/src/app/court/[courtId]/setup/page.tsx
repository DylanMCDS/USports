import type { Metadata } from "next";
import { cookies } from "next/headers";
import { AppShell } from "@/components/ui/AppShell";
import { SetupConsole } from "@/components/court-setup/SetupConsole";
import { SETUP_ERROR, type SetupData, type SetupState } from "@/components/court-setup/types";
import { DEFAULT_CORNERS } from "@/components/demo/calibration";
import { createClient } from "@/lib/supabase/server";
import { ORGANIZER_COOKIE, isOrganizer } from "./access";
import { loadSetup } from "./load";

export const metadata: Metadata = { title: "Ajustes de la cancha · USports", robots: { index: false } };
export const dynamic = "force-dynamic";

// Miniatura de ejemplo para `?fixture=`: un SVG propio, sin red.
const FIXTURE_THUMB =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 160 90'><rect width='160' height='90' fill='rgb(32,36,42)'/><path d='M10 80 L150 80 L125 30 L35 30 Z' fill='none' stroke='rgb(120,130,140)' stroke-width='1'/><path d='M80 30 L80 80 M22 55 L138 55' stroke='rgb(90,98,108)' stroke-width='0.6'/></svg>`, // design-lint: ok (miniatura de ejemplo, solo en desarrollo)
  );

function fixtureState(name: string): SetupState | null {
  const base: SetupData = {
    courtId: "demo-court",
    camera: { connected: true, fps: 24.8, latency_ms: 180, last_frame_at: "2026-12-12T12:00:00Z", error: null },
    thumbUrl: FIXTURE_THUMB,
    corners: DEFAULT_CORNERS,
    widthM: 15,
    lengthM: 14,
  };
  switch (name) {
    case "ok": return { kind: "ok", data: base };
    case "disconnected":
      return { kind: "ok", data: { ...base, camera: { connected: false, fps: 0, latency_ms: null, last_frame_at: null, error: "No se pudo conectar con la cámara. Revisa que esté encendida y en la misma red." } } };
    case "none": return { kind: "ok", data: { ...base, camera: null, thumbUrl: null } };
    case "loading": return { kind: "loading" };
    case "error": return { kind: "error", message: SETUP_ERROR };
    default: return null;
  }
}

function OrganizerOnly() {
  return (
    <AppShell alwaysNav>
      <div className="mx-auto flex w-full max-w-[560px] flex-1 flex-col justify-center gap-4 px-4 py-16">
        <div data-testid="organizer-only" className="flex flex-col gap-4">
          <h1 className="num text-h1 font-extrabold uppercase">Solo para el organizador</h1>
          <p className="text-body text-text-2">Entra con la cuenta del organizador de la cancha para cambiar el encuadre o emparejar la tablet.</p>
        </div>
      </div>
    </AppShell>
  );
}

export default async function SetupPage({ params, searchParams }: PageProps<"/court/[courtId]/setup">) {
  const { courtId } = await params;
  const sp = await searchParams;
  const fixture = Array.isArray(sp.fixture) ? sp.fixture[0] : sp.fixture;

  // Solo en desarrollo y pruebas: nunca se salta al organizador en producción.
  const demo = process.env.NODE_ENV !== "production" && fixture ? fixtureState(fixture) : null;
  if (!demo) {
    let role: string | null = null;
    try {
      const { data } = await (await createClient()).auth.getUser();
      role = (data.user?.app_metadata?.role as string | undefined) ?? null;
    } catch {
      role = null;
    }
    const token = (await cookies()).get(ORGANIZER_COOKIE)?.value ?? null;
    if (!isOrganizer({ token, role })) return <OrganizerOnly />;
  }

  const state = demo ?? (await loadSetup(courtId));
  return <SetupConsole state={state} />;
}
