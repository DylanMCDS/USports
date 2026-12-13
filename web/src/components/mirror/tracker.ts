/**
 * Ids estables por persona entre cuadros de detección: asignación voraz por el centro más cercano (coordenadas
 * normalizadas de la imagen). Quien no aparece por `dropAfterS` se da por ido; si vuelve, es una persona nueva.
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

  constructor({ maxDist = 0.2, dropAfterS = 1.5 }: { maxDist?: number; dropAfterS?: number } = {}) {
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
