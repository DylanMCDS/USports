/** Token de `Authorization: Bearer …`, o null. El check-in lo manda además de las cookies (Safari a veces no las guarda). */
export function bearerToken(req: Request): string | null {
  return /^Bearer (.+)$/i.exec(req.headers.get("authorization") ?? "")?.[1]?.trim() || null;
}
