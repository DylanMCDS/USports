# Supabase · USports

## Aplicar la migración

**Opción A: SQL editor (sin CLI).** En el dashboard del proyecto abre *SQL Editor*, pega
el contenido completo de `migrations/0001_init.sql` y ejecútalo. Es idempotente: se puede repetir.

**Opción B: CLI.** `supabase link --project-ref <ref>` y luego `supabase db push`.

La migración crea enums, tablas (`players`, `courts`, `sessions`, `highlights`), RLS,
los buckets (`selfies` y `videos` privados; `avatars`, `highlights` y `share` públicos),
la publicación Realtime de `sessions` y la cancha `demo-court`.

## Activar Anonymous sign-ins

Dashboard → *Authentication* → *Sign In / Providers* → activar **Allow anonymous sign-ins**.
Cada visitante obtiene un `auth.uid()` que es el `players.id`.

## Convenciones

- Rutas de Storage: `{player_id}/{archivo}`; la RLS exige que la primera carpeta sea `auth.uid()`.
- El worker usa la service role key (salta RLS). Nunca la expongas al navegador.
- Un cliente no puede marcar una sesión como `ready` ni `failed`; solo el worker.
- Cualquiera puede leer una sesión `ready` por id (página para compartir), junto con sus highlights y el perfil del jugador.
- Las subidas grandes van directo del navegador a Storage con URL firmada (`web/src/lib/supabase/storage.ts`).

## Variables

Web (`web/.env.local` / Vercel): `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (solo servidor).
Worker (`worker/.env`): `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`.
