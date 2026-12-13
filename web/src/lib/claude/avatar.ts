import { AvatarSpecSchema, claudeSchema, type AvatarSpec } from "@/lib/contracts";
import avatarJsonSchema from "@/lib/contracts/avatar_spec.schema.json";
import { CLAUDE_BETA, CLAUDE_MODEL, type ClaudeClient } from "./client";

export const AVATAR_SYSTEM_PROMPT = `Eres un asistente de estilo deportivo para un videojuego de basquetbol. Recibes una foto de una persona de cuerpo entero y devuelves una descripción paramétrica de su atuendo para dibujar un avatar 3D caricaturesco.

Describe SOLO lo visible y renderizable:
- Ropa: tipo de prenda superior (jersey, tshirt, tank, hoodie, longsleeve), short/pants/joggers, tenis. Usa colores reales en hex (#RRGGBB) muestreados con criterio de la tela, no del fondo ni de las sombras. Si hay dorsal visible, ponlo en "number"; si hay texto o logo legible, ponlo en "text" sin nombres de marcas ni equipos reales.
- Pelo: estilo (de la lista permitida) y color hex.
- Complexión aproximada: slim, athletic o broad, solo por la silueta general.
- Accesorios visibles de la lista permitida.
- skin_tone: un color hex medio de la piel visible, únicamente para pintar el modelo.

Reglas estrictas:
- Nunca describas ni infieras identidad, nombre, origen étnico, edad, género, salud, religión ni ningún rasgo sensible. No comentes el rostro.
- "signature": una frase corta, divertida y en español sobre su estilo (por ejemplo "Rojo de pies a cabeza, modo Bulls"), sin marcas ni equipos registrados reales y sin referirte a la persona más que por su ropa.
- "confidence": de 0 a 1, qué tan seguro estás de la descripción (baja si hay poca luz, ropa tapada o foto borrosa).
- "person_visible": true solo si hay una persona real en la foto. "full_body": true solo si se ve de la cabeza a los pies (o casi). Si no, pon false y rellena "spec" con valores neutros razonables de todas formas.
Responde únicamente con el JSON del esquema.`;

type Json = Record<string, unknown>;

/**
 * Esquema de la petición: envuelve el contrato AvatarSpec con las banderas de validez de la foto.
 * `body` (CS-077) se quita: el cuerpo lo elige el jugador en el revelado, nunca Claude.
 */
export function avatarRequestSchema(): Json {
  const { $defs, ...spec } = claudeSchema(avatarJsonSchema as never) as Json;
  const properties = { ...(spec.properties as Json) };
  delete properties.body;
  const specSchema = { ...spec, properties };
  return {
    type: "object",
    additionalProperties: false,
    required: ["person_visible", "full_body", "spec"],
    properties: {
      person_visible: { type: "boolean", description: "Hay una persona real visible en la foto." },
      full_body: { type: "boolean", description: "Se ve el cuerpo completo, de la cabeza a los pies." },
      spec: specSchema,
    },
    ...($defs ? { $defs } : {}),
  };
}

export type ImageMediaType = "image/jpeg" | "image/png" | "image/webp";

export type AvatarAnalysis =
  | { kind: "ok"; spec: AvatarSpec }
  | { kind: "no_full_body" }
  | { kind: "refusal" }
  | { kind: "invalid" };

export async function analyzeAvatar(
  client: ClaudeClient,
  image: { base64: string; mediaType: ImageMediaType },
): Promise<AvatarAnalysis> {
  const response = await client.beta.messages.create({
    model: CLAUDE_MODEL,
    max_tokens: 4000,
    betas: [CLAUDE_BETA],
    fallbacks: "default",
    output_config: { effort: "medium", format: { type: "json_schema", schema: avatarRequestSchema() } },
    system: AVATAR_SYSTEM_PROMPT,
    messages: [
      {
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: image.mediaType, data: image.base64 } },
          { type: "text", text: "Describe la ropa y el look de esta persona para su avatar." },
        ],
      },
    ],
  });

  if (response.stop_reason === "refusal") return { kind: "refusal" };
  const block = (response.content as Array<{ type: string; text?: string }>).find((b) => b.type === "text");
  if (!block?.text) return { kind: "invalid" };
  let raw: { person_visible?: unknown; full_body?: unknown; spec?: unknown };
  try {
    raw = JSON.parse(block.text);
  } catch {
    return { kind: "invalid" };
  }
  if (raw.person_visible !== true || raw.full_body !== true) return { kind: "no_full_body" };
  const parsed = AvatarSpecSchema.safeParse(raw.spec);
  return parsed.success ? { kind: "ok", spec: parsed.data } : { kind: "invalid" };
}
