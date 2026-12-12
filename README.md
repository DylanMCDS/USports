# USports

Scan a QR code, become a 3D avatar, play pickup basketball and get a Strava-style recap of your game, plus a live virtual court for the TV.

| Landing | Check-in reveal |
|---|---|
| ![Landing page](docs/shots/CS-056/landing-hero-1280x720.png) | <img src="docs/shots/CS-006/06-revelado.png" alt="Avatar reveal on a phone" width="260"> |

![Live virtual court on the TV](docs/shots/CS-026/tv-en-vivo-1080p.png)

<img src="docs/shots/CS-014/story.png" alt="Shareable story card" width="260">

The screenshots come from the running app with sample data. Some were taken during development and may differ from the latest build. The UI is in Spanish.

## Layout

- `web/`: Next.js app (check-in, demo, summary, TV).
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

Follow [docs/RUNBOOK.md](docs/RUNBOOK.md): start the worker, start the web app, then run `scripts/demo-check.sh` and open `http://localhost:3000/demo`. The TV view is `http://localhost:3000/court/demo-court/tv`.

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
