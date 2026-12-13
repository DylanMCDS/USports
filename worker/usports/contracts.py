"""Modelos pydantic de los contratos de datos.

Fuente de verdad: `contracts/*.schema.json`. Estos modelos reflejan esos esquemas
(el test `test_pydantic_models_match_schemas` vigila que no diverjan).
"""

from math import pi
from typing import Annotated, ClassVar, Literal

from pydantic import BaseModel, ConfigDict, Field, model_serializer, model_validator

Hex = Annotated[str, Field(pattern=r"^#[0-9a-fA-F]{6}$")]
Unit = Annotated[float, Field(ge=0, le=1)]
BBox = Annotated[list[Unit], Field(min_length=4, max_length=4)]


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")

    def to_json(self) -> dict:
        """Serializa para JSON omitiendo opcionales vacíos (el JSON Schema y zod rechazan null)."""
        return self.model_dump(mode="json", exclude_none=True)


# --- AvatarSpec ---------------------------------------------------------------
class Hair(_Strict):
    style: Literal["short", "buzz", "curly", "long", "braids", "bald", "ponytail"]
    color: Hex


class Top(_Strict):
    type: Literal["jersey", "tshirt", "tank", "hoodie", "longsleeve"]
    primary: Hex
    secondary: Hex
    number: Annotated[str, Field(pattern=r"^[0-9]{1,2}$")] | None = None
    text: Annotated[str, Field(min_length=1, max_length=16)] | None = None


class Bottom(_Strict):
    type: Literal["shorts", "pants", "joggers"]
    color: Hex
    stripe: Hex | None = None


class Shoes(_Strict):
    primary: Hex
    accent: Hex


Accessory = Literal["headband", "wristband", "arm_sleeve", "knee_sleeve", "cap", "glasses", "chain"]


class AvatarSpec(_Strict):
    skin_tone: Hex
    hair: Hair
    top: Top
    bottom: Bottom
    shoes: Shoes
    accessories: list[Accessory]
    build: Literal["slim", "athletic", "broad"]
    # Cuerpo elegido por el jugador en el revelado (CS-077); sin él, el renderer usa "blocky".
    body: Literal["blocky", "round"] | None = None
    signature: Annotated[str, Field(min_length=3, max_length=80)]
    confidence: Unit


# --- Tracks -------------------------------------------------------------------
class TrackPlayer(_Strict):
    track_id: Annotated[int, Field(ge=0)]
    bbox: BBox
    conf: Unit
    keypoints: (
        Annotated[list[Annotated[list[Unit], Field(min_length=3, max_length=3)]], Field(min_length=17, max_length=17)]
        | None
    ) = None


class TrackFrame(_Strict):
    t: Annotated[float, Field(ge=0)]
    players: list[TrackPlayer]


class BallDetection(_Strict):
    t: Annotated[float, Field(ge=0)]
    bbox: BBox


class Tracks(_Strict):
    fps: Annotated[float, Field(gt=0)]
    width: Annotated[int, Field(ge=1)]
    height: Annotated[int, Field(ge=1)]
    frames: list[TrackFrame]
    ball: list[BallDetection]
    target_track_ids: list[Annotated[int, Field(ge=0)]]


# --- SessionMetrics -----------------------------------------------------------
class IntensityPoint(_Strict):
    t: Annotated[float, Field(ge=0)]
    speed_kmh: Annotated[float, Field(ge=0)]


class Heatmap(_Strict):
    cols: Literal[14]
    rows: Literal[8]
    values: Annotated[list[Unit], Field(min_length=112, max_length=112)]


class Zones(_Strict):
    paint: Unit
    midrange: Unit
    three: Unit


NonNeg = Annotated[float, Field(ge=0)]
NonNegInt = Annotated[int, Field(ge=0)]


class SessionMetrics(_Strict):
    duration_s: NonNeg
    on_court_s: NonNeg
    distance_m: NonNeg
    top_speed_kmh: NonNeg | None  # null = no medido (nunca 0)
    avg_speed_kmh: NonNeg
    sprints: NonNegInt
    jumps: NonNegInt | None
    max_jump_cm: NonNeg | None
    shots_estimated: NonNegInt | None
    intensity_series: list[IntensityPoint]
    heatmap: Heatmap
    zones: Zones
    estimated: Literal[True]
    method_notes: Annotated[str, Field(min_length=1)]

    def to_json(self) -> dict:
        # Las métricas no medidas son null requerido por el esquema: se conservan como null, no se omiten.
        data = super().to_json()
        for k in ("top_speed_kmh", "jumps", "max_jump_cm", "shots_estimated"):
            data[k] = getattr(self, k)
        return data


# --- Highlight ----------------------------------------------------------------
class Highlight(_Strict):
    kind: Literal["sprint", "jump", "shot", "hustle"]
    start_s: NonNeg
    end_s: NonNeg
    clip_path: Annotated[str, Field(min_length=1)]
    reel_path: str | None
    caption: Annotated[str, Field(min_length=1, max_length=90)]
    score: Unit

    def to_json(self) -> dict:
        # reel_path es nullable y requerido por el esquema: se conserva como null.
        data = super().to_json()
        data["reel_path"] = self.reel_path
        return data


# --- Recap --------------------------------------------------------------------
class Badge(_Strict):
    id: Annotated[str, Field(pattern=r"^[a-z0-9_]+$")]
    label: Annotated[str, Field(min_length=1, max_length=30)]
    emoji_free_icon: Annotated[str, Field(pattern=r"^[a-z0-9_-]+$")]


class Recap(_Strict):
    title: Annotated[str, Field(min_length=1, max_length=60)]
    headline: Annotated[str, Field(min_length=1, max_length=140)]
    bullets: Annotated[list[Annotated[str, Field(min_length=1, max_length=160)]], Field(min_length=3, max_length=3)]
    badges: Annotated[list[Badge], Field(max_length=4)]
    coach_tip: Annotated[str, Field(min_length=1, max_length=200)]


# --- Calibration --------------------------------------------------------------
class Corner(_Strict):
    x: Unit
    y: Unit


class CourtCalibration(_Strict):
    corners: Annotated[list[Corner], Field(min_length=4, max_length=4)]
    width_m: Annotated[float, Field(gt=0)]
    length_m: Annotated[float, Field(gt=0)]
    placeholder: bool | None = None


# --- CourtScene (cancha virtual de la TV, CS-020) -------------------------------
# Ejes en metros: x a lo largo de la cancha (0-28), y a lo ancho (0-15), origen en la esquina de la línea de
# fondo local; z es la altura. Los nulos requeridos del esquema (ball, player_code...) se conservan en to_json().
CourtX = Annotated[float, Field(ge=0, le=28)]
CourtY = Annotated[float, Field(ge=0, le=15)]
Angle = Annotated[float, Field(ge=-pi, le=pi)]
RootOffsetM = Annotated[float, Field(ge=-1, le=1)]  # metros, no ángulo


class _KeepNull(_Strict):
    """Como `_Strict`, pero los campos de `_keep_null` salen como null aunque se omitan los None."""

    _keep_null: ClassVar[tuple[str, ...]] = ()

    @model_serializer(mode="wrap")
    def _serialize(self, handler):
        data = handler(self)
        for name in self._keep_null:
            data.setdefault(name, None)  # solo rellena las claves que exclude_none quitó
        return data


class CourtPose(_Strict):
    """Mismas claves que `Joints` de poses.ts, sin breath ni hop. Radianes (rootY en metros)."""

    yaw: Angle
    spineFwd: Angle
    spineTwist: Angle
    headFwd: Angle
    headYaw: Angle
    headTilt: Angle
    shLFwd: Angle
    shLAbd: Angle
    elL: Angle
    shRFwd: Angle
    shRAbd: Angle
    elR: Angle
    hipLFwd: Angle
    hipLAbd: Angle
    kneeL: Angle
    hipRFwd: Angle
    hipRAbd: Angle
    kneeR: Angle
    rootY: RootOffsetM


class ScenePlayer(_KeepNull):
    _keep_null = ("player_code", "display_name")
    track_id: NonNegInt
    player_code: str | None
    display_name: str | None
    is_registered: bool
    avatar_spec: AvatarSpec
    color_confidence: Unit


class FramePlayer(_Strict):
    track_id: NonNegInt
    x: CourtX
    y: CourtY
    heading_rad: Angle
    speed_kmh: NonNeg
    airborne_m: NonNeg
    pose: CourtPose


class SceneBall(_KeepNull):
    _keep_null = ("holder_track_id",)
    x: CourtX
    y: CourtY
    z: NonNeg
    holder_track_id: NonNegInt | None


class SceneFrame(_KeepNull):
    _keep_null = ("ball",)
    t: NonNeg
    players: list[FramePlayer]
    ball: SceneBall | None


class SceneTotal(_Strict):
    track_id: NonNegInt
    distance_m: NonNeg
    top_speed_kmh: NonNeg
    avg_speed_kmh: NonNeg
    sprints: NonNegInt
    touches: NonNegInt


class CourtScene(_KeepNull):
    _keep_null = ("session_id",)
    court_id: Annotated[str, Field(min_length=1)]
    session_id: str | None
    mode: Literal["replay", "live"]
    fps: Literal[10]
    duration_s: NonNeg
    half_court: bool
    estimated: Literal[True]
    method_notes: Annotated[str, Field(min_length=1)]
    players: list[ScenePlayer]
    frames: list[SceneFrame]
    totals: list[SceneTotal]


class CourtSceneChunk(_Strict):
    seq: NonNegInt
    t0: NonNeg
    frames: Annotated[list[SceneFrame], Field(min_length=1)]
    players: list[ScenePlayer] | None = None
    totals: list[SceneTotal] | None = None
    half_court: bool | None = None

    @model_validator(mode="before")
    @classmethod
    def _no_explicit_null(cls, data):
        # Opcionales: pueden omitirse, pero el esquema no acepta null explícito.
        if isinstance(data, dict):
            for k in ("players", "totals", "half_court"):
                if k in data and data[k] is None:
                    raise ValueError(f"{k} no acepta null; omítelo")
        return data
