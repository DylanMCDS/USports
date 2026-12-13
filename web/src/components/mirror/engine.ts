/**
 * Estado del espejo sin three ni DOM: de los landmarks de cada cuadro a personas con id estable, pose suavizada,
 * lugar en la cancha y su AvatarSpec (colores de su ropa, el resto fijo según el id).
 */
import type { AvatarSpec } from "@/lib/contracts";
import { randomSpec } from "@/components/avatar/spec-mapping";
import { bodyCenter, toCoco17, type Landmark } from "./landmarks";
import { lift, type LiftedPose } from "./lift";
import { PoseFilter } from "./filter";
import { placeOnCourt, STAGE } from "./mirror";
import { Tracker } from "./tracker";
import { clothSamples, medianRgb, toHex, type Img, type Rgb } from "./cloth";

/** Cuadros que se votan para decidir el color de la ropa antes de mostrar el avatar. */
export const COLOR_FRAMES = 8;
/** Cuadros que hay que ver a alguien (~0.5 s a 20 Hz) antes de darle avatar: los fantasmas de un instante no salen. */
export const CONFIRM_FRAMES = 10;
/** Puntos COCO con buena confianza (hombros incluidos) para contar como persona. */
const MIN_POINTS = 6;
const GOOD_CONF = 0.5;
/**
 * Zona muerta lateral (fracción del ancho de la imagen): tambalearse o mover los brazos no desplaza al avatar; el
 * ancla solo se arrastra cuando el centro se sale de ella, así que un paso de verdad sí lo mueve.
 */
const SWAY = 0.05;
/** Dos detecciones con el centro a menos de esto (alto de imagen) son la misma persona. */
const SAME_PERSON = 0.06;

const quality = (kp: ReturnType<typeof toCoco17>) => kp.filter((k) => k && k[2] >= GOOD_CONF).length;
const hasShoulders = (kp: ReturnType<typeof toCoco17>) => [5, 6].every((i) => (kp[i]?.[2] ?? 0) >= GOOD_CONF);

export interface MirrorPerson {
  id: number;
  /** pose filtrada, la que copia el avatar */
  pose: LiftedPose;
  /** pose sin filtrar, la `prev` de `lift` */
  raw: LiftedPose;
  filter: PoseFilter;
  /** cuadros en que se ha visto */
  hits: number;
  /** x del centro en la imagen, con zona muerta (`SWAY`) */
  anchorX: number;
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
    const found = detected
      .map((lm, i) => {
        const kp = toCoco17(lm);
        return { kp, i, c: bodyCenter(kp) };
      })
      .filter((e): e is typeof e & { c: { x: number; y: number } } => e.c !== null)
      // cuerpos parciales o falsos (pocos puntos, sin hombros) no son personas
      .map((e) => ({ ...e, q: quality(e.kp) }))
      .filter((e) => e.q >= MIN_POINTS && hasShoulders(e.kp))
      // la misma persona detectada dos veces: se queda la detección más completa
      .sort((a, b) => b.q - a.q)
      .filter((e, k, all) => all.slice(0, k).every((o) => Math.hypot(o.c.x - e.c.x, o.c.y - e.c.y) >= SAME_PERSON));
    const { ids, dropped } = this.tracker.update(
      found.map((e) => e.c),
      t,
    );
    for (const id of dropped) this.people.delete(id);

    found.forEach((e, k) => {
      const id = ids[k];
      let p = this.people.get(id);
      // sin profundidad: la pose se lee en el plano de la imagen (flat) y todos en la misma fila de la cancha
      const raw = lift(e.kp, p?.raw ?? null, { aspect, flat: true });
      if (!p) {
        p = { id, pose: raw, raw, filter: new PoseFilter(), hits: 0, anchorX: e.c.x, target: { x: STAGE.lineX, z: 7.5 }, spec: null, votes: { top: [], bottom: [], frames: 0 } };
        this.people.set(id, p);
      }
      p.raw = raw;
      p.pose = p.filter.filter(raw, t);
      // la imagen se muestra en espejo: su x en pantalla es 1 - x de la cámara
      const off = e.c.x - p.anchorX;
      if (Math.abs(off) > SWAY) p.anchorX += off - Math.sign(off) * SWAY;
      p.target = placeOnCourt(1 - p.anchorX);

      p.hits++;
      if (p.spec || p.hits < CONFIRM_FRAMES) return;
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
