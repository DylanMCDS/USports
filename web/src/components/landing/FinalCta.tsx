import { Button } from "@/components/ui/Button";
import { EXAMPLE_HREF } from "./links";

export function FinalCta() {
  return (
    <section className="flex flex-col gap-6 border-t border-line py-12">
      <h2 className="num text-h2 font-extrabold md:text-h1 uppercase">Juegas como siempre.</h2>
      <div className="flex flex-col gap-3 sm:flex-row">
        <Button href="/demo" size="lg" full className="sm:w-auto">
          Probar la demo
        </Button>
        <Button href={EXAMPLE_HREF} variant="ghost" size="lg" full className="sm:w-auto">
          Usar ejemplo
        </Button>
      </div>
    </section>
  );
}
