import type { Device, KioskStore, PhotoBytes, Turn, TurnStatus } from "./types";

/** Fake en memoria del almacén (CS-051): se usa en los tests y no toca la red. */
export class MemoryKioskStore implements KioskStore {
  courts = new Set<string>(["court-1", "court-2"]);
  players = new Map<string, string>(); // player_code -> player_id
  codes: { code_hash: string; court_id: string; expires_at: string; used: boolean }[] = [];
  devices = new Map<string, Device>();
  turns: Turn[] = [];
  /** Lo que "subió" a Storage: ruta -> foto. Solo lo lee el test; ninguna ruta de la tablet lo expone. */
  stored = new Map<string, PhotoBytes>();
  selfiePaths = new Map<string, string>();
  private n = 0;

  addPlayer(id: string, code: string) {
    this.players.set(code, id);
  }

  async courtExists(courtId: string) {
    return this.courts.has(courtId);
  }
  async playerIdByCode(code: string) {
    return this.players.get(code) ?? null;
  }
  async playerExists(playerId: string) {
    return [...this.players.values()].includes(playerId);
  }

  async putPairingCode(c: { code_hash: string; court_id: string; expires_at: string }) {
    this.codes = this.codes.filter((x) => x.used || x.court_id !== c.court_id);
    this.codes.push({ ...c, used: false });
  }
  async consumePairingCode(codeHash: string, nowIso: string) {
    const c = this.codes.find((x) => x.code_hash === codeHash && !x.used && x.expires_at > nowIso);
    if (!c) return null;
    c.used = true;
    return { court_id: c.court_id };
  }

  async upsertDevice(d: Device) {
    this.devices.set(d.court_id, { ...d });
  }
  async deviceByTokenHash(h: string) {
    const d = [...this.devices.values()].find((x) => x.token_hash === h);
    return d ? { ...d } : null;
  }
  async deviceForCourt(courtId: string) {
    const d = this.devices.get(courtId);
    return d ? { ...d } : null;
  }
  async touchDevice(courtId: string, atIso: string) {
    const d = this.devices.get(courtId);
    if (d) d.last_seen_at = atIso;
  }

  private active(t: Turn) {
    return t.status === "waiting" || t.status === "in_turn";
  }
  async activeTurns(courtId: string) {
    return this.turns.filter((t) => t.court_id === courtId && this.active(t)).map((t) => ({ ...t }));
  }
  async activeTurnForPlayer(playerId: string) {
    const t = this.turns.find((x) => x.player_id === playerId && this.active(x));
    return t ? { ...t } : null;
  }
  async latestTurn(playerId: string, courtId: string) {
    const mine = this.turns.filter((t) => t.player_id === playerId && t.court_id === courtId);
    const t = mine[mine.length - 1];
    return t ? { ...t } : null;
  }
  async insertTurn(t: Omit<Turn, "id">) {
    const row: Turn = { ...t, id: `turn-${++this.n}` };
    this.turns.push(row);
    return { ...row };
  }
  async transitionTurn(id: string, from: TurnStatus, patch: { status: TurnStatus; expires_at?: string }) {
    const t = this.turns.find((x) => x.id === id);
    if (!t || t.status !== from) return null;
    t.status = patch.status;
    if (patch.expires_at) t.expires_at = patch.expires_at;
    return { ...t };
  }

  async saveSelfie(playerId: string, photo: PhotoBytes) {
    const ext = photo.contentType === "image/png" ? "png" : photo.contentType === "image/webp" ? "webp" : "jpg";
    const path = `${playerId}/selfie.${ext}`;
    this.stored.set(`selfies/${path}`, photo);
    this.selfiePaths.set(playerId, path);
    return path;
  }
}
