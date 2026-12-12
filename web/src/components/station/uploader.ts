/**
 * CS-055: cola de subida de tramos. Sube de uno en uno y SIEMPRE en el orden en que se grabaron: si falla la red,
 * el tramo de la cabeza se reintenta con espera creciente y los siguientes se quedan detrás. Al volver la red
 * se vacía la cola en orden, sin repetir ni saltarse ninguno.
 */

export type Phase = "idle" | "uploading" | "offline" | "rejected";

export type UploadState = {
  phase: Phase;
  queued: number;
  uploaded: number;
  dropped: number;
  /** ms desde que terminó de grabarse el último tramo hasta que quedó subido */
  latencyMs: number | null;
};

export type Segment = { t0Ms: number; endedAt: number; blob: Blob; ext: "webm" | "mp4" };

export type UploaderOptions = {
  fetchFn?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  onChange?: (state: UploadState) => void;
  /** tramos en espera antes de descartar el más viejo (2 s × 30 = 1 min de corte de red) */
  maxQueue?: number;
};

export const BACKOFF_START_MS = 500;
export const BACKOFF_MAX_MS = 4000;
export const MAX_QUEUE = 30;

/** 4xx distinto de 404/429 no se arregla reintentando: el tramo se descarta. */
const retryable = (status: number) => status >= 500 || status === 429 || status === 408;

export class SegmentUploader {
  private queue: Segment[] = [];
  private pumping = false;
  private stopped = false;
  private state: UploadState = { phase: "idle", queued: 0, uploaded: 0, dropped: 0, latencyMs: null };
  private readonly fetchFn: typeof fetch;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly maxQueue: number;

  constructor(
    private readonly courtId: string,
    private readonly opts: UploaderOptions = {},
  ) {
    this.fetchFn = opts.fetchFn ?? ((...a) => fetch(...a));
    this.now = opts.now ?? Date.now;
    this.sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.maxQueue = opts.maxQueue ?? MAX_QUEUE;
  }

  get snapshot(): UploadState {
    return this.state;
  }

  push(segment: Segment): void {
    if (this.stopped) return;
    this.queue.push(segment);
    while (this.queue.length > this.maxQueue) {
      this.queue.shift();
      this.update({ dropped: this.state.dropped + 1 });
    }
    this.update({});
    void this.pump();
  }

  stop(): void {
    this.stopped = true;
    this.queue = [];
    this.update({});
  }

  /** Resuelve cuando la cola quedó vacía (o rechazada/detenida). Para pruebas y para cerrar la sesión. */
  async drain(): Promise<void> {
    while (this.pumping) await this.sleep(10);
  }

  private update(patch: Partial<UploadState>): void {
    this.state = { ...this.state, ...patch, queued: this.queue.length };
    this.opts.onChange?.(this.state);
  }

  private async pump(): Promise<void> {
    if (this.pumping) return;
    this.pumping = true;
    let backoff = BACKOFF_START_MS;
    try {
      while (this.queue.length > 0 && !this.stopped) {
        const head = this.queue[0];
        const outcome = await this.send(head);
        if (this.stopped) return;
        if (outcome === "ok") {
          this.queue.shift();
          backoff = BACKOFF_START_MS;
          this.update({ phase: "uploading", uploaded: this.state.uploaded + 1, latencyMs: this.now() - head.endedAt });
        } else if (outcome === "rejected") {
          this.queue = [];
          this.stopped = true;
          this.update({ phase: "rejected" });
        } else if (outcome === "skip") {
          this.queue.shift();
          this.update({ dropped: this.state.dropped + 1 });
        } else {
          this.update({ phase: "offline" });
          await this.sleep(backoff);
          backoff = Math.min(backoff * 2, BACKOFF_MAX_MS);
        }
      }
      if (this.queue.length === 0 && this.state.phase === "uploading") this.update({ phase: "idle" });
    } finally {
      this.pumping = false;
    }
  }

  private async send(segment: Segment): Promise<"ok" | "retry" | "rejected" | "skip"> {
    try {
      const sign = await this.fetchFn(`/court/${encodeURIComponent(this.courtId)}/camera/upload`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ t0_ms: segment.t0Ms, ext: segment.ext }),
      });
      if (sign.status === 404) return "rejected"; // la cancha no existe
      if (!sign.ok) return retryable(sign.status) ? "retry" : "skip";
      const target = (await sign.json()) as { signed_url: string };
      // mismo cuerpo que `uploadToSignedUrl` de supabase-js
      const form = new FormData();
      form.append("cacheControl", "60");
      form.append("", new Blob([segment.blob], { type: `video/${segment.ext}` }));
      const put = await this.fetchFn(target.signed_url, { method: "PUT", headers: { "x-upsert": "true" }, body: form });
      if (put.ok) return "ok";
      return retryable(put.status) ? "retry" : "skip";
    } catch {
      return "retry"; // sin red: fetch lanza TypeError
    }
  }
}
