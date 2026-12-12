import Link from "next/link";

/** Cierre de la vista pública: invita a quien no es el dueño a entrar a USports. */
export function DiscoverCta() {
  return (
    <section aria-label="Descubre USports" data-testid="summary-discover" className="mt-16 flex flex-col items-start gap-4 rounded-tile bg-surface p-6 md:flex-row md:items-center md:justify-between">
      <p className="max-w-[40ch] text-lead">Tu partido también puede verse así. Escanea el QR de tu cancha y juega.</p>
      <Link href="/" className="inline-flex min-h-12 items-center rounded-full bg-accent px-6 font-bold text-accent-ink">
        Descubre USports y juega
      </Link>
    </section>
  );
}
