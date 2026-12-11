-- CS-021: ruta de la escena de cancha (court_scene) de cada sesión, en el bucket privado `worker`.
-- La escribe solo el worker (service role); formato `worker/{player_id}/{session_id}/scene.json`.
alter table public.sessions add column if not exists scene_path text;
