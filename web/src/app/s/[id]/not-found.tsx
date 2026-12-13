import { AppShell, PageLayout } from "@/components/ui/AppShell";
import { Button } from "@/components/ui/Button";
import { AvatarStage } from "@/components/ui/AvatarStage";

export default function SummaryNotFound() {
  return (
    <AppShell alwaysNav>
      <PageLayout className="flex flex-1 flex-col items-center justify-center gap-6 py-12 text-center">
        <div data-testid="summary-error" className="flex max-w-[460px] flex-col items-center gap-4">
          <AvatarStage dribble={false} className="max-w-[220px] max-h-[36svh]" />
          <h1 className="num text-h1 font-extrabold uppercase">No encontramos esta sesión</h1>
          <p className="text-body text-text-2 md:text-lead">
            El enlace puede estar incompleto, o el resumen todavía se está preparando. Revisa el enlace e intenta otra vez en un momento.
          </p>
          <Button href="/" variant="ghost">Ir al inicio</Button>
        </div>
      </PageLayout>
    </AppShell>
  );
}
