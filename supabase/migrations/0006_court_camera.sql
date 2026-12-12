-- 0006 (CS-048): estado de la cámara fija de cada cancha. Se puede ejecutar más de una vez.

-- Latido del worker: {connected, fps, latency_ms, last_frame_at, error}. `courts` es de lectura pública, así que aquí
-- nunca va la fuente de la cámara ni el texto de una excepción. Solo escribe la service role.
alter table public.courts add column if not exists camera_status jsonb;

-- La miniatura de la cámara es un JPEG y el bucket privado `worker` (0002) solo admitía JSON.
update storage.buckets
   set allowed_mime_types = array['application/json', 'image/jpeg']
 where id = 'worker';
