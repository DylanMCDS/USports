import type { ReactNode } from "react";
import type { LandingExample } from "./fixtures";
import { WowCourt } from "./WowCourt";
import { WowReveal } from "./WowReveal";
import { WowSummary } from "./WowSummary";

type Wow = { id: string; title: string; text: string; node: ReactNode };

const wows = (ex: LandingExample): Wow[] => [
  { id: "wow-reveal", title: "Apareces como avatar", text: "Te escaneamos una vez y sales con tu playera, tu peinado y tu código de jugador.", node: <WowReveal spec={ex.spec} name={ex.name} playerCode={ex.playerCode} /> },
  { id: "wow-court", title: "Tu cancha, en 3D", text: "Todos los jugadores se mueven en una cancha virtual, con la velocidad de cada uno.", node: <WowCourt /> },
  { id: "wow-summary", title: "Tu resumen, listo para compartir", text: "Distancia, velocidad, saltos y mapa de calor, sin que toques el celular.", node: ex.metrics ? <WowSummary m={ex.metrics} /> : null },
];

export function WowStrip({ example }: { example: LandingExample }) {
  return (
    <section aria-labelledby="wows-title" className="flex flex-col gap-8 py-12">
      <h2 id="wows-title" className="num text-h2 font-extrabold uppercase">
        Así se ve tu partido
      </h2>
      <div className="grid gap-8 md:grid-cols-3">
        {wows(example).map((w) => (
          <article key={w.id} className="flex flex-col gap-3">
            <div data-testid={w.id} className="h-[460px] overflow-hidden rounded-tile border border-line bg-surface">
              {w.node}
            </div>
            <h3 className="num text-lead font-extrabold uppercase">{w.title}</h3>
            <p className="text-body text-text-2">{w.text}</p>
          </article>
        ))}
      </div>
      <p className="text-caption text-text-2">Pantallas reales del producto con datos de muestra · estimado por visión</p>
    </section>
  );
}
