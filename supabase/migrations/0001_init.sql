-- USports · 0001_init
-- Tablas, permisos, RLS, buckets de Storage, Realtime y seed. Pensado para pegarse completo en el
-- SQL editor de Supabase (o `supabase db push`). Se puede ejecutar más de una vez.
--
-- Modelo de confianza: el navegador (anon key, rol authenticated) solo escribe lo mínimo
-- (perfil, crear/avanzar su sesión hasta "processing", subir selfie/video/avatar).
-- Todo lo derivado (progreso, métricas, recap, highlights, reels) lo escribe el worker con la
-- service role key, que salta RLS y grants. La lectura pública se hace SOLO vía get_shared_session().

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
do $$ begin
  create type public.session_status as enum ('checked_in', 'recording', 'processing', 'ready', 'failed');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.highlight_kind as enum ('sprint', 'jump', 'shot', 'hustle');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------------
-- Tablas
-- ---------------------------------------------------------------------------
create table if not exists public.players (
  id              uuid primary key references auth.users (id) on delete cascade, -- = auth.uid()
  player_code     text not null unique,
  display_name    text not null default 'Jugador',
  avatar_spec     jsonb,
  selfie_path     text,
  avatar_png_path text,
  created_at      timestamptz not null default now(),
  constraint players_player_code_format check (player_code ~ '^US-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}$')
);

-- Código de jugador: US- + 4 caracteres sin ambiguos (sin 0/O, 1/I/L).
-- security definer: el bucle de unicidad ve todas las filas aunque RLS limite al llamante.
create or replace function public.generate_player_code()
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  alphabet constant text := '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  candidate text;
  i int;
begin
  loop
    candidate := 'US-';
    for i in 1..4 loop
      candidate := candidate || pg_catalog.substr(alphabet, 1 + pg_catalog.floor(pg_catalog.random() * pg_catalog.length(alphabet))::int, 1);
    end loop;
    exit when not exists (select 1 from public.players p where p.player_code = candidate);
  end loop;
  return candidate;
end $$;

revoke execute on function public.generate_player_code() from anon, public;
grant execute on function public.generate_player_code() to authenticated;
alter table public.players alter column player_code set default public.generate_player_code();

create table if not exists public.courts (
  id          text primary key,
  name        text not null,
  calibration jsonb not null, -- ver contracts/calibration.schema.json (4 esquinas)
  created_at  timestamptz not null default now()
);

create table if not exists public.sessions (
  id          uuid primary key default gen_random_uuid(),
  player_id   uuid not null default auth.uid() references public.players (id) on delete cascade,
  court_id    text references public.courts (id),
  status      public.session_status not null default 'checked_in',
  stage       text,
  progress    int not null default 0 check (progress between 0 and 100),
  video_path  text,
  tracks_path text,
  metrics     jsonb, -- contracts/session_metrics.schema.json
  recap       jsonb, -- contracts/recap.schema.json
  error       text,
  started_at  timestamptz not null default now(),
  ended_at    timestamptz
);
alter table public.sessions alter column player_id set default auth.uid();
create index if not exists sessions_player_idx on public.sessions (player_id, started_at desc);
create index if not exists sessions_status_idx on public.sessions (status);

create table if not exists public.highlights (
  id         uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions (id) on delete cascade,
  kind       public.highlight_kind not null,
  start_s    double precision not null check (start_s >= 0),
  end_s      double precision not null,
  clip_path  text not null,
  reel_path  text,
  caption    text not null default '',
  score      double precision not null default 0 check (score between 0 and 1),
  check (end_s > start_s)
);
create index if not exists highlights_session_idx on public.highlights (session_id, score desc);

-- ---------------------------------------------------------------------------
-- Grants (privilegios a nivel de columna) + RLS
-- anon no tiene acceso directo a ninguna tabla salvo courts (lectura).
-- ---------------------------------------------------------------------------
revoke all on public.players, public.courts, public.sessions, public.highlights from anon, authenticated;

-- players: el cliente solo toca su perfil; player_code lo genera la base y no se puede cambiar.
grant select, delete on public.players to authenticated;
grant insert (id, display_name, avatar_spec, selfie_path, avatar_png_path) on public.players to authenticated;
grant update (display_name, avatar_spec, selfie_path, avatar_png_path) on public.players to authenticated;

-- courts: catálogo de solo lectura
grant select on public.courts to anon, authenticated;

-- sessions: el cliente crea la sesión y la avanza hasta "processing"; nunca escribe resultados.
grant select, delete on public.sessions to authenticated;
grant insert (court_id) on public.sessions to authenticated;
grant update (status, video_path, ended_at) on public.sessions to authenticated;

-- highlights: solo lectura para el dueño; los escribe el worker.
grant select on public.highlights to authenticated;

alter table public.players    enable row level security;
alter table public.courts     enable row level security;
alter table public.sessions   enable row level security;
alter table public.highlights enable row level security;

-- players
drop policy if exists players_select_shared on public.players; -- versiones previas
drop policy if exists players_select_own on public.players;
create policy players_select_own on public.players for select to authenticated
  using (id = auth.uid());

drop policy if exists players_insert_own on public.players;
create policy players_insert_own on public.players for insert to authenticated
  with check (
    id = auth.uid()
    and (selfie_path is null or split_part(selfie_path, '/', 1) = auth.uid()::text)
    and (avatar_png_path is null or split_part(avatar_png_path, '/', 1) = auth.uid()::text)
  );

drop policy if exists players_update_own on public.players;
create policy players_update_own on public.players for update to authenticated
  using (id = auth.uid())
  with check (
    id = auth.uid()
    and (selfie_path is null or split_part(selfie_path, '/', 1) = auth.uid()::text)
    and (avatar_png_path is null or split_part(avatar_png_path, '/', 1) = auth.uid()::text)
  );

drop policy if exists players_delete_own on public.players;
create policy players_delete_own on public.players for delete to authenticated
  using (id = auth.uid());

-- courts
drop policy if exists courts_select_all on public.courts;
create policy courts_select_all on public.courts for select to anon, authenticated using (true);

-- sessions
drop policy if exists sessions_select_ready on public.sessions; -- versiones previas (lectura pública directa)
drop policy if exists sessions_select_own on public.sessions;
create policy sessions_select_own on public.sessions for select to authenticated
  using (player_id = auth.uid());

drop policy if exists sessions_insert_own on public.sessions;
create policy sessions_insert_own on public.sessions for insert to authenticated
  with check (
    player_id = auth.uid() and status in ('checked_in', 'recording')
    and (video_path is null or split_part(video_path, '/', 1) = auth.uid()::text)
  );

-- El cliente nunca deja una sesión en ready/failed: eso lo hace el worker.
drop policy if exists sessions_update_own on public.sessions;
create policy sessions_update_own on public.sessions for update to authenticated
  using (player_id = auth.uid() and status in ('checked_in', 'recording', 'processing'))
  with check (
    player_id = auth.uid() and status in ('checked_in', 'recording', 'processing')
    and (video_path is null or split_part(video_path, '/', 1) = auth.uid()::text)
  );

drop policy if exists sessions_delete_own on public.sessions;
create policy sessions_delete_own on public.sessions for delete to authenticated
  using (player_id = auth.uid());

-- highlights
drop policy if exists highlights_select_ready on public.highlights; -- versiones previas
drop policy if exists highlights_write_own on public.highlights;    -- versiones previas
drop policy if exists highlights_select_own on public.highlights;
create policy highlights_select_own on public.highlights for select to authenticated
  using (exists (select 1 from public.sessions s where s.id = highlights.session_id and s.player_id = auth.uid()));

-- ---------------------------------------------------------------------------
-- Lectura pública controlada: una sesión lista por id (página para compartir).
-- No hay selects de anon sobre las tablas; solo esta función, que no lista nada
-- y no expone selfie_path, video_path, tracks_path, error ni player_id.
-- ---------------------------------------------------------------------------
create or replace function public.get_shared_session(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'session', jsonb_build_object(
      'id', s.id,
      'status', s.status,
      'court_id', s.court_id,
      'metrics', s.metrics,
      'recap', s.recap,
      'started_at', s.started_at,
      'ended_at', s.ended_at
    ),
    'player', jsonb_build_object(
      'player_code', p.player_code,
      'display_name', p.display_name,
      'avatar_spec', p.avatar_spec,
      'avatar_png_path', p.avatar_png_path
    ),
    'highlights', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', h.id, 'kind', h.kind, 'start_s', h.start_s, 'end_s', h.end_s,
        'clip_path', h.clip_path, 'reel_path', h.reel_path, 'caption', h.caption, 'score', h.score
      ) order by h.score desc)
      from public.highlights h where h.session_id = s.id
    ), '[]'::jsonb)
  )
  from public.sessions s
  join public.players p on p.id = s.player_id
  where s.id = p_id and s.status = 'ready';
$$;

revoke all on function public.get_shared_session(uuid) from public;
grant execute on function public.get_shared_session(uuid) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Realtime en sessions (progreso en vivo; el dueño recibe cambios por su política select)
-- ---------------------------------------------------------------------------
do $$ begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'sessions'
  ) then
    alter publication supabase_realtime add table public.sessions;
  end if;
end $$;
alter table public.sessions replica identity full;

-- ---------------------------------------------------------------------------
-- Storage. Convención de rutas: {player_id}/{archivo}
--   privados: selfies, videos   públicos (lectura por URL): avatars, highlights, share
-- El cliente escribe SOLO en selfies, videos y avatars (en su carpeta). highlights y share los
-- escribe únicamente la service role. No hay select público sobre storage.objects: los buckets
-- públicos se leen por su URL pública, sin poder listar.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('selfies',    'selfies',    false,   10485760, array['image/jpeg', 'image/png', 'image/webp']),
  ('videos',     'videos',     false,  524288000, array['video/mp4', 'video/quicktime', 'video/webm']),
  ('avatars',    'avatars',    true,     5242880, array['image/png', 'image/webp']),
  ('highlights', 'highlights', true,   104857600, array['video/mp4', 'image/jpeg', 'image/png']),
  ('share',      'share',      true,   209715200, array['video/mp4', 'image/png', 'image/jpeg'])
on conflict (id) do update
  set file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Nombres de políticas de versiones previas
drop policy if exists usports_objects_select_public on storage.objects;
drop policy if exists usports_objects_update_own on storage.objects;
drop policy if exists usports_objects_delete_own on storage.objects;
drop policy if exists usports_objects_insert_own on storage.objects;
drop policy if exists usports_objects_select_own on storage.objects;

create policy usports_objects_select_own on storage.objects for select to authenticated
  using (bucket_id in ('selfies', 'videos', 'avatars', 'highlights', 'share')
         and (storage.foldername(name))[1] = auth.uid()::text);

create policy usports_objects_insert_own on storage.objects for insert to authenticated
  with check (bucket_id in ('selfies', 'videos', 'avatars')
              and (storage.foldername(name))[1] = auth.uid()::text);

create policy usports_objects_update_own on storage.objects for update to authenticated
  using (bucket_id in ('selfies', 'videos', 'avatars')
         and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id in ('selfies', 'videos', 'avatars')
              and (storage.foldername(name))[1] = auth.uid()::text);

create policy usports_objects_delete_own on storage.objects for delete to authenticated
  using (bucket_id in ('selfies', 'videos', 'avatars')
         and (storage.foldername(name))[1] = auth.uid()::text);

-- ---------------------------------------------------------------------------
-- Seed: cancha demo con calibración placeholder (reemplazar al medir la cancha real)
-- Orden de esquinas: baseline_left, baseline_right, halfline_right, halfline_left.
-- ---------------------------------------------------------------------------
insert into public.courts (id, name, calibration) values (
  'demo-court',
  'Cancha demo',
  '{"corners":[{"x":0.06,"y":0.86},{"x":0.94,"y":0.86},{"x":0.78,"y":0.34},{"x":0.22,"y":0.34}],"width_m":15,"length_m":14,"placeholder":true}'::jsonb
)
on conflict (id) do nothing;
