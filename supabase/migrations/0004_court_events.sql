-- USports · 0004_court_events (CS-028)
-- Eventos públicos de una cancha para la TV y la fila de llegadas: player_joined, avatar_ready y
-- player_on_court. Se registran con triggers sobre sessions y players en una bitácora con seq
-- monotónico, y se leen SOLO con court_events(court_id, after_seq), que se puede ejecutar con la
-- anon key y devuelve únicamente datos públicos: código, alias y el avatar del bucket público.
-- Nunca selfie_path, video_path, ids de auth ni tokens. Se puede ejecutar más de una vez.
-- CS-051 reemplaza court_events con `create or replace` y amplía court_event_log_kind_check.

-- ---------------------------------------------------------------------------
-- Bitácora (sin acceso directo de anon ni authenticated)
-- ---------------------------------------------------------------------------
create table if not exists public.court_event_log (
  seq        bigint generated always as identity primary key,
  court_id   text not null references public.courts (id) on delete cascade,
  kind       text not null,
  player_id  uuid not null references public.players (id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.court_event_log drop constraint if exists court_event_log_kind_check;
alter table public.court_event_log add constraint court_event_log_kind_check
  check (kind in ('player_joined', 'avatar_ready', 'player_on_court'));

create index if not exists court_event_log_court_seq_idx on public.court_event_log (court_id, seq);

revoke all on public.court_event_log from anon, authenticated;
alter table public.court_event_log enable row level security;

-- ---------------------------------------------------------------------------
-- Triggers: sessions (llegada y entrada a la cancha) y players (avatar listo)
-- ---------------------------------------------------------------------------
create or replace function public.log_session_court_events()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  has_avatar boolean;
begin
  if new.court_id is null then
    return new;
  end if;

  if tg_op = 'INSERT' then
    insert into public.court_event_log (court_id, kind, player_id)
    values (new.court_id, 'player_joined', new.player_id);

    -- Si el jugador ya tenía avatar, la cancha lo puede mostrar de inmediato.
    select p.avatar_png_path is not null and p.avatar_spec is not null
      into has_avatar
      from public.players p where p.id = new.player_id;
    if coalesce(has_avatar, false) then
      insert into public.court_event_log (court_id, kind, player_id)
      values (new.court_id, 'avatar_ready', new.player_id);
    end if;
  end if;

  if new.status = 'recording'
     and (tg_op = 'INSERT' or old.status is distinct from new.status) then
    insert into public.court_event_log (court_id, kind, player_id)
    values (new.court_id, 'player_on_court', new.player_id);
  end if;

  return new;
end $$;

revoke execute on function public.log_session_court_events() from anon, authenticated, public;

drop trigger if exists sessions_court_events on public.sessions;
create trigger sessions_court_events
  after insert or update of status on public.sessions
  for each row execute function public.log_session_court_events();

create or replace function public.log_player_avatar_ready()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  active_court text;
begin
  if new.avatar_png_path is null or new.avatar_spec is null then
    return new;
  end if;
  if tg_op = 'UPDATE'
     and old.avatar_png_path is not distinct from new.avatar_png_path
     and old.avatar_spec is not distinct from new.avatar_spec then
    return new;
  end if;

  -- La cancha donde el jugador está ahora: su última sesión activa con cancha.
  select s.court_id into active_court
    from public.sessions s
   where s.player_id = new.id
     and s.court_id is not null
     and s.status in ('checked_in', 'recording')
   order by s.started_at desc
   limit 1;

  if active_court is not null then
    insert into public.court_event_log (court_id, kind, player_id)
    values (active_court, 'avatar_ready', new.id);
  end if;
  return new;
end $$;

revoke execute on function public.log_player_avatar_ready() from anon, authenticated, public;

drop trigger if exists players_avatar_ready on public.players;
create trigger players_avatar_ready
  after insert or update of avatar_png_path, avatar_spec on public.players
  for each row execute function public.log_player_avatar_ready();

-- ---------------------------------------------------------------------------
-- Lectura pública: eventos de UNA cancha después de after_seq, como un arreglo jsonb en orden de seq
-- (hasta 200 por llamada). Mismo formato de respuesta que get_shared_session: un solo jsonb.
-- ---------------------------------------------------------------------------
create or replace function public.court_events(court_id text, after_seq bigint default 0)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(x.ev order by x.seq), '[]'::jsonb)
    from (
      select e.seq,
             jsonb_build_object(
               'seq', e.seq,
               'kind', e.kind,
               'court_id', e.court_id,
               'player_code', p.player_code,
               'alias', p.display_name,
               'at', e.created_at
             )
             || case when e.kind = 'avatar_ready'
                  then jsonb_build_object('avatar_spec', p.avatar_spec, 'avatar_png_path', p.avatar_png_path)
                  else '{}'::jsonb
                end as ev
        from public.court_event_log e
        join public.players p on p.id = e.player_id
       where e.court_id = court_events.court_id
         and e.seq > court_events.after_seq
         and (e.kind <> 'avatar_ready' or (p.avatar_png_path is not null and p.avatar_spec is not null))
       order by e.seq
       limit 200
    ) x;
$$;

revoke all on function public.court_events(text, bigint) from public;
grant execute on function public.court_events(text, bigint) to anon, authenticated;
