import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import * as THREE from "three";
import { BODIES, type AvatarSpec } from "@/lib/contracts";
import { buildCharacter, sharedTemplateCount } from "./buildCharacter";
import { bodyLook, bodyRig, type Body } from "./bodies";
import { mapSpec } from "./spec-mapping";
import { DIM, HUMAN_RIG, hipHeight, legRatio, poseTarget, type Pose } from "./poses";

const fixturesDir = path.resolve(__dirname, "../../../../worker/tests/fixtures");
const load = (...p: string[]) => JSON.parse(fs.readFileSync(path.join(fixturesDir, ...p), "utf8"));
const allSpecs: AvatarSpec[] = [
  load("avatar_spec.json"),
  ...fs.readdirSync(path.join(fixturesDir, "avatar_specs")).filter((f) => f.endsWith(".json")).map((f) => load("avatar_specs", f)),
];
const base = allSpecs[0];
const withBody = (spec: AvatarSpec, body: Body): AvatarSpec => ({ ...spec, body });
const POSES: Pose[] = ["idle", "dribble", "celebrate"];
const hexOf = (m: THREE.Material) => "#" + (m as THREE.MeshToonMaterial).color.getHexString();
const names = (root: THREE.Object3D) => {
  const out: string[] = [];
  root.traverse((o) => o.name && out.push(o.name));
  return out;
};
const matByGroup = (root: THREE.Object3D, group: string) => {
  const found: THREE.Material[] = [];
  root.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.Material | undefined;
    if (m && m.userData?.group === group && !found.includes(m)) found.push(m);
  });
  return found;
};
const byName = (root: THREE.Object3D, name: string) => root.getObjectByName(name)!;
const bbox = (o: THREE.Object3D) => {
  o.updateWorldMatrix(true, true);
  return new THREE.Box3().setFromObject(o, true);
};
/** alto propio de la cabeza (geometría, sin la inclinación de la pose) */
const headHeight = (root: THREE.Object3D) => {
  const g = (byName(root, "skull") as THREE.Mesh).geometry;
  g.computeBoundingBox();
  return g.boundingBox!.max.y - g.boundingBox!.min.y;
};
/** instantes de cada pose con salto ~0 (el salto del festejo despega los pies a propósito) */
const TIMES: Record<Pose, number[]> = { idle: [0, 0.9, 2.2], dribble: [0, 0.33, 0.66], celebrate: [0] };

describe("builds_blocky_body_by_default", () => {
  it("sin body arma bloques, ~1.85 m, con cabeza de ~37 % y caja redondeada", () => {
    const c = buildCharacter(base);
    expect(c.root.userData.body).toBe("blocky");
    c.snap("idle", 0);
    const box = bbox(c.root);
    expect(box.min.y).toBeGreaterThan(-0.02);
    expect(box.max.y - Math.min(0, box.min.y)).toBeGreaterThan(1.8);
    expect(box.max.y).toBeLessThan(1.92);
    const skull = headHeight(c.root);
    expect(skull / 1.85).toBeGreaterThan(0.35);
    expect(skull / 1.85).toBeLessThan(0.39);
    expect(names(c.root)).not.toContain("hair-");
    c.dispose();
  });
  it("body=blocky explícito da lo mismo que sin body", () => {
    const a = buildCharacter(base);
    const b = buildCharacter(withBody(base, "blocky"));
    expect(names(a.root)).toEqual(names(b.root));
    a.dispose();
    b.dispose();
  });
});

describe("builds_round_body_when_spec_says_round", () => {
  it("arma el cuerpo redondo: ~1.85 m, cabeza de ~40 %, torso de cápsula", () => {
    const c = buildCharacter(withBody(base, "round"));
    expect(c.root.userData.body).toBe("round");
    c.snap("idle", 0);
    const box = bbox(c.root);
    expect(box.max.y).toBeGreaterThan(1.8);
    expect(box.max.y).toBeLessThan(1.92);
    const skull = headHeight(c.root);
    expect(skull / 1.85).toBeGreaterThan(0.38);
    expect(skull / 1.85).toBeLessThan(0.42);
    c.dispose();
  });
  it("los dos cuerpos miden lo mismo (±3 cm) y no son la misma geometría", () => {
    const a = buildCharacter(withBody(base, "blocky"));
    const b = buildCharacter(withBody(base, "round"));
    a.snap("idle", 0);
    b.snap("idle", 0);
    expect(Math.abs(bbox(a.root).max.y - bbox(b.root).max.y)).toBeLessThan(0.03);
    expect((byName(a.root, "skull") as THREE.Mesh).geometry.uuid).not.toBe((byName(b.root, "skull") as THREE.Mesh).geometry.uuid);
    a.dispose();
    b.dispose();
  });
});

describe("maps_every_spec_field_on_both_bodies", () => {
  for (const body of BODIES) {
    it(`cada campo del spec se ve en ${body}`, () => {
      for (const spec0 of allSpecs) {
        const spec = withBody(spec0, body);
        const d = mapSpec(spec);
        const c = buildCharacter(spec);
        const n = names(c.root);
        expect(matByGroup(c.root, "skin").map(hexOf)).toContain(spec.skin_tone.toLowerCase());
        expect(matByGroup(c.root, "top").map(hexOf)).toContain(spec.top.primary.toLowerCase());
        expect(matByGroup(c.root, "bottom").map(hexOf)).toContain(spec.bottom.color.toLowerCase());
        const shoes = matByGroup(c.root, "shoes").map(hexOf);
        expect(shoes).toContain(spec.shoes.primary.toLowerCase());
        expect(shoes).toContain(spec.shoes.accent.toLowerCase());
        if (spec.hair.style === "bald") expect(n.some((x) => x.startsWith("hair-"))).toBe(false);
        else expect(n).toContain(`hair-${spec.hair.style}`);
        for (const a of spec.accessories) expect(n).toContain(`acc-${a}`);
        expect(n).toContain(`top-${spec.top.type}`);
        expect(n).toContain(`bottom-${spec.bottom.type}`);
        if (spec.bottom.stripe) expect(n).toContain("bottom-stripe");
        if (d.top.hood) expect(n).toContain("top-hood");
        c.dispose();
      }
    });
    it(`todos los peinados, prendas y accesorios arman en ${body}`, () => {
      const spec = withBody(base, body);
      const all = ["headband", "cap", "glasses", "wristband", "arm_sleeve", "knee_sleeve", "chain"] as AvatarSpec["accessories"];
      for (const style of ["bald", "buzz", "short", "curly", "long", "braids", "ponytail"] as const)
        buildCharacter({ ...spec, hair: { ...spec.hair, style }, accessories: all }).dispose();
      for (const type of ["jersey", "tank", "tshirt", "hoodie", "longsleeve"] as const)
        buildCharacter({ ...spec, top: { ...spec.top, type } }).dispose();
      for (const type of ["shorts", "pants", "joggers"] as const)
        buildCharacter({ ...spec, bottom: { ...spec.bottom, type } as AvatarSpec["bottom"] }).dispose();
    });
    it(`la complexión solo cambia el ancho en ${body}`, () => {
      const dims = (["slim", "athletic", "broad"] as const).map((build) => {
        const c = buildCharacter({ ...withBody(base, body), build });
        c.snap("idle", 0);
        const b = bbox(byName(c.root, "pelvis").parent!.getObjectByName("chest")!);
        c.dispose();
        return b;
      });
      const w = dims.map((b) => b.max.x - b.min.x);
      expect(w[0]).toBeLessThan(w[1]);
      expect(w[1]).toBeLessThan(w[2]);
      const h = dims.map((b) => b.max.y - b.min.y);
      expect(Math.abs(h[0] - h[2])).toBeLessThan(0.02);
    });
  }
});

/** punto más bajo de los dos zapatos (suela) en mundo */
function lowestSole(root: THREE.Object3D) {
  let low = Infinity;
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    if (o.name === "sole") low = Math.min(low, new THREE.Box3().setFromObject(o).min.y);
  });
  return low;
}

describe("feet_touch_floor_in_every_pose_for_both_bodies", () => {
  for (const body of BODIES)
    it(`los pies quedan en el piso (±1 cm) en ${body}`, () => {
      const c = buildCharacter(withBody(base, body));
      for (const pose of POSES)
        for (const t of TIMES[pose]) {
          c.snap(pose, t);
          const low = lowestSole(c.root);
          expect(Math.abs(low), `${body} ${pose}@${t} suela en ${low.toFixed(4)}`).toBeLessThan(0.01);
        }
      c.dispose();
    });
});

describe("arms_never_enter_head_box_for_both_bodies", () => {
  for (const body of BODIES)
    it(`codo, muñeca y punta de mano quedan fuera de la caja de la cabeza en ${body}`, () => {
      const rig = bodyRig(body);
      const c = buildCharacter(withBody(base, body));
      for (const pose of POSES) {
        for (let t = 0; t < 3.4; t += 0.05) {
          c.snap(pose, t);
          c.root.updateMatrixWorld(true);
          const skull = byName(c.root, "skull") as THREE.Mesh;
          skull.geometry.computeBoundingBox();
          const box = skull.geometry.boundingBox!.clone().expandByScalar(-0.005);
          for (const side of ["L", "R"]) {
            const pts = [
              byName(c.root, `elbow${side}`).getWorldPosition(new THREE.Vector3()),
              byName(c.root, `hand${side}`).getWorldPosition(new THREE.Vector3()),
              byName(c.root, `hand${side}`).localToWorld(new THREE.Vector3(0, -rig.hand, 0)),
            ];
            for (const w of pts) {
              const p = skull.worldToLocal(w.clone());
              expect(box.containsPoint(p), `${body} ${pose}@${t.toFixed(2)} ${side} ${w.toArray().map((v) => v.toFixed(2))}`).toBe(false);
            }
          }
        }
      }
      c.dispose();
    });
});

describe("hand_reaches_ball_in_dribble_for_both_bodies", () => {
  for (const body of BODIES)
    it(`la punta de la mano queda a ≤ 5 cm del tope del balón al recibirlo en ${body}`, () => {
      const rig = bodyRig(body);
      const c = buildCharacter(withBody(base, body));
      c.snap("dribble", 0.33); // fase .5: el balón está en la mano
      c.root.updateMatrixWorld(true);
      const ball = byName(c.root, "ball").getWorldPosition(new THREE.Vector3());
      const top = ball.clone().add(new THREE.Vector3(0, DIM.ballR, 0));
      const tip = byName(c.root, "handR").localToWorld(new THREE.Vector3(0, -rig.hand, 0));
      expect(tip.distanceTo(top)).toBeLessThanOrEqual(0.05);
      c.dispose();
    });
});

describe("positive_spine_fwd_leans_toward_face", () => {
  for (const body of BODIES)
    it(`spineFwd > 0 adelanta los hombros hacia +z (la cara) en ${body}`, () => {
      const c = buildCharacter(withBody(base, body));
      const j = poseTarget("idle", 0, bodyRig(body)).joints;
      const z = (spineFwd: number) => {
        c.setJoints({ ...j, spineFwd, headFwd: 0 });
        c.update(0); // fotograma fijo
        c.root.updateMatrixWorld(true);
        return { sh: byName(c.root, "shoulderL").getWorldPosition(new THREE.Vector3()), head: byName(c.root, "head").getWorldPosition(new THREE.Vector3()) };
      };
      const up = z(0);
      const lean = z(0.4);
      expect(lean.sh.z - up.sh.z).toBeGreaterThan(0.1);
      expect(lean.head.z - up.head.z).toBeGreaterThan(0.1);
      // y el brazo de dribble compensa con el mismo signo: la mano llega al balón con el torso inclinado
      c.dispose();
    });
  it("pose_lift.py usa la misma convención (positivo = hacia la cara)", () => {
    const src = fs.readFileSync(path.resolve(__dirname, "../../../../worker/usports/pose_lift.py"), "utf8");
    expect(src).toMatch(/put\("spineFwd", math\.atan2\(tv\[2\], -tv\[1\]\)\)/);
  });
});

describe("driven_root_offset_scales_with_leg_length", () => {
  for (const body of BODIES)
    it(`el rootY del worker se escala por la razón de pierna en ${body}`, () => {
      const rig = bodyRig(body);
      const c = buildCharacter(withBody(base, body));
      const j = poseTarget("idle", 0).joints; // joints humanos, como los manda el worker
      const set = (extra: number) => {
        c.setJoints({ ...j, rootY: j.rootY + extra });
        c.update(0);
        return byName(c.root, "pelvis").position.y;
      };
      const flat = set(0);
      const hip = (hipHeight(j.hipLFwd, j.kneeL, rig) + hipHeight(j.hipRFwd, j.kneeR, rig)) / 2;
      expect(flat).toBeCloseTo(hip, 6);
      const jump = set(0.3) - flat;
      expect(jump).toBeCloseTo(0.3 * legRatio(rig), 6);
      expect(legRatio(rig)).toBeLessThan(1);
      c.dispose();
    });
  it("el rig humano por defecto no cambia nada", () => {
    expect(legRatio(HUMAN_RIG)).toBe(1);
    expect(hipHeight(0.1, 0.3)).toBe(hipHeight(0.1, 0.3, HUMAN_RIG));
  });
});

describe("shared_template_cache_keys_on_body", () => {
  it("el mismo spec con otro body es otra plantilla; sin body = blocky", () => {
    const before = sharedTemplateCount();
    const a = buildCharacter(base, { shared: true });
    const a2 = buildCharacter(withBody(base, "blocky"), { shared: true });
    expect(sharedTemplateCount()).toBe(before + 1);
    const b = buildCharacter(withBody(base, "round"), { shared: true });
    expect(sharedTemplateCount()).toBe(before + 2);
    expect(bodyLook("round").body).toBe("round");
    [a, a2, b].forEach((c) => c.dispose());
    expect(sharedTemplateCount()).toBe(before);
  });
});
