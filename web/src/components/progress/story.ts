/** Etapas del pipeline contadas como historia, en voz del jugador. */
const STORY: Record<string, string> = {
  download: "Preparando tu video…",
  track: "Buscándote en la cancha…",
  identify: "Buscándote en la cancha…",
  metrics: "Midiendo tu velocidad…",
  scene: "Armando tu cancha virtual…",
  highlights: "Armando tus mejores jugadas…",
  recap: "Escribiendo tu resumen…",
  upload: "Escribiendo tu resumen…",
};

export const DEFAULT_STORY = "Preparando el análisis…";

/** Texto de historia de la etapa; nunca muestra el id crudo. */
export function storyText(stage: string | null | undefined): string {
  if (!stage) return DEFAULT_STORY;
  const key = stage.trim().toLowerCase();
  if (STORY[key]) return STORY[key];
  return /^[a-z_]+$/.test(key) ? DEFAULT_STORY : stage;
}
