-- CS-047 · Pruebas de privacidad (RLS y buckets). Se corre contra una base con las migraciones aplicadas:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/privacy.sql
-- Solo lee el catálogo; no escribe nada. Cualquier assert falso aborta con el motivo.

do $$
declare
  n int;
  def text;
begin
  -- 1. selfies, videos y worker son privados; avatars, highlights y share son públicos.
  select count(*) into n from storage.buckets where id in ('selfies', 'videos', 'worker') and public;
  assert n = 0, 'selfies, videos y worker deben ser buckets privados';
  select count(*) into n from storage.buckets where id in ('avatars', 'highlights', 'share') and public;
  assert n = 3, 'avatars, highlights y share deben ser públicos (solo lo compartible)';

  -- 2. anon no tiene ninguna política sobre storage.objects ni sobre las tablas con datos del jugador.
  select count(*) into n from pg_policies
   where schemaname = 'storage' and tablename = 'objects' and ('anon' = any (roles) or 'public' = any (roles));
  assert n = 0, 'anon no puede leer ni listar storage.objects';
  select count(*) into n from pg_policies
   where schemaname = 'public' and tablename in ('players', 'sessions', 'highlights')
     and ('anon' = any (roles) or 'public' = any (roles));
  assert n = 0, 'anon no puede leer players, sessions ni highlights directamente';

  -- 3. El cliente solo escribe en selfies, videos y avatars; highlights y share son del worker.
  select count(*) into n from pg_policies
   where schemaname = 'storage' and tablename = 'objects' and cmd in ('INSERT', 'UPDATE', 'DELETE')
     and (coalesce(with_check, '') || coalesce(qual, '')) ~ '(highlights|share|worker)';
  assert n = 0, 'ninguna política de escritura de clientes toca highlights, share ni worker';

  -- 4. Las políticas de lectura de authenticated exigen que la carpeta sea el uid del dueño.
  select count(*) into n from pg_policies
   where schemaname = 'storage' and tablename = 'objects' and cmd = 'SELECT'
     and coalesce(qual, '') !~ 'foldername';
  assert n = 0, 'toda lectura de storage.objects exige la carpeta del dueño';

  -- 5. RLS activo en las tablas del jugador y en la bitácora de eventos.
  select count(*) into n from pg_class c join pg_namespace s on s.oid = c.relnamespace
   where s.nspname = 'public' and c.relname in ('players', 'sessions', 'highlights', 'court_event_log') and not c.relrowsecurity;
  assert n = 0, 'RLS debe estar activo en players, sessions, highlights y court_event_log';

  -- 6. court_event_log sin acceso directo de anon ni authenticated.
  assert not has_table_privilege('anon', 'public.court_event_log', 'select'), 'anon no lee court_event_log';
  assert not has_table_privilege('authenticated', 'public.court_event_log', 'select'), 'authenticated no lee court_event_log';

  -- 7. court_events solo devuelve campos públicos del jugador: nunca fotos, video ni id interno.
  select pg_get_functiondef('public.court_events(text,bigint)'::regprocedure) into def;
  assert def !~* '(selfie_path|video_path|tracks_path)' and def !~* '''player_id''', 'court_events no expone columnas privadas';
  assert def ~ 'avatar_png_path', 'court_events sigue entregando el avatar listo';

  -- 8. get_shared_session: una sola sesión lista, del jugador dueño; nada privado.
  select pg_get_functiondef('public.get_shared_session(uuid)'::regprocedure) into def;
  assert def !~* '(selfie_path|video_path|tracks_path)' and def !~* '''(player_id|error)''', 'get_shared_session no expone datos privados';
  assert def ~ 's\.id = p_id' and def ~ 'p\.id = s\.player_id', 'get_shared_session une la sesión con su propio jugador';
  assert def ~ 'status = ''ready''', 'get_shared_session solo entrega sesiones listas';
end $$;
