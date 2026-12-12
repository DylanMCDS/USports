/**
 * AvatarSpec -> árbol de mallas three (primitivas, sin modelos externos).
 * Personaje de cara a +z, pies en y=0, ~1.85 m. Material toon + rim light.
 */
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { AvatarSpec } from "@/lib/contracts";
import { mapSpec, type AvatarDescriptor } from "./spec-mapping";
import { ballTexture, printTexture } from "./textures";
import { DIM, ARM, blendJoints, poseTarget, type Joints, type Pose, JOINT_KEYS } from "./poses";

export type MatGroup = "skin" | "face" | "hair" | "top" | "bottom" | "shoes" | "acc";

export interface RevealState {
  /** 0..1 por grupo de material; el silueta es 0 */
  k: Record<MatGroup, number>;
}

export interface Character {
  root: THREE.Group;
  descriptor: AvatarDescriptor;
  setPose(pose: Pose): void;
  /**
   * Modo `driven` (CS-023): joints externos cada frame, con mezcla (blendJoints) hacia ellos para evitar tirones.
   * `ball` es el balón de dribble en el espacio del personaje (null/omitido = sin balón). `setPose` vuelve al modo procedural.
   */
  setJoints(joints: Joints, ball?: { x: number; y: number; z: number } | null): void;
  /** avanza la animación (dt en s) */
  update(dt: number): void;
  /** salta directo a una pose en un instante (para exportar PNG) */
  snap(pose: Pose, t: number): void;
  setReveal(state: RevealState | null): void;
  setBallColor(hex: string): void;
  setRim(color: THREE.ColorRepresentation, strength: number): void;
  /** y mundial del hueso más alto/bajo para encuadrar */
  readonly height: number;
  dispose(): void;
}

const SILHOUETTE = new THREE.Color("#0e1218");
const SP = 0.04; // pivote de la columna sobre la cadera

// ---------- materiales ----------
let gradientMap: THREE.DataTexture | null = null;
function toonGradient() {
  if (!gradientMap) {
    gradientMap = new THREE.DataTexture(new Uint8Array([78, 150, 220, 255]), 4, 1, THREE.RedFormat);
    gradientMap.minFilter = THREE.NearestFilter;
    gradientMap.magFilter = THREE.NearestFilter;
    gradientMap.needsUpdate = true;
  }
  return gradientMap;
}

interface RimUniforms {
  uRimColor: { value: THREE.Color };
  uRimK: { value: number };
}

function makeToon(color: string, group: MatGroup, rim: RimUniforms, extra?: THREE.MeshToonMaterialParameters) {
  const m = new THREE.MeshToonMaterial({ color, gradientMap: toonGradient(), ...extra });
  m.userData.group = group;
  m.userData.final = new THREE.Color(color);
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uRimColor = rim.uRimColor;
    sh.uniforms.uRimK = rim.uRimK as unknown as { value: number };
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 uRimColor;\nuniform float uRimK;")
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        float rimF = pow(1.0 - saturate(dot(normalize(normal), normalize(vViewPosition))), 2.6);
        totalEmissiveRadiance += uRimColor * rimF * uRimK * (0.25 + 0.75 * smoothstep(-0.5, 0.6, normal.x + normal.y));`,
      );
  };
  m.customProgramCacheKey = () => "usports-toon-rim";
  return m;
}

// ---------- helpers de geometría ----------
const mesh = (g: THREE.BufferGeometry, m: THREE.Material, name?: string) => {
  const o = new THREE.Mesh(g, m);
  if (name) o.name = name;
  return o;
};
const grp = (name?: string) => {
  const g = new THREE.Group();
  if (name) g.name = name;
  return g;
};
const sphere = (r: number, sx = 1, sy = 1, sz = 1, w = 20, h = 14) => {
  const g = new THREE.SphereGeometry(r, w, h);
  g.scale(sx, sy, sz);
  return g;
};
/** cilindro cónico que cuelga hacia -y desde y=0 */
const tube = (r0: number, r1: number, len: number, seg = 18) => {
  const g = new THREE.CylinderGeometry(r0, r1, len, seg, 1);
  g.translate(0, -len / 2, 0);
  return g;
};
const rbox = (w: number, h: number, d: number, r = 0.01) => new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2, h / 2, d / 2));
const smoothstep = (t: number) => t * t * (3 - 2 * t);

function interp(table: [number, number][], y: number) {
  if (y <= table[0][0]) return table[0][1];
  for (let i = 1; i < table.length; i++) {
    if (y <= table[i][0]) {
      const [y0, r0] = table[i - 1];
      const [y1, r1] = table[i];
      return r0 + (r1 - r0) * smoothstep((y - y0) / (y1 - y0));
    }
  }
  return table[table.length - 1][1];
}

// Radios por sección desde la articulación proximal. El perfil posterior
// se desplaza para marcar gemelos y tríceps sin superponer esferas.
function muscle(length: number, scale: number, profile: [number, number, number][]) {
  const points = profile.map(([t, r]) => new THREE.Vector2(r * scale, -length * t)).reverse();
  const geo = new THREE.LatheGeometry(points, 16);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const index = profile.length - 1 - (i % profile.length);
    pos.setZ(i, pos.getZ(i) * 1.06 + profile[index][2] * scale);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Torso: lathe con perfil en V (cintura -> pecho -> hombros -> cuello). u=.25 frente. */
function torsoGeometry(d: AvatarDescriptor, grow = 0) {
  const sh = d.body.shoulder / 0.215;
  const wa = d.body.waist;
  const table: [number, number][] = [
    [-0.06, 0.158 * wa],
    [0.0, 0.158 * wa],
    [0.13, 0.142 * wa],
    [0.28, 0.168 * (wa + sh) / 2],
    [0.4, 0.192 * sh],
    [0.47, 0.208 * sh],
    [0.525, 0.212 * sh],
    [0.56, 0.15 * sh],
    [0.585, 0.078],
  ];
  const pts: THREE.Vector2[] = [];
  const n = 22;
  for (let i = 0; i <= n; i++) {
    const y = -0.06 + (0.645 * i) / n;
    pts.push(new THREE.Vector2(interp(table, y) + grow, y));
  }
  const shirt = new THREE.LatheGeometry(pts, 44, -Math.PI / 2, Math.PI * 2);
  const pos = shirt.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const angle = Math.atan2(x, z);
    const drape = Math.exp(-(((y - 0.07) / 0.16) ** 2));
    const fold = 1 + drape * (0.026 * Math.cos(9 * angle + y * 5) + 0.018 * Math.sin(17 * angle));
    pos.setXYZ(i, x * fold, y, z * fold);
  }
  shirt.computeVertexNormals();
  return shirt;
}

function hipGeometry(d: AvatarDescriptor, long: boolean) {
  const wa = d.body.waist;
  const pts = [
    new THREE.Vector2(0.001, -0.17),
    new THREE.Vector2(0.15 * wa, -0.15),
    new THREE.Vector2(0.172 * wa, -0.06),
    new THREE.Vector2(0.166 * wa, 0.04),
    new THREE.Vector2(0.158 * wa, 0.1),
    new THREE.Vector2(0.001, 0.1),
  ];
  void long;
  return new THREE.LatheGeometry(pts, 32);
}

// ---------- construcción ----------
export interface BuildOptions {
  ballColor?: string;
  /**
   * Opt-in (por defecto false): comparte geometrías y materiales entre personajes del mismo spec (cancha con muchos
   * jugadores). Decisión: en modo compartido `setReveal`, `setRim` y `setBallColor` afectan a TODO el grupo del spec
   * (no se clona el material al primer uso, para no perder el ahorro). Quien use reveal/PNG/rim por personaje
   * (Avatar3D, AvatarReveal, toPng) no pasa `shared` y recibe materiales propios, como en CS-005.
   */
  shared?: boolean;
}

interface Template {
  root: THREE.Group;
  descriptor: AvatarDescriptor;
  mats: Set<THREE.Material>;
  geos: Set<THREE.BufferGeometry>;
  textures: THREE.Texture[];
  rim: RimUniforms;
  ballMat: THREE.MeshToonMaterial;
  ballTex: THREE.Texture | null;
}

function buildTemplate(spec: AvatarSpec, opts: BuildOptions): Template {
  const d = mapSpec(spec);
  const { body } = d;
  const L = body.limb;
  const rim: RimUniforms = { uRimColor: { value: new THREE.Color("#ffd7a8") }, uRimK: { value: 0.5 } };
  const mats = new Set<THREE.Material>();
  const textures: THREE.Texture[] = [];
  const geos = new Set<THREE.BufferGeometry>();
  const M = (color: string, group: MatGroup, extra?: THREE.MeshToonMaterialParameters) => {
    const m = makeToon(color, group, rim, extra);
    mats.add(m);
    return m;
  };
  const add = <T extends THREE.Mesh>(parent: THREE.Object3D, o: T) => {
    geos.add(o.geometry);
    parent.add(o);
    return o;
  };

  const skin = M(d.skin, "skin");
  const skinDark = M("#" + new THREE.Color(d.skin).multiplyScalar(0.7).getHexString(), "face");
  const hairM = M(d.hair.color, "hair");
  const topM = M(d.top.primary, "top");
  const trimM = M(d.top.secondary, "top");
  const botM = M(d.bottom.color, "bottom");
  const shoeM = M(d.shoes.primary, "shoes");
  const shoeAcc = M(d.shoes.accent, "shoes");
  const soleCol = new THREE.Color(d.shoes.primary);
  const soleL = 0.2126 * soleCol.r + 0.7152 * soleCol.g + 0.0722 * soleCol.b;
  soleCol.lerp(new THREE.Color(soleL > 0.6 ? "#9aa1ab" : "#ffffff"), soleL > 0.6 ? 0.25 : 0.62);
  const soleM = M("#" + soleCol.getHexString(), "shoes");
  const eyeM = M("#12100f", "face");
  const white = M("#f4f1ea", "face");
  const mouthM = M("#7a2e2e", "face");

  const sleeveColor = d.top.sleeves !== "none" ? topM : skin;

  // jerarquía: root > body(yaw) > pelvis(rootY) > [hips, spine > ...]
  const root = grp("avatar");
  const bodyG = grp("body");
  root.add(bodyG);
  const pelvis = grp("pelvis");
  bodyG.add(pelvis);

  // --- pelvis / shorts / pantalón
  const hipMesh = add(pelvis, mesh(hipGeometry(d, d.bottom.length === "full"), botM, `bottom-${d.bottom.type}`));
  hipMesh.scale.z = 0.72 * body.limb ** 0.3;
  // cintura elástica
  if (d.bottom.stripe) {
    const band = add(pelvis, mesh(new THREE.TorusGeometry(0.155 * body.waist, 0.011, 8, 36), M(d.bottom.stripe, "bottom"), "bottom-waistband"));
    band.rotation.x = Math.PI / 2;
    band.scale.set(1, 0.72, 1);
    band.position.y = 0.095;
  }

  // --- columna / torso
  const spine = grp("spine");
  spine.position.y = SP;
  pelvis.add(spine);
  spine.rotation.order = "YXZ";
  const chest = grp("chest");
  spine.add(chest);
  const torsoDepth = 0.68 * body.depth;
  const torso = add(chest, mesh(torsoGeometry(d), topM, `top-${d.top.type}`));
  torso.position.y = -SP;
  torso.scale.z = torsoDepth;
  const printTex = printTexture(d.top);
  if (printTex) {
    textures.push(printTex);
    const dec = mesh(
      torsoGeometry(d, 0.003),
      M("#ffffff", "top", { map: printTex, transparent: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
      "top-print",
    );
    dec.material.userData.fade = true;
    add(chest, dec).position.y = -SP;
    dec.scale.z = torsoDepth;
  }
  // piel del cuello y escote
  const neck = add(spine, mesh(tube(0.052 * L, 0.056 * L, 0.11), skin, "neck"));
  neck.position.y = 0.66 - SP;
  const collar = add(chest, mesh(new THREE.TorusGeometry(0.083, 0.014, 8, 28), d.top.hood ? topM : trimM, "top-collar"));
  collar.rotation.x = Math.PI / 2;
  collar.position.y = 0.585 - SP;
  collar.scale.set(1, 1, 0.9);
  if (d.top.hood) {
    const hood = add(chest, mesh(sphere(0.115, 1.1, 0.8, 0.85, 18, 12), topM, "top-hood"));
    hood.position.set(0, 0.6 - SP, -0.1);
    hood.rotation.x = -0.35;
  }

  // --- cabeza
  const neckTop = grp("neckTop");
  neckTop.position.y = 0.605 - SP;
  spine.add(neckTop);
  const head = grp("head");
  head.position.y = 0.0;
  neckTop.add(head);
  buildHead(head, d, { skin, skinDark, hairM, eyeM, white, mouthM, M, add });

  // --- brazos
  const arms = (side: 1 | -1) => {
    const sh = grp(side === 1 ? "shoulderL" : "shoulderR");
    sh.rotation.order = "ZXY";
    sh.position.set(side * (body.shoulder * 0.99 + 0.045), 0.5 - SP, 0);
    spine.add(sh);
    const delt = add(sh, mesh(sphere(0.066 * L * (d.top.sleeves === "none" ? 1 : 1.06), 1, 1.05, 1), sleeveColor));
    delt.position.y = -0.01;
    add(sh, mesh(muscle(ARM.upper, L, [
      [0, .062, 0], [.16, .069, 0], [.32, .057, -.004], [.55, .061, .005],
      [.74, .056, .004], [.92, .044, -.003], [1, .044, 0],
    ]), skin, "upperArm"));
    const elbow = grp(side === 1 ? "elbowL" : "elbowR");
    elbow.position.y = -ARM.upper;
    elbow.rotation.order = "XYZ";
    sh.add(elbow);
    const longSleeve = d.top.sleeves === "long";
    add(elbow, mesh(sphere(0.047 * L), longSleeve ? topM : skin));
    add(elbow, mesh(muscle(ARM.fore, L, [
      [0, .044, 0], [.18, .052, .004], [.34, .049, .006], [.72, .034, .003], [1, .03, 0],
    ]), skin, "forearm"));
    const baggy = d.top.hood ? 1.18 : 1;
    if (d.top.sleeves !== "none") {
      const len = d.top.sleeves === "short" ? 0.19 : ARM.upper - 0.01;
      const us = add(sh, mesh(tube(0.066 * L * baggy, 0.057 * L * baggy, len), topM, "sleeve-upper"));
      us.position.y = -0.02;
      const cuff = add(sh, mesh(tube(0.0585 * L * baggy, 0.0585 * L * baggy, 0.022), trimM));
      cuff.position.y = -0.02 - len + 0.01;
      cuff.scale.set(1.02, 1, 1.02);
      if (longSleeve) {
        add(elbow, mesh(tube(0.056 * L * baggy, 0.043 * L * baggy, ARM.fore - 0.015), topM, "sleeve-fore")).position.y = 0;
        const c2 = add(elbow, mesh(tube(0.047 * L * baggy, 0.047 * L * baggy, 0.03), d.top.hood ? topM : trimM));
        c2.position.y = -ARM.fore + 0.03;
      }
    }
    const hand = grp(side === 1 ? "handL" : "handR");
    hand.position.y = -ARM.fore;
    elbow.add(hand);
    buildHand(hand, skin, L, add);
    // accesorios del brazo
    for (const a of d.accessories) {
      if (a.kind === "wristband") {
        const wb = add(elbow, mesh(tube(0.041 * L, 0.039 * L, 0.05), M(a.color, "acc"), "acc-wristband"));
        wb.position.y = -ARM.fore + 0.075;
        wb.scale.set(1.04, 1, 1.04);
      }
      if (a.kind === "arm_sleeve" && side === -1) {
        const as = add(elbow, mesh(tube(0.049 * L, 0.04 * L, ARM.fore - 0.04), M(a.color, "acc"), "acc-arm_sleeve"));
        as.position.y = -0.005;
        const as2 = add(sh, mesh(tube(0.058 * L, 0.052 * L, 0.1), M(a.color, "acc")));
        as2.position.y = -ARM.upper + 0.1;
      }
    }
    return { sh, elbow, hand };
  };
  arms(1);
  arms(-1);

  // --- piernas
  const legs = (side: 1 | -1) => {
    const hip = grp(side === 1 ? "hipL" : "hipR");
    hip.rotation.order = "ZXY";
    hip.position.set(side * 0.098 * (0.9 + 0.1 * L), -0.0, 0);
    pelvis.add(hip);
    add(hip, mesh(sphere(0.082 * L), skin));
    add(hip, mesh(tube(0.083 * L, 0.06 * L, DIM.thigh), skin, "thigh"));
    const knee = grp(side === 1 ? "kneeL" : "kneeR");
    knee.position.y = -DIM.thigh;
    hip.add(knee);
    add(knee, mesh(sphere(0.06 * L), skin));
    add(knee, mesh(muscle(DIM.shin, L, [
      [0, .055, 0], [.1, .055, -.004], [.29, .061, -.011], [.4, .059, -.013],
      [.66, .043, -.008], [.9, .035, 0], [1, .039, 0],
    ]), skin, "shin"));
    const ankle = grp(side === 1 ? "ankleL" : "ankleR");
    ankle.position.y = -DIM.shin;
    knee.add(ankle);
    buildShoe(ankle, side, { shoeM, shoeAcc, soleM, add });

    // prendas inferiores sobre la pierna
    const full = d.bottom.length === "full";
    const thighLen = full ? DIM.thigh + 0.01 : 0.3;
    const th = add(hip, mesh(tube(0.098 * L * (full ? 1 : 1.02), full ? 0.071 * L : 0.108 * L, thighLen), botM, `bottom-${d.bottom.type}-thigh`));
    th.position.y = -0.0;
    if (full) {
      const sh2 = add(knee, mesh(sphere(0.07 * L), botM));
      sh2.position.y = 0;
      const shin = add(knee, mesh(tube(0.068 * L, d.bottom.cuff ? 0.05 * L : 0.058 * L, DIM.shin - 0.03), botM, `bottom-${d.bottom.type}-shin`));
      shin.position.y = 0;
      if (d.bottom.cuff) {
        const cuff = add(knee, mesh(tube(0.054 * L, 0.054 * L, 0.04), M(d.bottom.stripe ?? "#ffffff", "bottom")));
        cuff.position.y = -DIM.shin + 0.06;
      }
    }
    if (d.bottom.stripe) {
      const sm = M(d.bottom.stripe, "bottom");
      const x = side * (0.092 * L + 0.006);
      const s1 = add(hip, mesh(rbox(0.014, thighLen - 0.02, 0.05, 0.005), sm, "bottom-stripe"));
      s1.position.set(side * (full ? 0.083 * L : 0.101 * L) + side * 0.008, -thighLen / 2 - 0.0, 0.0);
      void x;
      if (full) {
        const s2 = add(knee, mesh(rbox(0.014, DIM.shin - 0.1, 0.045, 0.005), sm, "bottom-stripe"));
        s2.position.set(side * 0.066 * L, -(DIM.shin - 0.1) / 2 - 0.02, 0);
      }
    }
    // rodillera
    for (const a of d.accessories) {
      if (a.kind === "knee_sleeve" && side === -1) {
        const ks = add(knee, mesh(tube(0.07 * L, 0.062 * L, 0.2), M(a.color, "acc"), "acc-knee_sleeve"));
        ks.position.y = 0.09;
        ks.scale.set(1.03, 1, 1.03);
      }
    }
    return { hip, knee, ankle };
  };
  legs(1);
  legs(-1);

  // --- accesorios del torso
  for (const a of d.accessories) {
    if (a.kind === "chain") {
      const gold = M(a.color, "acc", {});
      const ch = grp("acc-chain");
      const tor = add(ch, mesh(new THREE.TorusGeometry(0.115, 0.0075, 6, 36), gold));
      tor.rotation.x = Math.PI / 2 - 0.55;
      tor.scale.set(1.12, 1.0, 1.0);
      ch.position.set(0, 0.575 - SP, 0.02);
      const pend = add(ch, mesh(new THREE.OctahedronGeometry(0.02), gold));
      pend.position.set(0, -0.105, 0.115);
      chest.add(ch);
    }
  }

  // --- balón
  const ballTex = ballTexture(opts.ballColor ?? "#e8631b");
  if (ballTex) textures.push(ballTex);
  const ballMat = new THREE.MeshToonMaterial({
    color: ballTex ? "#ffffff" : (opts.ballColor ?? "#e8631b"),
    map: ballTex ?? undefined,
    gradientMap: toonGradient(),
  });
  mats.add(ballMat);
  const ball = add(bodyG, mesh(new THREE.SphereGeometry(DIM.ballR, 28, 20), ballMat, "ball"));
  ball.visible = false;

  return { root, descriptor: d, mats, geos, textures, rim, ballMat, ballTex };
}

// ---------- caché por spec ----------
const templateCache = new Map<string, { tpl: Template; refs: number }>();

function disposeTemplate(t: Template) {
  t.geos.forEach((g) => g.dispose());
  t.mats.forEach((m) => m.dispose());
  t.textures.forEach((x) => x.dispose());
}

/** Número de specs con geometrías/materiales vivos en la caché (para tests y diagnóstico). */
export function sharedTemplateCount() {
  return templateCache.size;
}

// Contrapposto solo para el retrato. La repetición conserva las articulaciones
// capturadas y la cinemática base mantiene sus apoyos en el piso.
function portraitPose(pose: Pose, t: number) {
  const target = poseTarget(pose, t);
  if (pose === "idle") {
    const j = target.joints;
    j.yaw -= 0.36;
    j.spineTwist += 0.14;
    j.headYaw += 0.23;
    j.shRFwd -= 0.34;
    j.shRAbd += 0.13;
    j.elR += 0.55;
    j.hipLFwd += 0.13;
    j.hipRFwd -= 0.13;
  }
  return target;
}

export function buildCharacter(spec: AvatarSpec, opts: BuildOptions = {}): Character {
  const shared = opts.shared === true;
  const key = shared ? JSON.stringify([spec, opts.ballColor ?? null]) : "";
  let tpl: Template;
  if (shared) {
    let e = templateCache.get(key);
    if (!e) {
      e = { tpl: buildTemplate(spec, opts), refs: 0 };
      templateCache.set(key, e);
    }
    e.refs++;
    tpl = e.tpl;
  } else tpl = buildTemplate(spec, opts);
  const { descriptor: d, mats, rim, ballMat, ballTex } = tpl;

  // clone comparte geometrías y materiales con la plantilla; solo los nodos son propios
  const root = tpl.root.clone(true);
  const node = (name: string) => root.getObjectByName(name) as THREE.Group;
  const bodyG = node("body");
  const pelvis = node("pelvis");
  const spine = node("spine");
  const chest = node("chest");
  const neckTop = node("neckTop");
  const head = node("head");
  const armL = { sh: node("shoulderL"), elbow: node("elbowL") };
  const armR = { sh: node("shoulderR"), elbow: node("elbowR") };
  const legL = { hip: node("hipL"), knee: node("kneeL"), ankle: node("ankleL") };
  const legR = { hip: node("hipR"), knee: node("kneeR"), ankle: node("ankleR") };
  const ball = node("ball") as unknown as THREE.Mesh;

  const cur = poseTarget("idle", 0).joints;
  let pose: Pose = "idle";
  let driven = false;
  let drivenBall: { x: number; y: number; z: number } | null = null;
  const drivenJ = poseTarget("idle", 0).joints;
  let clock = 0;
  let ballVis = 0;
  let ballSpin = 0;

  const apply = (j: Joints, tgtBall: { x: number; y: number; z: number } | null, dt: number) => {
    pelvis.position.y = j.rootY;
    bodyG.rotation.y = j.yaw;
    spine.rotation.set(-j.spineFwd, j.spineTwist, 0);
    chest.scale.set(1 + 0.007 * j.breath, 1 + 0.012 * j.breath, 1 + 0.01 * j.breath);
    neckTop.rotation.set(-j.headFwd * 0.5, j.headYaw * 0.4, j.headTilt * 0.4);
    head.rotation.set(-j.headFwd * 0.5, j.headYaw * 0.6, j.headTilt * 0.6);
    armL.sh.rotation.set(-j.shLFwd, 0, j.shLAbd);
    armR.sh.rotation.set(-j.shRFwd, 0, -j.shRAbd);
    armL.elbow.rotation.x = -j.elL;
    armR.elbow.rotation.x = -j.elR;
    legL.hip.rotation.set(-j.hipLFwd, 0, j.hipLAbd);
    legR.hip.rotation.set(-j.hipRFwd, 0, -j.hipRAbd);
    legL.knee.rotation.x = j.kneeL;
    legR.knee.rotation.x = j.kneeR;
    legL.ankle.rotation.x = j.hipLFwd - j.kneeL;
    legR.ankle.rotation.x = j.hipRFwd - j.kneeR;
    const want = tgtBall ? 1 : 0;
    ballVis += (want - ballVis) * (1 - Math.exp(-10 * dt));
    ball.visible = ballVis > 0.02;
    ball.scale.setScalar(Math.max(0.001, ballVis));
    if (tgtBall) {
      ball.position.set(tgtBall.x, tgtBall.y, tgtBall.z);
      ballSpin += dt * 4;
      ball.rotation.set(ballSpin, 0.3, 0);
    }
  };

  let released = false;
  const character: Character = {
    root,
    descriptor: d,
    height: 1.9,
    setPose(p) {
      pose = p;
      driven = false;
    },
    setJoints(joints, ballPos = null) {
      driven = true;
      for (const k of JOINT_KEYS) drivenJ[k] = joints[k];
      drivenBall = ballPos ? { ...ballPos } : null;
    },
    update(dt) {
      clock += dt;
      if (driven && dt === 0) {
        // Fotograma fijo de la repetición, sin interpolación ni giro de balón.
        Object.assign(cur, drivenJ);
        ballVis = drivenBall ? 1 : 0;
        apply(cur, drivenBall, 0);
        return;
      }
      if (driven) {
        blendJoints(cur, drivenJ, Math.min(dt, 0.1));
        apply(cur, drivenBall, dt);
        return;
      }
      const tgt = portraitPose(pose, clock);
      blendJoints(cur, tgt.joints, Math.min(dt, 0.1));
      apply(cur, tgt.ball, dt);
    },
    snap(p, t) {
      pose = p;
      driven = false;
      clock = t;
      const tgt = portraitPose(p, t);
      for (const k of JOINT_KEYS) cur[k] = tgt.joints[k];
      ballVis = tgt.ball ? 1 : 0;
      apply(cur, tgt.ball, 0.016);
    },
    setReveal(state) {
      let sum = 0;
      let n = 0;
      for (const m of mats) {
        const g = m.userData.group as MatGroup | undefined;
        if (!g) continue;
        const k = state ? state.k[g] : 1;
        const fin = m.userData.final as THREE.Color;
        const mm = m as THREE.MeshToonMaterial;
        if (m.userData.fade) {
          mm.opacity = k;
          mm.visible = k > 0.01;
        } else {
          mm.color.copy(SILHOUETTE).lerp(fin, k);
        }
        sum += k;
        n++;
      }
      rim.uRimK.value = state ? 0.55 + 1.2 * (1 - sum / Math.max(1, n)) : 0.5;
      ballMat.visible = !state || state.k.acc > 0.5;
    },
    setBallColor(hex) {
      if (!ballTex) ballMat.color.set(hex);
    },
    setRim(color, strength) {
      rim.uRimColor.value.set(color);
      rim.uRimK.value = strength;
    },
    dispose() {
      if (released) return;
      released = true;
      if (!shared) return disposeTemplate(tpl);
      const e = templateCache.get(key);
      if (e && --e.refs <= 0) {
        templateCache.delete(key);
        disposeTemplate(tpl);
      }
    },
  };
  return character;
}


// ---------- cabeza, pelo ----------
interface HeadKit {
  skin: THREE.Material;
  skinDark: THREE.Material;
  hairM: THREE.Material;
  eyeM: THREE.Material;
  white: THREE.Material;
  mouthM: THREE.Material;
  M: (c: string, g: MatGroup, e?: THREE.MeshToonMaterialParameters) => THREE.MeshToonMaterial;
  add: <T extends THREE.Mesh>(p: THREE.Object3D, o: T) => T;
}

const HEAD = { cy: 0.135, rx: 0.109, ry: 0.125, rz: 0.116 };

function buildHead(head: THREE.Group, d: AvatarDescriptor, k: HeadKit) {
  const { add, skin, skinDark, hairM, eyeM, white, mouthM, M } = k;
  const { cy, rx, ry, rz } = HEAD;
  add(head, mesh(sphere(1, rx, ry, rz, 28, 20), skin, "skull")).position.y = cy;
  const jaw = add(head, mesh(new THREE.LatheGeometry([
    new THREE.Vector2(0, -.01), new THREE.Vector2(.052, .002),
    new THREE.Vector2(.086, .04), new THREE.Vector2(.102, .093),
    new THREE.Vector2(.098, .15),
  ], 24), skin, "jaw"));
  jaw.position.z = .013;
  jaw.scale.z = .97;
  for (const s of [-1, 1]) {
    add(head, mesh(sphere(0.026, 0.55, 1, 0.8), skin, "ear")).position.set(s * (rx + 0.002), cy - 0.004, -0.005);
    // ojos
    add(head, mesh(sphere(0.019, 1.1, 1.3, 0.5, 12, 10), white)).position.set(s * 0.039, cy + 0.012, rz - 0.012);
    add(head, mesh(sphere(0.0115, 1, 1.25, 0.6, 12, 10), eyeM)).position.set(s * 0.039, cy + 0.011, rz - 0.006);
    const brow = add(head, mesh(rbox(0.046, 0.009, 0.012, 0.004), d.hair.hidden ? skinDark : hairM, "brow"));
    brow.position.set(s * 0.04, cy + 0.054, rz - 0.01);
    brow.rotation.z = s * 0.16;
  }
  add(head, mesh(sphere(0.017, 0.9, 1.1, 1), skinDark)).position.set(0, cy - 0.03, rz + 0.001);
  const mouth = add(head, mesh(rbox(0.04, 0.007, 0.01, 0.003), mouthM));
  mouth.position.set(0, cy - 0.074, rz - 0.009);

  // pelo
  const hair = grp(`hair-${d.hair.style}`);
  const capped = d.accessories.some((a) => a.kind === "cap");
  const cap = (grow: number, theta: number, yShift = 0.008, zShift = -0.01) => {
    const o = mesh(sphere(1, (rx + 0.006) * grow, (ry + 0.006) * grow, (rz + 0.006) * grow, 28, 18), hairM);
    // recorte de la esfera: solo el casquete superior/trasero
    o.geometry.dispose();
    const g = new THREE.SphereGeometry(1, 28, 18, 0, Math.PI * 2, 0, theta);
    g.scale((rx + 0.006) * grow, (ry + 0.006) * grow, (rz + 0.006) * grow);
    o.geometry = g;
    o.position.set(0, cy + yShift, zShift);
    return add(hair, o);
  };
  switch (d.hair.style) {
    case "bald":
      break;
    case "buzz":
      cap(1.0, Math.PI * 0.56, 0.004, -0.004);
      break;
    case "short": {
      cap(1.045, Math.PI * 0.48, 0.012, -0.012);
      const fr = add(hair, mesh(rbox(0.15, 0.03, 0.05, 0.015), hairM));
      fr.position.set(0, cy + 0.088, rz - 0.032);
      fr.rotation.x = 0.35;
      for (const s of [-1, 1]) add(hair, mesh(rbox(0.016, 0.05, 0.04, 0.006), hairM)).position.set(s * (rx - 0.004), cy + 0.01, 0.02);
      break;
    }
    case "curly": {
      cap(1.02, Math.PI * 0.58, 0.006, -0.01);
      const n = 26;
      for (let i = 0; i < n; i++) {
        const y = 1 - (i + 0.5) / n; // 1 (tope) .. 0
        const rr = Math.sqrt(1 - y * y);
        const a = i * 2.399963;
        const dir = new THREE.Vector3(Math.cos(a) * rr, y * 0.95 + 0.05, Math.sin(a) * rr);
        if (dir.z > 0.55 && dir.y < 0.62) continue; // frente despejado
        if (capped && dir.y > 0.5) continue;
        const o = add(hair, mesh(sphere(0.043, 1, 1, 1, 10, 8), hairM));
        o.position.set(dir.x * (rx + 0.02), cy + 0.01 + dir.y * (ry + 0.02), dir.z * (rz + 0.02) - 0.008);
      }
      break;
    }
    case "long": {
      cap(1.05, Math.PI * 0.64, 0.01, -0.014);
      const back = add(hair, mesh(sphere(1, 0.118, 0.2, 0.068, 18, 14), hairM));
      back.position.set(0, cy - 0.1, -0.082);
      for (const s of [-1, 1]) {
        const lock = add(hair, mesh(rbox(0.032, 0.2, 0.06, 0.014), hairM));
        lock.position.set(s * (rx - 0.002), cy - 0.04, 0.0);
      }
      add(hair, mesh(rbox(0.15, 0.03, 0.05, 0.015), hairM)).position.set(0, cy + 0.086, rz - 0.034);
      break;
    }
    case "braids": {
      cap(1.03, Math.PI * 0.6, 0.01, -0.01);
      const nB = 11;
      for (let i = 0; i < nB; i++) {
        const a = Math.PI * (0.6 + (0.8 * i) / (nB - 1)); // atrás y a los lados
        const hx = Math.sin(a) * (rx + 0.004);
        const hz = Math.cos(a) * (rz + 0.004) - 0.006;
        for (let j = 0; j < 6; j++) {
          const o = add(hair, mesh(sphere(0.023 - j * 0.0017, 1, 1.35, 1, 8, 6), hairM));
          o.position.set(hx * (1 + j * 0.05), cy + 0.04 - j * 0.04, hz * (1 + j * 0.05));
        }
      }
      break;
    }
    case "ponytail": {
      cap(1.04, Math.PI * 0.6, 0.01, -0.012);
      const tie = add(hair, mesh(new THREE.TorusGeometry(0.02, 0.007, 6, 12), M(d.top.secondary, "hair")));
      tie.position.set(0, cy + 0.07, -rz - 0.012);
      tie.rotation.x = 0.6;
      const pts: [number, number, number, number][] = [
        [0, cy + 0.06, -rz - 0.03, 0.04],
        [0, cy + 0.03, -rz - 0.065, 0.048],
        [0, cy - 0.02, -rz - 0.08, 0.046],
        [0, cy - 0.07, -rz - 0.076, 0.038],
        [0, cy - 0.115, -rz - 0.06, 0.026],
      ];
      for (const [x, y, z, r] of pts) add(hair, mesh(sphere(r, 1, 1.35, 1, 12, 10), hairM)).position.set(x, y, z);
      break;
    }
  }
  if (d.hair.style !== "bald") head.add(hair);

  // accesorios de cabeza
  for (const a of d.accessories) {
    if (a.kind === "headband") {
      const g = new THREE.CylinderGeometry(1, 1, 0.04, 36, 1, true);
      const m = M(a.color, "acc", { side: THREE.DoubleSide });
      const hb = add(head, mesh(g, m, "acc-headband"));
      hb.position.y = cy + 0.045;
      hb.scale.set(rx * 1.07, 1, rz * 1.07);
    }
    if (a.kind === "cap") {
      const g = new THREE.SphereGeometry(1, 30, 18, 0, Math.PI * 2, 0, Math.PI * 0.54);
      g.scale(rx * 1.1, ry * 1.07, rz * 1.1);
      const dome = add(head, mesh(g, M(a.color, "acc"), "acc-cap"));
      dome.position.set(0, cy + 0.025, -0.004);
      const brimG = new THREE.CylinderGeometry(0.1, 0.1, 0.012, 24, 1, false, -Math.PI / 2, Math.PI);
      brimG.scale(1.05, 1, 1.15);
      const brim = add(dome, mesh(brimG, M(a.color2 ?? a.color, "acc")));
      brim.position.set(0, -0.012, 0);
      brim.rotation.x = 0.12;
      const btn = add(dome, mesh(sphere(0.012), M(a.color2 ?? a.color, "acc")));
      btn.position.y = ry * 1.07 - 0.002;
    }
    if (a.kind === "glasses") {
      const fm = M(a.color, "acc");
      const gl = grp("acc-glasses");
      for (const s of [-1, 1]) {
        const ring = add(gl, mesh(new THREE.TorusGeometry(0.03, 0.0045, 8, 22), fm));
        ring.position.set(s * 0.04, 0, 0);
        const lens = add(gl, mesh(new THREE.CircleGeometry(0.0285, 18), M("#8fb7ff", "acc", { transparent: true, opacity: 0.3, side: THREE.DoubleSide })));
        lens.position.set(s * 0.04, 0, 0.001);
        const temple = add(gl, mesh(rbox(0.004, 0.004, 0.1, 0.001), fm));
        temple.position.set(s * 0.071, 0, -0.045);
      }
      add(gl, mesh(rbox(0.02, 0.005, 0.005, 0.001), fm));
      gl.position.set(0, cy + 0.011, rz + 0.001);
      head.add(gl);
    }
  }
}

function buildHand(hand: THREE.Group, skin: THREE.Material, L: number, add: HeadKit["add"]) {
  add(hand, mesh(rbox(0.074 * L, 0.082, 0.036 * L, 0.014), skin, "palm")).position.set(0, -0.045, 0);
  add(hand, mesh(rbox(0.07 * L, 0.05, 0.03 * L, 0.012), skin, "fingers")).position.set(0, -0.098, 0.001);
  const th = add(hand, mesh(new THREE.CapsuleGeometry(0.012 * L, 0.034, 4, 8), skin, "thumb"));
  th.position.set(0.036 * L, -0.055, 0.016);
  th.rotation.set(0.5, 0, 0.6);
  hand.scale.x = hand.name === "handL" ? -1 : 1;
}

function buildShoe(
  ankle: THREE.Group,
  side: 1 | -1,
  k: { shoeM: THREE.Material; shoeAcc: THREE.Material; soleM: THREE.Material; add: HeadKit["add"] },
) {
  const { shoeM, shoeAcc, soleM, add } = k;
  const g = grp("shoe");
  ankle.add(g);
  const sole = add(g, mesh(rbox(0.118, 0.046, 0.3, 0.02), soleM, "sole"));
  sole.position.set(0, -DIM.ankle + 0.023, 0.052);
  const upper = add(g, mesh(sphere(1, 0.056, 0.05, 0.135, 20, 14), shoeM, "upper"));
  upper.position.set(0, -DIM.ankle + 0.068, 0.058);
  const ankleCuff = add(g, mesh(sphere(1, 0.052, 0.04, 0.062, 16, 12), shoeM));
  ankleCuff.position.set(0, -0.006, -0.012);
  const toe = add(g, mesh(sphere(1, 0.054, 0.04, 0.07, 16, 12), shoeAcc, "toecap"));
  toe.position.set(0, -DIM.ankle + 0.052, 0.155);
  const heel = add(g, mesh(rbox(0.07, 0.05, 0.02, 0.008), shoeAcc, "heel"));
  heel.position.set(0, -DIM.ankle + 0.07, -0.07);
  const swoosh = add(g, mesh(rbox(0.006, 0.02, 0.12, 0.003), shoeAcc, "shoe-stripe"));
  swoosh.position.set(side * 0.057, -DIM.ankle + 0.07, 0.05);
  swoosh.rotation.x = -0.12;
  const lace = add(g, mesh(rbox(0.04, 0.008, 0.09, 0.003), shoeAcc, "laces"));
  lace.position.set(0, -DIM.ankle + 0.105, 0.075);
  lace.rotation.x = -0.35;
}
