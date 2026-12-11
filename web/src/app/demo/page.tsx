import { AppShell, PageLayout } from "@/components/ui/AppShell";
import { Button } from "@/components/ui/Button";

// Provisional mientras se termina el flujo completo de demo (CS-013), que reemplaza este archivo.
const ITEMS = [
  {
    title: "Tu resumen tipo Strava",
    body: "Distancia, velocidad, mapa de calor, insignias y tu avatar 3D celebrando.",
    href: "/s/demo?fixture=1",
    cta: "Ver resumen",
  },
  {
    title: "Cancha en vivo",
    body: "El video con el jugador resaltado, su velocidad y su rastro en la cancha.",
    href: "/court/demo/live?fixture=1",
    cta: "Ver tracking",
  },
  {
    title: "Tu avatar",
    body: "El avatar 3D generado a partir de la ropa que traes puesta.",
    href: "/avatar-lab",
    cta: "Ver avatares",
  },
] as const;

export default function DemoPage() {
  return (
    <AppShell>
      <PageLayout className="flex flex-col gap-8 py-8 md:py-14">
        <header className="flex flex-col gap-3">
          <h1 className="num text-h1 font-extrabold uppercase md:text-mega">Prueba USports</h1>
          <p className="max-w-[52ch] text-lead text-text-2">
            Recorre la experiencia con un partido de ejemplo. Muy pronto podrás subir tu foto y tu video aquí mismo.
          </p>
        </header>
        <ul className="grid gap-4 md:grid-cols-3">
          {ITEMS.map((it) => (
            <li key={it.href} className="flex flex-col gap-4 rounded-2xl border border-line bg-surface p-6">
              <h2 className="num text-h3 font-bold uppercase">{it.title}</h2>
              <p className="flex-1 text-body text-text-2">{it.body}</p>
              <Button href={it.href} full>
                {it.cta}
              </Button>
            </li>
          ))}
        </ul>
      </PageLayout>
    </AppShell>
  );
}
