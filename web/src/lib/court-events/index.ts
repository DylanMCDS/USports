export { CourtEventSchema, PlayerJoinedSchema, AvatarReadySchema, PlayerOnCourtSchema } from "./schema";
export type { CourtEvent, CourtEventKind } from "./schema";

/** Pide los eventos de `courtId` con `seq > afterSeq`. */
export type FetchCourtEvents = (courtId: string, afterSeq: number) => Promise<unknown[]>;

export type SubscribeOptions = { fetchEvents?: FetchCourtEvents; lastSeq?: number; intervalMs?: number };

export function subscribeCourtEvents(
  _courtId: string,
  _onEvent: (e: import("./schema").CourtEvent) => void,
  _opts: SubscribeOptions = {},
): () => void {
  return () => {};
}
