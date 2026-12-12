import { timingSafeEqual } from "node:crypto";

/** Cookie que lleva el token del organizador (httpOnly, la pone quien administra la cancha). */
export const ORGANIZER_COOKIE = "organizer_token";

export type OrganizerProof = {
  /** `Authorization: Bearer …` o la cookie `organizer_token`. */
  token: string | null;
  /** `app_metadata.role` del usuario con sesión, si la hay. */
  role: string | null;
};

function same(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Organizador = rol admin, o el `WORKER_TOKEN` del servidor. Sin token configurado, el token nunca abre nada. */
export function isOrganizer(proof: OrganizerProof, workerToken: string | undefined = process.env.WORKER_TOKEN): boolean {
  if (proof.role === "admin") return true;
  return Boolean(workerToken && proof.token && same(proof.token, workerToken));
}

export function bearer(header: string | null): string | null {
  const m = /^Bearer\s+(.+)$/i.exec(header ?? "");
  return m ? m[1].trim() : null;
}
