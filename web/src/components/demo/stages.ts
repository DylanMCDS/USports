/** Etapas del pipeline del worker (`pipeline.STAGES`) con su nombre humano. */
const HUMAN: Record<string, string> = {
  download: "Preparando tu video…",
  track: "Buscándote en la cancha…",
  identify: "Reconociéndote entre los jugadores…",
  metrics: "Midiendo tu velocidad…",
  scene: "Armando tu cancha virtual…",
  highlights: "Eligiendo tus mejores jugadas…",
  recap: "Escribiendo tu resumen…",
  upload: "Guardando todo…",
};

export const DEFAULT_STAGE_TEXT = "Preparando el análisis…";

/** Nombre humano de la etapa; el texto libre que ya venga en español se respeta, nunca se muestra el id crudo. */
export function humanStage(stage: string | null | undefined): string {
  if (!stage) return DEFAULT_STAGE_TEXT;
  const key = stage.trim().toLowerCase();
  if (HUMAN[key]) return HUMAN[key];
  return /^[a-z_]+$/.test(key) ? DEFAULT_STAGE_TEXT : stage;
}
