#!/usr/bin/env bash
# CS-017 · Edita las escenas grabadas (RECORD_OUT/*.webm + marks.json) en docs/demo/usports-demo.mp4:
# 1080p, títulos en español, fundidos entre escenas, el proceso en vivo acelerado y el reel (RECORD_OUT/reel.mp4) al final si existe.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
IN="${RECORD_OUT:-/tmp/usports-record}"
OUT="${DEMO_OUT:-$ROOT/docs/demo/usports-demo.mp4}"
mkdir -p "$(dirname "$OUT")"
python3 -I - "$IN" "$OUT" <<'PY'
import json, os, subprocess, sys
src, out = sys.argv[1], sys.argv[2]
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
marks = json.load(open(os.path.join(src, "marks.json"))) if os.path.exists(os.path.join(src, "marks.json")) else {}
SCENES = [
    ("01-qr", "1 · Escanea el QR de la cancha"),
    ("02-checkin", "2 · Check-in y tu avatar 3D"),
    ("03-demo", "3 · Sube tu video y míralo procesarse en vivo"),
    ("04-summary", "4 · Tu resumen: métricas, mapa de calor y reel"),
    ("05-tv", "5 · La cancha virtual en la TV"),
]
FADE, SPEED_TARGET, TITLE_SECS = 0.5, 12.0, 3.0
clips = [(n, t) for n, t in SCENES if os.path.exists(os.path.join(src, n + ".webm"))]
reel = os.path.join(src, "reel.mp4")
inputs, chains, labels, durs = [], [], [], []
def tfile(name, text):
    path = os.path.join(src, name + '.title.txt'); open(path, 'w', encoding='utf-8').write(text); return path
HAS_DRAWTEXT = b"drawtext" in subprocess.run(["ffmpeg", "-hide_banner", "-filters"], capture_output=True).stdout
def titled(prev, name, text, lbl):
    """Titulo sobre el video: drawtext si el ffmpeg lo trae; si no, un PNG (Pillow) superpuesto."""
    if HAS_DRAWTEXT:
        return (f"drawbox=x=0:y=ih-150:w=iw:h=110:color=black@0.55:t=fill:enable='lt(t,{TITLE_SECS})',"
                f"drawtext=fontfile={FONT}:textfile={tfile(name, text)}:fontcolor=white:fontsize=56:x=(w-text_w)/2:y=h-125:enable='lt(t,{TITLE_SECS})',format=yuv420p[{lbl}]")
    from PIL import Image, ImageDraw, ImageFont
    png = os.path.join(src, name + '.title.png')
    im = Image.new("RGBA", (1920, 110), (0, 0, 0, 140)); d = ImageDraw.Draw(im)
    f = next((ImageFont.truetype(c, 56) for c in (FONT, "/System/Library/Fonts/Supplemental/Arial Bold.ttf", "/System/Library/Fonts/Helvetica.ttc") if os.path.exists(c)), ImageFont.load_default())
    w = d.textlength(text, font=f); d.text(((1920 - w) / 2, 25), text, font=f, fill="white"); im.save(png)
    return f"format=yuva420p[{lbl}t];movie={png}[{lbl}o];[{lbl}t][{lbl}o]overlay=0:H-150:enable='lt(t,{TITLE_SECS})',format=yuv420p[{lbl}]"
def dur(p):
    return float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", p]).decode().strip())
for i, (n, title) in enumerate(clips):
    p = os.path.join(src, n + ".webm"); inputs += ["-i", p]
    d = dur(p) if dur(p) > 0 else float(marks.get(n + ":duration", 10))
    base = f"[{i}:v]"
    if n == "03-demo" and "03-demo:progress-start" in marks and "03-demo:progress-end" in marks:
        a, b = marks["03-demo:progress-start"] + 2, marks["03-demo:progress-end"]
        if b - a > SPEED_TARGET:
            f = (b - a) / SPEED_TARGET
            chains.append(f"{base}split=3[s0][s1][s2];[s0]trim=0:{a},setpts=PTS-STARTPTS[p0];"
                          f"[s1]trim={a}:{b},setpts=(PTS-STARTPTS)/{f:.4f}[p1];[s2]trim={b},setpts=PTS-STARTPTS[p2];"
                          f"[p0][p1][p2]concat=n=3:v=1:a=0[v{i}x]")
            d = a + SPEED_TARGET + max(d - b, 0); base = None
    if base: chains.append(f"{base}null[v{i}x]")
    # escena a 1080p: lo vertical (móvil) va centrado sobre un fondo oscuro
    chains.append(f"[v{i}x]fps=30,scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2:color=0x0b0f1a,setsar=1,"
                  + titled(None, n, title, f"c{i}"))
    labels.append(f"[c{i}]"); durs.append(d)
if os.path.exists(reel):
    k = len(clips); inputs += ["-i", reel]
    chains.append(f"[{k}:v]fps=30,scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2:color=0x0b0f1a,setsar=1,"
                  + titled(None, 'reel', 'Tu reel de mejores jugadas', f"c{k}"))
    labels.append(f"[c{k}]"); durs.append(dur(reel))
if not labels: sys.exit("build: no hay escenas en " + src)
cur, t = labels[0], durs[0]
for j in range(1, len(labels)):
    t_off = t - FADE
    chains.append(f"{cur}{labels[j]}xfade=transition=fade:duration={FADE}:offset={t_off:.3f}[x{j}]")
    cur, t = f"[x{j}]", t_off + durs[j]
cmd = ["ffmpeg", "-y", "-loglevel", "error", *inputs, "-filter_complex", ";".join(chains), "-map", cur,
       "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-pix_fmt", "yuv420p", "-movflags", "+faststart", out]
subprocess.check_call(cmd)
print(f"build: {out} ({t:.1f} s esperados)")
PY
