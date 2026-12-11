# Despliegue de la web (Vercel)

Proyecto `usports` (scope `martinezcastillodylan06-9713`, plan Hobby), Root Directory `web`, framework Next.js, conectado a `DylanMCDS/USports`.
Producción: https://usports-martinezcastillodylan06-9713.vercel.app (pública). Los previews están protegidos por Vercel Authentication.
Cada push a una rama genera un preview; `main` es producción. Región `iad1` (`web/vercel.json`).
Aviso de región: `iad1` asume que el proyecto de Supabase está en us-east; si no, cambia `regions` en `web/vercel.json` para que coincida con la región de Supabase.
El repo ya está enlazado al proyecto (`.vercel/project.json` en la raíz); `scripts/vercel-env.sh` pasa `--project usports --scope martinezcastillodylan06-9713` de forma explícita, así que funciona con o sin enlace.

## Pasos para el humano

1. Vercel > Add New > Project > importar `DylanMCDS/USports`, Root Directory `web`, framework Next.js (ya hecho).
2. Variables (Settings > Environment Variables, Production y Preview): `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `ANTHROPIC_API_KEY`, `WORKER_URL`, `WORKER_TOKEN`, `NEXT_PUBLIC_SITE_URL`.
   - O con el script: `scripts/vercel-env.sh --dry-run` (solo nombres) y luego `scripts/vercel-env.sh`.
   - El script omite `NEXT_PUBLIC_SITE_URL` y `WORKER_URL` porque en `.env.local` valen los defaults locales. Ponlos a mano: `NEXT_PUBLIC_SITE_URL=https://usports-martinezcastillodylan06-9713.vercel.app` y `WORKER_URL=<URL pública del worker>` (CS-019).
3. Supabase > Authentication > URL Configuration:
   - Site URL: la URL de producción.
   - Redirect URLs: `https://usports-martinezcastillodylan06-9713.vercel.app/**`, `https://usports-*-martinezcastillodylan06-9713.vercel.app/**` y `http://localhost:3000/**`.
4. Dominio propio (opcional): Vercel > Settings > Domains, y añádelo también a Redirect URLs.

## Pasos para el agente (CLI)

```bash
cd web
npx -y vercel@69.0.0 link --yes --project usports --scope martinezcastillodylan06-9713
npx -y vercel@69.0.0 pull --yes --environment=preview      # o production
npx -y vercel@69.0.0 build                                  # añade --prod para producción
npx -y vercel@69.0.0 deploy --prebuilt                      # añade --prod para producción
```

Comprobación: `GET /api/health` devuelve `{ ok, service, commit, env, checks }`; `checks` son booleanos por variable requerida (nunca valores).
Test de humo: `DEPLOY_URL=<url> npx playwright test tests/deploy.spec.ts` (los previews requieren sesión de Vercel; usar producción o un bypass token).

## Promover

- Producción = merge a `main` (despliegue automático).
- Promover un preview existente: `npx -y vercel@69.0.0 promote <url-del-deployment>`.

## Rollback

- `npx -y vercel@69.0.0 rollback` (al despliegue de producción anterior) o `... rollback <url-del-deployment>`.
- En el dashboard: Deployments > despliegue anterior > Promote to Production (Instant Rollback).
- Comprueba el `commit` en `/api/health` tras el rollback.
