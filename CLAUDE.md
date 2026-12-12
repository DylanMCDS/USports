# USports · reglas para agentes

## Dónde corre (fuente de verdad, 2026-12-12)

- **Web de producción: Render**, servicio `courtside-web` (`render.yaml`), https://usports-m0gs.onrender.com. Despliega solo al hacer merge a `main`.
- **Worker: en la Mac del equipo** con `scripts/worker-tunnel.sh` (MPS + túnel de Cloudflare). `WORKER_URL` se cambia en el panel de **Render** (Environment) y luego Manual Deploy.
- **Vercel ya no se usa.** Las menciones a Vercel en `docs/PLAN.md`, `docs/CHECKPOINT.md` y los tickets CS-018/CS-019 son historia. No digas que la app está en Vercel, no uses la URL `*.vercel.app` ni `scripts/vercel-env.sh`, y no propongas desplegar ahí salvo que un humano lo pida.
- Para saber dónde corre algo: `GET /api/health` responde `platform` (`render`, `vercel` o `local`).

## Reglas

- Plan y tickets: `docs/PLAN.md`. Diseño: `web/DESIGN.md` (obligatorio para toda UI). Textos de UI en español.
- Un ticket = una rama `feat/cs-0NN` = un worktree. Edita solo los `Paths` de tu ticket.
- Tests primero: escribe los tests de `Tests:` y míralos fallar por aserción antes de implementar. Nunca debilites, saltes ni borres un test para que pase.
- Termina solo con `Verify` en verde y con la salida real como evidencia.
- Secretos: solo en `web/.env.local` y `worker/.env` (ignorados). Nunca los leas, imprimas ni los subas.
- Claude API: SDK oficial, modelo `claude-opus-5-5`, structured outputs con `output_config.format`, sin `temperature`/`budget_tokens`/prefill, beta `server-side-fallback-2026-07-01` con `fallbacks: "default"`, revisa `stop_reason == "refusal"`. Los tests no llaman a la red.
- Git: commits convencionales, sin co-autores de IA ni líneas "Generated with". Nunca `push --force`, `reset --hard` ni `clean -f`.
