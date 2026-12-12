import { Button } from "@/components/ui/Button";
import { StatTile } from "@/components/ui/StatTile";
import { HeroStage } from "./HeroStage";
import type { LandingExample } from "./fixtures";
import { EXAMPLE_HREF } from "./links";

export function Hero({ example }: { example: LandingExample }) {
  const m = example.metrics;
  return (
    <section className="grid gap-8 py-6 md:grid-cols-[1.05fr_1fr] md:items-center md:gap-16 md:py-12">
      <div className="order-2 flex flex-col gap-6 md:order-1">
        <h1 className="num rise text-h1 font-extrabold uppercase md:text-hero">
          Tu cancha.
          <br />
          Tu <span className="text-accent">avatar.</span>
          <br />
          Tus números.
        </h1>
        <p data-testid="landing-idea" className="rise max-w-[44ch] text-lead text-text-2" style={{ animationDelay: "120ms" }}>
          Juegas como siempre. Una cámara te ve, te convierte en avatar y te manda el partido en números.
        </p>
        <div className="rise flex flex-col gap-3 sm:flex-row" style={{ animationDelay: "220ms" }}>
          <Button href="/demo" size="lg" full className="sm:w-auto">
            Probar demo
          </Button>
          <Button href={EXAMPLE_HREF} variant="ghost" size="lg" full className="sm:w-auto">
            Usar ejemplo
          </Button>
        </div>
      </div>
      <div className="order-1 md:order-2">
        <HeroStage spec={example.spec} />
        {m && (
          <>
            <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-3" data-testid="hero-numbers">
              <StatTile data-testid="stat-tile" label="Distancia" value={m.distance_m / 1000} decimals={1} unit="km" />
              <StatTile data-testid="stat-tile" label="Vel. máx." value={m.top_speed_kmh} decimals={1} unit="km/h" />
              <StatTile data-testid="stat-tile" className="max-sm:hidden" label="Saltos" value={m.jumps} />
            </div>
            <p className="mt-2 text-caption text-text-2">Ejemplo con datos de muestra · estimado por visión</p>
          </>
        )}
      </div>
    </section>
  );
}
