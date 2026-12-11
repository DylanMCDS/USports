import { AppShell, PageLayout } from "@/components/ui/AppShell";
import { AvatarStage } from "@/components/ui/AvatarStage";
import { Button } from "@/components/ui/Button";

const STEPS = [
  ["01", "Escanea el QR de la cancha"],
  ["02", "Te encontramos: playera roja #23"],
  ["03", "Recibe tu resumen con distancia, velocidad y mapa de calor"],
] as const;

export default function Home() {
  return (
    <AppShell>
      <PageLayout className="flex flex-1 flex-col justify-center gap-8 py-6 md:grid md:grid-cols-[1.05fr_1fr] md:items-center md:gap-16 md:py-12">
        <div className="order-2 flex flex-col gap-6 md:order-1">
          <h1 className="num rise text-h1 font-extrabold uppercase md:text-mega">
            Tu cancha.
            <br />
            Tu <span className="text-accent">avatar.</span>
            <br />
            Tus números.
          </h1>
          <p className="rise max-w-[44ch] text-lead text-text-2" style={{ animationDelay: "120ms" }}>
            Juegas como siempre. Nosotros te vemos, te convertimos en avatar y te mandamos el partido en números.
          </p>
          <div className="rise flex flex-col gap-3 sm:flex-row" style={{ animationDelay: "220ms" }}>
            <Button href="/demo" size="lg" full className="sm:w-auto">
              Probar demo
            </Button>
          </div>
          <ol className="rise mt-4 flex flex-col border-t border-line" style={{ animationDelay: "320ms" }}>
            {STEPS.map(([n, t]) => (
              <li key={n} className="flex items-baseline gap-4 border-b border-line py-3">
                <span className="num w-8 text-lead font-bold text-text-2">{n}</span>
                <span className="text-body text-text">{t}</span>
              </li>
            ))}
          </ol>
        </div>
        <div className="order-1 md:order-2">
          <AvatarStage />
        </div>
      </PageLayout>
    </AppShell>
  );
}
