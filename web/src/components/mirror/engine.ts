/**
 * Estado del espejo sin three ni DOM: de los landmarks de cada cuadro a personas con id estable, pose suavizada,
 * lugar en la cancha y su AvatarSpec (colores de su ropa, el resto fijo según el id).
 */
import type { AvatarSpec } from "@/lib/contracts";
import { randomSpec } from "@/components/avatar/spec-mapping";
import { bodyCenter, dedupe, toCoco17, trustedBody, type Landmark } from "./landmarks";
import { lift, liftScale, type LiftedPose } from "./lift";
import { placeOnCourt, STAGE } from "./mirror";
import { Tracker } from "./tracker";
import { clothSamples, medianRgb, toHex, type Img, type Rgb } from "./cloth";

/** Cuadros que se votan para decidir el color de la ropa antes de mostrar el avatar. */
export const COLOR_FRAMES = 8;

export interface MirrorPerson {
  id: number;
  pose: LiftedPose;
  target: { x: number; z: number };
  spec: AvatarSpec | null;
  votes: { top: Rgb[]; bottom: Rgb[]; frames: number };
}

/** Avatar de una persona del espejo: su ropa con los colores vistos; pelo, tenis y accesorios fijos por id. */
export function personSpec(id: number, colors: { top: string | null; bottom: string | null }): AvatarSpec {
  const s = randomSpec(id * 7919 + 17);
  return {
    ...s,
    top: { ...s.top, primary: colors.top ?? s.top.primary },
    bottom: { ...s.bottom, color: colors.bottom ?? s.bottom.color },
    body: id % 2 ? "blocky" : "round",
  };
}

export class MirrorEngine {
  private tracker = new Tracker();
  readonly people = new Map<number, MirrorPerson>();

  reset() {
    this.tracker = new Tracker();
    this.people.clear();
  }

  /** Personas con avatar listo (las que la escena dibuja). */
  visibleCount() {
    let n = 0;
    for (const p of this.people.values()) if (p.spec) n++;
    return n;
  }

  needsColor() {
    for (const p of this.people.values()) if (!p.spec) return true;
    return false;
  }

  ingest(
    detected: Landmark[][],
    t: number,
    { aspect, img = null, colors }: { aspect: number; img?: Img | null; colors?: { top?: string; bottom?: string }[] },
  ) {
    const kps = detected.map((lm) => trustedBody(toCoco17(lm)));
    const found = dedupe(kps)
      .map((i) => ({ kp: kps[i], i, c: bodyCenter(kps[i]) }))
      .filter((e): e is typeof e & { c: { x: number; y: number } } => e.c !== null);
    const { ids, dropped } = this.tracker.update(
      found.map((e) => e.c),
      t,
    );
    for (const id of dropped) this.people.delete(id);

    found.forEach((e, k) => {
      const id = ids[k];
      let p = this.people.get(id);
      if (!p) {
        p = { id, pose: lift(e.kp, null, { aspect }), target: { x: STAGE.lineX, z: 7.5 }, spec: null, votes: { top: [], bottom: [], frames: 0 } };
        this.people.set(id, p);
      } else p.pose = lift(e.kp, p.pose, { aspect });
      const s = liftScale(e.kp, aspect);
      // la imagen se muestra en espejo: su x en pantalla es 1 - x de la cámara
      p.target = placeOnCourt(1 - e.c.x, s ? s / STAGE.refScale : 1);

      if (p.spec) return;
      const given = colors?.[e.i];
      if (given) {
        p.spec = personSpec(id, { top: given.top ?? null, bottom: given.bottom ?? null });
        return;
      }
      if (img) {
        const smp = clothSamples(img, e.kp);
        p.votes.top.push(...smp.top);
        p.votes.bottom.push(...smp.bottom);
      }
      if (++p.votes.frames >= COLOR_FRAMES) {
        const top = medianRgb(p.votes.top);
        const bottom = medianRgb(p.votes.bottom);
        p.spec = personSpec(id, { top: top && toHex(top), bottom: bottom && toHex(bottom) });
        p.votes = { top: [], bottom: [], frames: 0 };
      }
    });
  }
}
