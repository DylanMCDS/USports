import { reply } from "@/lib/kiosk/http";
import { tabletStatus } from "@/lib/kiosk/pairing";
import { getKioskStore } from "@/lib/kiosk/store";

export const dynamic = "force-dynamic";

/** `GET /api/kiosk/[courtId]/status`: ¿hay una tablet emparejada y en línea (según su último latido)? Dato público. */
export async function GET(_req: Request, { params }: { params: Promise<{ courtId: string }> }) {
  const { courtId } = await params;
  try {
    return reply(await tabletStatus(getKioskStore(), new Date(), courtId));
  } catch (e) {
    console.error("[kiosk/status]", e instanceof Error ? e.message : e);
    return reply({ error: "no_disponible" }, 503);
  }
}
