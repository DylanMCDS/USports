import { reply } from "@/lib/kiosk/http";
import { redeemPairingCode } from "@/lib/kiosk/pairing";
import { getKioskStore } from "@/lib/kiosk/store";

export const dynamic = "force-dynamic";

/** `POST /api/kiosk/pair {code}`: la tablet canjea el código de un solo uso y recibe su token de dispositivo. */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { code?: unknown } | null;
  if (typeof body?.code !== "string") return reply({ error: "codigo_invalido" }, 400);
  try {
    const r = await redeemPairingCode(getKioskStore(), new Date(), body.code);
    if (!r.ok) return reply({ error: r.error }, r.status);
    return reply({ token: r.token, court_id: r.court_id });
  } catch (e) {
    console.error("[kiosk/pair]", e instanceof Error ? e.message : e);
    return reply({ error: "no_disponible" }, 503);
  }
}
