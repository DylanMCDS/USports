import { reply, tabletToken } from "@/lib/kiosk/http";
import { authenticateDevice } from "@/lib/kiosk/pairing";
import { getKioskStore } from "@/lib/kiosk/store";

export const dynamic = "force-dynamic";

/** `POST /api/kiosk/[courtId]/heartbeat`: latido de la tablet (con su token). El token solo vale para su cancha. */
export async function POST(req: Request, { params }: { params: Promise<{ courtId: string }> }) {
  const { courtId } = await params;
  try {
    const device = await authenticateDevice(getKioskStore(), new Date(), tabletToken(req));
    if (!device || device.court_id !== courtId) return reply({ error: "no_autorizado" }, 401);
    return reply({ ok: true });
  } catch (e) {
    console.error("[kiosk/heartbeat]", e instanceof Error ? e.message : e);
    return reply({ error: "no_disponible" }, 503);
  }
}
