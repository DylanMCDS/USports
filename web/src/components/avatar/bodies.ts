/**
 * Cuerpos del avatar (CS-078): `blocky` (bloques) y `round` (redondo). Geometría procedural propia, sin modelos de
 * terceros. Los dos miden ~1.85 m de los pies al tope de la cabeza para que la cancha, el balón y las etiquetas no
 * cambien de escala. Este archivo es puro (sin three): medidas del rig y de las formas.
 */
import type { AvatarSpec } from "@/lib/contracts";
import type { Rig } from "./poses";

export type Body = NonNullable<AvatarSpec["body"]>;

/** Sin `body` el avatar es de bloques. */
export const bodyOf = (spec: Pick<AvatarSpec, "body">): Body => spec.body ?? "blocky";

export const TOTAL_HEIGHT = 1.85;

export interface BodyLook {
  body: Body;
  rig: Rig;
  /** semiejes de la cabeza (m), radio de esquina y base de la cabeza sobre la pelvis */
  head: { rx: number; ry: number; rz: number; radius: number };
  neckY: number;
  /** torso: semiancho, semiprofundidad, parte baja y alta (respecto a la pelvis) y exponente de la sección */
  torso: { hw: number; hd: number; y0: number; y1: number; n: number; corner: number };
  /** pelvis (short/pantalón) */
  hip: { hw: number; hd: number; y0: number; y1: number };
  hipX: number;
  /** radio (semiancho) de brazo y pierna */
  armR: number;
  legR: number;
  /** forma de los ojos y la boca */
  face: { eye: "dot" | "oval"; mouth: "short" | "line" };
  /** factor de ancho por complexión (1 = atlética) */
  wk: number;
}

/**
 * `wk` = complexión (solo ancho): hombros/torso/caderas escalan en x, las extremidades la mitad. Alto y profundidad
 * no cambian, así no se rompen las proporciones.
 */
export function bodyLook(body: Body, wk = 1): BodyLook {
  if (body === "round") {
    const hw = 0.245 * wk;
    return {
      body,
      rig: {
        thigh: 0.23,
        shin: 0.22,
        ankle: 0.07,
        torso: 0.45,
        upper: 0.22,
        fore: 0.19,
        hand: 0.08,
        shoulderX: hw - 0.015,
        apex: 0.5,
        vee: { fwd: 0.25, abd: 2.1, elbow: 0.3 },
      },
      head: { rx: 0.35, ry: 0.37, rz: 0.34, radius: 0.19 },
      neckY: 0.59,
      torso: { hw, hd: 0.215, y0: -0.06, y1: 0.6, n: 2, corner: hw },
      hip: { hw: 0.215 * wk, hd: 0.19, y0: -0.1, y1: 0.1 },
      hipX: 0.115 * wk,
      armR: 0.055 * (1 + (wk - 1) * 0.5),
      legR: 0.085 * (1 + (wk - 1) * 0.5),
      face: { eye: "oval", mouth: "line" },
      wk,
    };
  }
  const hw = 0.26 * wk;
  return {
    body,
    rig: {
      thigh: 0.27,
      shin: 0.25,
      ankle: 0.07,
      torso: 0.5,
      upper: 0.24,
      fore: 0.2,
      hand: 0.09,
      shoulderX: hw + 0.05,
      apex: 0.53,
      vee: { fwd: 0.25, abd: 2.35, elbow: 0.3 },
    },
    head: { rx: 0.31, ry: 0.3425, rz: 0.31, radius: 0.085 },
    neckY: 0.575,
    torso: { hw, hd: 0.17, y0: -0.06, y1: 0.56, n: 5, corner: 0.07 },
    hip: { hw: 0.245 * wk, hd: 0.15, y0: -0.1, y1: 0.1 },
    hipX: 0.125 * wk,
    armR: 0.065 * (1 + (wk - 1) * 0.5),
    legR: 0.095 * (1 + (wk - 1) * 0.5),
    face: { eye: "dot", mouth: "short" },
    wk,
  };
}

/** Atajo: el rig de un cuerpo con complexión atlética. */
export const bodyRig = (body: Body, wk = 1): Rig => bodyLook(body, wk).rig;
