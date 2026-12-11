"use client";

import { useEffect, useState, type ReactNode } from "react";
import { AppShell, NavBar, PageHeader, PageLayout } from "@/components/ui/AppShell";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { CourtPath, CourtPoints, CourtSvg } from "@/components/ui/CourtSvg";
import { ProgressRing } from "@/components/ui/ProgressRing";
import { Sheet } from "@/components/ui/Sheet";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatTile } from "@/components/ui/StatTile";
import { StepHeader } from "@/components/ui/StepHeader";
import { ToastView, useToast } from "@/components/ui/Toast";

function Section({ id, title, note, children }: { id: string; title: string; note?: string; children: ReactNode }) {
  return (
    <section data-testid={`kit-${id}`} className="flex flex-col gap-6 border-t border-line py-12">
      <div className="flex flex-col gap-1">
        <h2 className="num text-h2 font-extrabold uppercase">{title}</h2>
        {note && <p className="max-w-[60ch] text-body text-text-2">{note}</p>}
      </div>
      {children}
    </section>
  );
}

const Cap = ({ children }: { children: ReactNode }) => <p className="mb-3 text-caption font-medium text-text-2">{children}</p>;

const SWATCHES: [string, string, string][] = [
  ["--bg", "#0B0D10", "Página"],
  ["--surface", "#15181D", "Contenedor"],
  ["--line", "#262B33", "Líneas"],
  ["--text", "#F4F1EA", "Texto"],
  ["--text-2", "#9BA1A9", "Texto secundario"],
  ["--accent", "#FF5A1F", "Acción y marca"],
  ["--glow", "#FFD7A8", "Reflector"],
  ["--ok", "#3DDC84", "Estado: bien"],
  ["--warn", "#FFC53D", "Estado: atención"],
  ["--bad", "#FF4D5E", "Estado: error"],
];

const TYPE: [string, string, string][] = [
  ["text-mega", "96", "Número héroe"],
  ["text-hero", "67", "Título héroe"],
  ["text-h1", "50", "Título"],
  ["text-h2", "38", "Sección"],
  ["text-title", "28", "Subtítulo"],
  ["text-lead", "21", "Destacado"],
];

// 8 rows (row 0 = baseline) x 14 cols, a plausible scoring hot spot near the basket and the right wing.
const HEAT = Array.from({ length: 8 * 14 }, (_, i) => {
  const r = Math.floor(i / 14), c = i % 14;
  const a = Math.exp(-(((r - 1) ** 2) / 3 + ((c - 6.5) ** 2) / 10));
  const b = 0.7 * Math.exp(-(((r - 4) ** 2) / 4 + ((c - 11) ** 2) / 4));
  return Math.min(1, a + b);
});

export function KitDemo() {
  const [speed, setSpeed] = useState(14.2);
  useEffect(() => {
    const t = setInterval(() => setSpeed((v) => Math.max(6, Math.min(24, +(v + (Math.random() - 0.5) * 6).toFixed(1)))), 1800);
    return () => clearInterval(t);
  }, []);
  const [sheet, setSheet] = useState(false);
  const [step, setStep] = useState(2);
  const toast = useToast();

  return (
    <AppShell alwaysNav playerCode="#23">
      <PageLayout className="pb-24">
        <PageHeader title="Kit Night Court" subtitle="Cada componente en sus estados. Una cancha de noche, un reflector, un solo acento." />

        <Section id="tokens" title="Tokens" note="Color, tipografía y escala de la dirección de diseño.">
          <ul className="flex flex-col">
            {SWATCHES.map(([v, hex, job]) => (
              <li key={v} className="flex items-center gap-4 border-b border-line py-2">
                <span className="h-8 w-8 shrink-0 rounded-control border border-line" style={{ background: `var(${v})` }} />
                <span className="num w-24 text-lead font-bold">{hex}</span>
                <span className="flex-1 text-body text-text">{job}</span>
                <code className="hidden text-caption text-text-2 sm:block">{v}</code>
              </li>
            ))}
          </ul>
          <ul className="flex flex-col">
            {TYPE.map(([cls, px, job]) => (
              <li key={cls} className="flex items-baseline justify-between gap-4 border-b border-line py-2">
                <span className={`num font-extrabold uppercase ${cls}`}>Cancha 2.4</span>
                <span className="text-right text-caption text-text-2">{px} px · {job}</span>
              </li>
            ))}
            <li className="py-3 text-body text-text">Manrope 16 / 1.5. Cuerpo claro, legible de noche y al sol.</li>
          </ul>
        </Section>

        <Section id="button" title="Botón" note="Primario para la acción de la pantalla, fantasma para lo demás. Mínimo 48 px de alto.">
          <div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap">
            <Button>Probar demo</Button>
            <Button variant="ghost">Volver a intentar</Button>
            <Button loading data-testid="kit-button-loading">Analizando</Button>
            <Button disabled data-testid="kit-button-disabled">Sin conexión</Button>
            <Button size="lg">Entrar a la cancha</Button>
            <Button variant="danger">Borrar video</Button>
            <Button variant="ghost" icon aria-label="Ajustes">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden><path d="M4 7h10M18 7h2M4 17h2M10 17h10" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /><circle cx="16" cy="7" r="2" stroke="currentColor" strokeWidth="2" /><circle cx="8" cy="17" r="2" stroke="currentColor" strokeWidth="2" /></svg>
            </Button>
            <Button href="/demo" variant="ghost">Enlace al demo</Button>
            <Button href="/demo" loading>Enlace cargando</Button>
            <Button href="/demo" disabled>Enlace apagado</Button>
          </div>
          <Button full>Continuar</Button>
        </Section>

        <Section id="stat-tile" title="Estadística" note="Número tabular grande, unidad pequeña y cambio. Cuenta hacia arriba una vez al entrar.">
          <div className="grid gap-4 md:grid-cols-[1.4fr_1fr_1fr] md:[&>*:last-child]:col-span-1">
            <StatTile data-testid="kit-stat-km" size="lg" label="Corriste" value={2.4} decimals={1} unit="km" delta={{ value: "+0.3 km", dir: "up" }} note="estimado por visión" />
            <StatTile label="Velocidad máxima" value={18.7} decimals={1} unit="km/h" delta={{ value: "-0.4", dir: "down" }} />
            <StatTile label="Sprints" value={34} delta={{ value: "igual", dir: "flat" }} />
            <StatTile live label="Velocidad en vivo" value={speed} decimals={1} unit="km/h" note="se actualiza cada pocos segundos" />
          </div>
        </Section>

        <Section id="progress-ring" title="Anillo de progreso" note="El progreso es un anillo, nunca una barra. Sin valor, gira.">
          <div className="flex flex-wrap items-center gap-8">
            <ProgressRing label="Subiendo video" value={0} size={96} />
            <ProgressRing label="Analizando partido" value={64} size={128}>
              <span className="num text-h2 font-extrabold">64<span className="text-body font-medium text-text-2">%</span></span>
            </ProgressRing>
            <ProgressRing label="Listo" value={100} size={96}>
              <svg width="32" height="32" viewBox="0 0 24 24" fill="none" aria-hidden><path d="M5 12.5l4.5 4.5L19 7" stroke="var(--text)" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </ProgressRing>
            <ProgressRing label="Buscándote en la cancha" size={96} />
          </div>
        </Section>

        <Section id="step-header" title="Encabezado de paso" note="Atrás y puntos de paso. En 390 px reemplaza a la barra superior.">
          <div className="max-w-[390px] rounded-tile bg-surface px-3">
            <StepHeader step={step} total={4} title="Tu playera" onBack={() => setStep((s) => Math.max(1, s - 1))} right={<Button variant="ghost" className="!min-h-11 !px-3">Saltar</Button>} />
          </div>
          <div className="flex gap-3">
            <Button variant="ghost" onClick={() => setStep((s) => Math.max(1, s - 1))}>Anterior</Button>
            <Button variant="ghost" onClick={() => setStep((s) => Math.min(4, s + 1))}>Siguiente</Button>
          </div>
        </Section>

        <Section id="sheet" title="Hoja" note="Sube desde abajo, se arrastra para cerrar, atrapa el foco y respeta Esc.">
          <div>
            <Button variant="ghost" onClick={() => setSheet(true)}>Abrir hoja</Button>
          </div>
          <Sheet
            open={sheet}
            onClose={() => setSheet(false)}
            title="Ajusta las esquinas"
            footer={<Button full onClick={() => setSheet(false)}>Listo, seguir</Button>}
          >
            <p className="text-body text-text-2">Arrastra cada punto hasta una esquina de la cancha para que podamos medir tus metros.</p>
          </Sheet>
        </Section>

        <Section id="toast" title="Aviso" note="Breve, anuncia con aria-live y se va solo.">
          <div className="flex flex-col gap-3">
            <ToastView tone="ok" message="Guardamos tu avatar" />
            <ToastView tone="warn" message="Poca luz: te vemos peor" actionLabel="Ver tips" />
            <ToastView tone="bad" message="No pudimos subir el video" onDismiss={() => {}} />
          </div>
          <div>
            <Button variant="ghost" onClick={() => toast({ tone: "ok", message: "Listo, copiamos tu enlace" })}>Mostrar aviso</Button>
          </div>
        </Section>

        <Section id="badge" title="Insignia" note="El color solo cuenta el estado de un dato.">
          <div className="flex flex-wrap gap-3">
            <Badge>Pendiente</Badge>
            <Badge tone="ok">Te vemos</Badge>
            <Badge tone="warn">Poca luz</Badge>
            <Badge tone="bad">Sin señal</Badge>
            <Badge tone="accent" solid>#23</Badge>
            <Badge tone="ok" solid>Listo</Badge>
            <Badge tone="warn" solid>Revisar</Badge>
            <Badge tone="bad" solid>Error</Badge>
          </div>
        </Section>

        <Section id="skeleton" title="Esqueleto" note="Misma forma que el contenido; el brillo se apaga con movimiento reducido.">
          <div className="grid max-w-[640px] gap-4 sm:grid-cols-[1fr_2fr]">
            <Skeleton shape="tile" />
            <div className="flex flex-col justify-center gap-3">
              <Skeleton className="h-6 w-2/3" />
              <Skeleton className="w-full" />
              <Skeleton className="w-4/5" />
            </div>
          </div>
        </Section>

        <Section id="app-shell" title="Estructura de pantalla" note="Barra con marca y código de jugador (desde 768 px), encabezado de paso y un botón fijo abajo.">
          <div className="grid gap-6 md:grid-cols-2">
            <div className="max-w-[390px]">
              <Cap>390 px · flujo</Cap>
              <AppShell contained noNav header={<StepHeader step={1} total={3} title="Check-in" backHref="/kit" />} action={<Button full>Tomar foto</Button>}>
                <div className="flex flex-1 flex-col gap-3 px-4 pt-4">
                  <PageHeader level={2} title="Ponte de cuerpo entero" className="!pt-0" />
                  <Skeleton shape="tile" className="h-56" />
                </div>
              </AppShell>
            </div>
            <div className="md:col-span-2">
              <Cap>Mapa + panel de 400 px (desde 1024 px)</Cap>
              <AppShell contained noNav className="!h-auto" aside={<StatTile live label="Velocidad en vivo" value={speed} decimals={1} unit="km/h" note="estimado por visión" />}>
                <div className="mx-auto w-full max-w-[420px] p-4"><CourtSvg title="Cancha en vivo"><CourtPath points={[[2, 3], [5, 6], [8, 5], [11, 9], [9, 12]]} /><CourtPoints points={[{ x: 9, y: 12, r: 0.45 }]} /></CourtSvg></div>
              </AppShell>
            </div>
            <div>
              <Cap>Barra superior</Cap>
              <div className="overflow-hidden rounded-tile border border-line">
                <NavBar responsive={false} playerCode="#23" />
              </div>
            </div>
          </div>
        </Section>

        <Section id="court-svg" title="Cancha FIBA" note="Media cancha y cancha completa, en metros reales. Sirve de base para mapa de calor, zonas y tiros.">
          <div className="grid items-start gap-6 md:grid-cols-[1fr_1fr_0.7fr]">
            <div>
              <Cap>Reposo</Cap>
              <CourtSvg title="Media cancha" />
            </div>
            <div>
              <Cap>Zonas por intensidad</Cap>
              <CourtSvg title="Zonas de la cancha" zones={{ paint: 0.9, mid: 0.45, three: 0.2 }} />
            </div>
            <div>
              <Cap>Con brillo</Cap>
              <CourtSvg title="Cancha con brillo" glow>
                <CourtPoints points={[[4.8, 7.5], [7, 6], [7.2, 9.2], [4, 4], [3.6, 11.2], [9.8, 7.5]].map(([x, y], i) => ({ x, y, t: 0.55 + i * 0.07 }))} />
              </CourtSvg>
            </div>
          </div>
          <div className="grid items-start gap-6 md:grid-cols-2">
            <div>
              <Cap>Celdas de calor 14 x 8 (fila 0 en la línea de fondo)</Cap>
              <CourtSvg title="Mapa de calor" heat={{ cells: HEAT }} />
            </div>
          </div>
          <div className="max-w-[260px]">
            <Cap>Cancha completa</Cap>
            <CourtSvg variant="full" title="Cancha completa" />
          </div>
        </Section>
      </PageLayout>
    </AppShell>
  );
}
