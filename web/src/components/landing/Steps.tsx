const STEPS = [
  ["01", "Escanea", "El QR de la cancha y un video de cuerpo completo."],
  ["02", "Juega", "Juegas como siempre. Nosotros te vemos."],
  ["03", "Comparte", "Recibe tu resumen y mándalo a quien quieras."],
] as const;

export function Steps() {
  return (
    <section aria-labelledby="steps-title" className="py-12">
      <h2 id="steps-title" className="num text-h2 font-extrabold uppercase">
        Tres pasos
      </h2>
      <ol data-testid="landing-steps" className="mt-6 flex flex-col border-t border-line md:grid md:grid-cols-3 md:gap-8 md:border-t-0">
        {STEPS.map(([n, t, d]) => (
          <li key={n} className="flex flex-col gap-1 border-b border-line py-4 md:border-b-0 md:border-t md:pt-4">
            <span className="num text-lead font-bold text-accent">{n}</span>
            <span className="num text-h2 font-extrabold uppercase">{t}</span>
            <span className="text-body text-text-2">{d}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
