/**
 * Filtro "One Euro" por articulación: casi quieto cuando la persona está quieta (quita el temblor del detector) y
 * casi sin retraso cuando se mueve rápido. Casiez, Roussel y Vogel, CHI 2012.
 */
import { COURT_POSE_KEYS, type CourtPoseKey } from "@/lib/contracts/court_scene";
import type { LiftedPose } from "./lift";

/** Hz de corte en reposo, cuánto se abre con la velocidad (por rad/s) y corte de la derivada. */
const MIN_CUTOFF = 1.0;
const BETA = 0.5;
const D_CUTOFF = 1.0;

const alpha = (cutoff: number, dt: number) => 1 / (1 + 1 / (2 * Math.PI * cutoff * dt));

export class PoseFilter {
  private x: LiftedPose | null = null;
  private dx = {} as Record<CourtPoseKey, number>;
  private t = 0;

  filter(pose: LiftedPose, t: number): LiftedPose {
    const prev = this.x;
    const dt = t - this.t;
    if (!prev || !(dt > 0) || dt > 1) {
      this.x = { ...pose };
      for (const k of COURT_POSE_KEYS) this.dx[k] = 0;
      this.t = t;
      return { ...pose };
    }
    const out = { ...pose };
    for (const k of COURT_POSE_KEYS) {
      const d = (pose[k] - prev[k]) / dt;
      const ed = this.dx[k] + alpha(D_CUTOFF, dt) * (d - this.dx[k]);
      this.dx[k] = ed;
      out[k] = prev[k] + alpha(MIN_CUTOFF + BETA * Math.abs(ed), dt) * (pose[k] - prev[k]);
    }
    this.x = out;
    this.t = t;
    return { ...out };
  }
}
