"use client";
/**
 * Pantalla TV junto a la cancha (CS-026). Una sola <VirtualCourt3D> que nunca se desmonta (sin pantallazo negro)
 * y tres modos que decide `tvMachine`: en espera (QR), repetición (la última sesión lista) y en vivo (Realtime).
 * Pensada para 1920×1080 vista desde 3 m: sin scroll, sin cursor, textos de 21 px o más.
 */
import clsx from "clsx";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CourtScene } from "@/lib/contracts/court_scene";
import { VirtualCourt3D } from "@/components/court3d";
import { Scoreboard } from "@/components/scoreboard/Scoreboard";
import { useReducedMotionPref } from "@/components/ui/useReducedMotion";
import { ArrivalCard, type ArrivalProps } from "./ArrivalCard";
import { addChunk, emptyLive, liveScene, newestT, nextPlayhead, type LiveBuffer } from "./liveBuffer";
import { applyOverrides, resolveCheckinTrack, type RosterOverrides } from "./roster";
import { checkinSource, loadReplayScene, realtimeSource, ChunkPayloadSchema } from "./sources";
import { BUFFER_S, initialState, reduce, shouldResubscribe, type TvConfig, type TvEvent, type TvState } from "./tvMachine";
import { useKiosk } from "./useKiosk";

export interface TvScreenProps {
  courtId: string;
  /** URL de check-in de la cancha (lo que codifica el QR) */
  joinUrl: string;
  /** SVG del QR ya generado en el servidor */
  qrSvg: string;
  /** sobrescribe el umbral de 10 s sin datos (demo y pruebas) */
  stallMs?: number;
  /** sobrescribe la base del backoff de resuscripción (demo y pruebas) */
  backoffBaseMs?: number;
}

const TICK_MS = 250;
const POLL_REPLAY_MS = 15_000;
const ARRIVAL_MS = 5000;

const emptyScene = (courtId: string): CourtScene => ({
  court_id: courtId,
  session_id: null,
  mode: "replay",
  fps: 10,
  duration_s: 1,
  half_court: false,
  estimated: true,
  method_notes: "Cancha vacía en espera de jugadores.",
  players: [],
  frames: [{ t: 0, players: [], ball: null }],
  totals: [],
});

function Qr({ svg, large }: { svg: string; large: boolean }) {
  return (
    <div
      data-testid="tv-qr"
      data-size={large ? "large" : "small"}
      className={clsx(
        "relative flex items-center gap-5 rounded-tile border border-line bg-surface/90",
        large ? "flex-col px-6 py-6 text-center lg:px-8 lg:py-8" : "p-4 max-lg:gap-2 max-lg:p-2",
      )}
    >
      <div
        role="img"
        aria-label="Código QR para hacer check-in en esta cancha"
        className={clsx("shrink-0 rounded-control bg-text p-2 [&>svg]:h-full [&>svg]:w-full", large ? "h-50 w-50 lg:h-64 lg:w-64" : "h-20 w-20 lg:h-33 lg:w-33")}
        dangerouslySetInnerHTML={{ __html: svg }}
      />
      <p className={clsx("num font-extrabold uppercase", large ? "max-w-[380px] text-h2" : "max-w-[190px] text-lead leading-tight max-lg:hidden lg:text-title")}>
        Escanea y entra a la cancha
      </p>
      {large && <p className="text-lead text-text-2">Apunta la cámara de tu celular. Tu avatar te espera.</p>}
    </div>
  );
}

export function TvScreen({ courtId, joinUrl, qrSvg, stallMs, backoffBaseMs }: TvScreenProps) {
  const cfg = useMemo<TvConfig>(() => ({ stallMs, backoffBaseMs }), [stallMs, backoffBaseMs]);
  const [state, setState] = useState<TvState>(initialState);
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });
  const send = useCallback((e: TvEvent) => setState((s) => reduce(s, e, cfg)), [cfg]);

  const [booted, setBooted] = useState(false);
  const [replay, setReplay] = useState<CourtScene | null>(null);
  const [nonce, setNonce] = useState(0);
  const { fullscreen, enter } = useKiosk();
  const [touched, setTouched] = useState(false);

  // ---- repetición: la última sesión lista, con reintentos mientras no haya ninguna ------------------
  useEffect(() => {
    let dead = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const run = async () => {
      try {
        const scene = await loadReplayScene(courtId);
        if (dead) return;
        if (scene) {
          setReplay(scene);
          send({ type: "replay_loaded" });
          setBooted(true);
          return; // ya hay repetición: no se vuelve a pedir
        }
        send({ type: "replay_missing" });
      } catch {
        // sin red o archivo inválido: se reintenta
      }
      if (dead) return;
      setBooted(true);
      timer = setTimeout(run, POLL_REPLAY_MS);
    };
    void run();
    return () => {
      dead = true;
      clearTimeout(timer);
    };
  }, [courtId, send]);

  // ---- vivo: chunks de Realtime `court:{courtId}` en un buffer --------------------------------------
  const [buf, setBuf] = useState<LiveBuffer>(() => emptyLive(courtId));
  const bufRef = useRef(buf);
  useEffect(() => {
    let off: (() => void) | undefined;
    try {
      off = realtimeSource().subscribe(courtId, (payload) => {
        const parsed = ChunkPayloadSchema.safeParse(payload);
        if (!parsed.success) return; // un chunk roto no tumba la pantalla
        const { chunk, latency_ms } = parsed.data;
        // al volver del vivo (o tras una caída) los frames viejos ya no sirven; el roster sí
        const base = stateRef.current.mode === "live" ? bufRef.current : { ...bufRef.current, frames: [], lastSeq: null };
        const next = addChunk(base, chunk);
        bufRef.current = next;
        setBuf(next);
        send({ type: "chunk", at: performance.now(), latencyMs: latency_ms });
      });
    } catch {
      // sin configuración de Realtime: la TV sigue con la repetición
    }
    return () => off?.();
  }, [courtId, nonce, send]);

  // ---- reloj: detecta que el vivo se calló y reintenta con backoff ----------------------------------
  useEffect(() => {
    const id = setInterval(() => {
      const now = performance.now();
      send({ type: "tick", at: now });
      if (shouldResubscribe(stateRef.current, now)) {
        send({ type: "resubscribed", at: now });
        setNonce((n) => n + 1);
      }
    }, TICK_MS);
    return () => clearInterval(id);
  }, [send]);

  // ---- cabezal del vivo, 2 s por detrás del último dato --------------------------------------------
  const [playhead, setPlayhead] = useState<number | null>(null);
  const live = state.mode === "live";
  useEffect(() => {
    if (!live) return;
    let raf = 0;
    let last = performance.now();
    let acc: number | null = null;
    let shown = 0;
    const tick = (now: number) => {
      acc = nextPlayhead(acc, (now - last) / 1000, newestT(bufRef.current));
      last = now;
      if (now - shown > 80) {
        shown = now;
        setPlayhead(acc);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [live]);

  // ---- llegadas: el check-in reemplaza al invitado ------------------------------------------------
  const [overrides, setOverrides] = useState<RosterOverrides>({});
  const [avatarUrls, setAvatarUrls] = useState<Record<number, string>>({});
  const [arrival, setArrival] = useState<(ArrivalProps & { key: number }) | null>(null);
  const baseSceneRef = useRef<CourtScene | null>(null);
  const overridesRef = useRef(overrides);
  useEffect(() => {
    overridesRef.current = overrides;
  });
  useEffect(() => {
    // CS-028 (`subscribeCourtEvents`) alimentará esta fuente; mientras tanto solo existe el gancho inyectable.
    const src = checkinSource();
    if (!src) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = src.subscribe((e) => {
      const base = baseSceneRef.current;
      const track = base ? resolveCheckinTrack(base, e, overridesRef.current) : null;
      if (track !== null) {
        setOverrides((o) => ({ ...o, [track]: { player_code: e.player_code, display_name: e.display_name, avatar_spec: e.avatar_spec } }));
        if (e.avatar_url) setAvatarUrls((u) => ({ ...u, [track]: e.avatar_url! }));
      }
      setArrival({ key: Date.now(), code: e.player_code, name: e.display_name, avatarUrl: e.avatar_url });
      clearTimeout(timer);
      timer = setTimeout(() => setArrival(null), ARRIVAL_MS);
    });
    return () => {
      off();
      clearTimeout(timer);
    };
  }, []);

  // ---- qué se dibuja -------------------------------------------------------------------------------
  const waitingScene = useMemo(() => emptyScene(courtId), [courtId]);
  const baseScene = useMemo(
    () => (state.mode === "live" ? liveScene(buf) : state.mode === "replay" && replay ? replay : waitingScene),
    [state.mode, replay, waitingScene, buf],
  );
  useEffect(() => {
    baseSceneRef.current = baseScene;
  });
  const scene = useMemo(() => applyOverrides(baseScene, overrides), [baseScene, overrides]);

  const [replayT, setReplayT] = useState(0);
  const reduced = useReducedMotionPref();
  // En repetición con movimiento reducido la cancha muestra el primer fotograma.
  const t = live ? (playhead ?? 0) : reduced ? 0 : replayT;
  const newest = newestT(buf);

  const modeText =
    state.mode === "live"
      ? `En vivo · ~${Math.max(1, Math.round((state.latencyMs ?? 0) / 1000 + BUFFER_S))} s`
      : state.mode === "replay"
        ? "Repetición"
        : "En espera";

  return (
    <main
      data-testid="tv"
      data-mode={state.mode}
      data-playhead={live ? t.toFixed(1) : undefined}
      data-newest={live ? newest.toFixed(1) : undefined}
      onPointerDown={() => {
        setTouched(true);
        if (!fullscreen) void enter();
      }}
      className="relative flex h-dvh w-full cursor-none flex-col overflow-hidden bg-bg text-text max-lg:overflow-y-auto lg:flex-row"
    >
      {/* Las etiquetas 3D se enciman y se cortan en el borde: la velocidad se muestra solo en la del más rápido
            (el marcador lateral lista a todos) y el resto queda con su nombre, más compacto. */}
      <section
        aria-label="Cancha virtual"
        className="relative min-w-0 shrink-0 max-lg:h-[62dvh] max-lg:min-h-[440px] lg:flex-1 [&_[data-testid=court3d-label][data-fastest=false]>span:nth-child(2)]:hidden"
      >
        <VirtualCourt3D
          scene={scene}
          t={live ? t : undefined}
          playing={!live}
          cameraMode={state.mode === "waiting" ? "broadcast" : "auto"}
          onTime={setReplayT}
        />

        <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-6 p-8 max-lg:gap-2 max-lg:p-3">
          <p
            data-testid="tv-mode"
            className="flex items-center gap-3 rounded-control bg-bg/80 px-5 py-3 text-title max-lg:px-3 max-lg:py-2 max-lg:text-lead font-bold"
          >
            {state.mode === "live" && <span aria-hidden className="breathe h-4 w-4 rounded-full bg-bad" />}
            {modeText}
            <span className="text-lead font-medium text-text-2 max-lg:hidden">· Estimado por visión</span>
          </p>
          {state.lost && (
            <p data-testid="tv-notice" role="status" className="rounded-control bg-bg/80 px-5 py-3 text-lead text-warn">
              Sin señal del vivo · {state.mode === "replay" ? "mostrando la repetición y " : ""}reintentando
            </p>
          )}
        </div>

        {state.mode === "waiting" && booted && (
          <div className="absolute inset-0 flex items-center justify-center">
            {/* foco de luz sobre el QR, como en la pantalla del QR */}
            <div
              aria-hidden
              className="breathe absolute inset-0"
              style={{ background: "radial-gradient(ellipse 45% 55% at 50% 50%, color-mix(in srgb, var(--glow) 22%, transparent), transparent 70%)" /* design-lint: ok · el foco del QR, igual que /court/[id]/qr */ }}
            />
            <Qr svg={qrSvg} large />
          </div>
        )}
        {state.mode !== "waiting" && (
          <div className="absolute bottom-8 left-8 max-lg:bottom-4 max-lg:left-4">
            <Qr svg={qrSvg} large={false} />
          </div>
        )}

        {arrival && (
          <div key={arrival.key} className="rise absolute inset-x-0 bottom-10 flex justify-center">
            <ArrivalCard code={arrival.code} name={arrival.name} avatarUrl={arrival.avatarUrl} />
          </div>
        )}

        {state.mode === "live" && (
          <p className="absolute bottom-8 right-8 max-w-[420px] max-xl:bottom-24 max-xl:right-4 max-xl:max-w-[45%] max-xl:!text-body rounded-control bg-bg/80 px-4 py-2 text-right text-lead text-text-2">
            En vivo: solo posiciones y poses, no se guarda video.
          </p>
        )}

        {!fullscreen && !touched && (
          <button
            type="button"
            data-testid="tv-fullscreen"
            onClick={(e) => {
              e.stopPropagation();
              void enter();
            }}
            className="absolute right-8 top-28 min-h-11 max-lg:bottom-4 max-lg:right-4 max-lg:top-auto max-lg:!text-body max-lg:px-3 cursor-pointer rounded-control border border-line-strong bg-surface px-5 text-lead font-bold text-text"
          >
            Pantalla completa
          </button>
        )}
      </section>

      {state.mode === "waiting" && booted ? (
        <aside
          data-testid="tv-waiting-panel"
          aria-label="Marcador"
          className="flex min-h-80 w-full shrink-0 flex-col bg-surface lg:h-full lg:w-100"
        >
          <header className="border-b border-line px-6 py-4 text-lead font-bold">En espera</header>
          <div className="flex flex-1 flex-col items-center justify-center gap-4 px-8 text-center">
            <h2 className="num text-h2 font-extrabold uppercase">Sé el primero en el marcador</h2>
            <p className="text-lead text-text-2">Haz check-in y verás tu velocidad y tu lugar en el ranking aquí, mientras juegas.</p>
          </div>
        </aside>
      ) : (
        <div className="flex shrink-0 justify-center max-lg:h-220 lg:contents">
          <Scoreboard
            scene={booted ? scene : null}
            t={t}
            status={booted ? "live" : "loading"}
            joinUrl={joinUrl}
            avatarUrls={avatarUrls}
          />
        </div>
      )}
    </main>
  );
}
