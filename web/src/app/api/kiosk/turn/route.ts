import { playerId, reply } from "@/lib/kiosk/http";
import { getKioskStore } from "@/lib/kiosk/store";
import { cancelTurn, requestTurn, turnView } from "@/lib/kiosk/turns";

export const dynamic = "force-dynamic";

async function guarded<T>(fn: (uid: string) => Promise<T>): Promise<T | Response> {
  const uid = await playerId();
  if (!uid) return reply({ error: "no_autorizado" }, 401);
  try {
    return await fn(uid);
  } catch (e) {
    console.error("[kiosk/turn]", e instanceof Error ? e.message : e);
    return reply({ error: "no_disponible" }, 503);
  }
}

/** `POST /api/kiosk/turn {court_id}`: el jugador pide turno de foto en la tablet. Idempotente. */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { court_id?: unknown } | null;
  if (typeof body?.court_id !== "string" || !body.court_id) return reply({ error: "falta_cancha" }, 400);
  const courtId = body.court_id;
  return guarded(async (uid) => {
    const r = await requestTurn(getKioskStore(), new Date(), courtId, uid);
    return r.ok ? reply(r.turn) : reply({ error: r.error }, r.status);
  });
}

/** `GET /api/kiosk/turn?court_id=…`: estado y lugar en la fila del último turno del jugador. */
export async function GET(req: Request) {
  const courtId = new URL(req.url).searchParams.get("court_id");
  if (!courtId) return reply({ error: "falta_cancha" }, 400);
  return guarded(async (uid) => {
    const v = await turnView(getKioskStore(), new Date(), uid, courtId);
    return v ? reply(v) : reply({ error: "sin_turno" }, 404);
  });
}

/** `DELETE /api/kiosk/turn`: el jugador cancela su turno (por ejemplo, para usar su celular). */
export async function DELETE() {
  return guarded(async (uid) => {
    const r = await cancelTurn(getKioskStore(), new Date(), uid);
    return r.ok ? reply({ ok: true }) : reply({ error: r.error }, r.status);
  });
}
