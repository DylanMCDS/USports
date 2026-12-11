/** Falla en tiempo de ejecución si un módulo de servidor se importa desde el navegador. */
export function assertServer(): void {
  if (typeof window !== "undefined") {
    throw new Error("Este módulo es solo de servidor y no puede usarse en el navegador.");
  }
}
