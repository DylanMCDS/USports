import { expect, test } from "vitest";
import type { CourtSceneChunk, ScenePlayer } from "@/lib/contracts/court_scene";
import { addChunk, emptyLive, liveScene } from "./liveBuffer";

const player = (track_id: number, display_name = `Jugador ${track_id}`) =>
  ({ track_id, display_name }) as unknown as ScenePlayer;

/** Un chunk con un frame cada 0.5 s de `from` a `to` (incluidos) con los tracks dados. */
function chunk(seq: number, from: number, to: number, ids: number[], players?: ScenePlayer[]): CourtSceneChunk {
  const frames = [];
  for (let t = from; t <= to; t += 0.5) {
    frames.push({ t, players: ids.map((track_id) => ({ track_id })), ball: null });
  }
  return { seq, t0: from, frames, ...(players ? { players } : {}) } as unknown as CourtSceneChunk;
}

const ids = (players: { track_id: number }[]) => players.map((p) => p.track_id).sort();

test("live_roster_keeps_player_dropped_from_latest_players", () => {
  let buf = addChunk(emptyLive("c"), chunk(0, 0, 1, [1, 2], [player(1), player(2)]));
  // el track 2 deja de estar confirmado: el worker ya no lo lista
  buf = addChunk(buf, chunk(1, 1.5, 2, [1], [player(1)]));
  expect(ids(buf.players)).toEqual([1, 2]);
  buf = addChunk(buf, chunk(2, 2.5, 3, [], []));
  expect(ids(buf.players)).toEqual([1, 2]);
  // el cabezal va por detrás: los frames viejos todavía lo muestran
  const scene = liveScene(buf);
  expect(ids(scene.players)).toEqual([1, 2]);
  expect(ids(scene.frames[0].players)).toEqual([1, 2]);
});

test("live_roster_drops_player_absent_for_three_seconds", () => {
  let buf = addChunk(emptyLive("c"), chunk(0, 0, 1, [1, 2], [player(1), player(2)]));
  buf = addChunk(buf, chunk(1, 1.5, 4, [1])); // último frame con el 2: t=1, justo 3 s antes
  expect(ids(buf.players)).toEqual([1, 2]);
  buf = addChunk(buf, chunk(2, 4.5, 4.5, [1]));
  expect(ids(buf.players)).toEqual([1]);
  expect(ids(liveScene(buf).frames[0].players)).toEqual([1]);
});

test("live_roster_updates_identity_of_same_track", () => {
  let buf = addChunk(emptyLive("c"), chunk(0, 0, 1, [1, 2], [player(1), player(2)]));
  buf = addChunk(buf, chunk(1, 1.5, 2, [1, 2], [player(1, "Ana")]));
  expect(ids(buf.players)).toEqual([1, 2]);
  expect(buf.players.find((p) => p.track_id === 1)?.display_name).toBe("Ana");
});

test("live_scene_uses_half_court_from_chunk", () => {
  const withHalf = (half?: boolean) =>
    ({ ...chunk(0, 0, 1, [1], [player(1)]), ...(half === undefined ? {} : { half_court: half }) }) as CourtSceneChunk;
  let buf = addChunk(emptyLive("c"), withHalf(true));
  expect(liveScene(buf).half_court).toBe(true);
  buf = addChunk(buf, chunk(1, 1.5, 2, [1])); // chunk sin el campo no lo borra
  expect(liveScene(buf).half_court).toBe(true);
  buf = addChunk(buf, withHalfAt(2.5, false));
  expect(liveScene(buf).half_court).toBe(false);
  expect(liveScene(addChunk(emptyLive("c"), chunk(0, 0, 1, [1], [player(1)]))).half_court).toBe(false); // viejo: false
});

function withHalfAt(from: number, half: boolean): CourtSceneChunk {
  return { ...chunk(3, from, from + 0.5, [1]), half_court: half } as CourtSceneChunk;
}
