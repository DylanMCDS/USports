"""Genera web/src/components/mirror/fixtures/lift_parity.json con worker/usports/pose_lift.py (CS-079).

Uso (desde la raíz del worktree):
  cd worker && uv run python ../web/src/components/mirror/fixtures/gen_lift_parity.py
"""

import json
import sys
from pathlib import Path

from usports.pose_lift import lift_sequence

ASPECT = 16 / 9
OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).with_name("lift_parity.json")


def person(cx=0.5, **over):
    """Persona de frente: su izquierda queda a la derecha de la imagen. Coordenadas normalizadas."""
    p = {
        0: (cx, 0.15), 1: (cx + 0.012, 0.14), 2: (cx - 0.012, 0.14), 3: (cx + 0.025, 0.15), 4: (cx - 0.025, 0.15),
        5: (cx + 0.06, 0.25), 6: (cx - 0.06, 0.25), 7: (cx + 0.07, 0.37), 8: (cx - 0.07, 0.37),
        9: (cx + 0.07, 0.48), 10: (cx - 0.07, 0.48), 11: (cx + 0.04, 0.5), 12: (cx - 0.04, 0.5),
        13: (cx + 0.045, 0.68), 14: (cx - 0.045, 0.68), 15: (cx + 0.045, 0.86), 16: (cx - 0.045, 0.86),
    }
    conf = {i: 0.95 for i in p}
    for i, v in over.items():
        i = int(i[1:])
        if v is None:
            p[i] = None
        elif len(v) == 3:
            p[i], conf[i] = (v[0], v[1]), v[2]
        else:
            p[i] = v
    return [None if p[i] is None else [p[i][0], p[i][1], conf[i]] for i in range(17)]


cx = 0.5
CASES = {
    "standing": [person()],
    "t_pose": [person(k7=(cx + 0.13, 0.25), k8=(cx - 0.13, 0.25), k9=(cx + 0.2, 0.25), k10=(cx - 0.2, 0.25))],
    "arms_up": [person(k7=(cx + 0.07, 0.14), k8=(cx - 0.07, 0.14), k9=(cx + 0.075, 0.03), k10=(cx - 0.075, 0.03))],
    "right_hand_up": [person(k8=(cx - 0.11, 0.17), k10=(cx - 0.12, 0.06))],
    "squat": [person(k5=(cx + 0.06, 0.38), k6=(cx - 0.06, 0.38), k7=(cx + 0.07, 0.5), k8=(cx - 0.07, 0.5),
                     k9=(cx + 0.08, 0.58), k10=(cx - 0.08, 0.58), k0=(cx, 0.28), k1=(cx + 0.012, 0.27),
                     k2=(cx - 0.012, 0.27), k3=(cx + 0.025, 0.28), k4=(cx - 0.025, 0.28),
                     k11=(cx + 0.045, 0.62), k12=(cx - 0.045, 0.62), k13=(cx + 0.07, 0.72),
                     k14=(cx - 0.07, 0.72))],
    "low_confidence": [person(k9=(cx + 0.07, 0.48, 0.1), k14=None)],
    "head_turned_tilted": [person(k0=(cx + 0.015, 0.15), k3=(cx + 0.025, 0.145), k4=(cx - 0.025, 0.158))],
    "twist": [person(k5=(cx + 0.05, 0.24), k6=(cx - 0.065, 0.26))],
    "sequence_smoothing": [
        person(),
        person(k7=(cx + 0.07, 0.14), k8=(cx - 0.07, 0.14), k9=(cx + 0.075, 0.03), k10=(cx - 0.075, 0.03)),
        person(k7=(cx + 0.07, 0.14), k8=(cx - 0.07, 0.14), k9=(cx + 0.075, 0.03), k10=(cx - 0.075, 0.03)),
        [None] * 17,
        person(k14=None, k16=None),
    ],
}

out = {
    "generated_by": "cd worker && uv run python ../web/src/components/mirror/fixtures/gen_lift_parity.py",
    "source": "worker/usports/pose_lift.py · lift_sequence",
    "aspect": ASPECT,
    "cases": [
        {"name": n, "frames": f, "expected": [{k: round(float(v), 6) for k, v in d.items()} for d in lift_sequence(f, aspect=ASPECT)]}
        for n, f in CASES.items()
    ],
}
OUT.write_text(json.dumps(out, indent=1) + "\n", encoding="utf-8")
print("wrote", OUT, len(out["cases"]), "cases")
