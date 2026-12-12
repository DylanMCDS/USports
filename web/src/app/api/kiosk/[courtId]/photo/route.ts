import { reply, tabletToken } from "@/lib/kiosk/http";
import { authenticateDevice } from "@/lib/kiosk/pairing";
import { getKioskStore } from "@/lib/kiosk/store";
import { acceptPhoto } from "@/lib/kiosk/turns";
import type { PhotoBytes } from "@/lib/kiosk/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_BYTES = 4 * 1024 * 1024; // Vercel limita el body de una request a 4.5 MB.
const TYPES = new Set<PhotoBytes["contentType"]>(["image/jpeg", "image/png", "image/webp"]);

/**
 * `POST /api/kiosk/[courtId]/photo` (multipart: `player_code` + `photo`), con el token de la tablet.
 * Solo acepta la foto del jugador que está en turno en esa cancha. Esta ruta solo escribe: no hay GET,
 * y la respuesta nunca incluye la ruta ni una URL de la foto.
 */
export async function POST(req: Request, { params }: { params: Promise<{ courtId: string }> }) {
  const { courtId } = await params;
  const store = getKioskStore();
  try {
    const device = await authenticateDevice(store, new Date(), tabletToken(req));
    if (!device || device.court_id !== courtId) return reply({ error: "no_autorizado" }, 401);

    const form = await req.formData().catch(() => null);
    const code = form?.get("player_code");
    const file = form?.get("photo");
    if (typeof code !== "string" || !(file instanceof Blob)) return reply({ error: "falta_foto" }, 400);
    if (!TYPES.has(file.type as PhotoBytes["contentType"])) return reply({ error: "formato_no_valido" }, 415);
    if (file.size === 0 || file.size > MAX_BYTES) return reply({ error: "foto_muy_grande" }, 413);

    const photo: PhotoBytes = { bytes: new Uint8Array(await file.arrayBuffer()), contentType: file.type as PhotoBytes["contentType"] };
    const r = await acceptPhoto(store, new Date(), device, code.trim().toUpperCase(), photo);
    if (!r.ok) return reply({ error: r.error }, r.status);
    return reply({ ok: true });
  } catch (e) {
    console.error("[kiosk/photo]", e instanceof Error ? e.message : e);
    return reply({ error: "no_se_pudo_guardar" }, 503);
  }
}
