# Despliegue de la web (Render)

> **Producción = Render** (https://usports-m0gs.onrender.com). **Vercel ya no se usa**: la sección de Vercel de abajo es histórica y no debe seguirse ni citarse como producción.

## Render (producción, plan gratis)

La web corre en Render con el Blueprint `render.yaml` de la raíz: servicio `courtside-web`, plan free, rama `main` con autodeploy. URL: https://usports-m0gs.onrender.com. El worker corre en la Mac con `scripts/worker-tunnel.sh`; su URL va en `WORKER_URL` de Render.

Pasos del humano:

1. Crea la cuenta en render.com y conecta GitHub (dar acceso a este repo).
2. New > Blueprint, elige este repo y la rama `main`; Render lee `render.yaml`.
3. Pega las 7 variables en el panel (no hay valores en el repo):
   - `NEXT_PUBLIC_SUPABASE_URL` y `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
   - `SUPABASE_SERVICE_ROLE_KEY`: la clave secreta de Supabase, no la anon.
   - `ANTHROPIC_API_KEY`.
   - `WORKER_URL`: URL pública del worker; `WORKER_TOKEN`: el mismo token del worker.
   - `NEXT_PUBLIC_SITE_URL`: pon provisionalmente cualquier URL y corrígela en el paso 4.
4. Cuando exista la URL `https://<servicio>.onrender.com`, ponla en `NEXT_PUBLIC_SITE_URL` y haz Manual Deploy > Deploy latest commit (es una variable `NEXT_PUBLIC_`, se incrusta en el build).
5. Supabase > Authentication > URL Configuration: añade esa URL como Site URL y `https://<servicio>.onrender.com/**` en Redirect URLs.
6. Comprueba `https://<servicio>.onrender.com/api/health` (`ok: true` y `checks` en true).

Aviso: el plan free se duerme tras 15 min sin tráfico y el primer arranque tarda cerca de un minuto. Abre la URL unos minutos antes del pitch.

Cambiar `WORKER_URL` (cada vez que se reinicia el túnel): Render > `courtside-web` > Environment > `WORKER_URL` = la URL que imprime `worker-tunnel.sh` > Save > Manual Deploy. Comprueba `/api/health`.

Rollback en Render: Events > un deploy anterior > Rollback.

## Histórico: Vercel (ya no se usa)

Proyecto `usports` (scope `martinezcastillodylan06-9713`, plan Hobby), Root Directory `web`, framework Next.js, conectado a `DylanMCDS/USports`.
Antes: https://usports-martinezcastillodylan06-9713.vercel.app (pública). Los previews están protegidos por Vercel Authentication.
Cada push a una rama genera un preview; `main` es producción. Región `iad1` (`web/vercel.json`).
Aviso de región: `iad1` asume que el proyecto de Supabase está en us-east; si no, cambia `regions` en `web/vercel.json` para que coincida con la región de Supabase.
El repo ya está enlazado al proyecto (`.vercel/project.json` en la raíz); `scripts/vercel-env.sh` pasa `--project usports --scope martinezcastillodylan06-9713` de forma explícita, así que funciona con o sin enlace.

### Pasos para el humano (Vercel, histórico)

1. Vercel > Add New > Project > importar `DylanMCDS/USports`, Root Directory `web`, framework Next.js (ya hecho).
2. Variables (Settings > Environment Variables, Production y Preview): `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `ANTHROPIC_API_KEY`, `WORKER_URL`, `WORKER_TOKEN`, `NEXT_PUBLIC_SITE_URL`.
   - O con el script: `scripts/vercel-env.sh --dry-run` (solo nombres) y luego `scripts/vercel-env.sh`.
   - El script omite `NEXT_PUBLIC_SITE_URL` y `WORKER_URL` porque en `.env.local` valen los defaults locales. Ponlos a mano: `NEXT_PUBLIC_SITE_URL=https://usports-martinezcastillodylan06-9713.vercel.app` y `WORKER_URL=<URL pública del worker>` (CS-019).
3. Supabase > Authentication > URL Configuration:
   - Site URL: la URL de producción.
   - Redirect URLs: `https://usports-martinezcastillodylan06-9713.vercel.app/**`, `https://usports-*-martinezcastillodylan06-9713.vercel.app/**` y `http://localhost:3000/**`.
4. Dominio propio (opcional): Vercel > Settings > Domains, y añádelo también a Redirect URLs.

### Pasos para el agente (Vercel, histórico)

```bash
cd web
npx -y vercel@69.0.0 link --yes --project usports --scope martinezcastillodylan06-9713
npx -y vercel@69.0.0 pull --yes --environment=preview      # o production
npx -y vercel@69.0.0 build                                  # añade --prod para producción
npx -y vercel@69.0.0 deploy --prebuilt                      # añade --prod para producción
```

Comprobación: `GET /api/health` devuelve `{ ok, service, commit, env, checks }`; `checks` son booleanos por variable requerida (nunca valores).
Test de humo: `DEPLOY_URL=<url> npx playwright test tests/deploy.spec.ts` (los previews requieren sesión de Vercel; usar producción o un bypass token).

### Promover (Vercel, histórico)

- Producción = merge a `main` (despliegue automático).
- Promover un preview existente: `npx -y vercel@69.0.0 promote <url-del-deployment>`.

### Rollback (Vercel, histórico)

- `npx -y vercel@69.0.0 rollback` (al despliegue de producción anterior) o `... rollback <url-del-deployment>`.
- En el dashboard: Deployments > despliegue anterior > Promote to Production (Instant Rollback).
- Comprueba el `commit` en `/api/health` tras el rollback.
