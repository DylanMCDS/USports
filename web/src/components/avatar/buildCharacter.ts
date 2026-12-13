/**
 * AvatarSpec -> árbol de mallas three (primitivas, sin modelos externos).
 * Personaje de cara a +z, pies en y=0, ~1.85 m. Material toon + rim light.
 */
import * as THREE from "three";
import type { AvatarSpec } from "@/lib/contracts";
import type { AvatarDescriptor } from "./spec-mapping";
import { type Rig } from "./poses";
import { bodyOf } from "./bodies";
import { buildTemplate, type BuildOptions, type MatGroup, type Template } from "./template";
import { blendJoints, hipHeight, pelvisHeight, poseTarget, type Joints, type Pose, JOINT_KEYS } from "./poses";

export type { MatGroup, BuildOptions };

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
function portraitPose(pose: Pose, t: number, rig: Rig) {
  const target = poseTarget(pose, t, rig);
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
    // los pies siguen en el piso con las caderas movidas
    j.rootY = (hipHeight(j.hipLFwd, j.kneeL) + hipHeight(j.hipRFwd, j.kneeR)) / 2 + j.hop;
  }
  return target;
}

export function buildCharacter(spec: AvatarSpec, opts: BuildOptions = {}): Character {
  const shared = opts.shared === true;
  const key = shared ? JSON.stringify([{ ...spec, body: bodyOf(spec) }, opts.ballColor ?? null]) : "";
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
  const { descriptor: d, look, mats, rim, ballMat, ballTex } = tpl;
  const rig = look.rig;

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

  const cur = poseTarget("idle", 0, rig).joints;
  let pose: Pose = "idle";
  let driven = false;
  let drivenBall: { x: number; y: number; z: number } | null = null;
  const drivenJ = poseTarget("idle", 0, rig).joints;
  let clock = 0;
  let ballVis = 0;
  let ballSpin = 0;

  const apply = (j: Joints, tgtBall: { x: number; y: number; z: number } | null, dt: number) => {
    pelvis.position.y = pelvisHeight(j, rig);
    bodyG.rotation.y = j.yaw;
    // Columna: positivo = hacia la cara (+z), igual que poses.ts y pose_lift.py. Un hueso que apunta arriba se inclina
    // al frente con rotación +x; uno que cuelga (brazo) lo hace con -x. Los ángulos de brazo y cabeza de `Joints` son
    // relativos a la columna con la relación de siempre (mundo = joint + spineFwd), así que se compensa 2·spineFwd
    // para que sigan apuntando donde apuntaban (y donde el IK de poses.ts los calculó) ahora que la columna gira al frente.
    const lean = j.spineFwd;
    spine.rotation.set(lean, j.spineTwist, 0);
    chest.scale.set(1 + 0.007 * j.breath, 1 + 0.012 * j.breath, 1 + 0.01 * j.breath);
    neckTop.rotation.set(-j.headFwd * 0.5 - lean, j.headYaw * 0.4, j.headTilt * 0.4);
    head.rotation.set(-j.headFwd * 0.5 - lean, j.headYaw * 0.6, j.headTilt * 0.6);
    armL.sh.rotation.set(-(j.shLFwd + 2 * lean), 0, j.shLAbd);
    armR.sh.rotation.set(-(j.shRFwd + 2 * lean), 0, -j.shRAbd);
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
      const tgt = portraitPose(pose, clock, rig);
      blendJoints(cur, tgt.joints, Math.min(dt, 0.1));
      apply(cur, tgt.ball, dt);
    },
    snap(p, t) {
      pose = p;
      driven = false;
      clock = t;
      const tgt = portraitPose(p, t, rig);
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
