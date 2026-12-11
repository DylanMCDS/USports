# Patrón único para llamar a Claude (web y worker)

Modelo: `claude-opus-5-5`. Thinking siempre activo en este modelo: NO mandes `thinking` disabled, `budget_tokens`,
`temperature`, `top_p` ni prefill (todos dan 400). La profundidad se controla con `output_config.effort`
(`low | medium | high`; default `medium`). Forced `tool_choice` (`any`/`tool`) da 400: usa structured outputs.

## TypeScript (`@anthropic-ai/sdk`, solo en servidor)

```ts
import Anthropic from "@anthropic-ai/sdk";
import { claudeSchema, AvatarSpecSchema } from "@/lib/contracts"; // zod + JSON Schema del contrato
import avatarJsonSchema from "../../../contracts/avatar_spec.schema.json";

const client = new Anthropic({ timeout: 45_000, maxRetries: 2 }); // inyectable en tests

const response = await client.beta.messages.create({
  model: "claude-opus-5-5",
  max_tokens: 4000,
  betas: ["server-side-fallback-2026-07-01"],
  fallbacks: "default",                           // reintento automático en otro modelo si hay refusal
  output_config: {
    effort: "medium",
    format: { type: "json_schema", schema: claudeSchema(avatarJsonSchema) },
  },
  system: SYSTEM_PROMPT,
  messages: [{ role: "user", content: [
    { type: "image", source: { type: "base64", media_type: "image/jpeg", data: b64 } },
    { type: "text", text: "Describe la ropa de esta persona." },
  ]}],
});

if (response.stop_reason === "refusal") { /* 502 retryable */ }
const text = response.content.find((b) => b.type === "text");
const spec = AvatarSpecSchema.parse(JSON.parse(text!.text)); // claudeSchema quita minLength/pattern: valida SIEMPRE con zod
```

Errores: captura de lo más específico a lo general (`Anthropic.RateLimitError`, `Anthropic.APIStatusError`,
`Anthropic.APIConnectionError`). El SDK ya reintenta; no escribas tu propio loop de reintentos.
Ruta de Next que llama a Claude: `export const maxDuration = 60`.

## Python (`anthropic`, worker)

```python
import anthropic, json
client = anthropic.Anthropic(timeout=45.0, max_retries=2)  # inyectable en tests

response = client.beta.messages.create(
    model="claude-opus-5-5",
    max_tokens=4000,
    betas=["server-side-fallback-2026-07-01"],
    fallbacks="default",
    output_config={"effort": "low", "format": {"type": "json_schema", "schema": schema}},
    system=SYSTEM_PROMPT,
    messages=[{"role": "user", "content": [...]}],
)
if response.stop_reason == "refusal":
    ...  # degradar (plantilla local)
text = next(b.text for b in response.content if b.type == "text")
data = RecapModel.model_validate(json.loads(text))
```

Para el schema en Python quita las mismas palabras clave que `claudeSchema` (minLength, maxLength, pattern, format,
minimum, maximum, exclusiveMinimum, exclusiveMaximum, multipleOf, uniqueItems, maxItems, minItems > 1, $schema, $id; `const` → `enum`) y valida después con pydantic.

## Tests

Nunca llaman a la red. Inyecta un cliente falso que devuelva un objeto con `stop_reason` y `content`
`[{type:"text", text: JSON}]`, y afirma sobre los argumentos recibidos (modelo, `output_config.format.type`,
`fallbacks`, imagen presente).
