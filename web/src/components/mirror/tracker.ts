/**
 * Ids estables por persona entre cuadros de detección: asignación voraz por el centro más cercano (coordenadas
 * normalizadas de la imagen); lo que queda sin pareja toma a la persona sin ver más cercana, a cualquier distancia.
 * Quien no aparece por `dropAfterS` se da por ido; si vuelve después, es una persona nueva.
 */
export interface Pt {
  x: number;
  y: number;
}

interface Track {
  id: number;
  at: Pt;
  seen: number;
}

export class Tracker {
  private tracks: Track[] = [];
  private nextId = 1;
  private readonly maxDist: number;
  private readonly dropAfterS: number;

  constructor({ maxDist = 0.2, dropAfterS = 2 }: { maxDist?: number; dropAfterS?: number } = {}) {
    this.maxDist = maxDist;
    this.dropAfterS = dropAfterS;
  }

  update(centers: Pt[], t: number): { ids: number[]; dropped: number[] } {
    const dropped = this.tracks.filter((tr) => t - tr.seen > this.dropAfterS).map((tr) => tr.id);
    this.tracks = this.tracks.filter((tr) => !dropped.includes(tr.id));

    const pairs: [number, number, number][] = [];
    centers.forEach((c, i) =>
      this.tracks.forEach((tr, j) => {
        const d = Math.hypot(c.x - tr.at.x, c.y - tr.at.y);
        if (d <= this.maxDist) pairs.push([d, i, j]);
      }),
    );
    pairs.sort((a, b) => a[0] - b[0]);
    const ids: number[] = Array(centers.length).fill(0);
    const usedTrack = new Set<number>();
    for (const [, i, j] of pairs) {
      if (ids[i] || usedTrack.has(j)) continue;
      ids[i] = this.tracks[j].id;
      usedTrack.add(j);
      this.tracks[j].at = centers[i];
      this.tracks[j].seen = t;
    }
    // Lejos de todo pero hay personas sin ver este cuadro: es una de ellas (se movió rápido o su centro brincó al
    // perder las caderas). Solo hay id nuevo cuando hay más detecciones que personas.
    const late: [number, number, number][] = [];
    centers.forEach((c, i) => {
      if (ids[i]) return;
      this.tracks.forEach((tr, j) => {
        if (!usedTrack.has(j)) late.push([Math.hypot(c.x - tr.at.x, c.y - tr.at.y), i, j]);
      });
    });
    late.sort((a, b) => a[0] - b[0]);
    for (const [, i, j] of late) {
      if (ids[i] || usedTrack.has(j)) continue;
      ids[i] = this.tracks[j].id;
      usedTrack.add(j);
      this.tracks[j].at = centers[i];
      this.tracks[j].seen = t;
    }
    centers.forEach((c, i) => {
      if (ids[i]) return;
      const tr = { id: this.nextId++, at: c, seen: t };
      this.tracks.push(tr);
      ids[i] = tr.id;
    });
    return { ids, dropped };
  }

  active(): number[] {
    return this.tracks.map((tr) => tr.id);
  }
}
