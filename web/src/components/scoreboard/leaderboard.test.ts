import { describe, expect, it } from "vitest";
import { buildScene } from "./fixture";
import { eventsAt, fastestNow, rankAt, smoothedSpeed } from "./leaderboard";

const times = (a: number, b: number) => {
  const out: number[] = [];
  for (let i = Math.round(a * 10); i <= Math.round(b * 10); i++) out.push(i / 10);
  return out;
};

describe("fastestNow", () => {
  // A va constante a 15 km/h. B: +0.5 sostenido, una ráfaga breve, y luego +3 sostenido desde t=9.
  const scene = buildScene({
    durationS: 14,
    players: [
      { trackId: 1, code: "AAA111", lane: 3, speed: () => 15 },
      {
        trackId: 2,
        code: "BBB222",
        lane: 8,
        speed: (t) => {
          if (t >= 5 && t < 5.25) return 25; // ráfaga: 3 cuadros
          if (t >= 5.25 && t < 5.65) return 0; // y se frena
          if (t >= 9) return 18;
          if (t < 2) return 10; // arranca detrás de A
          return 15.5;
        },
      },
    ],
  });
  const gap = (t: number) => (smoothedSpeed(scene, 2, t) ?? 0) - (smoothedSpeed(scene, 1, t) ?? 0);

  it("fastest_now_has_hysteresis", () => {
    // Sin rival por encima de +1 km/h: A sigue al frente aunque B vaya más rápido.
    for (const t of times(1, 4.9)) expect(fastestNow(scene, t)?.trackId, `t=${t}`).toBe(1);

    // La ráfaga sí supera +1 km/h, pero menos de 0.5 s: no cambia el líder.
    const burst = times(5, 8.9).filter((t) => gap(t) > 1);
    expect(burst.length).toBeGreaterThan(0);
    expect(burst[burst.length - 1] - burst[0]).toBeLessThan(0.5);
    for (const t of times(5, 8.9)) expect(fastestNow(scene, t)?.trackId, `t=${t}`).toBe(1);

    // Superado por más de 1 km/h de forma sostenida: cambia justo a los 0.5 s, ni antes ni después.
    const tc = times(9, 12).find((t) => gap(t) > 1)!;
    expect(tc).toBeDefined();
    expect(fastestNow(scene, +(tc + 0.4).toFixed(1))?.trackId).toBe(1);
    expect(fastestNow(scene, +(tc + 0.5).toFixed(1))?.trackId).toBe(2);
    expect(fastestNow(scene, 14)?.trackId).toBe(2);

    // Velocidad suavizada en 1 s, con 1 decimal como máximo.
    const lead = fastestNow(scene, 14)!;
    expect(lead.speedKmh).toBeCloseTo(18, 1);
    expect(lead.label).toBe("BBB222");
  });

  it("does not depend on call order", () => {
    const late = fastestNow(scene, 13)?.trackId;
    fastestNow(scene, 2);
    expect(fastestNow(scene, 13)?.trackId).toBe(late);
    expect(fastestNow(scene, 2)?.trackId).toBe(1);
  });
});

describe("rankAt", () => {
  const scene = buildScene({
    durationS: 12,
    players: [
      { trackId: 1, code: "SLOW01", lane: 2, speed: (t) => (t > 4 && t < 5 ? 14 : 6) },
      { trackId: 2, code: "FAST02", lane: 6, speed: (t) => (t > 2 && t < 4 ? 26.3 : 9) },
      { trackId: 3, code: "MID003", lane: 10, speed: (t) => (t > 7 && t < 9 ? 19.1 : 12) },
    ],
    holder: () => 3,
  });

  it("rank_by_top_speed_matches_totals", () => {
    const rows = rankAt(scene, scene.duration_s, "top_speed");
    const byTotals = [...scene.totals].sort((a, b) => b.top_speed_kmh - a.top_speed_kmh);
    expect(rows.map((r) => r.trackId)).toEqual(byTotals.map((x) => x.track_id));
    expect(rows.map((r) => r.trackId)).toEqual([2, 3, 1]);
    for (const r of rows) {
      const tot = scene.totals.find((x) => x.track_id === r.trackId)!;
      expect(r.topSpeedKmh).toBeCloseTo(tot.top_speed_kmh, 1);
      expect(Math.abs(r.distanceM - tot.distance_m) / tot.distance_m).toBeLessThan(0.02);
    }
    expect(rows.find((r) => r.trackId === 3)?.hasBall).toBe(true);
    expect(rows.find((r) => r.trackId === 2)?.hasBall).toBe(false);
  });

  it("only counts what happened up to t", () => {
    const early = rankAt(scene, 1, "top_speed");
    expect(early.find((r) => r.trackId === 2)?.topSpeedKmh).toBeCloseTo(9, 1);
    const byDistance = rankAt(scene, scene.duration_s, "distance").map((r) => r.trackId);
    const totalsByDistance = [...scene.totals].sort((a, b) => b.distance_m - a.distance_m).map((x) => x.track_id);
    expect(byDistance).toEqual(totalsByDistance);
    const bySprints = rankAt(scene, scene.duration_s, "sprints");
    expect(bySprints[0].trackId).toBe(2);
    expect(bySprints[0].sprints).toBe(1);
    expect(bySprints.find((r) => r.trackId === 1)?.sprints).toBe(0);
  });
});

describe("eventsAt", () => {
  // Un sprint con ruido alrededor de 18 km/h, una caída a 10 y un segundo sprint real.
  const jitter = [17.6, 18.4, 17.8, 18.9, 17.5, 19.2, 22, 22.6, 21.1];
  const scene = buildScene({
    durationS: 12,
    players: [
      {
        trackId: 7,
        code: "US-7F3K",
        lane: 4,
        speed: (t) => {
          const i = Math.round(t * 10) - 20;
          if (i >= 0 && i < jitter.length) return jitter[i];
          if (t >= 8 && t < 9) return 27.4;
          return 10;
        },
        airborne: (t) => (t >= 10 && t < 10.4 ? 0.55 : 0),
      },
      { trackId: 8, code: "Z9Y8X7", lane: 12, speed: () => 8 },
    ],
    holder: (t) => (t < 6 ? 8 : 7),
  });

  it("sprint_event_emitted_once", () => {
    const sprintsOf = (t: number) => eventsAt(scene, t).filter((e) => e.kind === "sprint" && e.trackId === 7);
    // El ruido alrededor del umbral no repite el aviso.
    expect(sprintsOf(2)).toHaveLength(0);
    for (const t of times(2.1, 7.9)) expect(sprintsOf(t), `t=${t}`).toHaveLength(1);
    // El primer aviso nace en el flanco de subida y no se mueve.
    expect(sprintsOf(7.9)[0].t).toBe(2.1);
    // Tras bajar de verdad, un segundo sprint sí cuenta.
    const all = sprintsOf(12);
    expect(all).toHaveLength(2);
    expect(all[1].text).toBe("¡Sprint de US-7F3K a 27.4 km/h!");
    expect(all[1].value).toBeCloseTo(27.4, 1);
  });

  it("detects record, jump and steal", () => {
    const ev = eventsAt(scene, 12);
    const records = ev.filter((e) => e.kind === "record");
    expect(records.map((e) => e.trackId)).toEqual([7, 7]);
    expect(records[1].value).toBeCloseTo(27.4, 1);
    const jumps = ev.filter((e) => e.kind === "jump");
    expect(jumps).toHaveLength(1);
    expect(jumps[0].value).toBeCloseTo(0.55, 2);
    const steals = ev.filter((e) => e.kind === "steal");
    expect(steals).toHaveLength(1);
    expect(steals[0].trackId).toBe(7);
    // Ordenados por tiempo y nunca en el futuro.
    expect(ev.every((e, i) => e.t <= 12 && (i === 0 || ev[i - 1].t <= e.t))).toBe(true);
    expect(eventsAt(scene, 1)).toEqual([]);
  });
});

describe("eventsAt · récord a mitad de sprint", () => {
  // A marca 22 km/h. B arranca su sprint por debajo, lo supera acelerando, baja y luego vuelve a sprintar.
  const scene = buildScene({
    durationS: 12,
    players: [
      { trackId: 1, code: "AAA111", lane: 3, speed: (t) => (t >= 1 && t < 2 ? 22 : 8) },
      {
        trackId: 2,
        code: "BBB222",
        lane: 9,
        speed: (t) => {
          if (t >= 4 && t < 5) return 18 + (t - 4) * 6;
          if (t >= 5 && t < 6) return 24;
          if (t >= 8 && t < 9) return 26;
          return t >= 6 && t < 8 ? 10 : 8;
        },
      },
    ],
  });
  const recordsOf = (t: number) => eventsAt(scene, t).filter((e) => e.kind === "record" && e.trackId === 2);

  it("record_mid_sprint_emitted_once", () => {
    expect(recordsOf(7)).toHaveLength(1);
    expect(recordsOf(7)[0].value).toBeCloseTo(24, 1);
    const late = recordsOf(12);
    expect(late).toHaveLength(2);
    expect(late[0].value).toBeCloseTo(24, 1);
    expect(late[1].value).toBeCloseTo(26, 1);
  });
});
