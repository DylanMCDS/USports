# USports

Scan a QR code, become a 3D avatar, play pickup basketball and get a Strava-style recap of your game, plus a live virtual court for the TV.

| Landing (`/`) | Check-in: avatar reveal (`/c/[courtId]`) |
|---|---|
| ![Portada de USports: titular "Tu cancha. Tu avatar. Tus números." y un avatar 3D bajo un reflector](docs/screenshots/landing.png) | <img src="docs/screenshots/revelado-movil.png" alt="Revelado del avatar en un celular: avatar 3D con el código de jugador US-K7M2 y el selector de cuerpo" width="260"> |
| Portada: qué es USports y el avatar de ejemplo con números de muestra. | Revelado en el celular: el avatar sale de la foto, con su código de jugador y el cuerpo a elegir. |

![Cancha virtual 3D en la TV: cuatro jugadores en repetición y marcador lateral de velocidad](docs/screenshots/tv.png)

TV de la cancha (`/court/[courtId]/tv`): la cancha 3D repite la última sesión, con el marcador de velocidad y el QR para entrar.

![Pantalla Espejo: dos avatares en la cancha que copian la pose de las personas frente a la cámara](docs/screenshots/espejo.png)

Espejo (`/court/[courtId]/mirror`): cada persona frente a la cámara aparece como avatar en la cancha; la pose se calcula en el navegador y el video no sale del equipo.

The screenshots were taken on 2026-12-13 from `main` with Playwright (Chromium, 1280×720 and 390×844, reduced motion), using the same fake data as the end-to-end tests: mocked Supabase, the court scene fixture, a fake camera and a recorded pose for the mirror. No real people or measured numbers appear in them. The UI is in Spanish.

## Where it runs

- **Web (production):** [Render](https://render.com), service `courtside-web` defined in [`render.yaml`](render.yaml), at https://usports-m0gs.onrender.com. It deploys only when a change is merged to `main`. Steps in [docs/DEPLOY.md](docs/DEPLOY.md).
- **Worker:** on the team's Mac with `scripts/worker-tunnel.sh` (MPS + Cloudflare tunnel). Its URL goes in `WORKER_URL` in the Render dashboard (Environment), followed by a Manual Deploy. See [docs/DEPLOY-WORKER.md](docs/DEPLOY-WORKER.md).
- To check where an instance runs, `GET /api/health` returns `platform` (`render`, `vercel` or `local`).
- Vercel is no longer used; mentions of it in older docs are history.

## Layout

- `web/`: Next.js app (check-in, demo, summary, TV, mirror).
- `worker/`: Python (FastAPI) video pipeline: tracking, metrics, highlights.
- `supabase/`: database migrations.
- Docs: [plan](docs/PLAN.md) · [design](web/DESIGN.md) · [runbook](docs/RUNBOOK.md) · [web deploy](docs/DEPLOY.md) · [worker deploy](docs/DEPLOY-WORKER.md) · [licenses](docs/LICENSES.md) · [event submission](docs/ENTREGA.md)

## Setup

You need Node.js, Python 3.12+ and [uv](https://docs.astral.sh/uv/).

```bash
make setup   # uv sync (worker) + npm install and Playwright Chromium (web)
```

For a reproducible install from the lockfiles:

```bash
cd worker && uv sync
cd ../web && npm ci && npx playwright install chromium
```

Create the local env files from the templates and fill them in:

```bash
cp web/.env.example web/.env.local
cp worker/.env.example worker/.env
```

Apply the SQL files in `supabase/migrations/` to your Supabase project, in order, and enable anonymous sign-ins.

```bash
make dev     # web on :3000, worker on :8000
make test
bash scripts/smoke.sh
```

## Environment variables

Names only. Never commit values. This list was built from the code and the deploy docs; `web/.env.example` and `worker/.env.example` are the templates.

| Variable | Used by | Purpose |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | web | Supabase project URL (public) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | web | Supabase anon key (public) |
| `NEXT_PUBLIC_SITE_URL` | web | Public URL of the site |
| `SUPABASE_URL` | worker | Supabase project URL |
| `SUPABASE_ANON_KEY` | worker | Supabase anon key |
| `SUPABASE_SERVICE_ROLE_KEY` | web, worker | Server-side Supabase key (secret) |
| `ANTHROPIC_API_KEY` | web, worker | Claude API key (secret) |
| `WORKER_URL` | web, worker | Where the worker is reachable |
| `WORKER_TOKEN` | web, worker | Shared secret between web and worker; same value in both |
| `DEMO_MODE` | web, worker | `1` enables the example mode (optional) |

## Running the demo

Follow [docs/RUNBOOK.md](docs/RUNBOOK.md): start the worker, start the web app, then run `scripts/demo-check.sh` and open `http://localhost:3000/demo`. The TV view is `http://localhost:3000/court/demo-court/tv` and the mirror is `http://localhost:3000/court/demo-court/mirror` (it asks for the camera; the pose runs in the browser).

### Example mode

Set `DEMO_MODE=1` for both the web app and the worker, and upload `worker/example/photo.jpg` and `worker/example/video.mp4`:

- the avatar is a recorded answer, returned only when the uploaded photo is exactly the example photo;
- the worker uses precomputed tracks instead of running tracking;
- the recap comes from a local template instead of Claude;
- recorded results are marked `demo_data: true`.

The web app still needs Supabase in this mode. The example bundle is **synthetic** (drawn figures, no real people), so its numbers are not measured results.

## Estimated metrics

All metrics are computer-vision estimates from a single fixed camera. Do not treat them as measurements.

- **Distance and speed** (including top speed and sprints): roughly 10 % error. Court calibration depends on the four court corners; without them it is estimated from perspective.
- **Jumps and jump height:** height in cm is estimated from the player's height in pixels.
- **Shots:** estimated from the ball leaving the hands towards the hoop. The system does not know whether the shot went in.
- **Heatmap, zones, time on court and intensity:** derived from the same tracked positions.

Jumps, maximum jump, estimated shots and top speed can be empty, which means "not measured", not zero.

## License

Third-party licenses are listed in [docs/LICENSES.md](docs/LICENSES.md). The vision library, Ultralytics, is AGPL-3.0. This repository does not declare its own license yet.
