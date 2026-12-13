/**
 * Plantilla del personaje (CS-078): AvatarSpec -> árbol de mallas three para uno de los dos cuerpos
 * (`blocky` o `round`). Primitivas propias, sin modelos externos. Cara a +z, pies en y=0, ~1.85 m.
 * Los nombres de malla (`hair-*`, `top-*`, `bottom-*`, `acc-*`) y los grupos de material no cambian.
 */
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { AvatarSpec } from "@/lib/contracts";
import { mapSpec, type AvatarDescriptor } from "./spec-mapping";
import { ballTexture, printTexture } from "./textures";
import { bodyLook, bodyOf, type BodyLook } from "./bodies";
import { DIM } from "./poses";

export type MatGroup = "skin" | "face" | "hair" | "top" | "bottom" | "shoes" | "acc";

export interface BuildOptions {
  ballColor?: string;
  /**
   * Opt-in (por defecto false): comparte geometrías y materiales entre personajes del mismo spec (cancha con muchos
   * jugadores). En modo compartido `setReveal`, `setRim` y `setBallColor` afectan a TODO el grupo del spec.
   * Quien use reveal/PNG/rim por personaje (Avatar3D, AvatarReveal, toPng) no pasa `shared`.
   */
  shared?: boolean;
}

export interface RimUniforms {
  uRimColor: { value: THREE.Color };
  uRimK: { value: number };
}

export interface Template {
  root: THREE.Group;
  descriptor: AvatarDescriptor;
  look: BodyLook;
  mats: Set<THREE.Material>;
  geos: Set<THREE.BufferGeometry>;
  textures: THREE.Texture[];
  rim: RimUniforms;
  ballMat: THREE.MeshToonMaterial;
  ballTex: THREE.Texture | null;
}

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
const rbox = (w: number, h: number, d: number, r = 0.01) =>
  new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2, h / 2, d / 2));

/**
 * Extremidad que cuelga hacia -y desde y=0 (largo `len`, semiancho `r`): caja redondeada (bloques) o cápsula (redondo).
 * `top` la sube un poco sobre la articulación para que no se vea el hueco al girar.
 */
function limbGeo(body: BodyLook["body"], r: number, len: number, top = 0, depthK = 0.92) {
  const total = len + top;
  const g =
    body === "blocky"
      ? new RoundedBoxGeometry(2 * r, total, 2 * r * depthK, 3, Math.min(0.045, r * 0.7))
      : new THREE.CapsuleGeometry(r, Math.max(0.001, total - 2 * r), 6, 14);
  if (body === "round") g.scale(1, 1, depthK);
  g.translate(0, top - total / 2, 0);
  return g;
}

/**
 * Sólido de revolución con sección de "supercírculo" (n=2 círculo, n≥4 caja redondeada). Conserva las UV de
 * `LatheGeometry`: u=.25 es el frente y v va de abajo (0) a arriba (1), como espera `printTexture`.
 */
function solidGeo(o: { hw: number; hd: number; y0: number; y1: number; n: number; corner: number; hole?: number; grow?: number }) {
  const grow = o.grow ?? 0;
  const hw = o.hw + grow;
  const c = Math.min(o.corner, hw, (o.y1 - o.y0) / 2);
  const pts: THREE.Vector2[] = [new THREE.Vector2(0.001, o.y0 - grow)];
  const arc = 7;
  for (let i = 0; i <= arc; i++) {
    const a = (i / arc) * (Math.PI / 2);
    pts.push(new THREE.Vector2(hw - c + c * Math.sin(a), o.y0 + c - c * Math.cos(a)));
  }
  for (let i = 0; i <= arc; i++) {
    const a = (i / arc) * (Math.PI / 2);
    pts.push(new THREE.Vector2(hw - c + c * Math.cos(a), o.y1 - c + c * Math.sin(a)));
  }
  pts.push(new THREE.Vector2(o.hole ?? 0.001, o.y1 + grow));
  const g = new THREE.LatheGeometry(pts, 48, -Math.PI / 2, Math.PI * 2);
  const pos = g.attributes.position;
  const k = o.hd / o.hw;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x, z);
    if (r > 1e-6) {
      const ax = Math.abs(x / r);
      const az = Math.abs(z / r);
      const s = 1 / Math.pow(Math.pow(ax, o.n) + Math.pow(az, o.n), 1 / o.n);
      pos.setX(i, x * s);
      pos.setZ(i, z * s * k);
    } else pos.setZ(i, z * k);
  }
  // u proporcional al largo del perímetro (no al ángulo): así lo impreso no se estira en las caras planas
  const segs = 48;
  const ring = pts.length;
  const L: number[] = [0];
  const at = (i: number) => {
    const phi = -Math.PI / 2 + (i / segs) * Math.PI * 2;
    const ax = Math.abs(Math.sin(phi));
    const az = Math.abs(Math.cos(phi));
    const sc = 1 / Math.pow(Math.pow(ax, o.n) + Math.pow(az, o.n), 1 / o.n);
    return [o.hw * Math.sin(phi) * sc, o.hd * Math.cos(phi) * sc];
  };
  for (let i = 1; i <= segs; i++) {
    const [x0, z0] = at(i - 1);
    const [x1, z1] = at(i);
    L.push(L[i - 1] + Math.hypot(x1 - x0, z1 - z0));
  }
  const uv = g.attributes.uv;
  const yLo = o.y0 - grow;
  const ySpan = o.y1 + grow - yLo;
  for (let i = 0; i <= segs; i++)
    for (let j = 0; j < ring; j++) {
      const k = i * ring + j;
      uv.setXY(k, L[i] / L[segs], Math.max(0, Math.min(1, (pos.getY(k) - yLo) / ySpan))); // v lineal en y, no por punto del perfil
    }
  g.computeVertexNormals();
  return g;
}

// ---------- construcción ----------
export function buildTemplate(spec: AvatarSpec, opts: BuildOptions): Template {
  const d = mapSpec(spec);
  const body = bodyOf(spec);
  const look = bodyLook(body, d.body.shoulder / 0.215);
  const { rig } = look;
  const blocky = body === "blocky";
  const rim: RimUniforms = { uRimColor: { value: new THREE.Color("#ffd7a8") }, uRimK: { value: 0.5 } }; // design-lint: ok · color de material 3D, no de UI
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
  soleCol.lerp(new THREE.Color(soleL > 0.6 ? "#9aa1ab" : "#ffffff"), soleL > 0.6 ? 0.25 : 0.62); // design-lint: ok · color de material 3D, no de UI
  const soleM = M("#" + soleCol.getHexString(), "shoes");
  const eyeM = M("#12100f", "face"); // design-lint: ok · color de material 3D, no de UI
  const white = M("#f4f1ea", "face"); // design-lint: ok · color de material 3D, no de UI
  const mouthM = M("#7a2e2e", "face"); // design-lint: ok · color de material 3D, no de UI

  const T = look.torso;

  // jerarquía: root > body(yaw) > pelvis(altura) > [hips, spine > ...]
  const root = grp("avatar");
  root.userData.body = body;
  const bodyG = grp("body");
  root.add(bodyG);
  const pelvis = grp("pelvis");
  bodyG.add(pelvis);

  // --- pelvis / shorts / pantalón
  const hipMesh = add(
    pelvis,
    mesh(solidGeo({ ...look.hip, n: blocky ? 5 : 2, corner: blocky ? 0.06 : look.hip.hw }), botM, `bottom-${d.bottom.type}`),
  );
  void hipMesh;
  if (d.bottom.stripe) {
    const band = add(
      pelvis,
      mesh(new THREE.TorusGeometry(look.hip.hw * 0.92, 0.011, 8, 36), M(d.bottom.stripe, "bottom"), "bottom-waistband"),
    );
    band.rotation.x = Math.PI / 2;
    band.scale.set(1, look.hip.hd / look.hip.hw, 1);
    band.position.y = look.hip.y1 - 0.01;
  }

  // --- columna / torso (el pivote de la columna es la pelvis)
  const spine = grp("spine");
  pelvis.add(spine);
  spine.rotation.order = "YXZ";
  const chest = grp("chest");
  spine.add(chest);
  const hole = blocky ? 0.1 : 0.09;
  const torso = add(chest, mesh(solidGeo({ ...T, hole }), topM, `top-${d.top.type}`));
  const printTex = printTexture(d.top);
  if (printTex) {
    textures.push(printTex);
    const dec = mesh(
      solidGeo({ ...T, hole, grow: 0.004 }),
      M("#ffffff", "top", { map: printTex, transparent: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), // design-lint: ok · color de material 3D, no de UI
      "top-print",
    );
    dec.material.userData.fade = true;
    add(chest, dec);
  }
  void torso;
  // cuello, escote
  const neck = add(spine, mesh(limbGeo("round", 0.075, 0.12), skin, "neck"));
  neck.position.y = look.neckY + 0.04;
  const collar = add(chest, mesh(new THREE.TorusGeometry(hole + 0.01, 0.016, 8, 28), d.top.hood ? topM : trimM, "top-collar"));
  collar.rotation.x = Math.PI / 2;
  collar.position.y = T.y1 - 0.008;
  if (d.top.hood) {
    const hood = add(chest, mesh(sphere(0.2, 1.15, 0.75, 0.8, 18, 12), topM, "top-hood"));
    hood.position.set(0, T.y1 - 0.02, -T.hd * 0.7);
    hood.rotation.x = -0.35;
  }

  // --- cabeza
  const neckTop = grp("neckTop");
  neckTop.position.y = look.neckY;
  spine.add(neckTop);
  const head = grp("head");
  neckTop.add(head);
  buildHead(head, d, look, { skin, skinDark, hairM, eyeM, white, mouthM, M, add });

  // --- brazos
  const R = look.armR;
  const baggy = d.top.hood ? 1.16 : 1;
  const arms = (side: 1 | -1) => {
    const sh = grp(side === 1 ? "shoulderL" : "shoulderR");
    sh.rotation.order = "ZXY";
    sh.position.set(side * rig.shoulderX, rig.torso, 0);
    spine.add(sh);
    add(sh, mesh(limbGeo(body, R, rig.upper, 0.035), skin, "upperArm"));
    const elbow = grp(side === 1 ? "elbowL" : "elbowR");
    elbow.position.y = -rig.upper;
    elbow.rotation.order = "XYZ";
    sh.add(elbow);
    const longSleeve = d.top.sleeves === "long";
    if (blocky) add(elbow, mesh(sphere(R * 0.95), longSleeve ? topM : skin));
    add(elbow, mesh(limbGeo(body, R * 0.92, rig.fore, 0.01), skin, "forearm"));
    if (d.top.sleeves !== "none") {
      const len = d.top.sleeves === "short" ? rig.upper * 0.5 : rig.upper - 0.01;
      const us = add(sh, mesh(limbGeo(body, (R + 0.014) * baggy, len, 0.04), topM, "sleeve-upper"));
      us.position.y = 0;
      const cuff = add(sh, mesh(limbGeo(body, (R + 0.018) * baggy, 0.03), trimM));
      cuff.position.y = -len + 0.03;
      if (longSleeve) {
        add(elbow, mesh(limbGeo(body, (R * 0.92 + 0.012) * baggy, rig.fore - 0.03, 0.02), topM, "sleeve-fore"));
        const c2 = add(elbow, mesh(limbGeo(body, (R * 0.92 + 0.016) * baggy, 0.03), d.top.hood ? topM : trimM));
        c2.position.y = -rig.fore + 0.06;
      }
    }
    const hand = grp(side === 1 ? "handL" : "handR");
    hand.position.y = -rig.fore;
    elbow.add(hand);
    // mano compacta: de la muñeca (y=0) a la punta (y=-hand)
    add(hand, mesh(limbGeo(body, R * 0.95, rig.hand, 0.02, 0.85), skin, "palm"));
    for (const a of d.accessories) {
      if (a.kind === "wristband") {
        const wb = add(elbow, mesh(limbGeo(body, R * 0.92 + 0.016, 0.06), M(a.color, "acc"), "acc-wristband"));
        wb.position.y = -rig.fore + 0.09;
      }
      if (a.kind === "arm_sleeve" && side === -1) {
        const as = add(elbow, mesh(limbGeo(body, R * 0.92 + 0.012, rig.fore - 0.05, 0.02), M(a.color, "acc"), "acc-arm_sleeve"));
        as.position.y = 0;
        const as2 = add(sh, mesh(limbGeo(body, R + 0.012, 0.1), M(a.color, "acc")));
        as2.position.y = -rig.upper + 0.1;
      }
    }
  };
  arms(1);
  arms(-1);

  // --- piernas
  const LR = look.legR;
  const legs = (side: 1 | -1) => {
    const hip = grp(side === 1 ? "hipL" : "hipR");
    hip.rotation.order = "ZXY";
    hip.position.set(side * look.hipX, 0, 0);
    pelvis.add(hip);
    add(hip, mesh(limbGeo(body, LR, rig.thigh, 0.03), skin, "thigh"));
    const knee = grp(side === 1 ? "kneeL" : "kneeR");
    knee.position.y = -rig.thigh;
    hip.add(knee);
    add(knee, mesh(limbGeo(body, LR * 0.9, rig.shin, 0.01), skin, "shin"));
    const ankle = grp(side === 1 ? "ankleL" : "ankleR");
    ankle.position.y = -rig.shin;
    knee.add(ankle);
    buildShoe(ankle, side, look, { shoeM, shoeAcc, soleM, add });

    const full = d.bottom.length === "full";
    const thighLen = full ? rig.thigh + 0.01 : rig.thigh * 0.66;
    const th = add(hip, mesh(limbGeo(body, LR + (full ? 0.012 : 0.02), thighLen, 0.05), botM, `bottom-${d.bottom.type}-thigh`));
    th.position.y = 0;
    if (full) {
      const shin = add(knee, mesh(limbGeo(body, LR * 0.9 + 0.012, rig.shin - 0.04, 0.02), botM, `bottom-${d.bottom.type}-shin`));
      shin.position.y = 0;
      if (d.bottom.cuff) {
        const cuff = add(knee, mesh(limbGeo(body, LR * 0.9 + 0.016, 0.04), M(d.bottom.stripe ?? "#ffffff", "bottom"))); // design-lint: ok · color de material 3D, no de UI
        cuff.position.y = -rig.shin + 0.08;
      }
    }
    if (d.bottom.stripe) {
      const sm = M(d.bottom.stripe, "bottom");
      const s1 = add(hip, mesh(rbox(0.016, thighLen - 0.03, 0.05, 0.005), sm, "bottom-stripe"));
      s1.position.set(side * (LR + (full ? 0.012 : 0.02) + 0.004), -thighLen / 2, 0);
      if (full) {
        const s2 = add(knee, mesh(rbox(0.016, rig.shin - 0.12, 0.045, 0.005), sm, "bottom-stripe"));
        s2.position.set(side * (LR * 0.9 + 0.016), -(rig.shin - 0.12) / 2 - 0.02, 0);
      }
    }
    for (const a of d.accessories) {
      if (a.kind === "knee_sleeve" && side === -1) {
        const ks = add(knee, mesh(limbGeo(body, LR * 0.9 + 0.018, 0.16, 0.0), M(a.color, "acc"), "acc-knee_sleeve"));
        ks.position.y = 0.08;
      }
    }
  };
  legs(1);
  legs(-1);

  // --- accesorios del torso
  for (const a of d.accessories) {
    if (a.kind === "chain") {
      const gold = M(a.color, "acc", {});
      const ch = grp("acc-chain");
      const f = Math.min(T.hw, T.hd * 1.4) / 0.115 * 0.8;
      const tor = add(ch, mesh(new THREE.TorusGeometry(0.115, 0.0075 / f * 1.6, 6, 36), gold));
      tor.rotation.x = Math.PI / 2 - 0.55;
      tor.scale.set(1.12, 1.0, 1.0);
      const pend = add(ch, mesh(new THREE.OctahedronGeometry(0.025), gold));
      pend.position.set(0, -0.105, 0.115);
      ch.scale.setScalar(f);
      ch.position.set(0, T.y1 - 0.07, T.hd * 0.18);
      chest.add(ch);
    }
  }

  // --- balón
  const ballTex = ballTexture(opts.ballColor ?? "#e8631b"); // design-lint: ok · color de material 3D, no de UI
  if (ballTex) textures.push(ballTex);
  const ballMat = new THREE.MeshToonMaterial({
    color: ballTex ? "#ffffff" : (opts.ballColor ?? "#e8631b"), // design-lint: ok · color de material 3D, no de UI
    map: ballTex ?? undefined,
    gradientMap: toonGradient(),
  });
  mats.add(ballMat);
  const ball = add(bodyG, mesh(new THREE.SphereGeometry(DIM.ballR, 28, 20), ballMat, "ball"));
  ball.visible = false;

  return { root, descriptor: d, look, mats, geos, textures, rim, ballMat, ballTex };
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

/** Cabeza de referencia con la que se diseñaron peinados y accesorios; se escalan a la cabeza de cada cuerpo. */
const HEAD = { cy: 0.135, rx: 0.109, ry: 0.125, rz: 0.116 };

function buildHead(head: THREE.Group, d: AvatarDescriptor, look: BodyLook, k: HeadKit) {
  const { add, skin, eyeM, white, mouthM } = k;
  const H = look.head;
  const cy = H.ry; // la base de la cabeza está en y=0
  add(head, mesh(new RoundedBoxGeometry(2 * H.rx, 2 * H.ry, 2 * H.rz, 4, H.radius), skin, "skull")).position.y = cy;
  const kx = H.rx / HEAD.rx;
  const ky = H.ry / HEAD.ry;
  const kz = H.rz / HEAD.rz;
  for (const s of [-1, 1]) {
    add(head, mesh(sphere(0.045, 0.5, 1, 0.8), skin, "ear")).position.set(s * (H.rx + 0.002), cy - 0.01, -0.005);
  }
  // cara
  const eyeY = cy + 0.012 * ky;
  const eyeX = 0.04 * kx;
  const fz = H.rz - 0.004;
  if (look.face.eye === "dot") {
    for (const s of [-1, 1]) add(head, mesh(sphere(0.034, 1, 1, 0.5, 14, 10), eyeM)).position.set(s * eyeX, eyeY, fz);
  } else {
    for (const s of [-1, 1]) {
      add(head, mesh(sphere(0.038, 0.8, 1.7, 0.5, 14, 12), eyeM)).position.set(s * eyeX, eyeY, fz);
      add(head, mesh(sphere(0.012, 1, 1, 0.6, 8, 6), white)).position.set(s * eyeX + 0.008, eyeY + 0.03, fz + 0.008);
    }
  }
  const mouthY = cy - 0.032 * ky - 0.06;
  if (look.face.mouth === "short") add(head, mesh(rbox(0.1, 0.02, 0.02, 0.008), mouthM)).position.set(0, mouthY, fz - 0.002);
  else add(head, mesh(rbox(0.17, 0.014, 0.014, 0.006), mouthM)).position.set(0, mouthY, fz - 0.002);

  // peinados y accesorios: se construyen en las unidades de la cabeza de referencia y se escalan a la de este cuerpo
  const gear = grp("head-gear");
  gear.scale.set(kx, ky, kz);
  gear.position.y = cy - HEAD.cy * ky;
  head.add(gear);
  buildHeadGear(gear, d, look, { ...k });
}

function buildHeadGear(gear: THREE.Group, d: AvatarDescriptor, look: BodyLook, k: HeadKit) {
  const { add, hairM, M } = k;
  const { cy, rx, ry, rz } = HEAD;
  const rad = look.head.radius / ((look.head.rx / rx + look.head.ry / ry) / 2);
  for (const s of [-1, 1]) {
    const brow = add(gear, mesh(rbox(0.046, 0.009, 0.012, 0.004), d.hair.hidden ? k.skinDark : hairM, "brow"));
    brow.position.set(s * 0.04, cy + 0.054, rz - 0.01);
    brow.rotation.z = s * 0.16;
  }

  const hair = grp(`hair-${d.hair.style}`);
  const capped = d.accessories.some((a) => a.kind === "cap");
  /** banda de pelo sobre la cabeza: de `line` (fracción de la altura sobre el centro) hasta el tope */
  const cap = (grow: number, line: number, zShift = -0.008) => {
    const top = (ry + 0.008) * grow;
    const bottom = cy + ry * line;
    const h = cy + top - bottom;
    const o = mesh(rbox((rx + 0.008) * 2 * grow, h, (rz + 0.008) * 2 * grow, rad * 1.1), hairM);
    o.position.set(0, bottom + h / 2, zShift);
    return add(hair, o);
  };
  /** punto sobre una "caja" redondeada (supercírculo) para peinados que siguen el contorno */
  const onHead = (dir: THREE.Vector3, extra: number) => {
    const n = 4;
    const s = 1 / Math.pow(Math.pow(Math.abs(dir.x), n) + Math.pow(Math.abs(dir.y), n) + Math.pow(Math.abs(dir.z), n), 1 / n);
    return new THREE.Vector3(dir.x * s * (rx + extra), dir.y * s * (ry + extra), dir.z * s * (rz + extra));
  };
  switch (d.hair.style) {
    case "bald":
      break;
    case "buzz":
      cap(1.0, 0.5, -0.004);
      break;
    case "short": {
      cap(1.045, 0.42, -0.01);
      const fr = add(hair, mesh(rbox(0.15, 0.03, 0.05, 0.015), hairM));
      fr.position.set(0, cy + 0.088, rz - 0.032);
      fr.rotation.x = 0.35;
      for (const s of [-1, 1]) add(hair, mesh(rbox(0.016, 0.05, 0.04, 0.006), hairM)).position.set(s * (rx - 0.004), cy + 0.03, 0.02);
      break;
    }
    case "curly": {
      cap(1.02, 0.36, -0.01);
      const n = 30;
      for (let i = 0; i < n; i++) {
        const y = 1 - (i + 0.5) / n;
        const rr = Math.sqrt(1 - y * y);
        const a = i * 2.399963;
        const dir = new THREE.Vector3(Math.cos(a) * rr, y * 0.95 + 0.05, Math.sin(a) * rr);
        if (dir.z > 0.55 && dir.y < 0.62) continue; // frente despejado
        if (dir.y < 0.2) continue;
        if (capped && dir.y > 0.5) continue;
        const o = add(hair, mesh(sphere(0.043, 1, 1, 1, 10, 8), hairM));
        const p = onHead(dir, 0.016);
        o.position.set(p.x, cy + p.y, p.z - 0.008);
      }
      break;
    }
    case "long": {
      cap(1.05, 0.36, -0.012);
      const back = add(hair, mesh(rbox(0.23, 0.36, 0.1, 0.05), hairM));
      back.position.set(0, cy - 0.04, -rz - 0.008);
      for (const s of [-1, 1]) {
        const lock = add(hair, mesh(rbox(0.032, 0.2, 0.06, 0.014), hairM));
        lock.position.set(s * (rx - 0.002), cy - 0.02, 0.0);
      }
      add(hair, mesh(rbox(0.15, 0.03, 0.05, 0.015), hairM)).position.set(0, cy + 0.086, rz - 0.034);
      break;
    }
    case "braids": {
      cap(1.03, 0.36, -0.01);
      const nB = 11;
      for (let i = 0; i < nB; i++) {
        const a = Math.PI * (0.6 + (0.8 * i) / (nB - 1));
        const f = 1 / Math.pow(Math.pow(Math.abs(Math.sin(a)), 4) + Math.pow(Math.abs(Math.cos(a)), 4), 0.25);
        const hx = Math.sin(a) * f * (rx + 0.006);
        const hz = Math.cos(a) * f * (rz + 0.006) - 0.006;
        for (let j = 0; j < 6; j++) {
          const o = add(hair, mesh(sphere(0.023 - j * 0.0017, 1, 1.35, 1, 8, 6), hairM));
          o.position.set(hx * (1 + j * 0.03), cy + 0.03 - j * 0.04, hz * (1 + j * 0.03));
        }
      }
      break;
    }
    case "ponytail": {
      cap(1.04, 0.38, -0.012);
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
  if (d.hair.style !== "bald") gear.add(hair);

  for (const a of d.accessories) {
    if (a.kind === "headband") {
      const g = new THREE.CylinderGeometry(1, 1, 0.04, 36, 1, true);
      const m = M(a.color, "acc", { side: THREE.DoubleSide });
      const hb = add(gear, mesh(g, m, "acc-headband"));
      hb.position.y = cy + 0.045;
      hb.scale.set(rx * 1.12, 1, rz * 1.12);
    }
    if (a.kind === "cap") {
      const dome = add(gear, mesh(rbox(rx * 2.2, ry * 0.62, rz * 2.2, rad * 1.1), M(a.color, "acc"), "acc-cap"));
      dome.position.set(0, cy + ry * 0.78, -0.004);
      const brimG = new THREE.CylinderGeometry(0.1, 0.1, 0.012, 24, 1, false, -Math.PI / 2, Math.PI);
      brimG.scale(1.1, 1, 1.25);
      const brim = add(dome, mesh(brimG, M(a.color2 ?? a.color, "acc")));
      brim.position.set(0, -ry * 0.31, 0);
      brim.rotation.x = 0.12;
      const btn = add(dome, mesh(sphere(0.012), M(a.color2 ?? a.color, "acc")));
      btn.position.y = ry * 0.31;
    }
    if (a.kind === "glasses") {
      const fm = M(a.color, "acc");
      const gl = grp("acc-glasses");
      for (const s of [-1, 1]) {
        const ring = add(gl, mesh(new THREE.TorusGeometry(0.03, 0.0045, 8, 22), fm));
        ring.position.set(s * 0.04, 0, 0);
        const lens = add(gl, mesh(new THREE.CircleGeometry(0.0285, 18), M("#8fb7ff", "acc", { transparent: true, opacity: 0.3, side: THREE.DoubleSide }))); // design-lint: ok · color de material 3D, no de UI
        lens.position.set(s * 0.04, 0, 0.001);
        const temple = add(gl, mesh(rbox(0.004, 0.004, 0.2, 0.001), fm));
        temple.position.set(s * 0.071, 0, -0.095);
      }
      add(gl, mesh(rbox(0.02, 0.005, 0.005, 0.001), fm));
      gl.position.set(0, cy + 0.011, rz + 0.002);
      gear.add(gl);
    }
  }
}

function buildShoe(
  ankle: THREE.Group,
  side: 1 | -1,
  look: BodyLook,
  k: { shoeM: THREE.Material; shoeAcc: THREE.Material; soleM: THREE.Material; add: HeadKit["add"] },
) {
  const { shoeM, shoeAcc, soleM, add } = k;
  const g = grp("shoe");
  ankle.add(g);
  // el zapato se diseñó con tobillo de DIM.ankle: se escala a la altura de tobillo del rig y al ancho de la pierna
  g.scale.set((look.legR / 0.083) * 0.95, look.rig.ankle / DIM.ankle, 0.85);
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
