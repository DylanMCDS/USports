import { Button } from "@/components/ui/Button";
import { HeroStage } from "./HeroStage";
import { shareStats } from "@/components/summary/SummaryView";
import type { LandingExample } from "./fixtures";
import { EXAMPLE_HREF } from "./links";

export function Hero({ example }: { example: LandingExample }) {
  const m = example.metrics;
  return (
    <section className="grid gap-6 py-6 md:grid-cols-[minmax(0,1fr)_650px] md:items-center md:gap-12 md:py-8">
      <div className="flex flex-col gap-6">
        <h1 className="num rise text-h1 font-extrabold uppercase">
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
      <HeroStage spec={example.spec}>
        {m && (
          <div data-testid="hero-numbers" className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
            <p className="num flex items-baseline gap-2 text-h1 font-extrabold text-text">
              {(m.distance_m / 1000).toFixed(1)}
              <span className="font-body text-lead font-medium text-text-2">km</span>
            </p>
            <p className="text-body text-text-2">
              <span className="num font-extrabold text-text">{shareStats(m).topSpeed}</span> km/h máx. ·{" "}
              <span className="num font-extrabold text-text">{shareStats(m).jumps}</span> saltos
            </p>
            <p className="w-full text-caption text-text-2">Ejemplo con datos de muestra · estimado por visión</p>
          </div>
        )}
      </HeroStage>
    </section>
  );
}
