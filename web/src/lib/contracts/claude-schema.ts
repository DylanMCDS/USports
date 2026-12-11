/**
 * Prepara un JSON Schema de `contracts/` para `output_config.format` de la API de Claude.
 * Los structured outputs no admiten ciertos keywords de validación: se eliminan (la validación real
 * se hace después con zod) y `const` se convierte en `enum` de un valor.
 * Se conservan type/properties/required/items/enum/$ref/$defs/description/additionalProperties.
 */
const UNSUPPORTED = new Set([
  "$schema",
  "$id",
  "minLength",
  "maxLength",
  "pattern",
  "format",
  "minimum",
  "maximum",
  "exclusiveMinimum",
  "exclusiveMaximum",
  "multipleOf",
  "uniqueItems",
  "maxItems",
  "minContains",
  "maxContains",
]);

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

export function claudeSchema<T extends Json>(schema: T): T {
  return strip(schema) as T;
}

function strip(node: Json, inProperties = false): Json {
  if (Array.isArray(node)) return node.map((n) => strip(n));
  if (node === null || typeof node !== "object") return node;
  const out: { [k: string]: Json } = {};
  for (const [key, value] of Object.entries(node)) {
    // Dentro de `properties`/`$defs` las claves son nombres de campo, no keywords.
    if (!inProperties && UNSUPPORTED.has(key)) continue;
    if (!inProperties && key === "const") {
      out.enum = [value];
      continue;
    }
    if (!inProperties && key === "minItems") {
      if (typeof value === "number" && value > 1) continue;
      out[key] = value;
      continue;
    }
    out[key] = strip(value, !inProperties && (key === "properties" || key === "$defs"));
  }
  return out;
}
