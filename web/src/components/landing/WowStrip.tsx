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
  const [reveal, court, summary] = wows(example);
  const figure = (w: Wow, height: string) => (
    <article key={w.id} className="flex flex-col gap-3">
      <div data-testid={w.id} className={`${height} overflow-hidden rounded-tile border border-line bg-surface`}>
        {w.node}
      </div>
      <h3 className="num text-title font-extrabold uppercase">{w.title}</h3>
      <p className="max-w-[48ch] text-body text-text-2">{w.text}</p>
    </article>
  );
  return (
    <section aria-labelledby="wows-title" className="flex flex-col gap-8 border-t border-line py-12">
      <h2 id="wows-title" className="num text-h2 font-extrabold uppercase">
        Así se ve tu partido
      </h2>
      <div className="grid gap-8 md:grid-cols-[1fr_1.3fr]">
        {figure(reveal, "h-120")}
        <div className="flex flex-col gap-8">
          {figure(court, "h-60")}
          {figure(summary, "h-60")}
        </div>
      </div>
      <p className="text-caption text-text-2">Pantallas reales del producto con datos de muestra · estimado por visión</p>
    </section>
  );
}
