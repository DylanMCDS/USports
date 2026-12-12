import { createHash, randomBytes, randomInt } from "node:crypto";
import { CODE_TTL_MS, ONLINE_MS, type Device, type KioskStore } from "./types";

export type Fail<E extends string = string> = { ok: false; error: E; status: number };
export const fail = <E extends string>(error: E, status: number): Fail<E> => ({ ok: false, error, status });

/** Sin 0/O/1/I/L: el organizador lo dicta o lo teclea en la tablet. */
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const CODE_LEN = 7;

/** Mayúsculas y sin guion ni espacios: "4821-7qx" y "48217QX" son el mismo código. */
export function normalizeCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/** Los códigos y los tokens tienen mucha entropía: basta un SHA-256 para no guardarlos en claro. */
export function hashSecret(s: string): string {
  return createHash("sha256").update(s).digest("hex");
}

function newCode(): string {
  let c = "";
  for (let i = 0; i < CODE_LEN; i++) c += ALPHABET[randomInt(ALPHABET.length)];
  return `${c.slice(0, 4)}-${c.slice(4)}`;
}

/** El organizador genera un código de un solo uso para su cancha. Invalida el anterior sin usar. */
export async function issuePairingCode(
  store: KioskStore,
  now: Date,
  courtId: string,
): Promise<{ ok: true; code: string; expires_at: string } | Fail<"cancha_no_encontrada">> {
  if (!(await store.courtExists(courtId))) return fail("cancha_no_encontrada", 404);
  const code = newCode();
  const expires_at = new Date(now.getTime() + CODE_TTL_MS).toISOString();
  await store.putPairingCode({ code_hash: hashSecret(normalizeCode(code)), court_id: courtId, expires_at });
  return { ok: true, code, expires_at };
}

/** La tablet canjea el código y recibe un token de dispositivo atado a esa cancha (se muestra una sola vez). */
export async function redeemPairingCode(
  store: KioskStore,
  now: Date,
  raw: string,
): Promise<{ ok: true; token: string; court_id: string } | Fail<"codigo_invalido">> {
  const code = normalizeCode(raw);
  if (code.length !== CODE_LEN) return fail("codigo_invalido", 400);
  const hit = await store.consumePairingCode(hashSecret(code), now.toISOString());
  if (!hit) return fail("codigo_invalido", 400);
  const token = randomBytes(32).toString("base64url");
  const at = now.toISOString();
  await store.upsertDevice({ court_id: hit.court_id, token_hash: hashSecret(token), paired_at: at, last_seen_at: at });
  return { ok: true, token, court_id: hit.court_id };
}

/** Token de la tablet -> dispositivo. Cada llamada autenticada cuenta como latido. */
export async function authenticateDevice(store: KioskStore, now: Date, token: string | null): Promise<Device | null> {
  if (!token) return null;
  const device = await store.deviceByTokenHash(hashSecret(token));
  if (!device) return null;
  const at = now.toISOString();
  await store.touchDevice(device.court_id, at);
  return { ...device, last_seen_at: at };
}

export async function tabletStatus(store: KioskStore, now: Date, courtId: string): Promise<{ paired: boolean; online: boolean }> {
  const d = await store.deviceForCourt(courtId);
  if (!d) return { paired: false, online: false };
  return { paired: true, online: now.getTime() - Date.parse(d.last_seen_at) < ONLINE_MS };
}
