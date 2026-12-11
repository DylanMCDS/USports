import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import * as THREE from "three";
import {
  AvatarSpecSchema,
  ACCESSORIES,
  BOTTOM_TYPES,
  BUILDS,
  HAIR_STYLES,
  TOP_TYPES,
  type AvatarSpec,
} from "@/lib/contracts";
import { mapSpec } from "./spec-mapping";
import { buildCharacter } from "./buildCharacter";
import { solveArm, ARM } from "./poses";

const fixturesDir = path.resolve(__dirname, "../../../../worker/tests/fixtures");
const load = (...p: string[]) => JSON.parse(fs.readFileSync(path.join(fixturesDir, ...p), "utf8"));
const allSpecs: AvatarSpec[] = [
  load("avatar_spec.json"),
  ...fs
    .readdirSync(path.join(fixturesDir, "avatar_specs"))
    .filter((f) => f.endsWith(".json"))
    .map((f) => load("avatar_specs", f)),
];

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

describe("maps_every_spec_field_to_material_or_mesh", () => {
  it("covers the 5 fixtures and each spec field lands on a material color or a mesh", () => {
    expect(allSpecs.length).toBe(5);
    for (const spec of allSpecs) {
      expect(AvatarSpecSchema.safeParse(spec).success).toBe(true);
      const d = mapSpec(spec);
      expect(d.skin).toBe(spec.skin_tone);
      expect(d.hair.style).toBe(spec.hair.style);
      expect(d.hair.color).toBe(spec.hair.color);
      expect(d.top.primary).toBe(spec.top.primary);
      expect(d.top.secondary).toBe(spec.top.secondary);
      expect(d.bottom.color).toBe(spec.bottom.color);
      expect(d.shoes.accent).toBe(spec.shoes.accent);
      expect(d.accessories.map((a) => a.kind).sort()).toEqual([...spec.accessories].sort());

      const c = buildCharacter(spec);
      const n = names(c.root);
      expect(matByGroup(c.root, "skin").map(hexOf)).toContain(spec.skin_tone.toLowerCase());
      expect(matByGroup(c.root, "top").map(hexOf)).toContain(spec.top.primary.toLowerCase());
      expect(matByGroup(c.root, "bottom").map(hexOf)).toContain(spec.bottom.color.toLowerCase());
      const shoes = matByGroup(c.root, "shoes").map(hexOf);
      expect(shoes).toContain(spec.shoes.primary.toLowerCase());
      expect(shoes).toContain(spec.shoes.accent.toLowerCase());
      if (spec.hair.style === "bald") expect(n.some((x) => x.startsWith("hair-"))).toBe(false);
      else {
        expect(n).toContain(`hair-${spec.hair.style}`);
        expect(matByGroup(c.root, "hair").map(hexOf)).toContain(spec.hair.color.toLowerCase());
      }
      for (const a of spec.accessories) expect(n).toContain(`acc-${a}`);
      expect(n).toContain(`top-${spec.top.type}`);
      expect(n).toContain(`bottom-${spec.bottom.type}`);
      if (spec.bottom.stripe) expect(n).toContain("bottom-stripe");
      expect(d.top.texture.number).toBe(spec.top.number ?? null);
      expect(d.top.texture.text).toBe(spec.top.text ?? null);
      c.dispose();
    }
  });

  it("builds every enum value and scales shoulders with build", () => {
    const base = allSpecs[0];
    for (const style of HAIR_STYLES)
      for (const type of TOP_TYPES) {
        const c = buildCharacter({ ...base, hair: { ...base.hair, style }, top: { ...base.top, type } });
        c.dispose();
      }
    for (const type of BOTTOM_TYPES) buildCharacter({ ...base, bottom: { ...base.bottom, type } }).dispose();
    buildCharacter({ ...base, accessories: [...ACCESSORIES] }).dispose();
    const w = BUILDS.map((b) => mapSpec({ ...base, build: b }).body.shoulder);
    expect(w[0]).toBeLessThan(w[1]);
    expect(w[1]).toBeLessThan(w[2]);
  });

  it("keeps the dev fixtures in sync with the worker fixtures", () => {
    const local = path.resolve(__dirname, "fixtures");
    const files = fs.readdirSync(local).filter((f) => f.endsWith(".json"));
    expect(files.length).toBe(5);
    for (const f of files) {
      const mine = JSON.parse(fs.readFileSync(path.join(local, f), "utf8"));
      expect(allSpecs).toContainEqual(mine);
    }
  });

  it("solves two-link arm reach so the hand lands on the target", () => {
    const t = { z: 0.3, y: -0.4 };
    const s = solveArm(t.z, t.y);
    const l1 = ARM.upper,
      l2 = ARM.fore + ARM.hand;
    const z = l1 * Math.sin(s.shoulder) + l2 * Math.sin(s.shoulder + s.elbow);
    const y = -l1 * Math.cos(s.shoulder) - l2 * Math.cos(s.shoulder + s.elbow);
    expect(z).toBeCloseTo(t.z, 3);
    expect(y).toBeCloseTo(t.y, 3);
  });
});
