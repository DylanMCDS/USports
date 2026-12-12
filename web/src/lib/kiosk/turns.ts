import { fail, type Fail } from "./pairing";
import { TURN_MS, WAIT_MAX_MS, type Device, type KioskStore, type PhotoBytes, type Turn, type TurnStatus } from "./types";

export type TurnView = { status: TurnStatus; position: number; expires_at: string };

const iso = (t: number) => new Date(t).toISOString();

/**
 * Vence a quien se pasó de tiempo y, si nadie tiene el turno, se lo da al primero de la fila
 * (con sus 2 min completos). Devuelve los turnos activos que quedan, en orden.
 */
async function sweep(store: KioskStore, now: Date, courtId: string): Promise<Turn[]> {
  const t = now.getTime();
  let live: Turn[] = [];
  for (const turn of await store.activeTurns(courtId)) {
    if (Date.parse(turn.expires_at) <= t) await store.transitionTurn(turn.id, turn.status, { status: "expired" });
    else live.push(turn);
  }
  if (live.length > 0 && !live.some((x) => x.status === "in_turn")) {
    const head = live[0];
    const promoted = await store.transitionTurn(head.id, "waiting", { status: "in_turn", expires_at: iso(t + TURN_MS) });
    if (promoted) live = live.map((x) => (x.id === head.id ? promoted : x));
  }
  return live;
}

function view(turn: Turn, live: Turn[]): TurnView {
  const idx = live.findIndex((x) => x.id === turn.id);
  return { status: turn.status, position: turn.status === "waiting" && idx >= 0 ? idx : 0, expires_at: turn.expires_at };
}

/** El jugador pide turno. Es idempotente: si ya lo tiene en esa cancha, conserva su lugar. */
export async function requestTurn(
  store: KioskStore,
  now: Date,
  courtId: string,
  playerId: string,
): Promise<{ ok: true; turn: TurnView } | Fail<"cancha_no_encontrada" | "sin_perfil">> {
  if (!(await store.courtExists(courtId))) return fail("cancha_no_encontrada", 404);
  if (!(await store.playerExists(playerId))) return fail("sin_perfil", 403);

  const current = await store.activeTurnForPlayer(playerId);
  if (current && current.court_id !== courtId) {
    await store.transitionTurn(current.id, current.status, { status: "cancelled" });
    await sweep(store, now, current.court_id);
  }

  let live = await sweep(store, now, courtId);
  const mine = live.find((x) => x.player_id === playerId);
  if (mine) return { ok: true, turn: view(mine, live) };

  const t = now.getTime();
  const free = !live.some((x) => x.status === "in_turn");
  const insert = (status: "waiting" | "in_turn") =>
    store.insertTurn({
      court_id: courtId,
      player_id: playerId,
      status,
      created_at: iso(t),
      expires_at: iso(t + (status === "in_turn" ? TURN_MS : WAIT_MAX_MS)),
    });
  let row: Turn;
  try {
    row = await insert(free ? "in_turn" : "waiting");
  } catch (err) {
    // Carrera (dos toques, o dos jugadores a la vez con la cancha libre): los índices únicos de la base
    // rechazan al segundo. Se relee la fila y, si ese jugador no quedó dentro, entra a esperar.
    live = await sweep(store, now, courtId);
    const again = live.find((x) => x.player_id === playerId);
    if (again) return { ok: true, turn: view(again, live) };
    if (!free) throw err;
    row = await insert("waiting");
  }
  live = [...live, row];
  return { ok: true, turn: view(row, live) };
}

export async function cancelTurn(store: KioskStore, now: Date, playerId: string): Promise<{ ok: true } | Fail<"sin_turno">> {
  const turn = await store.activeTurnForPlayer(playerId);
  if (!turn) return fail("sin_turno", 404);
  await store.transitionTurn(turn.id, turn.status, { status: "cancelled" });
  await sweep(store, now, turn.court_id);
  return { ok: true };
}

/** Estado del último turno del jugador en esa cancha (null si nunca pidió uno). */
export async function turnView(store: KioskStore, now: Date, playerId: string, courtId: string): Promise<TurnView | null> {
  const live = await sweep(store, now, courtId);
  const turn = await store.latestTurn(playerId, courtId);
  return turn ? view(turn, live) : null;
}

/**
 * La tablet entrega la foto de `playerCode`. Solo se acepta si ese jugador está en turno en la cancha de
 * la tablet y no venció; la foto va a `selfies` (privado) igual que la del celular y el turno pasa a `taken`.
 * La subida va antes del cambio de estado para que `photo_taken` salga cuando la selfie ya está guardada.
 */
export async function acceptPhoto(
  store: KioskStore,
  now: Date,
  device: Device,
  playerCode: string,
  photo: PhotoBytes,
): Promise<{ ok: true } | Fail<"sin_turno" | "turno_vencido" | "turno_cambio">> {
  const playerId = await store.playerIdByCode(playerCode);
  if (!playerId) return fail("sin_turno", 403);
  const turn = await store.latestTurn(playerId, device.court_id);
  if (!turn) return fail("sin_turno", 403);

  if (turn.status === "expired" || (turn.status === "in_turn" && Date.parse(turn.expires_at) <= now.getTime())) {
    if (turn.status === "in_turn") await store.transitionTurn(turn.id, "in_turn", { status: "expired" });
    await sweep(store, now, device.court_id);
    return fail("turno_vencido", 410);
  }
  if (turn.status !== "in_turn") return fail("sin_turno", 403);

  await store.saveSelfie(playerId, photo);
  if (!(await store.transitionTurn(turn.id, "in_turn", { status: "taken" }))) return fail("turno_cambio", 409);
  await sweep(store, now, device.court_id);
  return { ok: true };
}
