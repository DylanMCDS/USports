"use client";
/**
 * Pantalla de la cancha (CS-029): al llegar un `avatar_ready` muestra al jugador unos segundos y regresa.
 * Va encima de lo que ya esté en pantalla (el QR aquí, la TV en CS-026); sin llegadas no pinta nada.
 * `qr` se muestra en una esquina durante la celebración para que el siguiente pueda escanear.
 */
import dynamic from "next/dynamic";
import { useEffect, useReducer, useState, useSyncExternalStore, type ReactNode } from "react";
import { avatarPublicUrl, rpcCourtEvents, subscribeCourtEvents, type FetchCourtEvents } from "@/lib/court-events";
import { sinceNow } from "./baseline";
import { advance, EMPTY_QUEUE, enqueue, type Arrival, type Queue } from "./queue";

const AvatarReveal = dynamic(() => import("@/components/avatar/AvatarReveal"), {
  ssr: false,
  loading: () => <div className="skeleton h-full w-full" />,
});

export const PREVIEW_MS = 6000;

type Action = { type: "arrived"; arrival: Arrival } | { type: "done" };
const reducer = (q: Queue, a: Action) => (a.type === "arrived" ? enqueue(q, a.arrival) : advance(q));

function useReducedMotion() {
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
      mq.addEventListener("change", cb);
      return () => mq.removeEventListener("change", cb);
    },
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    () => false,
  );
}

/** Imagen final con reduced motion; si el PNG no carga, el avatar 3D quieto. */
function FinalImage({ arrival }: { arrival: Arrival }) {
  const [broken, setBroken] = useState(false);
  if (broken) return <AvatarReveal spec={arrival.avatar_spec} name="" />;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- PNG público de Storage, sin optimizador
    <img
      data-testid="arrival-image"
      src={avatarPublicUrl(arrival.avatar_png_path)}
      alt=""
      onError={() => setBroken(true)}
      className="h-full w-full object-contain"
    />
  );
}

function Preview({ arrival, qr }: { arrival: Arrival; qr?: ReactNode }) {
  const reduced = useReducedMotion();
  return (
    <div
      data-testid="arrival-preview"
      data-player-code={arrival.player_code}
      role="status"
      className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 overflow-hidden bg-bg px-6 pb-36 pt-8 text-center landscape:flex-row landscape:gap-12 landscape:pb-8"
    >
      {/* design-lint: ok — foco deliberado bajo el avatar (token --glow) */}
      <div
        aria-hidden
        className="absolute inset-0"
        style={{
          background:
            /* design-lint: ok */ "radial-gradient(ellipse 45% 70% at 50% 42%, color-mix(in srgb, var(--glow) 26%, transparent), transparent 70%)",
        }}
      />
      {/* design-lint: ok — máscara que funde los bordes del canvas 3D */}
      <div className={`relative h-[52dvh] w-full ${reduced ? "portrait:mx-auto portrait:aspect-square portrait:h-auto portrait:w-[min(100%,52dvh)]" : ""} landscape:h-[86dvh] landscape:w-[48vw] [mask-composite:intersect] [mask-image:linear-gradient(90deg,transparent,black_16%,black_84%,transparent),linear-gradient(180deg,transparent,black_10%,black_85%,transparent)] [&_button]:hidden`}>{/* design-lint: ok */}
        {reduced ? (
          <FinalImage arrival={arrival} />
        ) : (
          // Sin nombre ni código dentro del revelado: aquí van a escala de TV.
          <AvatarReveal spec={arrival.avatar_spec} name="" />
        )}
      </div>
      <div className="rise relative flex flex-col items-center gap-2 landscape:items-start landscape:text-left">
        <p className="text-title font-bold lg:text-h2 2xl:text-hero">¡Ya estás en la cancha!</p>
        <p data-testid="arrival-code" className="num text-hero font-extrabold leading-none text-glow landscape:text-mega">
          {arrival.player_code}
        </p>
        <p data-testid="arrival-alias" className="line-clamp-1 max-w-full break-all text-h1 text-text-2">
          {arrival.alias.trim() || "Nuevo jugador"}
        </p>
      </div>
      {qr && (
        <div data-testid="arrival-qr" className="absolute bottom-4 right-4 w-[clamp(96px,11vw,200px)] rounded-control bg-text p-2">
          {qr}
        </div>
      )}
    </div>
  );
}

export default function ArrivalsQueue({
  courtId,
  qr,
  fetchEvents = rpcCourtEvents,
}: {
  courtId: string;
  qr?: ReactNode;
  fetchEvents?: FetchCourtEvents;
}) {
  const [queue, dispatch] = useReducer(reducer, EMPTY_QUEUE);
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    const fresh = sinceNow(fetchEvents);
    return subscribeCourtEvents(
      courtId,
      (e) => {
        if (e.kind === "avatar_ready") dispatch({ type: "arrived", arrival: e });
      },
      {
        fetchEvents: async (id, after) => {
          const rows = await fresh(id, after);
          setOffline(false);
          return rows;
        },
        onError: () => setOffline(true),
      },
    );
  }, [courtId, fetchEvents]);

  const code = queue.current?.player_code;
  useEffect(() => {
    if (!code) return;
    const t = setTimeout(() => dispatch({ type: "done" }), PREVIEW_MS);
    return () => clearTimeout(t);
  }, [code]);

  return (
    <>
      {queue.current && <Preview key={queue.current.player_code} arrival={queue.current} qr={qr} />}
      {offline && (
        <p
          data-testid="arrivals-offline"
          // Con la celebración en pantalla deja libre la esquina del QR.
          className={`fixed inset-x-0 bottom-2 z-[60] px-4 text-center text-lead text-text-2 ${queue.current && qr ? "pr-[calc(clamp(96px,11vw,200px)+32px)]" : ""}`}
        >
          Sin conexión con la cancha, reintentando…
        </p>
      )}
    </>
  );
}
