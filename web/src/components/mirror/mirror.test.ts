import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { COURT_POSE_KEYS } from "@/lib/contracts/court_scene";
import { hipHeight } from "@/components/avatar/poses";
import { COURT } from "@/components/court3d/geometry";
import { toCoco17, type Coco17 } from "./landmarks";
import { lift, REST, type LiftedPose } from "./lift";
import { mirrorPose, placeOnCourt, STAGE, toJoints } from "./mirror";
import { Tracker } from "./tracker";
import { PoseFilter } from "./filter";
import { MirrorEngine } from "./engine";
import { clothColors } from "./cloth";
import { pickCamera } from "./camera";

describe("landmarks", () => {
  it("blazepose_maps_to_coco17", () => {
    const lm = Array.from({ length: 33 }, (_, i) => ({ x: i / 100, y: 1 - i / 100, visibility: 0.9 }));
    lm[25].visibility = 0.1; // rodilla izquierda poco visible
    const kp = toCoco17(lm);
    expect(kp).toHaveLength(17);
    expect(kp[0]).toEqual([0, 1, 0.9]);
    // hombros, caderas y tobillos de BlazePose (11, 12, 23, 28) en su lugar COCO (5, 6, 11, 16)
    expect(kp[5]?.[0]).toBeCloseTo(0.11);
    expect(kp[6]?.[0]).toBeCloseTo(0.12);
    expect(kp[11]?.[0]).toBeCloseTo(0.23);
    expect(kp[16]?.[0]).toBeCloseTo(0.28);
    expect(kp[13]?.[2]).toBeCloseTo(0.1);
    expect(toCoco17([])).toEqual(Array(17).fill(null));
  });
});

describe("lift", () => {
  it("lift_matches_worker_pose_lift", () => {
    const fx = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/lift_parity.json"), "utf8")) as {
      aspect: number;
      cases: { name: string; frames: Coco17[]; expected: LiftedPose[] }[];
    };
    expect(fx.cases.length).toBeGreaterThanOrEqual(5);
    for (const c of fx.cases) {
      let prev: LiftedPose | null = null;
      c.frames.forEach((kp, i) => {
        const got: LiftedPose = lift(kp, prev, { aspect: fx.aspect });
        for (const k of COURT_POSE_KEYS) {
          expect(Math.abs(got[k] - c.expected[i][k]), `${c.name}[${i}].${k}: ${got[k]} vs ${c.expected[i][k]}`).toBeLessThanOrEqual(0.03);
        }
        prev = got;
      });
    }
  });

  it("lift_flat_ignores_depth", () => {
    // De pie, de frente (aspect 1, 0.42 de alto de imagen por metro). El brazo izquierdo cuelga pero se ve corto:
    // con profundidad se lee como brazo hacia la cámara; plano, el brazo sigue abajo.
    const s = 0.42;
    const kp: Coco17 = Array(17).fill(null);
    const put = (i: number, x: number, y: number) => (kp[i] = [x, y, 0.9]);
    put(5, 0.45, 0.3);
    put(6, 0.55, 0.3);
    put(7, 0.45, 0.3 + 0.15 * s);
    put(9, 0.45, 0.3 + 0.42 * s);
    put(8, 0.55, 0.3 + 0.3 * s);
    put(10, 0.55, 0.3 + 0.57 * s);
    put(11, 0.46, 0.3 + 0.5 * s);
    put(12, 0.54, 0.3 + 0.5 * s);
    put(13, 0.46, 0.3 + 0.95 * s);
    put(14, 0.54, 0.3 + 0.95 * s);
    put(15, 0.46, 0.3 + 1.38 * s);
    put(16, 0.54, 0.3 + 1.38 * s);
    expect(lift(kp, null, { aspect: 1 }).shLFwd).toBeGreaterThan(0.5);
    const flat = lift(kp, null, { aspect: 1, flat: true });
    expect(Math.abs(flat.shLFwd)).toBeLessThan(0.05);
    expect(Math.abs(flat.shRFwd)).toBeLessThan(0.05);
    expect(Math.abs(flat.spineFwd)).toBeLessThan(0.05);
  });
});

describe("filter", () => {
  it("pose_filter_calms_jitter_and_follows_moves", () => {
    const f = new PoseFilter();
    let out: LiftedPose = REST;
    let maxDev = 0;
    for (let i = 0; i < 40; i++) {
      out = f.filter({ ...REST, shLAbd: 0.5 + (i % 2 ? 0.06 : -0.06) }, i / 20);
      if (i >= 10) maxDev = Math.max(maxDev, Math.abs(out.shLAbd - 0.5));
    }
    expect(maxDev).toBeLessThan(0.025);
    // un movimiento real (brazo arriba) se sigue en menos de medio segundo
    for (let i = 40; i < 50; i++) out = f.filter({ ...REST, shLAbd: 2.0 }, i / 20);
    expect(out.shLAbd).toBeGreaterThan(1.8);
  });
});

describe("mirror", () => {
  it("mirror_swaps_left_and_right", () => {
    const p: LiftedPose = {
      ...REST,
      shLAbd: 1.4,
      shRAbd: 0.1,
      shLFwd: 0.7,
      elL: 0.5,
      hipLFwd: 0.6,
      kneeL: 1.0,
      spineFwd: 0.2,
      spineTwist: 0.3,
      headYaw: -0.4,
      headTilt: 0.2,
      yaw: 0.1,
      rootY: -0.05,
    };
    const m = mirrorPose(p);
    // la mano derecha levantada sale del mismo lado de la pantalla: el avatar, que mira a la persona, usa la otra
    expect(m.shRAbd).toBe(1.4);
    expect(m.shLAbd).toBe(0.1);
    expect(m.shRFwd).toBe(0.7);
    expect(m.shLFwd).toBe(p.shRFwd);
    expect(m.elR).toBe(0.5);
    expect(m.hipRFwd).toBe(0.6);
    expect(m.kneeR).toBe(1.0);
    expect(m.kneeL).toBe(p.kneeR);
    // los giros cambian de sentido; la inclinación hacia adelante y la altura no
    expect(m.spineTwist).toBe(-0.3);
    expect(m.headYaw).toBe(0.4);
    expect(m.headTilt).toBe(-0.2);
    expect(m.yaw).toBe(-0.1);
    expect(m.spineFwd).toBe(0.2);
    expect(m.rootY).toBe(-0.05);
    const j = toJoints(m);
    expect(j.rootY).toBeCloseTo((hipHeight(m.hipLFwd, m.kneeL) + hipHeight(m.hipRFwd, m.kneeR)) / 2 - 0.05);
    expect(j.breath).toBe(0);
    expect(j.hop).toBe(0);
    expect(j.shRAbd).toBe(1.4);
  });

  it("image_x_maps_to_court_width", () => {
    const left = placeOnCourt(0);
    const mid = placeOnCourt(0.5);
    const right = placeOnCourt(1);
    // la cámara de la escena mira hacia -x: la derecha de la pantalla es -z
    expect(left.z).toBeGreaterThan(mid.z);
    expect(mid.z).toBeGreaterThan(right.z);
    expect(mid.z).toBeCloseTo(COURT.width / 2);
    for (const p of [left, right, placeOnCourt(-0.5), placeOnCourt(1.5)]) {
      expect(p.z).toBeGreaterThanOrEqual(0.6);
      expect(p.z).toBeLessThanOrEqual(COURT.width - 0.6);
    }
  });

  it("mirror_avatars_stay_on_one_line", () => {
    // sin profundidad: acercarse o alejarse de la cámara no mueve al avatar hacia adelante o atrás
    for (const x of [0, 0.3, 0.5, 1]) expect(placeOnCourt(x).x).toBe(STAGE.lineX);
  });
});

describe("tracker_stability", () => {
  it("tracker_reuses_missing_id_before_creating_new", () => {
    const tr = new Tracker();
    const [a, b] = tr.update([{ x: 0.2, y: 0.5 }, { x: 0.8, y: 0.5 }], 0).ids;
    // el centro de A brinca (perdió las caderas) más allá de maxDist: sigue siendo A, no una persona nueva
    expect(tr.update([{ x: 0.2, y: 0.18 }, { x: 0.8, y: 0.5 }], 0.05).ids).toEqual([a, b]);
    // A no se vio un rato y reaparece lejos: recupera su id
    tr.update([{ x: 0.8, y: 0.5 }], 0.5);
    expect(tr.update([{ x: 0.55, y: 0.5 }, { x: 0.8, y: 0.5 }], 0.9).ids).toEqual([a, b]);
    // solo con más detecciones que personas hay id nuevo
    const c = tr.update([{ x: 0.55, y: 0.5 }, { x: 0.8, y: 0.5 }, { x: 0.3, y: 0.5 }], 1.0).ids;
    expect(c.slice(0, 2)).toEqual([a, b]);
    expect([a, b]).not.toContain(c[2]);
  });
});

describe("engine", () => {
  // persona de pie en BlazePose (33 puntos); `only` deja visibles solo esos índices COCO
  const BLAZE = [0, 2, 5, 7, 8, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];
  function person(cx: number, only?: number[]) {
    const coco: [number, number][] = [
      [cx, 0.15], [cx + 0.012, 0.14], [cx - 0.012, 0.14], [cx + 0.025, 0.15], [cx - 0.025, 0.15],
      [cx + 0.06, 0.25], [cx - 0.06, 0.25], [cx + 0.07, 0.37], [cx - 0.07, 0.37], [cx + 0.07, 0.48], [cx - 0.07, 0.48],
      [cx + 0.04, 0.5], [cx - 0.04, 0.5], [cx + 0.045, 0.68], [cx - 0.045, 0.68], [cx + 0.045, 0.86], [cx - 0.045, 0.86],
    ];
    const lm = Array.from({ length: 33 }, () => ({ x: cx, y: 0.5, visibility: 0.05 }));
    coco.forEach(([x, y], i) => {
      if (!only || only.includes(i)) lm[BLAZE[i]] = { x, y, visibility: 0.95 };
    });
    return lm;
  }
  const colors = [{ top: "#d02030", bottom: "#1d2733" }, { top: "#f2c230", bottom: "#2040c0" }];

  it("engine_ignores_phantoms_and_duplicates", () => {
    const e = new MirrorEngine();
    for (let i = 0; i < 40; i++) {
      // una persona real, la misma detectada dos veces y un "fantasma" con tres puntos
      e.ingest([person(0.4), person(0.405), person(0.8, [0, 1, 2])], i / 20, { aspect: 16 / 9, colors });
    }
    expect(e.people.size).toBe(1);
    expect(e.visibleCount()).toBe(1);
  });

  it("engine_ignores_small_sway_but_follows_steps", () => {
    const e = new MirrorEngine();
    // se tambalea ±3% del ancho de la imagen: el avatar no se desplaza
    const zs: number[] = [];
    for (let i = 0; i < 60; i++) {
      e.ingest([person(0.5 + (i % 2 ? 0.03 : -0.03))], i / 20, { aspect: 16 / 9, colors });
      if (i >= 2) zs.push([...e.people.values()][0].target.z);
    }
    expect(Math.max(...zs) - Math.min(...zs)).toBeLessThan(1e-6);
    const z0 = zs[zs.length - 1];
    // da un paso de verdad hacia un lado: el avatar lo sigue
    for (let i = 60; i < 80; i++) e.ingest([person(0.75)], i / 20, { aspect: 16 / 9, colors });
    expect(Math.abs([...e.people.values()][0].target.z - z0)).toBeGreaterThan(1);
  });

  it("engine_shows_avatar_only_after_confirmed", () => {
    const e = new MirrorEngine();
    for (let i = 0; i < 4; i++) e.ingest([person(0.4)], i / 20, { aspect: 16 / 9, colors });
    // una detección de un instante no se vuelve avatar
    expect(e.visibleCount()).toBe(0);
    for (let i = 4; i < 30; i++) e.ingest([person(0.4)], i / 20, { aspect: 16 / 9, colors });
    expect(e.visibleCount()).toBe(1);
  });
});

describe("tracker", () => {
  it("tracker_keeps_ids_across_frames", () => {
    const tr = new Tracker();
    const a = tr.update([{ x: 0.2, y: 0.5 }, { x: 0.8, y: 0.5 }], 0).ids;
    expect(new Set(a).size).toBe(2);
    // llegan en otro orden y se movieron un poco
    const b = tr.update([{ x: 0.78, y: 0.52 }, { x: 0.23, y: 0.5 }], 0.05).ids;
    expect(b).toEqual([a[1], a[0]]);
    // una persona nueva en medio recibe un id nuevo
    const c = tr.update([{ x: 0.24, y: 0.5 }, { x: 0.5, y: 0.5 }, { x: 0.77, y: 0.5 }], 0.1).ids;
    expect(c[0]).toBe(a[0]);
    expect(c[2]).toBe(a[1]);
    expect(a).not.toContain(c[1]);
  });

  it("tracker_drops_person_after_timeout", () => {
    const tr = new Tracker({ dropAfterS: 1.5 });
    const [id] = tr.update([{ x: 0.5, y: 0.5 }], 0).ids;
    expect(tr.update([], 1.0).dropped).toEqual([]);
    expect(tr.active()).toContain(id);
    // vuelve antes del límite: mismo id
    expect(tr.update([{ x: 0.52, y: 0.5 }], 1.2).ids).toEqual([id]);
    expect(tr.update([], 2.0).dropped).toEqual([]);
    expect(tr.update([], 2.8).dropped).toEqual([id]);
    expect(tr.active()).toEqual([]);
    // si vuelve después, es otra persona
    expect(tr.update([{ x: 0.5, y: 0.5 }], 3).ids[0]).not.toBe(id);
  });
});

describe("cloth", () => {
  it("cloth_color_is_torso_median", () => {
    const w = 64;
    const h = 64;
    const data = new Uint8ClampedArray(w * h * 4);
    const paint = (x0: number, x1: number, y0: number, y1: number, rgb: number[]) => {
      for (let y = Math.floor(y0 * h); y < Math.floor(y1 * h); y++)
        for (let x = Math.floor(x0 * w); x < Math.floor(x1 * w); x++) data.set([...rgb, 255], (y * w + x) * 4);
    };
    paint(0, 1, 0, 1, [0x20, 0x20, 0x20]);
    paint(0.35, 0.65, 0.3, 0.55, [0xd0, 0x20, 0x30]); // playera
    paint(0.35, 0.65, 0.55, 0.75, [0x20, 0x40, 0xc0]); // short
    for (let i = 0; i < 6; i++) paint(0.45 + i * 0.01, 0.46 + i * 0.01, 0.4, 0.42, [255, 255, 255]); // logo blanco
    const kp: Coco17 = Array(17).fill(null);
    kp[5] = [0.62, 0.3, 0.9]; // hombro izquierdo (a la derecha de la imagen)
    kp[6] = [0.38, 0.3, 0.9];
    kp[11] = [0.6, 0.55, 0.9];
    kp[12] = [0.4, 0.55, 0.9];
    kp[13] = [0.6, 0.75, 0.9];
    kp[14] = [0.4, 0.75, 0.9];
    const c = clothColors({ data, width: w, height: h }, kp);
    expect(c.top).toBe("#d02030");
    expect(c.bottom).toBe("#2040c0");
    // sin hombros confiables no inventa color
    const noShoulders = [...kp];
    noShoulders[5] = [0.62, 0.3, 0.1];
    expect(clothColors({ data, width: w, height: h }, noShoulders).top).toBeNull();
  });
});

describe("camera", () => {
  const devices = [
    { deviceId: "mic", kind: "audioinput", label: "DroidCam Audio" },
    { deviceId: "web", kind: "videoinput", label: "Integrated Camera" },
    { deviceId: "droid", kind: "videoinput", label: "DroidCam Video" },
  ];

  it("picks the video device whose name contains the requested text, ignoring case", () => {
    expect(pickCamera(devices, "droidcam")).toBe("droid");
  });

  it("returns null when nothing was requested or nothing matches", () => {
    expect(pickCamera(devices, null)).toBeNull();
    expect(pickCamera(devices, "  ")).toBeNull();
    expect(pickCamera(devices, "logitech")).toBeNull();
  });
});
