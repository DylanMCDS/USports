"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { FetchCourtEvents } from "@/lib/court-events";
import PhotoChoice from "./PhotoChoice";

// Sin .env.local el cliente real no existe: el arnés usa uno con valores de relleno (la red la simula la prueba).
const fetchEvents: FetchCourtEvents = async (courtId, afterSeq) => {
  const sb = createClient({ url: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://localhost:54321", anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "lab-anon-key" });
  const { data, error } = await sb.rpc("court_events", { court_id: courtId, after_seq: afterSeq });
  if (error) throw new Error(error.message);
  return Array.isArray(data) ? data : [];
};

/** Arnés de prueba: monta <PhotoChoice> y deja ver a dónde avanzó, hasta que CheckinFlow lo monte. */
export default function PhotoChoiceLab({ courtId, playerCode }: { courtId: string; playerCode: string }) {
  const [result, setResult] = useState<"celular" | "tablet" | null>(null);
  if (result === "tablet") {
    return (
      <main className="grid min-h-screen place-items-center p-4">
        <p data-testid="lab-result">tablet</p>
        <p>Leemos tu estilo</p>
      </main>
    );
  }
  if (result === "celular") {
    return (
      <main className="grid min-h-screen place-items-center p-4">
        <p data-testid="lab-result">celular</p>
      </main>
    );
  }
  return <PhotoChoice courtId={courtId} playerCode={playerCode} onPhone={() => setResult("celular")} onTabletPhoto={() => setResult("tablet")} fetchEvents={fetchEvents} />;
}
