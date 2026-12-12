#!/usr/bin/env bash
# CS-017 · Ajusta usports-demo.mp4 a 60-120 s sin regrabar: acelera las esperas (subida del video y análisis) y recorta el final de la TV.
# Uso: scripts/record-demo/fit.sh [mp4]   (reescribe el archivo; los rangos son segundos del video ya editado)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
F="${1:-$ROOT/docs/demo/usports-demo.mp4}"
TMP="$(mktemp -d)/fit.mp4"
python3 -I - "$F" "$TMP" <<'PY'
import subprocess, sys
src, out = sys.argv[1:3]
dur = float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", src]))
TAIL_CUT = 8.0                      # final de la TV (la escena ya mostró lo importante)
SPEEDS = [(58.0, 100.0, 12.0),      # espera de la subida del video: pantalla casi estática
          (112.0, 124.0, 5.0)]      # "Analizando tu partido"
CUTS = [(145.0, 146.5)]             # fotograma blanco: la página de la TV cargando al empezar su grabación
end = dur - TAIL_CUT
parts, cur = [], 0.0
for a, b, f in sorted(SPEEDS + [(a, b, None) for a, b in CUTS]):
    parts.append((cur, a, 1.0))
    if f: parts.append((a, b, f))
    cur = b
parts.append((cur, end, 1.0))
fc, lbl = [], []
for i, (a, b, f) in enumerate(parts):
    fc.append(f"[0:v]trim={a}:{b},setpts=(PTS-STARTPTS)/{f}[p{i}]"); lbl.append(f"[p{i}]")
fc.append("".join(lbl) + f"concat=n={len(parts)}:v=1:a=0[v]")
subprocess.check_call(["ffmpeg", "-y", "-loglevel", "error", "-i", src, "-filter_complex", ";".join(fc), "-map", "[v]",
    "-r", "30", "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-pix_fmt", "yuv420p", "-movflags", "+faststart", out])
PY
mv "$TMP" "$F"
echo "fit: $F"
