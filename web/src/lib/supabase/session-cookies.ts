import { parse, serialize, type SerializeOptions } from "cookie";

type Doc = { cookie: string };
type CookieToSet = { name: string; value: string; options?: SerializeOptions };

/**
 * Cookies de la sesión de Supabase en el navegador, con copia en memoria.
 * Algunos Safari de iPhone no guardan (o no devuelven) lo que la página escribe en `document.cookie`:
 * la sesión anónima se perdía segundos después de crearla y Storage/RLS veía `anon`.
 * La copia en memoria mantiene la sesión mientras la pestaña esté abierta; si las cookies sí funcionan, no cambia nada.
 */
export function mirroredCookies(doc: Doc | undefined = typeof document === "undefined" ? undefined : document) {
  const memory = new Map<string, string>();
  return {
    getAll(): { name: string; value: string }[] {
      const all = new Map<string, string>();
      for (const [name, value] of Object.entries(doc ? parse(doc.cookie) : {})) if (value !== undefined) all.set(name, value);
      for (const [name, value] of memory) all.set(name, value);
      return [...all].map(([name, value]) => ({ name, value }));
    },
    setAll(list: CookieToSet[]): void {
      for (const { name, value, options = {} } of list) {
        if (!value || options.maxAge === 0) memory.delete(name);
        else memory.set(name, value);
        if (doc) {
          try {
            doc.cookie = serialize(name, value, options);
          } catch {
            // el navegador rechazó la cookie: queda la copia en memoria
          }
        }
      }
    },
  };
}
