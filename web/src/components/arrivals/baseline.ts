/**
 * Línea base de la pantalla (CS-029): lo que pasó antes de abrirla no se anuncia. Sin esto, recargar la TV
 * repetiría a todos los que llegaron antes. La primera consulta recorre la bitácora (200 por llamada) y solo
 * guarda el último `seq`; las siguientes entregan lo nuevo.
 */
import type { FetchCourtEvents } from "@/lib/court-events";

const PAGE = 200;

export function sinceNow(fetchEvents: FetchCourtEvents): FetchCourtEvents {
  let baseline: number | null = null;
  return async (courtId, afterSeq) => {
    if (baseline !== null) return fetchEvents(courtId, Math.max(afterSeq, baseline));
    let seq = afterSeq;
    for (;;) {
      const rows = await fetchEvents(courtId, seq);
      const last = Number((rows.at(-1) as { seq?: unknown } | undefined)?.seq);
      if (!(last > seq)) break;
      seq = last;
      if (rows.length < PAGE) break;
    }
    baseline = seq;
    return [];
  };
}
