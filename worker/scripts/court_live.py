"""CLI (CS-027): court_live.py --court demo-court --source rtsp://…|0|video.mp4|station:<courtId>

Lee la cámara fija de la cancha, trackea en ventanas de 1 s y publica `court_scene_chunk` en el canal
Supabase Realtime `court:{courtId}` (evento `chunk`). No guarda video: solo publica posiciones y poses.
Corre en la Mac (MPS) o en una PC junto a la cancha, no en Vercel. Ver docs/LIVE.md.
"""

from __future__ import annotations

import argparse
from datetime import datetime, timedelta, timezone
import logging
import math
from pathlib import Path
import sys
import time

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from usports.contracts import CourtCalibration  # noqa: E402
from usports.court import check_calibration, fallback_calibration  # noqa: E402
from usports.live import LiveWorker, MemoryPublisher, RealtimePublisher, topic  # noqa: E402
from usports import live_source, station_source  # noqa: E402
from usports.settings import get_settings  # noqa: E402

log = logging.getLogger("court_live")
LIVE_STATUSES = ["checked_in", "recording"]
CHECKIN_TTL_S = 3.0
CHECKIN_WINDOW = timedelta(hours=3)  # la misma ventana que `RESUME_WINDOW_MS` en la web


def load_calibration(client, court_id: str) -> CourtCalibration | None:
    try:
        rows = client.table("courts").select("calibration").eq("id", court_id).limit(1).execute().data
        if rows and rows[0].get("calibration"):
            return CourtCalibration.model_validate(rows[0]["calibration"])
    except Exception as e:  # noqa: BLE001 - sin calibración: estimación por perspectiva
        log.warning("sin calibración de %s (%s); uso la estimación por perspectiva", court_id, e)
    return None


def log_calibration(cal: CourtCalibration | None) -> None:
    """Deja al arrancar las medidas que se van a usar y los avisos de la calibración."""
    used = cal or fallback_calibration()
    log.info("calibración: ancho=%g m largo=%g m", used.width_m, used.length_m)
    for warning in check_calibration(used):
        log.warning("calibración: %s", warning)


def checkin_reader(client, court_id: str, ttl: float = CHECKIN_TTL_S):
    """-> callable con los check-ins activos de la cancha, en la forma que espera `roster.build`.
    Consulta a lo más cada `ttl` s; si la red falla, `LiveWorker` sigue con los últimos conocidos."""
    cache: dict = {"at": -1e9, "rows": []}

    def read() -> list[dict]:
        now = time.monotonic()
        if now - cache["at"] < ttl:
            return cache["rows"]
        rows = (
            client.table("sessions")
            .select("status, players(player_code, display_name, avatar_spec)")
            .eq("court_id", court_id)
            .in_("status", LIVE_STATUSES)
            .gte("started_at", (datetime.now(timezone.utc) - CHECKIN_WINDOW).isoformat())
            .execute()
            .data
        )
        out, seen = [], set()
        for r in rows or []:
            p = r.get("players") or {}
            if p.get("player_code") and p["player_code"] not in seen:
                seen.add(p["player_code"])
                out.append(
                    {
                        "player_code": p["player_code"],
                        "display_name": p.get("display_name"),
                        "avatar_spec": p.get("avatar_spec"),
                        "checked_in": True,
                        "session_active": True,
                    }
                )
        cache.update(at=now, rows=out)
        return out

    return read


class LoggingPublisher:
    """Publica y deja una línea `clave=valor` por chunk: qué vio el tracker, qué identidad salió y la latencia."""

    def __init__(self, inner) -> None:
        self.inner = inner
        self.worker: LiveWorker | None = None  # se asigna en `main`; solo se lee su búfer e identidades

    def publish(self, topic: str, event: str, payload: dict) -> None:
        try:
            self.inner.publish(topic, event, payload)
        finally:
            try:  # un fallo del diagnóstico no debe parecer un fallo de publicación
                log.info("%s", chunk_line(payload, self.worker))
            except Exception as e:  # noqa: BLE001
                log.warning("sin línea de diagnóstico: %s", e)
            if isinstance(self.inner, MemoryPublisher):
                self.inner.messages.clear()  # en --dry-run no se acumula nada


def _identity(ident: dict | None) -> str:
    if ident is None:
        return "sin-identidad"
    name = ident.get("player_code") if ident.get("is_registered") else ident.get("display_name")
    return str(name or "sin-identidad").replace(" ", "_")


def chunk_line(payload: dict, worker: LiveWorker | None) -> str:
    """`detectados` es por tid crudo: cuadros de la ventana del chunk en que salió / cuadros trackeados."""
    c = payload["chunk"]
    published = sorted({p["track_id"] for f in c["frames"] for p in f["players"]})
    window, identities = [], {}
    if worker is not None:
        lo = math.floor(c["t0"] / worker.window_s + 1e-9) * worker.window_s
        window = [s for s in worker._buffer if lo - 1e-6 <= s.t < lo + worker.window_s - 1e-6]
        identities = worker._identities
    seen: dict[int, int] = {}
    for s in window:
        for p in s.frame.players:
            seen[p.track_id] = seen.get(p.track_id, 0) + 1
    detected = ",".join(f"{tid}:{n}/{len(window)}" for tid, n in sorted(seen.items()))
    identity = ",".join(f"{tid}:{_identity(identities.get(tid))}" for tid in published)
    return (
        f"chunk seq={c['seq']} cuadros={len(c['frames'])} jugadores={len(published)} "
        f"detectados={detected or '-'} publicados={','.join(map(str, published)) or '-'} "
        f"identidad={identity or '-'} stride={payload['stride']} latencia={payload['latency_ms']}ms"
    )


def open_frames(source: str, bucket_factory):
    """Fuente de cuadros según `--source`. `station:<courtId>` lee los tramos que sube el celular
    (`/court/[courtId]/camera`, CS-055) del bucket `videos`; lo demás va a `live_source` (RTSP, webcam, archivo).
    `bucket_factory()` da el bucket `videos` y solo se llama para la estación."""
    if str(source).startswith(station_source.PREFIX):
        court_id = station_source.parse_station(source)
        if court_id is None:
            raise SystemExit(f"--source inválido: {source!r} (usa station:<courtId>)")
        return station_source.frames(court_id, bucket_factory())
    return live_source.frames(source)


def main() -> None:
    ap = argparse.ArgumentParser(description="Worker casi en vivo: cámara de la cancha → escena por Realtime.")
    ap.add_argument("--court", required=True, help="id de la cancha (courts.id), p. ej. demo-court")
    ap.add_argument("--source", required=True, help="rtsp://…, índice de webcam (0), un video en bucle o station:<courtId> (celular en /court/<id>/camera)")
    ap.add_argument("--imgsz", type=int, default=640)
    ap.add_argument("--dry-run", action="store_true", help="no publica: imprime un resumen de cada chunk")
    args = ap.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")

    from usports.tracking import UltralyticsPose, pick_device

    device = pick_device()
    calibration, checkins = None, (lambda: [])
    client = None
    if args.dry_run:
        publisher = MemoryPublisher()
    else:
        from supabase import create_client

        s = get_settings()
        url, key = s.require("supabase_url"), s.require("supabase_service_role_key")
        client = create_client(url, key)
        calibration = load_calibration(client, args.court)
        checkins = checkin_reader(client, args.court)
        publisher = RealtimePublisher(url, key)

    log_calibration(calibration)
    publisher = LoggingPublisher(publisher)
    tracker = UltralyticsPose(args.imgsz, device)  # una sola instancia: ByteTrack persiste entre ventanas
    worker = LiveWorker(args.court, tracker, publisher, calibration=calibration, checkins=checkins)
    publisher.worker = worker
    log.info("en vivo: %s → %s (%s). Sin video a disco.", args.source, topic(args.court), device)

    try:
        worker.run(open_frames(args.source, lambda: _videos_bucket(client)))
    except KeyboardInterrupt:
        log.info("detenido; %s chunks publicados", worker.seq)

def _videos_bucket(client):
    """Bucket `videos` con service role (la estación lee aunque sea --dry-run)."""
    if client is None:
        from supabase import create_client

        s = get_settings()
        client = create_client(s.require("supabase_url"), s.require("supabase_service_role_key"))
    return client.storage.from_("videos")


if __name__ == "__main__":
    main()
