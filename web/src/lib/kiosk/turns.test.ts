import { beforeEach, describe, expect, it } from "vitest";
import { MemoryKioskStore } from "./memory-store";
import { authenticateDevice, hashSecret, issuePairingCode, normalizeCode, redeemPairingCode, tabletStatus } from "./pairing";
import { acceptPhoto, cancelTurn, requestTurn, turnView } from "./turns";
import { CODE_TTL_MS, ONLINE_MS, TURN_MS } from "./types";

/** Reloj falso: el tiempo solo avanza cuando el test lo pide. */
class Clock {
  constructor(public t = Date.parse("2026-12-12T10:00:00Z")) {}
  now = () => new Date(this.t);
  tick(ms: number) {
    this.t += ms;
  }
}

const JPEG = { bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), contentType: "image/jpeg" as const };
let store: MemoryKioskStore;
let clock: Clock;

beforeEach(() => {
  store = new MemoryKioskStore();
  clock = new Clock();
  store.addPlayer("p-ana", "US-AAAA");
  store.addPlayer("p-beto", "US-BBBB");
  store.addPlayer("p-caro", "US-CCCC");
});

async function pairedDevice(courtId = "court-1") {
  const issued = await issuePairingCode(store, clock.now(), courtId);
  if (!issued.ok) throw new Error("no code");
  const paired = await redeemPairingCode(store, clock.now(), issued.code);
  if (!paired.ok) throw new Error("no pair");
  const device = await authenticateDevice(store, clock.now(), paired.token);
  if (!device) throw new Error("no device");
  return { device, token: paired.token };
}

describe("códigos de emparejamiento", () => {
  it("normaliza el código sin importar mayúsculas, guion ni espacios", () => {
    expect(normalizeCode(" 4821-7qx ")).toBe("48217QX");
    expect(normalizeCode("48217QX")).toBe("48217QX");
  });

  it("emite un código con el formato XXXX-XXX y guarda solo su hash", async () => {
    const r = await issuePairingCode(store, clock.now(), "court-1");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.code).toMatch(/^[23456789A-HJKMNP-Z]{4}-[23456789A-HJKMNP-Z]{3}$/);
    expect(new Date(r.expires_at).getTime()).toBe(clock.t + CODE_TTL_MS);
    expect(JSON.stringify(store.codes)).not.toContain(r.code);
    expect(store.codes[0].code_hash).toBe(hashSecret(normalizeCode(r.code)));
  });

  it("rechaza una cancha que no existe", async () => {
    const r = await issuePairingCode(store, clock.now(), "no-existe");
    expect(r).toMatchObject({ ok: false, status: 404 });
  });

  it("un código nuevo invalida el anterior de la misma cancha", async () => {
    const a = await issuePairingCode(store, clock.now(), "court-1");
    const b = await issuePairingCode(store, clock.now(), "court-1");
    if (!a.ok || !b.ok) throw new Error("no code");
    expect(await redeemPairingCode(store, clock.now(), a.code)).toMatchObject({ ok: false, status: 400 });
    expect(await redeemPairingCode(store, clock.now(), b.code)).toMatchObject({ ok: true });
  });

  it("un código vencido no se canjea", async () => {
    const a = await issuePairingCode(store, clock.now(), "court-1");
    if (!a.ok) throw new Error("no code");
    clock.tick(CODE_TTL_MS + 1);
    expect(await redeemPairingCode(store, clock.now(), a.code)).toMatchObject({ ok: false, status: 400 });
  });

  it("el token solo se guarda como hash y emparejar de nuevo reemplaza la tablet anterior", async () => {
    const first = await pairedDevice();
    expect(JSON.stringify([...store.devices.values()])).not.toContain(first.token);
    const second = await pairedDevice();
    expect(await authenticateDevice(store, clock.now(), first.token)).toBeNull();
    expect(await authenticateDevice(store, clock.now(), second.token)).not.toBeNull();
  });

  it("está en línea mientras el latido sea reciente", async () => {
    expect(await tabletStatus(store, clock.now(), "court-1")).toEqual({ paired: false, online: false });
    const { token } = await pairedDevice();
    expect(await tabletStatus(store, clock.now(), "court-1")).toEqual({ paired: true, online: true });
    clock.tick(ONLINE_MS + 1);
    expect(await tabletStatus(store, clock.now(), "court-1")).toEqual({ paired: true, online: false });
    await authenticateDevice(store, clock.now(), token); // un latido
    expect(await tabletStatus(store, clock.now(), "court-1")).toEqual({ paired: true, online: true });
  });
});

describe("fila de turnos", () => {
  it("el primero entra en turno y el siguiente espera con su posición", async () => {
    const a = await requestTurn(store, clock.now(), "court-1", "p-ana");
    const b = await requestTurn(store, clock.now(), "court-1", "p-beto");
    expect(a).toMatchObject({ ok: true, turn: { status: "in_turn", position: 0 } });
    expect(b).toMatchObject({ ok: true, turn: { status: "waiting", position: 1 } });
  });

  it("pedir turno dos veces no duplica y mantiene el lugar", async () => {
    await requestTurn(store, clock.now(), "court-1", "p-ana");
    await requestTurn(store, clock.now(), "court-1", "p-beto");
    const again = await requestTurn(store, clock.now(), "court-1", "p-beto");
    expect(again).toMatchObject({ ok: true, turn: { status: "waiting", position: 1 } });
    expect(store.turns).toHaveLength(2);
  });

  it("el turno vence a los 2 min y pasa al siguiente", async () => {
    await requestTurn(store, clock.now(), "court-1", "p-ana");
    await requestTurn(store, clock.now(), "court-1", "p-beto");
    clock.tick(TURN_MS + 1);
    expect(await turnView(store, clock.now(), "p-ana", "court-1")).toMatchObject({ status: "expired" });
    expect(await turnView(store, clock.now(), "p-beto", "court-1")).toMatchObject({ status: "in_turn", position: 0 });
  });

  it("cancelar libera el turno y avanza la fila", async () => {
    await requestTurn(store, clock.now(), "court-1", "p-ana");
    await requestTurn(store, clock.now(), "court-1", "p-beto");
    expect(await cancelTurn(store, clock.now(), "p-ana")).toEqual({ ok: true });
    expect(await turnView(store, clock.now(), "p-beto", "court-1")).toMatchObject({ status: "in_turn" });
    expect(await cancelTurn(store, clock.now(), "p-ana")).toMatchObject({ ok: false, status: 404 });
  });

  it("un jugador sin perfil o una cancha inexistente no entran a la fila", async () => {
    expect(await requestTurn(store, clock.now(), "court-1", "p-fantasma")).toMatchObject({ ok: false, status: 403 });
    expect(await requestTurn(store, clock.now(), "no-existe", "p-ana")).toMatchObject({ ok: false, status: 404 });
  });

  it("pedir turno en otra cancha cancela el anterior", async () => {
    await requestTurn(store, clock.now(), "court-1", "p-ana");
    await requestTurn(store, clock.now(), "court-2", "p-ana");
    expect(await turnView(store, clock.now(), "p-ana", "court-1")).toMatchObject({ status: "cancelled" });
    expect(await turnView(store, clock.now(), "p-ana", "court-2")).toMatchObject({ status: "in_turn" });
  });

  it("subir la foto marca el turno como tomado, guarda la selfie y avanza la fila", async () => {
    const { device } = await pairedDevice();
    await requestTurn(store, clock.now(), "court-1", "p-ana");
    await requestTurn(store, clock.now(), "court-1", "p-beto");
    expect(await acceptPhoto(store, clock.now(), device, "US-AAAA", JPEG)).toEqual({ ok: true });
    expect(store.stored.get("selfies/p-ana/selfie.jpg")).toBeDefined();
    expect(store.selfiePaths.get("p-ana")).toBe("p-ana/selfie.jpg");
    expect(await turnView(store, clock.now(), "p-ana", "court-1")).toMatchObject({ status: "taken" });
    expect(await turnView(store, clock.now(), "p-beto", "court-1")).toMatchObject({ status: "in_turn" });
  });

  it("si otro jugador gana la carrera por la cancha libre, el perdedor entra a esperar y no falla", async () => {
    // Simula el índice único de la base: justo antes de insertar a Beto, Ana ocupa el turno.
    const original = store.insertTurn.bind(store);
    let raced = false;
    store.insertTurn = async (t) => {
      if (!raced && t.player_id === "p-beto") {
        raced = true;
        await original({ ...t, player_id: "p-ana" });
        throw new Error("23505 duplicate key value violates unique constraint");
      }
      return original(t);
    };
    const r = await requestTurn(store, clock.now(), "court-1", "p-beto");
    expect(r).toMatchObject({ ok: true, turn: { status: "waiting", position: 1 } });
    expect(await turnView(store, clock.now(), "p-ana", "court-1")).toMatchObject({ status: "in_turn" });
  });

  it("un doble toque del mismo jugador devuelve su turno en vez de fallar", async () => {
    const original = store.insertTurn.bind(store);
    let raced = false;
    store.insertTurn = async (t) => {
      if (!raced) {
        raced = true;
        await original(t);
        throw new Error("23505 duplicate key value violates unique constraint");
      }
      return original(t);
    };
    const r = await requestTurn(store, clock.now(), "court-1", "p-ana");
    expect(r).toMatchObject({ ok: true, turn: { status: "in_turn", position: 0 } });
    expect(store.turns).toHaveLength(1);
  });
});
