-- 0002: bucket privado del worker (estado del pipeline y tracks.json).
-- Sin políticas para clientes: solo el service role (que ignora RLS) puede leer o escribir.
-- Motivo: el estado vivía en videos/{uid}/..., donde el jugador puede escribir y falsificarlo.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('worker', 'worker', false, 104857600, array['application/json'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;
