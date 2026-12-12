-- 0007 (CS-051): tablet de la cancha. Emparejamiento con código de un solo uso, la fila de turnos de foto
-- y los eventos `photo_requested` / `photo_taken` en `court_events` (CS-028). Se puede ejecutar más de una vez.
-- Estas tablas solo las toca la service role (las rutas /api/kiosk): anon y authenticated no tienen acceso,
-- así que la tablet, que no es un usuario de Supabase, tampoco puede leer fotos ni turnos desde el navegador.

-- ---------------------------------------------------------------------------
-- Emparejamiento: códigos de un solo uso (solo su hash) y una tablet por cancha (solo el hash de su token)
-- ---------------------------------------------------------------------------
create table if not exists public.kiosk_pairing_codes (
  code_hash  text primary key,
  court_id   text not null references public.courts (id) on delete cascade,
  expires_at timestamptz not null,
  used_at    timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists kiosk_pairing_codes_court_idx on public.kiosk_pairing_codes (court_id);

create table if not exists public.kiosk_devices (
  court_id     text primary key references public.courts (id) on delete cascade,
  token_hash   text not null unique,
  paired_at    timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Turnos de foto: una fila de espera por cancha. Un solo turno activo (`in_turn`) por cancha y un solo
-- turno abierto por jugador. `expires_at` = 2 min desde que empieza el turno (el servidor lo fija).
-- ---------------------------------------------------------------------------
create table if not exists public.photo_turns (
  id           uuid primary key default gen_random_uuid(),
  court_id     text not null references public.courts (id) on delete cascade,
  player_id    uuid not null references public.players (id) on delete cascade,
  status       text not null default 'waiting',
  created_at   timestamptz not null default now(),
  activated_at timestamptz,
  expires_at   timestamptz not null,
  resolved_at  timestamptz
);

alter table public.photo_turns drop constraint if exists photo_turns_status_check;
alter table public.photo_turns add constraint photo_turns_status_check
  check (status in ('waiting', 'in_turn', 'taken', 'cancelled', 'expired'));

create unique index if not exists photo_turns_one_open_per_player on public.photo_turns (player_id)
  where status in ('waiting', 'in_turn');
create unique index if not exists photo_turns_one_active_per_court on public.photo_turns (court_id)
  where status = 'in_turn';
create index if not exists photo_turns_court_idx on public.photo_turns (court_id, created_at);

create or replace function public.photo_turns_stamp()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'in_turn' and (tg_op = 'INSERT' or old.status is distinct from 'in_turn') then
    new.activated_at := coalesce(new.activated_at, now());
  end if;
  if new.status in ('taken', 'cancelled', 'expired') and (tg_op = 'INSERT' or old.status is distinct from new.status) then
    new.resolved_at := coalesce(new.resolved_at, now());
  end if;
  return new;
end $$;

revoke execute on function public.photo_turns_stamp() from anon, authenticated, public;

drop trigger if exists photo_turns_stamp on public.photo_turns;
create trigger photo_turns_stamp
  before insert or update of status on public.photo_turns
  for each row execute function public.photo_turns_stamp();

revoke all on public.kiosk_pairing_codes, public.kiosk_devices, public.photo_turns from anon, authenticated;
alter table public.kiosk_pairing_codes enable row level security;
alter table public.kiosk_devices enable row level security;
alter table public.photo_turns enable row level security;

-- ---------------------------------------------------------------------------
-- Eventos de la cancha: photo_requested (empieza su turno) y photo_taken (la tablet subió su foto)
-- ---------------------------------------------------------------------------
alter table public.court_event_log drop constraint if exists court_event_log_kind_check;
alter table public.court_event_log add constraint court_event_log_kind_check
  check (kind in ('player_joined', 'avatar_ready', 'player_on_court', 'photo_requested', 'photo_taken'));

create or replace function public.log_photo_turn_events()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'in_turn' and (tg_op = 'INSERT' or old.status is distinct from new.status) then
    insert into public.court_event_log (court_id, kind, player_id)
    values (new.court_id, 'photo_requested', new.player_id);
  elsif new.status = 'taken' and (tg_op = 'INSERT' or old.status is distinct from new.status) then
    insert into public.court_event_log (court_id, kind, player_id)
    values (new.court_id, 'photo_taken', new.player_id);
  end if;
  return new;
end $$;

revoke execute on function public.log_photo_turn_events() from anon, authenticated, public;

drop trigger if exists photo_turns_court_events on public.photo_turns;
create trigger photo_turns_court_events
  after insert or update of status on public.photo_turns
  for each row execute function public.log_photo_turn_events();

-- court_events de CS-028 con los dos eventos nuevos. Siguen siendo solo datos públicos: código y alias
-- (nunca rutas privadas de fotos o videos, ids de auth ni tokens); el avatar solo viaja en `avatar_ready`.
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
         and e.kind in ('player_joined', 'avatar_ready', 'player_on_court', 'photo_requested', 'photo_taken')
         and (e.kind <> 'avatar_ready' or (p.avatar_png_path is not null and p.avatar_spec is not null))
       order by e.seq
       limit 200
    ) x;
$$;

revoke all on function public.court_events(text, bigint) from public;
grant execute on function public.court_events(text, bigint) to anon, authenticated;
