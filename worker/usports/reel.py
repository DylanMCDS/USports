"""CS-010: reel vertical 9:16 (1080x1920) con el avatar del jugador.

Estructura: intro 1.5 s (avatar + nombre en foco) -> N clips que siguen al jugador (anillo bajo los pies, etiqueta
con su player code, tarjeta de stat) -> outro 2.5 s (stats clave + marca USPORTS). Cada cuadro se compone con
OpenCV/PIL y se envía por stdin a ffmpeg (H.264 yuv420p, +faststart); el ffmpeg de Homebrew no trae `drawtext`,
así que el texto se dibuja con PIL usando las tipografías del diseño (assets/*.ttf, convertidas de web/public/fonts).

`quality="fast"` renderiza a 720x1280 a 24 fps y ffmpeg escala a 1080x1920 (presupuesto de 1 vCPU, CS-019).
"""

from __future__ import annotations

import math
import subprocess
import tempfile
import time
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path
from typing import Any

import cv2
import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont
from scipy.ndimage import gaussian_filter1d

ASSETS = Path(__file__).parent / "assets"
OUT_W, OUT_H = 1080, 1920
INTRO_S = 1.5
OUTRO_S = 2.5
FADE_S = 0.12
MAX_BYTES = 15 * 1024 * 1024
TARGET_BYTES = 11 * 1024 * 1024

# tokens de web/DESIGN.md (RGB)
BG = (0x0B, 0x0D, 0x10)
SURFACE = (0x15, 0x18, 0x1D)
LINE = (0x26, 0x2B, 0x33)
LINE_STRONG = (0x5C, 0x65, 0x70)
TEXT = (0xF4, 0xF1, 0xEA)
TEXT_2 = (0x9B, 0xA1, 0xA9)
ACCENT = (0xFF, 0x5A, 0x1F)
GLOW = (0xFF, 0xD7, 0xA8)

QUALITY = {
    "high": {"fps": 30, "scale": 1.0, "preset": "veryfast", "crf": 21},
    "fast": {"fps": 24, "scale": 2 / 3, "preset": "ultrafast", "crf": 25},
}


@dataclass
class ReelResult:
    reel_file: Path
    clip_files: list[Path] = field(default_factory=list)
    duration_s: float = 0.0
    size_bytes: int = 0
    render_s: float = 0.0


# --- tipografías y capas ----------------------------------------------------------------------------------------
@lru_cache(maxsize=64)
def _font(family: str, size: int, weight: int) -> ImageFont.FreeTypeFont:
    f = ImageFont.truetype(str(ASSETS / ("BigShouldersDisplay-var.ttf" if family == "display" else "Manrope-var.ttf")), size)
    f.set_variation_by_axes([weight])
    return f


def _spaced(draw: ImageDraw.ImageDraw, xy, text: str, font, fill, spacing: float = 0.0, anchor_center: bool = False):
    """Texto con tracking. xy = esquina superior izquierda (o centro horizontal si anchor_center)."""
    widths = [font.getlength(c) for c in text]
    total = sum(widths) + spacing * (len(text) - 1)
    x, y = xy
    if anchor_center:
        x -= total / 2
    for c, w in zip(text, widths):
        draw.text((x, y), c, font=font, fill=fill)
        x += w + spacing
    return total


def _text_width(font, text: str, spacing: float = 0.0) -> float:
    return sum(font.getlength(c) for c in text) + spacing * (len(text) - 1)


def _to_bgra(img: Image.Image) -> tuple[np.ndarray, np.ndarray]:
    a = np.asarray(img.convert("RGBA"))
    return np.ascontiguousarray(a[..., 2::-1]), np.ascontiguousarray(a[..., 3])  # BGR, alpha


def _blend(frame: np.ndarray, bgr: np.ndarray, alpha: np.ndarray, x: int, y: int, k: float = 1.0) -> None:
    """Mezcla en sitio `bgr` con `alpha` (uint8) sobre `frame` en (x, y), con opacidad global k."""
    if k <= 0:
        return
    h, w = alpha.shape
    fh, fw = frame.shape[:2]
    x0, y0, x1, y1 = max(x, 0), max(y, 0), min(x + w, fw), min(y + h, fh)
    if x0 >= x1 or y0 >= y1:
        return
    sl = (slice(y0 - y, y1 - y), slice(x0 - x, x1 - x))
    a = alpha[sl].astype(np.float32) * (k / 255.0)
    roi = frame[y0:y1, x0:x1]
    r = roi.astype(np.float32)
    r += (bgr[sl].astype(np.float32) - r) * a[..., None]
    roi[:] = np.clip(r, 0, 255).astype(np.uint8)


def _ease(x: float) -> float:
    x = min(max(x, 0.0), 1.0)
    return 1 - (1 - x) ** 3


class _Style:
    """Todo el layout está en unidades de diseño 1080x1920; `s` escala al canvas interno."""

    def __init__(self, scale: float):
        self.s = scale
        self.w = int(round(OUT_W * scale))
        self.h = int(round(OUT_H * scale))

    def px(self, v: float) -> int:
        return int(round(v * self.s))


# --- piezas gráficas ---------------------------------------------------------------------------------------------
def _ball_mark(size: int) -> Image.Image:
    im = Image.new("RGBA", (size * 4, size * 4), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    S = size * 4 / 24
    d.ellipse((2 * S, 2 * S, 22 * S, 22 * S), fill=ACCENT + (255,))
    ink = BG + (255,)
    w = max(2, int(1.4 * S))
    d.line((12 * S, 2 * S, 12 * S, 22 * S), fill=ink, width=w)
    d.line((2 * S, 12 * S, 22 * S, 12 * S), fill=ink, width=w)
    d.arc((-6 * S, 5 * S, 6 * S, 19 * S), -90, 90, fill=ink, width=w)
    d.arc((18 * S, 5 * S, 30 * S, 19 * S), 90, 270, fill=ink, width=w)
    return im.resize((size, size), Image.LANCZOS)


def _wordmark(st: _Style, height: float, fill=TEXT) -> Image.Image:
    """Marca: balón + USPORTS en display extrabold."""
    fs = st.px(height)
    font = _font("display", fs, 800)
    spacing = fs * 0.06
    tw = int(_text_width(font, "USPORTS", spacing)) + 4
    mark = _ball_mark(int(fs * 0.86))
    gap = int(fs * 0.22)
    im = Image.new("RGBA", (mark.width + gap + tw, int(fs * 1.15)), (0, 0, 0, 0))
    im.paste(mark, (0, int(fs * 0.14)), mark)
    _spaced(ImageDraw.Draw(im), (mark.width + gap, -int(fs * 0.04)), "USPORTS", font, fill + (255,), spacing)
    return im


def _chip(st: _Style, text: str, fs: float = 34, pad_x: float = 26, pad_y: float = 12) -> Image.Image:
    font = _font("display", st.px(fs), 700)
    tw = int(_text_width(font, text, st.px(2)))
    w, h = tw + 2 * st.px(pad_x), st.px(fs) + 2 * st.px(pad_y)
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((0, 0, w - 1, h - 1), radius=h // 2, fill=SURFACE + (225,), outline=LINE_STRONG + (255,), width=max(2, st.px(2)))
    _spaced(d, (st.px(pad_x), st.px(pad_y) - st.px(fs * 0.1)), text, font, TEXT + (255,), st.px(2))
    return im


def _label_pill(st: _Style, text: str) -> Image.Image:
    """Etiqueta flotante sobre la cabeza: pastilla con el player code y un piquito hacia abajo."""
    font = _font("display", st.px(38), 800)
    tw = int(_text_width(font, text, st.px(2)))
    pw, ph = tw + st.px(44), st.px(64)
    tip = st.px(14)
    im = Image.new("RGBA", (pw, ph + tip), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((0, 0, pw - 1, ph - 1), radius=ph // 2, fill=ACCENT + (255,))
    d.polygon([(pw // 2 - tip, ph - 2), (pw // 2 + tip, ph - 2), (pw // 2, ph + tip)], fill=ACCENT + (255,))
    _spaced(d, (st.px(22), st.px(8)), text, font, BG + (255,), st.px(2))
    return im


def _stat_card(st: _Style, label: str, value: str, unit: str) -> Image.Image:
    """Tarjeta de stat: barra de acento, etiqueta, número display enorme + unidad en Manrope a 50 %."""
    W, Hh = st.px(900), st.px(340)
    im = Image.new("RGBA", (W, Hh), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((0, 0, W - 1, Hh - 1), radius=st.px(28), fill=BG + (205,), outline=LINE + (255,), width=max(1, st.px(2)))
    d.rounded_rectangle((st.px(36), st.px(44), st.px(36) + st.px(10), Hh - st.px(44)), radius=st.px(5), fill=ACCENT + (255,))
    x = st.px(78)
    _spaced(d, (x, st.px(36)), label, _font("body", st.px(32), 800), ACCENT + (255,), st.px(4))
    big = _font("display", st.px(250 if len(value) <= 5 else 190), 800)
    d.text((x, st.px(60) if len(value) <= 5 else st.px(100)), value, font=big, fill=TEXT + (255,))
    if unit:
        vw = big.getlength(value)
        d.text((x + vw + st.px(16), st.px(226)), unit, font=_font("body", st.px(60), 700), fill=TEXT_2 + (255,))
    return im


def _vertical_gradient(st: _Style) -> np.ndarray:
    """Viñeta de contraste (uint8 HxWx3) para que overlays y cuerpo del video respiren."""
    y = np.linspace(0, 1, st.h, dtype=np.float32)
    top = np.clip(1 - y / 0.16, 0, 1) ** 1.6 * 0.62
    bot = np.clip((y - 0.62) / 0.38, 0, 1) ** 1.5 * 0.80
    dark = np.clip(top + bot, 0, 0.9)
    mult = (1 - dark)[:, None, None] * np.ones((1, st.w, 3), np.float32)
    xx = np.linspace(-1, 1, st.w, dtype=np.float32)[None, :, None]
    mult *= 1 - 0.18 * np.clip(np.abs(xx) - 0.5, 0, 1) * 2
    return (mult * 255).astype(np.uint8)


def _stage_background(st: _Style, focus_y: float = 0.70, strength: float = 1.0) -> np.ndarray:
    """Fondo de foco: asfalto de noche, cono de luz cálida y piscina de luz en el suelo con arco de cancha."""
    h, w = st.h, st.w
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    bg = np.empty((h, w, 3), np.float32)
    bg[:] = np.array(BG[::-1], np.float32)
    # cono desde arriba
    cx = w / 2
    cone = np.clip(1 - np.abs(xx - cx) / (w * (0.12 + 0.55 * (yy / h))), 0, 1) ** 2 * np.clip(1 - yy / (h * 0.95), 0, 1)
    glow = np.array(GLOW[::-1], np.float32)
    acc = np.array(ACCENT[::-1], np.float32)
    bg += cone[..., None] * glow * 0.20 * strength
    # piscina de luz en el suelo
    fy = h * focus_y
    pool = np.clip(1 - (((xx - cx) / (w * 0.50)) ** 2 + ((yy - fy) / (h * 0.075)) ** 2), 0, 1) ** 1.4
    bg += pool[..., None] * acc * 0.55 * strength
    pool2 = np.clip(1 - (((xx - cx) / (w * 0.30)) ** 2 + ((yy - fy) / (h * 0.04)) ** 2), 0, 1) ** 1.2
    bg += pool2[..., None] * glow * 0.40 * strength
    img = np.clip(bg, 0, 255).astype(np.uint8)
    # línea de cancha brillante (elipse del suelo)
    layer = np.zeros_like(img)
    ax = (int(w * 0.46), int(h * 0.055))
    cv2.ellipse(layer, (int(cx), int(fy)), ax, 0, 0, 360, GLOW[::-1], max(2, st.px(5)), cv2.LINE_AA)
    glowl = cv2.GaussianBlur(layer, (0, 0), st.px(14))
    img = cv2.add(img, glowl)
    img = cv2.add(img, (layer * 0.8).astype(np.uint8))
    # ruido sutil anti-banding
    rng = np.random.default_rng(7)
    noise = rng.integers(-3, 4, size=(h, w, 1), dtype=np.int16)
    return np.clip(img.astype(np.int16) + noise, 0, 255).astype(np.uint8)


def _silhouette(h: int) -> Image.Image:
    """Placeholder cuando no hay avatar PNG: silueta de cuerpo completo con luz de borde."""
    w = int(h * 0.55)
    S = 2
    im = Image.new("RGBA", (w * S, h * S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    cx = w * S / 2
    u = h * S / 100.0
    fill = (34, 39, 47, 255)
    d.ellipse((cx - 7.5 * u, 1 * u, cx + 7.5 * u, 16 * u), fill=fill)  # cabeza
    d.rounded_rectangle((cx - 3.5 * u, 14 * u, cx + 3.5 * u, 21 * u), radius=2 * u, fill=fill)  # cuello
    d.rounded_rectangle((cx - 19 * u, 19 * u, cx + 19 * u, 58 * u), radius=9 * u, fill=fill)  # torso
    d.rounded_rectangle((cx - 28 * u, 21 * u, cx - 17 * u, 56 * u), radius=5 * u, fill=fill)  # brazos
    d.rounded_rectangle((cx + 17 * u, 21 * u, cx + 28 * u, 56 * u), radius=5 * u, fill=fill)
    d.rounded_rectangle((cx - 16 * u, 54 * u, cx - 1.5 * u, 99 * u), radius=5 * u, fill=fill)  # piernas
    d.rounded_rectangle((cx + 1.5 * u, 54 * u, cx + 16 * u, 99 * u), radius=5 * u, fill=fill)
    im = im.resize((w, h), Image.LANCZOS)
    # luz de borde cálida
    a = im.split()[3]
    edge = a.filter(ImageFilter.MaxFilter(5)).point(lambda v: v)
    rim = Image.new("RGBA", im.size, ACCENT + (0,))
    rim.putalpha(ImageChops.subtract(edge, a).point(lambda v: min(255, v * 2)))
    out = Image.alpha_composite(rim, im)
    return out


def _load_avatar(path: Path | None, box_h: int, box_w: int) -> Image.Image:
    img = None
    if path is not None:
        try:
            img = Image.open(path).convert("RGBA")
            bbox = img.split()[3].getbbox()
            if bbox:
                img = img.crop(bbox)
        except Exception:  # PNG corrupto: no bloquea el reel
            img = None
    if img is None:
        return _silhouette(box_h)
    r = min(box_w / img.width, box_h / img.height)
    return img.resize((max(1, int(img.width * r)), max(1, int(img.height * r))), Image.LANCZOS)


# --- ffmpeg ------------------------------------------------------------------------------------------------------
class _Encoder:
    def __init__(self, out: Path, st: _Style, fps: int, preset: str, crf: int, duration_s: float):
        maxrate = int(TARGET_BYTES * 8 / max(duration_s, 1.0))
        vf = ["scale=%d:%d:flags=lanczos" % (OUT_W, OUT_H)] if (st.w, st.h) != (OUT_W, OUT_H) else []
        cmd = [
            "ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "bgr24",
            "-s", f"{st.w}x{st.h}", "-framerate", str(fps), "-i", "-",
            *(["-vf", ",".join(vf)] if vf else []),
            "-c:v", "libx264", "-preset", preset, "-crf", str(crf), "-maxrate", str(maxrate),
            "-bufsize", str(maxrate * 2), "-pix_fmt", "yuv420p", "-profile:v", "high", "-g", str(fps * 2),
            "-movflags", "+faststart", "-an", str(out),
        ]
        self._err = tempfile.TemporaryFile()
        self.p = subprocess.Popen(cmd, stdin=subprocess.PIPE, stderr=self._err)
        self.out = out

    def write(self, frame: np.ndarray) -> None:
        self.p.stdin.write(np.ascontiguousarray(frame).data)

    def close(self) -> None:
        try:
            self.p.stdin.close()
        finally:
            rc = self.p.wait()
        if rc != 0:
            self._err.seek(0)
            raise RuntimeError("ffmpeg falló: " + self._err.read().decode("utf-8", "replace")[-500:])
        self._err.close()


# --- seguimiento del jugador -------------------------------------------------------------------------------------
def _player_series(tracks: Any, target_ids, src_w: int, src_h: int):
    ids = set(target_ids if target_ids is not None else tracks.target_track_ids)
    ts, cx, fy, ph, pw = [], [], [], [], []
    for fr in tracks.frames:
        best = None
        for p in fr.players:
            if p.track_id in ids and (best is None or p.conf > best.conf):
                best = p
        if best is not None:
            x, y, w, h = best.bbox
            ts.append(fr.t)
            cx.append((x + w / 2) * src_w)
            fy.append((y + h) * src_h)
            ph.append(h * src_h)
            pw.append(w * src_w)
    return [np.asarray(a, dtype=np.float64) for a in (ts, cx, fy, ph, pw)]


class _Follow:
    """Posición suavizada del jugador para los cuadros de salida de un clip."""

    def __init__(self, series, times: np.ndarray, src_w: int, src_h: int):
        ts, cx, fy, ph, pw = series
        self.has = len(ts) > 0
        if not self.has:
            self.cx = np.full(len(times), src_w / 2)
            self.fy = np.full(len(times), src_h * 0.8)
            self.ph = np.full(len(times), src_h * 0.3)
            self.pw = self.ph * 0.4
            self.visible = np.zeros(len(times), bool)
            return
        sigma = 0.45 * (len(times) / max(times[-1] - times[0], 1e-6))  # 0.45 s en cuadros
        sm = lambda a: gaussian_filter1d(np.interp(times, ts, a), max(sigma, 0.5), mode="nearest")
        self.cx, self.fy, self.ph, self.pw = sm(cx), sm(fy), sm(ph), sm(pw)
        nearest = np.abs(times[:, None] - ts[None, :]).min(axis=1)
        self.visible = nearest <= 0.8


def _crop_geometry(follow: _Follow, src_w: int, src_h: int, st: _Style):
    """Altura de recorte fija por clip (la persona ocupa ~30 % del cuadro) y origen por cuadro, acotado."""
    ph = float(np.median(follow.ph)) if follow.has else src_h * 0.3
    crop_h = float(np.clip(ph / 0.30, src_h * 0.55, src_h))
    crop_w = crop_h * 9 / 16
    if crop_w > src_w:
        crop_w = float(src_w)
        crop_h = crop_w * 16 / 9
    x0 = np.clip(follow.cx - crop_w / 2, 0, src_w - crop_w)
    y0 = np.clip(follow.fy - 0.60 * crop_h, 0, src_h - crop_h)
    return crop_w, crop_h, x0, y0


def _draw_ring(frame: np.ndarray, fx: float, fy: float, rx: float, t: float, st: _Style) -> None:
    """Anillo brillante bajo los pies: piscina de luz, aro de acento, barrido de luz cálida y halo gaussiano."""
    rx = rx * (1 + 0.035 * math.sin(2 * math.pi * 1.4 * t))
    ry = rx * 0.30
    pad = int(rx * 0.35 + st.px(36))
    x0, x1 = int(fx - rx - pad), int(fx + rx + pad)
    y0, y1 = int(fy - ry - pad), int(fy + ry + pad)
    fh, fw = frame.shape[:2]
    cx0, cy0, cx1, cy1 = max(x0, 0), max(y0, 0), min(x1, fw), min(y1, fh)
    if cx0 >= cx1 or cy0 >= cy1:
        return
    c = (int(fx - x0), int(fy - y0))
    axes = (int(rx), int(ry))
    lw = max(2, st.px(9))
    ring = np.zeros((y1 - y0, x1 - x0, 3), np.uint8)
    cv2.ellipse(ring, c, axes, 0, 0, 360, ACCENT[::-1], lw, cv2.LINE_AA)
    ang = (t * 220) % 360
    cv2.ellipse(ring, c, axes, 0, ang, ang + 75, GLOW[::-1], lw + st.px(3), cv2.LINE_AA)
    # halo y piscina de luz a 1/4 de resolución (el desenfoque es lo caro) y se suben con interpolación
    d = 4
    sh, sw = max(1, (y1 - y0) // d), max(1, (x1 - x0) // d)
    small = cv2.resize(ring, (sw, sh), interpolation=cv2.INTER_AREA)
    pool = np.zeros_like(small)
    cv2.ellipse(pool, (c[0] // d, c[1] // d), (axes[0] // d, axes[1] // d), 0, 0, 360,
                tuple(int(v * 0.45) for v in ACCENT[::-1]), -1, cv2.LINE_AA)
    halo = cv2.GaussianBlur(small, (0, 0), max(1.0, st.px(16) / d))
    soft = cv2.GaussianBlur(pool, (0, 0), max(1.0, st.px(22) / d))
    glow = cv2.resize(cv2.add(cv2.add(halo, halo), soft), (x1 - x0, y1 - y0), interpolation=cv2.INTER_LINEAR)
    layer = cv2.add(glow, ring)
    roi = frame[cy0:cy1, cx0:cx1]
    cv2.add(roi, layer[cy0 - y0 : cy1 - y0, cx0 - x0 : cx1 - x0], dst=roi)


# --- renderizado de segmentos ------------------------------------------------------------------------------------
def _reel_stats(metrics: Any) -> list[tuple[str, str, str]]:
    if metrics is None:
        return []
    g = lambda k, d=0.0: float(getattr(metrics, k, d) or 0.0)
    dist = g("distance_m")
    dist_v, dist_u = (f"{dist / 1000:.2f}", "km") if dist >= 1000 else (f"{dist:.0f}", "m")
    out = [("DISTANCIA", dist_v, dist_u), ("VEL. MÁXIMA", f"{g('top_speed_kmh'):.1f}", "km/h")]
    if g("max_jump_cm") > 0:
        out.append(("SALTO MÁX.", f"{g('max_jump_cm'):.0f}", "cm"))
    else:
        out.append(("TIROS", f"{g('shots_estimated'):.0f}", ""))
    out.append(("SPRINTS", f"{g('sprints'):.0f}", ""))
    return out


def render_reel(
    video: str | Path,
    tracks: Any,
    moments: list,
    out: str | Path,
    *,
    avatar_png: str | Path | None = None,
    name: str = "Jugador",
    player_code: str = "",
    metrics: Any = None,
    target_ids=None,
    quality: str = "high",
    fps: int | None = None,
    export_clips: bool = False,
) -> ReelResult:
    """Renderiza el reel completo en `out` (y, con `export_clips`, un mp4 por momento junto a él)."""
    t_start = time.perf_counter()
    q = QUALITY.get(quality, QUALITY["high"])
    fps = int(fps or q["fps"])
    st = _Style(q["scale"])
    video, out = Path(video), Path(out)
    out.parent.mkdir(parents=True, exist_ok=True)
    cap = cv2.VideoCapture(str(video))
    if not cap.isOpened():
        raise ValueError(f"No se pudo abrir el video: {video}")
    src_fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    src_w, src_h = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    series = _player_series(tracks, target_ids, src_w, src_h)

    clip_durs = [max(m.end_s - m.start_s, 0.1) for m in moments]
    total_s = INTRO_S + sum(clip_durs) + OUTRO_S
    enc = _Encoder(out, st, fps, q["preset"], q["crf"], total_s)
    clip_files: list[Path] = []
    try:
        _render_intro(enc, st, fps, avatar_png, name, player_code, len(moments))
        vig = _vertical_gradient(st)
        wm = _to_bgra(_wordmark(st, 46))
        code_chip = _to_bgra(_chip(st, player_code or "USPORTS", 36)) if player_code else None
        pill = _to_bgra(_label_pill(st, player_code)) if player_code else None
        for i, (m, dur) in enumerate(zip(moments, clip_durs)):
            clip_enc = None
            if export_clips:
                cp = out.parent / f"clip_{i + 1}_{m.kind}.mp4"
                clip_enc = _Encoder(cp, st, fps, q["preset"], q["crf"], dur)
                clip_files.append(cp)
            writers = [enc] + ([clip_enc] if clip_enc else [])
            _render_clip(writers, cap, src_fps, src_w, src_h, series, m, dur, i, len(moments), st, fps, vig, wm, code_chip, pill)
            if clip_enc:
                clip_enc.close()
        _render_outro(enc, st, fps, name, player_code, metrics)
    finally:
        cap.release()
        enc.close()
    size = out.stat().st_size
    return ReelResult(out, clip_files, total_s, size, time.perf_counter() - t_start)


def _render_clip(writers, cap, src_fps, src_w, src_h, series, m, dur, idx, total, st, fps, vig, wm, code_chip, pill):
    n = max(int(round(dur * fps)), 1)
    times = m.start_s + np.arange(n) / fps
    follow = _Follow(series, times, src_w, src_h)
    crop_w, crop_h, x0s, y0s = _crop_geometry(follow, src_w, src_h, st)
    scale = st.w / crop_w
    card = _to_bgra(_stat_card(st, m.stat_label or "MOMENTO", m.stat_value, m.stat_unit))
    counter = _to_bgra(_chip(st, f"{idx + 1:02d} / {total:02d}", 30, 22, 10))
    pad = st.px(56)

    cur_idx = int(round(m.start_s * src_fps))
    cap.set(cv2.CAP_PROP_POS_FRAMES, cur_idx)
    ok, src = cap.read()
    if not ok:
        src = np.zeros((src_h, src_w, 3), np.uint8)

    for k in range(n):
        t = times[k]
        want = int(round(t * src_fps))
        if want > cur_idx:
            while cur_idx < want - 1 and cap.grab():
                cur_idx += 1
            ok, nxt = cap.read()
            cur_idx = want
            if ok:
                src = nxt
        x0, y0 = float(x0s[k]), float(y0s[k])
        M = np.array([[scale, 0, -x0 * scale], [0, scale, -y0 * scale]], np.float32)
        frame = cv2.warpAffine(src, M, (st.w, st.h), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        cv2.multiply(frame, vig, dst=frame, scale=1 / 255)

        lt = k / fps  # tiempo local del clip
        if follow.visible[k]:
            fx, fyy = (follow.cx[k] - x0) * scale, (follow.fy[k] - y0) * scale
            rx = max(follow.pw[k] * scale * 0.95, st.px(70))
            _draw_ring(frame, fx, fyy, rx, lt, st)
            if pill is not None:
                head_y = fyy - follow.ph[k] * scale
                k_in = _ease(lt / 0.35)
                _blend(frame, pill[0], pill[1], int(fx - pill[1].shape[1] / 2), int(head_y - pill[1].shape[0] - st.px(10)), k_in)

        # cabecera: marca + contador / code
        _blend(frame, wm[0], wm[1], pad, st.px(76))
        _blend(frame, counter[0], counter[1], st.w - pad - counter[1].shape[1], st.px(72))
        # tarjeta de stat: entra desde abajo a los 0.35 s
        a = _ease((lt - 0.35) / 0.5)
        _blend(frame, card[0], card[1], (st.w - card[1].shape[1]) // 2, int(st.h - st.px(130) - card[1].shape[0] + (1 - a) * st.px(70)), a)
        # fundido a negro en los bordes
        f = min(1.0, lt / FADE_S, (dur - lt) / FADE_S + 1e-6) if dur > 2 * FADE_S else 1.0
        if f < 1.0:
            frame = cv2.convertScaleAbs(frame, alpha=max(f, 0.0))
        for w in writers:
            w.write(frame)


def _render_intro(enc, st, fps, avatar_png, name, player_code, n_clips):
    n = int(round(INTRO_S * fps))
    base = _stage_background(st, focus_y=0.72)
    av = _load_avatar(Path(avatar_png) if avatar_png else None, st.px(1080), st.px(900))
    av_bgr, av_a = _to_bgra(av)
    wm = _to_bgra(_wordmark(st, 56))
    tag = Image.new("RGBA", (st.w, st.px(80)), (0, 0, 0, 0))
    _spaced(ImageDraw.Draw(tag), (st.w / 2, 0), "TU HIGHLIGHT", _font("body", st.px(38), 800), ACCENT + (255,), st.px(10), True)
    tag_l = _to_bgra(tag)
    nm = (name or "Jugador").upper()
    fs = 190
    while _text_width(_font("display", st.px(fs), 800), nm, st.px(4)) > st.px(940) and fs > 70:
        fs -= 8
    nimg = Image.new("RGBA", (st.w, st.px(fs) + st.px(30)), (0, 0, 0, 0))
    _spaced(ImageDraw.Draw(nimg), (st.w / 2, 0), nm, _font("display", st.px(fs), 800), TEXT + (255,), st.px(4), True)
    name_l = _to_bgra(nimg)
    chip_l = _to_bgra(_chip(st, player_code, 40, 30, 14)) if player_code else None

    foot_y = int(st.h * 0.72)
    for k in range(n):
        t = k / fps
        frame = base.copy()
        a = _ease(t / 0.45)
        sc = 0.93 + 0.07 * a
        w, h = max(1, int(av_a.shape[1] * sc)), max(1, int(av_a.shape[0] * sc))
        b = cv2.resize(av_bgr, (w, h), interpolation=cv2.INTER_AREA if sc < 1 else cv2.INTER_LINEAR)
        al = cv2.resize(av_a, (w, h), interpolation=cv2.INTER_AREA if sc < 1 else cv2.INTER_LINEAR)
        _blend(frame, b, al, (st.w - w) // 2, foot_y - h + int((1 - a) * st.px(40)), a)
        _blend(frame, wm[0], wm[1], (st.w - wm[1].shape[1]) // 2, st.px(96))
        ta = _ease((t - 0.1) / 0.4)
        _blend(frame, tag_l[0], tag_l[1], 0, st.px(210) + int((1 - ta) * st.px(20)), ta)
        na = _ease((t - 0.3) / 0.4)
        _blend(frame, name_l[0], name_l[1], 0, foot_y + st.px(120) + int((1 - na) * st.px(30)), na)
        if chip_l is not None:
            _blend(frame, chip_l[0], chip_l[1], (st.w - chip_l[1].shape[1]) // 2, foot_y + st.px(120) + name_l[1].shape[0] + st.px(8), _ease((t - 0.5) / 0.4))
        f = min(1.0, t / 0.1) if k < 3 else 1.0
        if f < 1.0:
            frame = cv2.convertScaleAbs(frame, alpha=f)
        enc.write(frame)


def _render_outro(enc, st, fps, name, player_code, metrics):
    n = int(round(OUTRO_S * fps))
    base = _stage_background(st, focus_y=0.985, strength=0.7)
    stats = _reel_stats(metrics)
    wm_big = _to_bgra(_wordmark(st, 120))
    head = Image.new("RGBA", (st.w, st.px(220)), (0, 0, 0, 0))
    d = ImageDraw.Draw(head)
    _spaced(d, (st.w / 2, 0), "RESUMEN", _font("body", st.px(38), 800), ACCENT + (255,), st.px(10), True)
    nm = (name or "Jugador").upper()
    _spaced(d, (st.w / 2, st.px(56)), nm, _font("display", st.px(130), 800), TEXT + (255,), st.px(3), True)
    head_l = _to_bgra(head)
    code_l = _to_bgra(_chip(st, player_code, 38, 28, 12)) if player_code else None
    # tiles 2x2
    cells = []
    tw, th = st.px(470), st.px(330)
    for lab, val, unit in stats:
        im = Image.new("RGBA", (tw, th), (0, 0, 0, 0))
        dd = ImageDraw.Draw(im)
        dd.rounded_rectangle((0, 0, tw - 1, th - 1), radius=st.px(28), fill=SURFACE + (235,), outline=LINE + (255,), width=max(1, st.px(2)))
        _spaced(dd, (st.px(34), st.px(30)), lab, _font("body", st.px(28), 800), TEXT_2 + (255,), st.px(4))
        big = _font("display", st.px(170 if len(val) <= 4 else 140), 800)
        dd.text((st.px(34), st.px(78)), val, font=big, fill=TEXT + (255,))
        if unit:
            dd.text((st.px(34) + big.getlength(val) + st.px(12), st.px(210)), unit, font=_font("body", st.px(46), 700), fill=ACCENT + (255,))
        cells.append(_to_bgra(im))
    gap = st.px(24)
    gx = (st.w - (2 * tw + gap)) // 2
    gy = st.px(600)
    tag = Image.new("RGBA", (st.w, st.px(60)), (0, 0, 0, 0))
    _spaced(ImageDraw.Draw(tag), (st.w / 2, 0), "JUEGA. COMPITE. COMPARTE.", _font("body", st.px(32), 800), TEXT_2 + (255,), st.px(8), True)
    tag_l = _to_bgra(tag)
    for k in range(n):
        t = k / fps
        frame = base.copy()
        ha = _ease(t / 0.35)
        _blend(frame, head_l[0], head_l[1], 0, st.px(250) + int((1 - ha) * st.px(24)), ha)
        if code_l is not None:
            _blend(frame, code_l[0], code_l[1], (st.w - code_l[1].shape[1]) // 2, st.px(478), ha)
        for i, (bgr, al) in enumerate(cells):
            ca = _ease((t - 0.15 - 0.12 * i) / 0.4)
            x = gx + (i % 2) * (tw + gap)
            y = gy + (i // 2) * (th + gap) + int((1 - ca) * st.px(36))
            _blend(frame, bgr, al, x, y, ca)
        wa = _ease((t - 0.7) / 0.5)
        _blend(frame, wm_big[0], wm_big[1], (st.w - wm_big[1].shape[1]) // 2, st.px(1450), wa)
        _blend(frame, tag_l[0], tag_l[1], 0, st.px(1610), wa)
        f = min(1.0, (OUTRO_S - t) / 0.25)
        if f < 1.0:
            frame = cv2.convertScaleAbs(frame, alpha=max(f, 0.0))
        enc.write(frame)
