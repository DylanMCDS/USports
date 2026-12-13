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
import { clothColors } from "./cloth";
import { MirrorEngine } from "./engine";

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
    const left = placeOnCourt(0, 1);
    const mid = placeOnCourt(0.5, 1);
    const right = placeOnCourt(1, 1);
    // la cámara de la escena mira hacia -x: la derecha de la pantalla es -z
    expect(left.z).toBeGreaterThan(mid.z);
    expect(mid.z).toBeGreaterThan(right.z);
    expect(mid.z).toBeCloseTo(COURT.width / 2);
    for (const p of [left, right, placeOnCourt(-0.5, 1), placeOnCourt(1.5, 1)]) {
      expect(p.z).toBeGreaterThanOrEqual(0.6);
      expect(p.z).toBeLessThanOrEqual(COURT.width - 0.6);
    }
    // más grande en la imagen = más cerca de la cámara (x mayor), con tope
    const near = placeOnCourt(0.5, 3);
    const far = placeOnCourt(0.5, 0.3);
    expect(near.x).toBeGreaterThan(mid.x);
    expect(far.x).toBeLessThan(mid.x);
    expect(near.x).toBeLessThanOrEqual(STAGE.xMax);
    expect(far.x).toBeGreaterThanOrEqual(STAGE.xMin);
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

/** 33 landmarks de una persona de pie de frente, centrada en `cx`; `lower` = visibilidad de caderas, rodillas y tobillos. */
function standing(cx: number, { lower = 0.95, torso = 0.3 }: { lower?: number; torso?: number } = {}) {
  const lm = Array.from({ length: 33 }, () => ({ x: cx, y: 0.5, visibility: 0.05 }));
  const set = (i: number, x: number, y: number, v = 0.95) => (lm[i] = { x, y, visibility: v });
  const sh = 0.2;
  set(0, cx, sh - 0.1);
  set(2, cx + 0.01, sh - 0.11);
  set(5, cx - 0.01, sh - 0.11);
  set(7, cx + 0.025, sh - 0.1);
  set(8, cx - 0.025, sh - 0.1);
  set(11, cx + 0.06, sh);
  set(12, cx - 0.06, sh);
  set(13, cx + 0.07, sh + 0.13);
  set(14, cx - 0.07, sh + 0.13);
  set(15, cx + 0.07, sh + 0.25);
  set(16, cx - 0.07, sh + 0.25);
  set(23, cx + 0.04, sh + torso, lower);
  set(24, cx - 0.04, sh + torso, lower);
  set(25, cx + 0.045, sh + torso + 0.2, lower);
  set(26, cx - 0.045, sh + torso + 0.2, lower);
  set(27, cx + 0.045, sh + torso + 0.4, lower);
  set(28, cx - 0.045, sh + torso + 0.4, lower);
  return lm;
}

describe("engine", () => {
  const colors = [{ top: "#ff0000", bottom: "#000000" }, { top: "#00ff00", bottom: "#000000" }];

  it("duplicate_detections_collapse_to_one", () => {
    const e = new MirrorEngine();
    for (let f = 0; f < 10; f++) {
      const t = f / 15;
      // MediaPipe a veces devuelve a la misma persona dos veces, casi encimada
      e.ingest([standing(0.5), standing(0.53 + 0.01 * Math.sin(f))], t, { aspect: 16 / 9, colors });
    }
    expect(e.people.size).toBe(1);
    // dos personas de verdad, lado a lado, siguen siendo dos
    const two = new MirrorEngine();
    for (let f = 0; f < 10; f++) two.ingest([standing(0.3), standing(0.7)], f / 15, { aspect: 16 / 9, colors });
    expect(two.people.size).toBe(2);
  });

  it("upper_body_only_stands_still", () => {
    // sentado frente a la laptop: caderas y piernas tapadas (MediaPipe las inventa con poca visibilidad) y torso corto
    const e = new MirrorEngine();
    for (let f = 0; f < 10; f++) e.ingest([standing(0.5, { lower: 0.4, torso: 0.12 })], f / 15, { aspect: 16 / 9, colors });
    const [p] = [...e.people.values()];
    expect(p).toBeDefined();
    expect(Math.abs(p.pose.spineFwd)).toBeLessThan(0.15);
    for (const k of ["hipLFwd", "hipRFwd", "kneeL", "kneeR", "rootY"] as const) expect(p.pose[k]).toBeCloseTo(REST[k], 5);
  });
});

describe("mirror lean", () => {
  it("mirror_caps_forward_lean", () => {
    // del 2D no se distingue un torso inclinado hacia la cámara de uno corto: el espejo no se dobla más de ~30°
    const m = mirrorPose({ ...REST, spineFwd: 1.2, headFwd: 0.7 });
    expect(m.spineFwd).toBeLessThanOrEqual(0.5);
    expect(m.headFwd).toBeLessThanOrEqual(0.5);
    expect(mirrorPose({ ...REST, spineFwd: 0.3 }).spineFwd).toBeCloseTo(0.3);
  });
});
