-- CS-035: resultado de la identificación del jugador en la sesión: {confirmed, confidence, reason}.
-- La escribe solo el worker (service role). Con confirmed=false la sesión queda `ready` sin metrics.
alter table public.sessions add column if not exists match jsonb;
