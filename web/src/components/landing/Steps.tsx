const STEPS = [
  ["01", "Escanea", "El QR de la cancha y un video de cuerpo completo."],
  ["02", "Juega", "Entra a la cancha y no cambies nada: la cámara te sigue."],
  ["03", "Comparte", "Recibe tu resumen y mándalo a quien quieras."],
] as const;

export function Steps() {
  return (
    <section aria-labelledby="steps-title" className="py-12">
      <h2 id="steps-title" className="num text-h2 font-extrabold uppercase">
        Tres pasos
      </h2>
      <ol data-testid="landing-steps" className="mt-6 flex flex-col gap-6 md:flex-row md:gap-12">
        {STEPS.map(([n, t, d]) => (
          <li key={n} className="flex flex-1 flex-col gap-1">
            <span className="num text-h2 font-extrabold uppercase">
              <span className="mr-3 text-lead font-bold text-accent">{n}</span>
              {t}
            </span>
            <span className="max-w-[32ch] text-body text-text-2">{d}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
