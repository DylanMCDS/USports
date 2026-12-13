"""Geometría de cancha: homografía imagen -> metros, zonas y rejilla del heatmap.

ATENCIÓN a los ejes: `x` corre A LO ANCHO de la cancha (0..15 m) e `y` corre desde la línea de fondo hacia el
medio campo (0..14 m; 0..28 m en cancha completa), es decir, el LARGO está en `y`. La UI que dibuje la cancha
apaisada (largo en horizontal) debe transponer (x <-> y).

Convenciones (las del contrato `calibration`):
- Esquinas normalizadas 0-1 en orden baseline_left, baseline_right, halfline_right, halfline_left.
- Coordenadas de cancha en metros: x = 0..width_m a lo ancho (0 = izquierda vista desde el aro),
  y = 0..length_m desde la línea de fondo hacia el medio campo.

Media cancha vs cancha completa (FIBA 28 x 15 m):
- Calibración de MEDIA cancha (por defecto, 15 x 14 m): las 4 esquinas son la línea de fondo y la
  línea de medio campo; y va de 0 a 14.
- Calibración de cancha COMPLETA (length_m > 20, p. ej. 28): las 4 esquinas son las de toda la
  cancha; y va de 0 a 28. Para el heatmap y las zonas se PLIEGA al aro más cercano
  (`fold_y`: y' = min(y, L - y)), de modo que ambos tableros se superponen en una sola media cancha.

Heatmap: rejilla 14 columnas (a lo ancho, 15 m) x 8 filas (desde la línea de fondo, 14 m de la media
cancha, plegada si es completa), fila-mayor, fila 0 junto a la línea de fondo.
"""

from __future__ import annotations

from dataclasses import dataclass

import cv2
import numpy as np

from .contracts import CourtCalibration

FIBA_LENGTH_M = 28.0
FIBA_WIDTH_M = 15.0
HALF_LENGTH_M = 14.0
HEAT_COLS = 14
HEAT_ROWS = 8
HOOP_Y_M = 1.575  # centro del aro desde la línea de fondo
KEY_HALF_WIDTH_M = 2.45  # pintura FIBA 4.9 m
KEY_LENGTH_M = 5.8
THREE_RADIUS_M = 6.75
CORNER_THREE_M = 0.9  # la línea de triple de esquina está a 0.9 m de la banda

# Esquinas por defecto para la estimación sin calibración: cámara elevada de frente a media cancha.
_FALLBACK_CORNERS = [(0.06, 0.86), (0.94, 0.86), (0.78, 0.34), (0.22, 0.34)]


def fallback_calibration() -> CourtCalibration:
    """Calibración genérica por perspectiva, marcada `placeholder` (=> estimated)."""
    return CourtCalibration.model_validate(
        {
            "corners": [{"x": x, "y": y} for x, y in _FALLBACK_CORNERS],
            "width_m": FIBA_WIDTH_M,
            "length_m": HALF_LENGTH_M,
            "placeholder": True,
        }
    )


@dataclass(frozen=True)
class Court:
    width_m: float
    length_m: float

    @classmethod
    def from_calibration(cls, cal: CourtCalibration | None) -> "Court":
        cal = cal or fallback_calibration()
        return cls(float(cal.width_m), float(cal.length_m))

    @property
    def is_full(self) -> bool:
        return self.length_m > 20.0

    @property
    def half_length_m(self) -> float:
        return self.length_m / 2 if self.is_full else self.length_m

    def fold_y(self, y):
        """Pliega y al aro más cercano si la cancha es completa; media cancha queda igual."""
        if self.is_full:
            return np.minimum(y, self.length_m - y)
        return y

    def inside(self, x, y, margin_m: float = 1.5):
        """Dentro del polígono de la cancha con margen (error de pies/homografía)."""
        x = np.asarray(x)
        y = np.asarray(y)
        return (x >= -margin_m) & (x <= self.width_m + margin_m) & (y >= -margin_m) & (y <= self.length_m + margin_m)

    def zone(self, x, y):
        """Zona por punto: 0 paint, 1 midrange, 2 three (sobre coordenadas plegadas).

        Triple = fuera del arco de 6.75 m O dentro de los 0.9 m de la banda (tramo recto de la esquina)."""
        x = np.asarray(x, dtype=float)
        yf = np.asarray(self.fold_y(np.asarray(y, dtype=float)))
        cx = self.width_m / 2
        dist = np.hypot(x - cx, yf - HOOP_Y_M)
        paint = (np.abs(x - cx) <= KEY_HALF_WIDTH_M) & (yf <= KEY_LENGTH_M)
        corner = (x <= CORNER_THREE_M) | (x >= self.width_m - CORNER_THREE_M)
        three = ((dist > THREE_RADIUS_M) | corner) & ~paint
        out = np.ones(x.shape, dtype=int)
        out[paint] = 0
        out[three] = 2
        return out


class Homography:
    """Homografía imagen normalizada <-> cancha en metros."""

    def __init__(self, cal: CourtCalibration | None):
        self.estimated = cal is None or bool(cal.placeholder)
        self.calibration = cal or fallback_calibration()
        w, l = float(self.calibration.width_m), float(self.calibration.length_m)
        self.court = Court(w, l)
        src = np.array([[c.x, c.y] for c in self.calibration.corners], dtype=np.float64)
        dst = np.array([[0, 0], [w, 0], [w, l], [0, l]], dtype=np.float64)
        self._h = cv2.findHomography(src, dst)[0]
        self._inv = np.linalg.inv(self._h)

    @staticmethod
    def _apply(m, pts):
        p = np.asarray(pts, dtype=np.float64).reshape(-1, 2)
        ph = np.hstack([p, np.ones((len(p), 1))]) @ m.T
        return ph[:, :2] / ph[:, 2:3]

    def to_court(self, pts_norm):
        """[(u, v)] normalizado -> [(x_m, y_m)] (devuelve ndarray (N, 2))."""
        return self._apply(self._h, pts_norm)

    def to_image(self, pts_m):
        return self._apply(self._inv, pts_m)


def homography(cal: CourtCalibration | list | None) -> Homography:
    """Homografía desde una calibración, o desde 4 esquinas [(u, v)] normalizadas (media cancha FIBA 15 x 14).

    Sin calibración (None) devuelve la estimación por perspectiva con `estimated = True`.
    """
    if cal is None or isinstance(cal, CourtCalibration):
        return Homography(cal)
    corners = [{"x": float(c[0]), "y": float(c[1])} for c in cal]
    return Homography(
        CourtCalibration.model_validate({"corners": corners, "width_m": FIBA_WIDTH_M, "length_m": HALF_LENGTH_M})
    )


def heatmap_seconds(x_m, y_m, court: Court, dt: float) -> np.ndarray:
    """Segundos por celda (8 x 14, fila 0 = línea de fondo). Suma = len(x) * dt si todo cae en la cancha."""
    x = np.asarray(x_m, dtype=float)
    y = np.asarray(court.fold_y(np.asarray(y_m, dtype=float)))
    cols = np.clip((x / court.width_m * HEAT_COLS).astype(int), 0, HEAT_COLS - 1)
    rows = np.clip((y / court.half_length_m * HEAT_ROWS).astype(int), 0, HEAT_ROWS - 1)
    grid = np.zeros((HEAT_ROWS, HEAT_COLS))
    np.add.at(grid, (rows, cols), dt)
    return grid


MIN_SIDE = 0.03  # lado mínimo del área, en fracción de la imagen


def check_calibration(cal: CourtCalibration) -> list[str]:
    """Avisos en español sobre una calibración sospechosa. Nunca lanza: avisa, no bloquea."""
    try:
        pts = [(float(c.x), float(c.y)) for c in cal.corners]
        edges = [(b[0] - a[0], b[1] - a[1]) for a, b in zip(pts, pts[1:] + pts[:1])]
        turns = [u[0] * v[1] - u[1] * v[0] for u, v in zip(edges, edges[1:] + edges[:1])]
        out = []
        if not (all(t > 1e-9 for t in turns) or all(t < -1e-9 for t in turns)):
            out.append("las 4 esquinas no forman un cuadrilátero convexo")
        (x0, y0), (x1, y1), (x2, y2), (x3, y3) = pts
        if not (y0 + y1 > y2 + y3 and x0 < x1 and x3 < x2):
            out.append(
                "el orden de las esquinas no es baseline_left, baseline_right, halfline_right, halfline_left "
                "(línea de fondo abajo, izquierda a la izquierda)"
            )
        if any((dx * dx + dy * dy) ** 0.5 < MIN_SIDE for dx, dy in edges):
            out.append("algún lado mide menos de 3 % de la imagen")
        if cal.placeholder:
            out.append("la calibración es placeholder: no se midió en la cancha real")
        return out
    except Exception as e:  # noqa: BLE001
        return [f"no se pudo revisar la calibración ({e})"]
