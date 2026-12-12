import Link from "next/link";
import type { ReactNode } from "react";
import { AppShell, PageLayout } from "@/components/ui/AppShell";
import { CourtSvg } from "@/components/ui/CourtSvg";
import { StatTile } from "@/components/ui/StatTile";
import { DiscoverCta } from "./public";
import { AvatarHero } from "./AvatarHero";
import { BadgeIcon } from "./badgeIcons";
import { fmtDuration, publicUrl, type SummaryData, type UnconfirmedData } from "./data";
import { IntensityChart } from "./IntensityChart";
import { ReelPlayer, ReelSeekProvider } from "./ReelPlayer";
import { ShareActions } from "./ShareActions";

function Section({ title, hint, children, className, ...rest }: { title: string; hint?: string; children: ReactNode; className?: string; "data-testid"?: string }) {
  return (
    <section data-testid={rest["data-testid"]} className={className}>
      <h2 className="num mb-4 text-title font-extrabold uppercase">{title}</h2>
      {hint && <p className="-mt-2 mb-4 text-body text-text-2">{hint}</p>}
      {children}
    </section>
  );
}

type Measured = number | null | undefined;

const DASH = "—";
const NOT_MEASURED = "no medido";

/** «No medido» (null) se muestra como «—» y sin unidad; un 0 medido sigue siendo 0. */
export function statValue(v: Measured, unit?: string, _decimals = 0): { value: number | string; unit: string | undefined } {
  return v == null ? { value: DASH, unit: undefined } : { value: v, unit };
}
export function jumpNote(cm: Measured): string | undefined {
  return cm == null ? undefined : `mejor ${Math.round(cm)} cm`;
}
export function shareStats(m: { distance_m: number; top_speed_kmh: Measured; jumps: Measured }) {
  return {
    distanceKm: (m.distance_m / 1000).toFixed(1),
    topSpeed: m.top_speed_kmh == null ? DASH : m.top_speed_kmh.toFixed(1),
    jumps: m.jumps == null ? DASH : String(m.jumps),
  };
}

/** Un número con su fuente: tooltip al pasar el ratón o enfocar (teclado y táctil). */
function Source({ id, source, className, children }: { id: string; source: string; className?: string; children: ReactNode }) {
  const tipId = `src-${id}`;
  return (
    <div data-testid={`stat-${id}`} tabIndex={0} aria-describedby={tipId} className={`group relative rounded-tile focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent ${className ?? ""}`}>
      {children}
      <span id={tipId} role="tooltip" className="pointer-events-none absolute inset-x-2 bottom-full z-10 mb-2 hidden rounded-tile bg-surface-2 p-3 text-caption text-text shadow-lg group-hover:block group-focus-within:block">
        Fuente: {source}
      </span>
    </div>
  );
}

/** Sesión lista pero sin confirmar al jugador: nada de números, solo el vacío honesto y cómo volver a intentarlo. */
export function UnconfirmedView({ data }: { data: UnconfirmedData }) {
  return (
    <AppShell playerCode={data.player.playerCode ?? undefined} alwaysNav>
      <PageLayout className="pb-16">
        <section data-testid="summary-unconfirmed" className="grid items-center gap-8 pt-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <AvatarHero name={data.player.displayName} />
          <div className="flex flex-col gap-5">
            <h1 className="num text-h1 font-extrabold uppercase md:text-hero">No pudimos confirmar que eras tú</h1>
            <p className="max-w-[48ch] text-lead text-text-2">
              Preferimos no inventar tus números. Vuelve a jugar con la cámara viendo toda la cancha y tu playera a la vista, y lo intentamos de nuevo.
            </p>
            <Link href="/" className="inline-flex min-h-12 w-fit items-center rounded-full bg-accent px-6 font-bold text-accent-ink">
              Volver a jugar
            </Link>
          </div>
        </section>
      </PageLayout>
    </AppShell>
  );
}

export function SummaryView({ data, fixture, render3d, isPublic = false }: { data: SummaryData; fixture?: boolean; render3d?: ReactNode; isPublic?: boolean }) {
  const { metrics: m, recap, highlights, player } = data;
  const time = fmtDuration(m.on_court_s);
  const reelPath = highlights.find((h) => h.reel_path)?.reel_path;
  // con la fixture no hay Storage: se usa el clip de ejemplo para que el reel sea reproducible
  const reel = fixture && reelPath ? "/demo/fixture-court.webm" : publicUrl("highlights", reelPath);
  const zones = [
    ["Pintura", m.zones.paint],
    ["Media distancia", m.zones.midrange],
    ["Triples", m.zones.three],
  ] as const;

  return (
    <AppShell playerCode={player.playerCode ?? undefined} alwaysNav>
      <PageLayout className="pb-16">
        <ReelSeekProvider>
        {/* Hero: avatar celebrating + title + the one number that matters */}
        <section className="grid items-center gap-6 pt-6 md:gap-12 md:pt-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <AvatarHero avatarUrl={publicUrl("avatars", player.avatarPngPath)} name={player.displayName} render3d={render3d} />
          <div className="flex flex-col gap-6">
            <div className="flex flex-col gap-3">
              <p className="text-body font-bold text-accent">{player.displayName}</p>
              <h1 className="num text-h1 font-extrabold uppercase md:text-hero">{recap.title}</h1>
              <p className="max-w-[48ch] text-lead text-text">{recap.headline}</p>
              {data.match?.confirmed && data.match.reason && (
                <p data-testid="match-reason" className="text-body text-text-2">{data.match.reason}</p>
              )}
            </div>
            <ShareActions id={data.id} title={recap.title} fixture={fixture} />
          </div>
        </section>

        {/* Stats: one lead figure, four supporting */}
        <section data-testid="summary-stats" aria-label="Tus números" className="mt-12 grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-[1.5fr_1fr_1fr_1fr_1fr]">
          <Source id="distance" source="posición proyectada en la cancha, 10 fps" className="col-span-2 md:col-span-4 lg:col-span-1">
            <StatTile className="h-full" size="lg" label="Distancia" value={m.distance_m / 1000} decimals={1} unit="km" note="estimado por visión" />
          </Source>
          <Source id="top-speed" source="velocidad entre posiciones proyectadas, suavizada">
            <StatTile className="h-full" label="Vel. máxima" decimals={1} note={m.top_speed_kmh == null ? NOT_MEASURED : undefined} {...statValue(m.top_speed_kmh, "km/h")} />
          </Source>
          <Source id="jumps" source="ascenso de la cadera en el video; es orientativo">
            <StatTile className="h-full" label="Saltos" note={m.jumps == null ? NOT_MEASURED : jumpNote(m.max_jump_cm)} {...statValue(m.jumps)} />
          </Source>
          <Source id="sprints" source="más de 18 km/h durante al menos 1 s">
            <StatTile className="h-full" label="Sprints" value={m.sprints} />
          </Source>
          <Source id="on-court" source="tiempo con el jugador dentro de la cancha">
            <StatTile className="h-full" label="En cancha" value={time.value} unit={time.unit} note={`de ${fmtDuration(m.duration_s).value} ${fmtDuration(m.duration_s).unit} grabados`} />
          </Source>
        </section>

        <div className="mt-12 grid gap-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-16">
          <Section title="Dónde jugaste" data-testid="summary-heatmap">
            <div className="rounded-tile bg-surface p-4">
              <CourtSvg heat={{ cells: m.heatmap.values, cols: 14, rows: 8 }} title="Mapa de calor de tu sesión en media cancha" />
            </div>
            <dl className="mt-4 grid grid-cols-3 gap-3">
              {zones.map(([label, v]) => (
                <div key={label}>
                  <dt className="text-caption text-text-2">{label}</dt>
                  <dd className="num text-h2 font-extrabold">
                    {Math.round(v * 100)}<span className="font-body text-lead font-medium text-text-2">%</span>
                  </dd>
                </div>
              ))}
            </dl>
          </Section>

          {!isPublic && (
            <Section title="Tu intensidad">
              <div className="rounded-tile bg-surface p-4 md:p-6">
                <IntensityChart series={m.intensity_series} highlights={highlights} />
              </div>
            </Section>
          )}
        </div>

        <div className="mt-12 grid gap-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-16">
          <Section title="Tu reel">
            <ReelPlayer src={reel} />
          </Section>

          <div className="flex flex-col gap-12">
            <Section title="Lo que ganaste" data-testid="summary-badges">
              <ul className="flex flex-wrap gap-3">
                {recap.badges.map((b) => (
                  <li key={b.id} className="inline-flex min-h-12 items-center gap-3 rounded-full border border-line-strong bg-surface py-2 pl-3 pr-5 font-bold">
                    <span className="flex h-8 w-8 items-center justify-center rounded-full bg-accent text-accent-ink"><BadgeIcon slug={b.emoji_free_icon} /></span>
                    {b.label}
                  </li>
                ))}
              </ul>
              <ul className="mt-6 flex flex-col gap-3 text-body text-text-2">
                {recap.bullets.map((b) => <li key={b}>{b}</li>)}
              </ul>
            </Section>

            {!isPublic && (
              <Section title="Consejo del coach" data-testid="summary-coach-tip">
                <p className="max-w-[44ch] text-lead">{recap.coach_tip}</p>
              </Section>
            )}
          </div>
        </div>

        <p className="mt-16 max-w-[60ch] text-caption text-text-2">
          Métricas estimadas por visión. La distancia y la velocidad pueden variar cerca de un 10 %.
        </p>
        {isPublic && <DiscoverCta />}
        </ReelSeekProvider>
      </PageLayout>
    </AppShell>
  );
}
