/** IDs de cancha: texto corto en minúsculas, números y guiones (p. ej. `demo-court`). */
export const isCourtId = (v: string): boolean => /^[a-z0-9][a-z0-9_-]{0,39}$/i.test(v);
