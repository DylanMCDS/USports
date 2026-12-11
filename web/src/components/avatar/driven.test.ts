import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import * as THREE from "three";
import { CourtSceneSchema, COURT_POSE_KEYS, type CourtPose, type CourtScene } from "@/lib/contracts/court_scene";
import type { AvatarSpec } from "@/lib/contracts";
import { sampleScene, lerpAngle, gaitWeight } from "./driven";
import { buildCharacter, sharedTemplateCount } from "./buildCharacter";
import { poseTarget, JOINT_KEYS, hipHeight } from "./poses";

const fixturesDir = path.resolve(__dirname, "../../../../worker/tests/fixtures");
const loadJson = (...p: string[]) => JSON.parse(fs.readFileSync(path.join(fixturesDir, ...p), "utf8"));
const spec: AvatarSpec = loadJson("avatar_spec.json");

const richPose = (over: Partial<CourtPose> = {}): CourtPose => ({
  yaw: 0, spineFwd: 0.2, spineTwist: 0.1, headFwd: 0, headYaw: 0, headTilt: 0,
  shLFwd: -0.7, shLAbd: 0.12, elL: 0.9, shRFwd: 1.0, shRAbd: 0.12, elR: 1.1,
  hipLFwd: 0.55, hipLAbd: 0.05, kneeL: 0.7, hipRFwd: -0.55, hipRAbd: 0.05, kneeR: 0,
  rootY: 0.02, ...over,
});
/** pose "pobre": el extractor no vio las piernas (todo en reposo) */
const flatPose = (): CourtPose => ({
  yaw: 0, spineFwd: 0, spineTwist: 0, headFwd: 0, headYaw: 0, headTilt: 0,
  shLFwd: 0, shLAbd: 0.12, elL: 0, shRFwd: 0, shRAbd: 0.12, elR: 0,
  hipLFwd: 0, hipLAbd: 0.05, kneeL: 0, hipRFwd: 0, hipRAbd: 0.05, kneeR: 0, rootY: 0,
});

function makeScene(frames: CourtScene["frames"]): CourtScene {
  return {
    court_id: "c", session_id: null, mode: "replay", fps: 10, duration_s: 1, half_court: false,
    estimated: true, method_notes: "test",
    players: [{ track_id: 1, player_code: null, display_name: null, is_registered: false, avatar_spec: spec, color_confidence: 1 }],
    frames, totals: [],
  };
}
/** frames a 10 fps de 0 a 1 s, como los emite el worker */
const dense = (mk: (t: number) => CourtScene["frames"][0]) => Array.from({ length: 11 }, (_, k) => mk(k / 10));
const fr = (t: number, p: Partial<CourtScene["frames"][0]["players"][0]> & { pose: CourtPose }, holder: number | null = null) => ({
  t,
  players: [{ track_id: 1, x: 5, y: 5, heading_rad: 0, speed_kmh: 0, airborne_m: 0, ...p }],
  ball: { x: 5, y: 5, z: 0.5, holder_track_id: holder },
});

describe("driven_interpolates_joints_between_frames", () => {
  it("interpola lineal la posición y los joints a mitad de frame", () => {
    const scene = makeScene([
      fr(0, { x: 4, y: 6, pose: richPose({ spineFwd: 0.1, kneeL: 0.2 }) }),
      fr(0.1, { x: 6, y: 8, pose: richPose({ spineFwd: 0.3, kneeL: 0.6 }) }),
    ]);
    const s = sampleScene(scene, 1, 0.05);
    expect(s).not.toBeNull();
    expect(s!.x).toBeCloseTo(5, 6);
    expect(s!.y).toBeCloseTo(7, 6);
    expect(s!.joints.spineFwd).toBeCloseTo(0.2, 6);
    expect(s!.joints.kneeL).toBeCloseTo(0.4, 6);
  });

  it("hace slerp por el camino corto en heading y joints (cruce de ±π)", () => {
    const scene = makeScene([
      fr(0, { heading_rad: 3.0, pose: richPose({ spineTwist: 3.0 }) }),
      fr(0.1, { heading_rad: -3.0, pose: richPose({ spineTwist: -3.0 }) }),
    ]);
    const s = sampleScene(scene, 1, 0.05)!;
    expect(s).not.toBeNull();
    // punto medio por el camino corto: ±π, no 0
    expect(Math.abs(Math.cos(s.heading) + 1)).toBeLessThan(1e-6);
    expect(Math.abs(Math.cos(s.joints.spineTwist) + 1)).toBeLessThan(1e-6);
  });

  it("un hueco del track de uno o más frames se interpola de lado a lado (no devuelve null)", () => {
    const scene = makeScene([
      fr(0, { x: 0, pose: richPose() }),
      { t: 0.1, players: [], ball: null },
      { t: 0.2, players: [], ball: null },
      fr(0.3, { x: 3, pose: richPose() }),
    ]);
    const s = sampleScene(scene, 1, 0.15);
    expect(s).not.toBeNull();
    expect(s!.x).toBeCloseTo(1.5, 6);
    const edge = sampleScene(scene, 1, 0.3)!;
    expect(edge.x).toBeCloseTo(3, 6);
    // solo hay frame previo: se sujeta como máximo 1 frame (0.1 s) y luego null
    const tail = makeScene([fr(0, { x: 7, pose: richPose() }), { t: 0.1, players: [], ball: null }, { t: 1, players: [], ball: null }]);
    expect(sampleScene(tail, 1, 0.1)!.x).toBeCloseTo(7, 6);
    expect(sampleScene(tail, 1, 0.11)).toBeNull();
    expect(sampleScene(tail, 1, 0.5)).toBeNull();
  });

  it("hueco corto (<= 0.5 s) interpola; hueco largo devuelve null; antes de aparecer devuelve null", () => {
    const empty = (t: number) => ({ t, players: [], ball: null });
    const frames: CourtScene["frames"] = [];
    for (let k = 0; k <= 100; k++) {
      const t = Math.round(k * 10) / 100;
      if (k === 10) frames.push(fr(t, { x: 1, pose: richPose() }));
      else if (k === 13) frames.push(fr(t, { x: 4, pose: richPose() }));
      else if (k === 80) frames.push(fr(t, { x: 20, pose: richPose() }));
      else frames.push(empty(t));
    }
    const scene = makeScene(frames);
    // salió en 1.0..1.3 (corto): interpola
    expect(sampleScene(scene, 1, 1.15)!.x).toBeCloseTo(2.5, 6);
    // entre 1.3 y 8.0 (hueco largo): ni ghost ni línea recta
    expect(sampleScene(scene, 1, 3)).toBeNull();
    expect(sampleScene(scene, 1, 6)).toBeNull();
    // justo tras salir se sujeta 1 frame; después null
    expect(sampleScene(scene, 1, 1.35)!.x).toBeCloseTo(4, 6);
    expect(sampleScene(scene, 1, 1.45)).toBeNull();
    // antes de la primera aparición: null (salvo el margen de 1 frame)
    expect(sampleScene(scene, 1, 0)).toBeNull();
    expect(sampleScene(scene, 1, 0.5)).toBeNull();
    expect(sampleScene(scene, 1, 0.95)!.x).toBeCloseTo(1, 6);
    // 8.0 existe pero hueco previo largo: sujeta 1 frame hacia atrás, no cruza la cancha
    expect(sampleScene(scene, 1, 7.95)!.x).toBeCloseTo(20, 6);
    expect(sampleScene(scene, 1, 7.5)).toBeNull();
  });

  it("lerpAngle no envuelve: en el borde ±π sigue continuo y blendJoints no da vuelta", () => {
    expect(lerpAngle(3.0, -3.0, 0.5)).toBeCloseTo(Math.PI, 6);
    expect(lerpAngle(3.0, -3.0, 0.75)).toBeGreaterThan(3.0);
    expect(lerpAngle(-3.0, 3.0, 0.5)).toBeCloseTo(-Math.PI, 6);
    const near = lerpAngle(3.1, -3.1, 0.1);
    expect(Math.abs(near - 3.1)).toBeLessThan(0.1);
  });

  it("devuelve null si el track no está, y sujeta t fuera de rango", () => {
    const scene = makeScene([fr(0, { x: 1, pose: richPose() }), fr(0.1, { x: 2, pose: richPose() })]);
    expect(sampleScene(scene, 99, 0.05)).toBeNull();
    const s = sampleScene(scene, 1, 0.15);
    expect(s).not.toBeNull();
    expect(s!.x).toBeCloseTo(2, 6);
    expect(sampleScene(scene, 1, 5)).toBeNull();
  });

  it("rootY de la escena es un desplazamiento en metros sobre la altura de cadera", () => {
    const p = richPose({ rootY: 0.05 });
    const s = sampleScene(makeScene([fr(0, { pose: p }), fr(0.1, { pose: p })]), 1, 0)!;
    expect(s).not.toBeNull();
    const hips = (hipHeight(p.hipLFwd, p.kneeL) + hipHeight(p.hipRFwd, p.kneeR)) / 2;
    expect(s.joints.rootY).toBeCloseTo(hips + 0.05, 5);
    expect(s.joints.hop).toBe(0);
    expect(s.joints.breath).toBe(0);
  });

  it("lee el fixture court_scene_small.json y entrega joints completos y finitos", () => {
    const scene = CourtSceneSchema.parse(loadJson("court_scene_small.json"));
    const id = scene.players[0].track_id;
    const s = sampleScene(scene, id, 0.55)!;
    expect(s).not.toBeNull();
    for (const k of JOINT_KEYS) expect(Number.isFinite(s.joints[k])).toBe(true);
    for (const k of COURT_POSE_KEYS) expect(k in s.joints).toBe(true);
  });
});

describe("low_confidence_pose_blends_to_gait_by_speed", () => {
  const sample = (speed: number, t = 0.3, pose = flatPose()) => {
    const s = sampleScene(makeScene(dense((t) => fr(t, { speed_kmh: speed, pose }))), 1, t);
    expect(s).not.toBeNull();
    return s!;
  };
  const legSwing = (s: ReturnType<typeof sample>) => Math.abs(s.joints.hipLFwd - s.joints.hipRFwd);
  const peak = (speed: number, pose = flatPose()) => {
    let m = 0;
    for (let t = 0; t < 1; t += 0.05) m = Math.max(m, legSwing(sample(speed, t, pose)));
    return m;
  };

  it("una pose plana corriendo se mezcla con la marcha; parado no", () => {
    expect(sample(0).gaitWeight).toBeCloseTo(0, 6);
    expect(sample(0).poseConfidence).toBeLessThan(0.2);
    expect(sample(14).gaitWeight).toBeGreaterThan(0.9);
    expect(peak(0)).toBeLessThan(0.05);
    expect(peak(14)).toBeGreaterThan(0.5);
  });

  it("la amplitud de la marcha crece con la velocidad: caminar < trotar < correr", () => {
    const walk = peak(4);
    const jog = peak(9);
    const run = peak(18);
    expect(walk).toBeGreaterThan(0.1);
    expect(walk).toBeLessThan(jog);
    expect(jog).toBeLessThan(run);
  });

  it("un jugador parado con ruido de 2-3 km/h no mezcla marcha", () => {
    expect(gaitWeight(0, 2)).toBe(0);
    expect(gaitWeight(0, 2.5)).toBe(0);
    expect(gaitWeight(0, 3)).toBeLessThan(0.2);
    expect(peak(2)).toBeLessThan(0.05);
    expect(sample(2, 0.3).gaitWeight).toBe(0);
  });

  it("una pose rica no se reemplaza por la marcha", () => {
    const s = sample(14, 0.3, richPose());
    expect(s.poseConfidence).toBeGreaterThan(0.9);
    expect(s.gaitWeight).toBeLessThan(0.05);
    expect(s.joints.hipLFwd).toBeCloseTo(0.55, 2);
  });

  it("la marcha es continua entre frames (sin saltos)", () => {
    let prev = sample(10, 0).joints.hipLFwd;
    for (let t = 0.02; t < 1; t += 0.02) {
      const cur = sample(10, t).joints.hipLFwd;
      expect(Math.abs(cur - prev)).toBeLessThan(0.2);
      prev = cur;
    }
  });
});

describe("holder_overlays_dribble", () => {
  const scene = (holder: number | null) =>
    makeScene(dense((t) => fr(t, { pose: richPose() }, holder)));

  it("el poseedor lleva balón de dribble y el brazo derecho sigue la pose de dribble", () => {
    const s = sampleScene(scene(1), 1, 0.37)!;
    expect(s).not.toBeNull();
    expect(s.holder).toBe(true);
    expect(s.ball).not.toBeNull();
    const d = poseTarget("dribble", 0.37);
    expect(s.ball!.y).toBeCloseTo(d.ball!.y, 6);
    // el brazo absoluto (hombro + columna) coincide con el del dribble
    expect(s.joints.shRFwd + s.joints.spineFwd).toBeCloseTo(d.joints.shRFwd + d.joints.spineFwd, 6);
    expect(s.joints.elR).toBeCloseTo(d.joints.elR, 6);
    // las piernas siguen siendo las de la escena
    expect(s.joints.hipLFwd).toBeCloseTo(0.55, 6);
  });

  it("quien no tiene el balón no lo muestra", () => {
    const s = sampleScene(scene(null), 1, 0.37)!;
    expect(s).not.toBeNull();
    expect(s.holder).toBe(false);
    expect(s.ball).toBeNull();
    expect(s.joints.elR).toBeCloseTo(1.1, 6);
  });
});

describe("existing_poses_unchanged", () => {
  const GOLD: Record<string, (number | null)[]> = {
    "idle@0": [0.9627710862978891, 0.05, -0.04, 0.16, 0.05, null],
    "idle@0.37": [0.9627710862978891, 0.05758053207503901, -0.05263422012506502, 0.16, 0.05, null],
    "idle@1.9": [0.9627710862978891, 0.04566510000575417, -0.03277516667625694, 0.16, 0.05, null],
    "dribble@0": [0.8782043604130956, 0.3, -0.45834995058015554, 0.9, 0.5, 0.12],
    "dribble@0.37": [0.8864853085508809, 0.2944250631650951, -0.6614091487265498, 0.9, 0.5, 0.8491276400367309],
    "dribble@1.9": [0.8662179523428994, 0.2896488148277683, -0.4293773588143247, 0.9, 0.5, 0.4352984389348033],
    "celebrate@0": [0.8773934500703556, -0.06999999999999999, 2.75, 0.9, 0.45, null],
    "celebrate@0.37": [1.0814838413270653, -0.11594988857967106, 2.8804375634336683, 0.16480178272526286, 0.08240089136263143, null],
    "celebrate@1.9": [1.035877414618457, -0.10306559326618256, 2.5714193537633943, 0.37095050774107907, 0.18547525387053954, null],
  };
  it("idle, dribble y celebrate dan exactamente los mismos números que en CS-005", () => {
    for (const [key, want] of Object.entries(GOLD)) {
      const [p, t] = key.split("@");
      const r = poseTarget(p as "idle" | "dribble" | "celebrate", Number(t));
      const got = [r.joints.rootY, r.joints.spineFwd, r.joints.shRFwd, r.joints.kneeL, r.joints.hipRFwd, r.ball ? r.ball.y : null];
      want.forEach((w, i) => (w === null ? expect(got[i]).toBeNull() : expect(got[i]).toBeCloseTo(w, 12)));
    }
  });
});

describe("shared_materials_and_driven_mode", () => {
  const countMats = (roots: THREE.Object3D[], groups: string[]) => {
    const set = new Set<THREE.Material>();
    for (const r of roots)
      r.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.Material | undefined;
        if (m && groups.includes(m.userData?.group)) set.add(m);
      });
    return set.size;
  };
  const GROUPS = ["skin", "top", "bottom"];

  it("construir N personajes no crea más de 1 + N materiales de piel/ropa", () => {
    const N = 10;
    const one = buildCharacter(spec, { shared: true });
    const perChar = countMats([one.root], GROUPS);
    const chars = Array.from({ length: N }, () => buildCharacter(spec, { shared: true }));
    const total = countMats(chars.map((c) => c.root), GROUPS);
    expect(total).toBeLessThanOrEqual(1 + N);
    expect(total).toBe(perChar);
    chars.forEach((c) => c.dispose());
    one.dispose();
  });

  it("comparte también las geometrías entre personajes del mismo spec", () => {
    const a = buildCharacter(spec, { shared: true });
    const b = buildCharacter(spec, { shared: true });
    const geos = (c: ReturnType<typeof buildCharacter>) => {
      const s = new Set<THREE.BufferGeometry>();
      c.root.traverse((o) => (o as THREE.Mesh).geometry && s.add((o as THREE.Mesh).geometry));
      return s;
    };
    const ga = geos(a);
    expect([...geos(b)].every((g) => ga.has(g))).toBe(true);
    a.dispose();
    b.dispose();
  });

  it("por defecto NO se comparte: A.setReveal(0) no contamina a B (mismo spec, sin opciones)", () => {
    const A = buildCharacter(spec);
    A.setReveal({ k: { skin: 0, face: 0, hair: 0, top: 0, bottom: 0, shoes: 0, acc: 0 } });
    const B = buildCharacter(spec);
    const topB: THREE.MeshToonMaterial[] = [];
    B.root.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshToonMaterial | undefined;
      if (m?.userData?.group === "top" && !m.userData.fade) topB.push(m);
    });
    expect(topB.length).toBeGreaterThan(0);
    const primary = topB.find((m) => "#" + m.color.getHexString() === spec.top.primary.toLowerCase());
    expect(primary).toBeDefined();
    expect(sharedTemplateCount()).toBe(0);
    A.dispose();
    B.dispose();
  });

  it("la caché vuelve a 0 tras dispose y un doble dispose no rompe", () => {
    expect(sharedTemplateCount()).toBe(0);
    const a = buildCharacter(spec, { shared: true });
    const b = buildCharacter(spec, { shared: true });
    expect(sharedTemplateCount()).toBe(1);
    a.dispose();
    expect(sharedTemplateCount()).toBe(1);
    a.dispose(); // doble dispose: no debe liberar la referencia de b
    expect(sharedTemplateCount()).toBe(1);
    b.dispose();
    expect(sharedTemplateCount()).toBe(0);
    b.dispose();
    expect(sharedTemplateCount()).toBe(0);
  });

  it("modo driven: setJoints mezcla hacia los joints dados sin tirones", () => {
    const c = buildCharacter(spec);
    expect(typeof c.setJoints).toBe("function");
    const j = { ...poseTarget("idle", 0).joints, kneeL: 1.0, hipLFwd: 0.8 };
    c.setJoints(j, null);
    c.update(0.016);
    const knee = c.root.getObjectByName("kneeL")!;
    const first = knee.rotation.x;
    expect(first).toBeGreaterThan(0.16);
    expect(first).toBeLessThan(1.0);
    for (let i = 0; i < 120; i++) c.update(0.016);
    expect(knee.rotation.x).toBeCloseTo(1.0, 2);
    c.dispose();
  });
});
