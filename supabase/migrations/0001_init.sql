-- USports · 0001_init
-- Tablas, RLS, buckets de Storage, Realtime y seed. Pensado para pegarse completo en el
-- SQL editor de Supabase (o `supabase db push`). Se puede ejecutar más de una vez.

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
-- Código de jugador: US- + 4 caracteres sin ambiguos (sin 0/O, 1/I/L)
-- ---------------------------------------------------------------------------
create or replace function public.generate_player_code()
returns text
language plpgsql
volatile
as $$
declare
  alphabet constant text := '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  candidate text;
  i int;
begin
  loop
    candidate := 'US-';
    for i in 1..4 loop
      candidate := candidate || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    end loop;
    exit when not exists (select 1 from public.players where player_code = candidate);
  end loop;
  return candidate;
end $$;

-- ---------------------------------------------------------------------------
-- Tablas
-- ---------------------------------------------------------------------------
create table if not exists public.players (
  id              uuid primary key references auth.users (id) on delete cascade, -- = auth.uid()
  player_code     text not null unique default public.generate_player_code()
                  check (player_code ~ '^US-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}$'),
  display_name    text not null default 'Jugador',
  avatar_spec     jsonb,
  selfie_path     text,
  avatar_png_path text,
  created_at      timestamptz not null default now()
);

create table if not exists public.courts (
  id          text primary key,
  name        text not null,
  calibration jsonb not null, -- ver contracts/calibration.schema.json (4 esquinas)
  created_at  timestamptz not null default now()
);

create table if not exists public.sessions (
  id          uuid primary key default gen_random_uuid(),
  player_id   uuid not null references public.players (id) on delete cascade,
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
-- RLS
-- El worker usa la service role key, que salta RLS.
-- ---------------------------------------------------------------------------
alter table public.players    enable row level security;
alter table public.courts     enable row level security;
alter table public.sessions   enable row level security;
alter table public.highlights enable row level security;

-- players: cada quien lo suyo; además se ve el perfil de quien tiene una sesión lista (página para compartir)
drop policy if exists players_select_own on public.players;
create policy players_select_own on public.players for select to authenticated
  using (id = auth.uid());

drop policy if exists players_select_shared on public.players;
create policy players_select_shared on public.players for select to anon, authenticated
  using (exists (select 1 from public.sessions s where s.player_id = players.id and s.status = 'ready'));

drop policy if exists players_insert_own on public.players;
create policy players_insert_own on public.players for insert to authenticated
  with check (id = auth.uid());

drop policy if exists players_update_own on public.players;
create policy players_update_own on public.players for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists players_delete_own on public.players;
create policy players_delete_own on public.players for delete to authenticated
  using (id = auth.uid());

-- courts: catálogo de solo lectura
drop policy if exists courts_select_all on public.courts;
create policy courts_select_all on public.courts for select to anon, authenticated using (true);

-- sessions
drop policy if exists sessions_select_own on public.sessions;
create policy sessions_select_own on public.sessions for select to authenticated
  using (player_id = auth.uid());

-- Lectura pública por id de una sesión lista (compartir). Los ids son uuid no adivinables.
drop policy if exists sessions_select_ready on public.sessions;
create policy sessions_select_ready on public.sessions for select to anon, authenticated
  using (status = 'ready');

drop policy if exists sessions_insert_own on public.sessions;
create policy sessions_insert_own on public.sessions for insert to authenticated
  with check (player_id = auth.uid() and status <> 'ready');

-- El cliente nunca marca una sesión como ready/failed: eso lo hace el worker.
drop policy if exists sessions_update_own on public.sessions;
create policy sessions_update_own on public.sessions for update to authenticated
  using (player_id = auth.uid())
  with check (player_id = auth.uid() and status in ('checked_in', 'recording', 'processing'));

drop policy if exists sessions_delete_own on public.sessions;
create policy sessions_delete_own on public.sessions for delete to authenticated
  using (player_id = auth.uid());

-- highlights: dueño de la sesión (todo) y lectura pública si la sesión está lista
drop policy if exists highlights_select_own on public.highlights;
create policy highlights_select_own on public.highlights for select to authenticated
  using (exists (select 1 from public.sessions s where s.id = highlights.session_id and s.player_id = auth.uid()));

drop policy if exists highlights_select_ready on public.highlights;
create policy highlights_select_ready on public.highlights for select to anon, authenticated
  using (exists (select 1 from public.sessions s where s.id = highlights.session_id and s.status = 'ready'));

drop policy if exists highlights_write_own on public.highlights;
create policy highlights_write_own on public.highlights for all to authenticated
  using (exists (select 1 from public.sessions s where s.id = highlights.session_id and s.player_id = auth.uid()))
  with check (exists (select 1 from public.sessions s where s.id = highlights.session_id and s.player_id = auth.uid()));

-- ---------------------------------------------------------------------------
-- Realtime en sessions (progreso en vivo)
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
--   privados: selfies, videos   públicos: avatars, highlights, share
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public) values
  ('selfies',    'selfies',    false),
  ('videos',     'videos',     false),
  ('avatars',    'avatars',    true),
  ('highlights', 'highlights', true),
  ('share',      'share',      true)
on conflict (id) do nothing;

-- Dueño (primera carpeta = auth.uid()) puede leer/escribir sus archivos en cualquier bucket.
drop policy if exists usports_objects_select_own on storage.objects;
create policy usports_objects_select_own on storage.objects for select to authenticated
  using (bucket_id in ('selfies', 'videos', 'avatars', 'highlights', 'share')
         and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists usports_objects_insert_own on storage.objects;
create policy usports_objects_insert_own on storage.objects for insert to authenticated
  with check (bucket_id in ('selfies', 'videos', 'avatars', 'highlights', 'share')
              and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists usports_objects_update_own on storage.objects;
create policy usports_objects_update_own on storage.objects for update to authenticated
  using (bucket_id in ('selfies', 'videos', 'avatars', 'highlights', 'share')
         and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists usports_objects_delete_own on storage.objects;
create policy usports_objects_delete_own on storage.objects for delete to authenticated
  using (bucket_id in ('selfies', 'videos', 'avatars', 'highlights', 'share')
         and (storage.foldername(name))[1] = auth.uid()::text);

-- Lectura pública de buckets públicos
drop policy if exists usports_objects_select_public on storage.objects;
create policy usports_objects_select_public on storage.objects for select to anon, authenticated
  using (bucket_id in ('avatars', 'highlights', 'share'));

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
