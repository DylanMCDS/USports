# DESIGN · USports

> Locked by the orchestrator (Claude Opus 5.5) at plan time.
> Priority of the whole product: user experience and the wow effect. Mobile first (390 px) for the player; 1440 px for
> the court screen and the demo.

## Direction
- Name: `Night Court` · Intent: a pro broadcast at an outdoor court at night: dark asphalt, one hot spotlight, painted lines that glow.
- The one memorable element: **the player's 3D avatar standing in a spotlight on a glowing court line**. It appears at check-in (reveal), on the processing screen (dribbling while it waits), and on the summary and share card (celebrating). Everything else is calm and dark so the avatar and the numbers win.
- References: broadcast score bugs (NBA on TNT), Strava activity summary, Nike Run Club share cards, Apple Fitness rings.

## Type
- Families: display `Big Shoulders Display` (700/800, condensed, for numbers and titles) · body `Manrope` (400/500/700). Self-hosted in `web/public/fonts/` (OFL).
- Scale (px, ratio 1.333): `12 / 16 / 21 / 28 / 38 / 50 / 67` (hero numbers may use 96 on desktop).
- Body: 16 px · line height 1.5 · hero display 50-67 px · tabular figures for numbers: yes (`font-variant-numeric: tabular-nums`). Stats always display face, unit in body face at 50% size.

## Space and shape
- Spacing scale (px): `4 / 8 / 12 / 16 / 24 / 32 / 48 / 64` (3-4 steps per screen).
- Radius family: `10 / 18 / 28` (controls / tiles / sheets) · elevation: one level `--shadow: 0 12px 40px rgba(0,0,0,.45)` · hairlines `1px var(--line)`.
- Content width 1200 px · side panel 400 px · mobile gutters 16 px.

## Color (tokens in `web/src/app/globals.css`)
| Token | Value | Job |
|---|---|---|
| `--bg` | `#0B0D10` | page (asphalt at night) |
| `--surface` | `#15181D` | the one container level |
| `--line` | `#262B33` | hairlines, court lines at rest |
| `--line-strong` | `#5C6570` | borders of interactive controls (ghost button), 3:1 on `--bg` |
| `--focus` | `var(--text)` | focus ring (never `--glow`) |
| `--heat-0..3` | `--bg` / `#5A2A12` / `--accent` / `--glow` | heatmap ramp stops |
| `--text` / `--text-2` | `#F4F1EA` / `#9BA1A9` | body / secondary |
| `--accent` | `#FF5A1F` | the primary action and the brand moment (basketball orange), nothing else |
| `--accent-ink` | `#0B0D10` | text on the accent |
| `--glow` | `#FFD7A8` | spotlight and court-line glow behind the avatar only |
| `--ok` / `--warn` / `--bad` | `#3DDC84` / `#FFC53D` / `#FF4D5E` | data states only (intensity, status) |
| `--ok-ink` / `--warn-ink` / `--bad-ink` | `#0B0D10` / `#0B0D10` / `#0B0D10` | text on each state color |
Heatmap ramp: `--bg` → `#5A2A12` → `--accent` → `--glow` (sequential, one hue family).
Disabled: primary becomes `--line` fill with `--text-2` text; never the accent at low opacity.

## Motion
- Easing `cubic-bezier(.2,.8,.2,1)`; durations 160 ms (UI), 320 ms (sheets), 600-3000 ms (reveal only).
- Numbers count up once when they enter the viewport (600 ms). Progress uses a ring, not a bar.
- Avatar reveal: silhouette → light scan → garments fill with color one by one → pose + name + player code. Skippable.
- `prefers-reduced-motion`: no count-ups, no scan, avatar static in its final pose, crossfades only.

## Shell (owned by CS-003)
- `AppShell` · `NavBar` (brand mark "USPORTS" wordmark + player code chip; no menu for players) · `PageHeader` · `PageLayout`.
- At 390 wide: no nav bar; each flow screen has `StepHeader` (back, step dots) and one sticky primary button at the bottom.

## Screens: one recipe and one hero each
| Screen | Recipe (skill `product-ui` §2) | Hero |
|---|---|---|
| Check-in `/c/[courtId]` | flow | the camera frame with the full-body silhouette guide, then the avatar reveal |
| Avatar reveal | detail | the 3D avatar in the spotlight, player code in display type |
| On court / processing | detail | the avatar dribbling + progress ring with the human-language stage |
| Demo `/demo` | flow | the uploaded video's first frame with the 4 draggable court corners |
| Live console `/court/[id]/live` | map + panel | the video with the tracked player's halo; side panel with live speed |
| Summary `/s/[id]` | dashboard | avatar celebrating + the session title; stat row under it |
| Share card (PNG) | poster | avatar + 3 numbers + heatmap, 1080×1920 |
| QR screen `/court/[id]/qr` | poster | the QR in a spotlight, one line: "Escanea y entra a la cancha" |
| Landing `/` | `landing-story` | the reveal itself, playing |
| Court TV `/court/[id]/tv` | poster | the 3D virtual court at night with every player as their avatar; broadcast scoreboard in a 400 px side panel |

## Court TV (CS-024 to CS-026)
- Viewed from 3 m on a 50" TV at 1920×1080: numbers 67-96 px, no body text under 21 px, at most 2-3 data points per row.
- The virtual court reuses Night Court: dark asphalt, court lines glow with `--glow`, one soft spotlight per player. The fastest player now gets the only `--accent` element in the 3D scene: a ring under their feet.
- Labels over heads: player code or "Jugador N" + km/h, display face, tabular. Never a raw track id.
- Mode is always visible and honest: "En vivo · ~3 s" or "Repetición". "Estimado por visión" stays on screen.
- Broadcast camera moves slowly and crossfades between views; reduced motion locks it in place.

## Copy
- Spanish, second person, short and energetic: "Te encontramos: playera roja #23", "Corriste 2.4 km". No jargon ("tracklet", "bbox") on screen.
- Estimates are honest: small "estimado por visión" note next to computed metrics, never a fake precision (1 decimal max).

## AI tells we refuse
- A colored side stripe on rows or cards · a card inside a card · a grid of equal boxes
- Purple-blue gradients, glass on every surface, emoji as icons, tracked-out uppercase eyebrows over every heading
- Three equal pricing or feature cards · every label in the same weight · `demo:`, `undefined` or raw IDs on screen
- Neon green "sports" clichés and fake jerseys/brand logos · stock basketball photos · confetti on every action
