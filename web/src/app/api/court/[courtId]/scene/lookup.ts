// Esqueleto: el comportamiento llega en el commit de la ruta.
export interface SceneDb {
  latestReadyScenePath(courtId: string): Promise<string | null>;
  latestReadySessionId(courtId: string): Promise<string | null>;
  signedUrl(bucket: string, path: string, ttlS: number): Promise<string | null>;
}
export async function getCourtScene(_courtId: string, _db: SceneDb, _opts: { timeoutMs?: number } = {}): Promise<{ status: number; body: unknown }> {
  return { status: 0, body: null };
}
