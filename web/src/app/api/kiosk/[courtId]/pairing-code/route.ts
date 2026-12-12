import { reply, requireOrganizer } from "@/lib/kiosk/http";
import { issuePairingCode } from "@/lib/kiosk/pairing";
import { getKioskStore } from "@/lib/kiosk/store";

export const dynamic = "force-dynamic";

/** `POST /api/kiosk/[courtId]/pairing-code`: el organizador genera el código de un solo uso para su cancha. */
export async function POST(req: Request, { params }: { params: Promise<{ courtId: string }> }) {
  const { courtId } = await params;
  if (!(await requireOrganizer(req))) return reply({ error: "no_autorizado" }, 401);
  try {
    const r = await issuePairingCode(getKioskStore(), new Date(), courtId);
    if (!r.ok) return reply({ error: r.error }, r.status);
    return reply({ code: r.code, expires_at: r.expires_at });
  } catch (e) {
    console.error("[kiosk/pairing-code]", e instanceof Error ? e.message : e);
    return reply({ error: "no_disponible" }, 503);
  }
}
