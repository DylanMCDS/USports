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
- Permisos por columna: el cliente solo inserta `sessions(court_id)` y actualiza `sessions(status, video_path, ended_at)` (nunca `ready`/`failed`); progreso, métricas, recap y highlights los escribe solo el worker. En `players` solo puede cambiar `display_name`, `avatar_spec`, `selfie_path` y `avatar_png_path`.
- Storage: el cliente escribe solo en `selfies`, `videos` y `avatars` bajo `{auth.uid()}/`; `highlights` y `share` los escribe solo el worker.
- Las rutas de `video_path`, `selfie_path` y `avatar_png_path` deben empezar por el uid del dueño (lo exige la RLS) y el worker lo vuelve a comprobar con `assert_owned_path` / `Storage.download_owned` antes de descargar con la service role (evita el confused deputy).
- Los buckets tienen límite de tamaño y tipos MIME (selfies 10 MB imágenes, avatars 5 MB png/webp, videos 500 MB mp4/mov/webm).
- Las rutas públicas (`avatars`, `highlights`, `share`) incluyen el uuid del jugador; es un compromiso aceptado.
- `anon` no puede listar sesiones, jugadores ni highlights. La página para compartir llama al RPC `get_shared_session(p_id uuid)` (security definer): devuelve la sesión `ready` con su recap, métricas, highlights y los campos públicos del jugador (`player_code`, `display_name`, `avatar_spec`, `avatar_png_path`; nunca `selfie_path`).
- Las subidas grandes van directo del navegador a Storage con URL firmada (`web/src/lib/supabase/storage.ts`).

## Variables

Web (`web/.env.local` / Vercel): `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (solo servidor).
Worker (`worker/.env`): `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`.

## Contratos y Claude

- En `avatar_spec`, `top.number`, `top.text` y `bottom.stripe` son opcionales a propósito (un look puede no tenerlos). En Python usa `Modelo.to_json()` para serializar: omite los opcionales vacíos, porque el JSON Schema y zod rechazan `null`.
- Al pasar un esquema a `output_config.format` de Claude, usa `claudeSchema(schema)` (`web/src/lib/contracts/`): quita keywords no soportados (`minLength`, `maxLength`, `pattern`, `minimum`, `maximum`, `uniqueItems`, `maxItems`, `minItems` > 1, `$schema`, `$id`) y convierte `const` en `enum`. Después valida siempre la respuesta con zod.
