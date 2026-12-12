"""Genera el paquete de ejemplo SINTÉTICO (sin personas reales): uv run python example/make_synthetic.py
Se reemplaza por material real con permiso cuando un humano lo aporte (ver LICENSE.md)."""

import json
import math
import subprocess
import sys
from pathlib import Path

import cv2
import numpy as np

OUT = Path(__file__).resolve().parent
W, H, FPS, DUR = 1280, 720, 10, 120
CORNERS = [(0.06, 0.86), (0.94, 0.86), (0.78, 0.34), (0.22, 0.34)]  # cerca-izq, cerca-der, lejos-der, lejos-izq
CW, CL = 15.0, 14.0  # ancho y largo (m)
COLORS = {0: ((138, 58, 31), (24, 197, 245)), 1: ((60, 60, 200), (240, 240, 240)), 2: ((40, 140, 60), (240, 240, 240))}  # BGR


def homography():
    src = np.float32([[0, 0], [CW, 0], [CW, CL], [0, CL]])  # (x ancho, y hacia el fondo)
    dst = np.float32([[x * W, y * H] for x, y in CORNERS])
    return cv2.getPerspectiveTransform(src, dst)


def pos(pid, t):
    ph = pid * 2.1
    x = CW / 2 + 5.0 * math.sin(0.21 * t + ph)
    y = CL / 2 + 4.5 * math.sin(0.15 * t + 1.3 * ph + 0.7)
    return x, y


def figure(img, foot, scale, prim, sec, number=None):
    fx, fy = int(foot[0]), int(foot[1])
    h = int(scale)
    cv2.rectangle(img, (fx - h // 8, fy - h * 45 // 100), (fx + h // 8, fy), (30, 30, 30), -1)  # piernas
    cv2.rectangle(img, (fx - h // 5, fy - h * 78 // 100), (fx + h // 5, fy - h * 45 // 100), prim, -1)  # camiseta
    cv2.rectangle(img, (fx - h // 5, fy - h * 62 // 100), (fx + h // 5, fy - h * 58 // 100), sec, -1)
    cv2.circle(img, (fx, fy - h * 88 // 100), h // 10, (90, 130, 190), -1)  # cabeza
    if number:
        cv2.putText(img, number, (fx - h // 9, fy - h * 50 // 100), cv2.FONT_HERSHEY_SIMPLEX, h / 150, sec, 2)


def court_bg(Hm):
    img = np.full((H, W, 3), (60, 90, 70), np.uint8)
    poly = np.int32([[x * W, y * H] for x, y in CORNERS])
    cv2.fillPoly(img, [poly], (90, 140, 200))
    cv2.polylines(img, [poly], True, (255, 255, 255), 3)
    mid = cv2.perspectiveTransform(np.float32([[[0, CL / 2], [CW, CL / 2]]]), Hm)[0]
    cv2.line(img, tuple(map(int, mid[0])), tuple(map(int, mid[1])), (255, 255, 255), 2)
    return img


def main():
    Hm = homography()
    bg = court_bg(Hm)
    tmp = OUT / "_raw.avi"
    vw = cv2.VideoWriter(str(tmp), cv2.VideoWriter_fourcc(*"MJPG"), FPS, (W, H))
    frames = []
    for i in range(FPS * DUR):
        t = i / FPS
        img = bg.copy()
        players = []
        pts = []
        for pid in range(3):
            x, y = pos(pid, t)
            fx, fy = map(float, cv2.perspectiveTransform(np.float32([[[x, y]]]), Hm)[0][0])
            pts.append((y, pid, fx, fy))
        for y, pid, fx, fy in sorted(pts, reverse=True):  # los lejanos primero
            hpx = 0.30 * H * (1 - 0.45 * (y / CL))
            prim, sec = COLORS[pid]
            figure(img, (fx, fy), hpx, prim, sec, "23" if pid == 0 else None)
            bw, bh = hpx * 0.42 / W, hpx / H
            players.append({"track_id": pid, "bbox": [round((fx - hpx * 0.21) / W, 4), round((fy - hpx) / H, 4), round(bw, 4), round(bh, 4)], "conf": 0.9})
        vw.write(img)
        if i % 1 == 0:
            frames.append({"t": round(t, 2), "players": sorted(players, key=lambda p: p["track_id"])})
        if i == 0:
            cv2.imwrite(str(OUT / "_first.png"), img)
    vw.release()
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(tmp), "-c:v", "libx264", "-crf", "30", "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(OUT / "video.mp4")], check=True)
    tmp.unlink()
    (OUT / "_first.png").unlink()

    tracks = {"fps": FPS, "width": W, "height": H, "frames": frames, "ball": [], "target_track_ids": [0]}
    (OUT / "tracks.json").write_text(json.dumps(tracks, separators=(",", ":")))

    photo = np.full((900, 450, 3), (235, 235, 235), np.uint8)
    figure(photo, (225, 860), 760, *COLORS[0], "23")
    cv2.imwrite(str(OUT / "photo.jpg"), photo, [cv2.IMWRITE_JPEG_QUALITY, 88])

    (OUT / "corners.json").write_text(json.dumps({"demo_data": True, "corners": [{"x": x, "y": y} for x, y in CORNERS], "width_m": CW, "length_m": CL}, indent=2))
    spec = json.loads((OUT.parent / "tests/fixtures/avatar_spec.json").read_text())
    (OUT / "avatar_spec.json").write_text(json.dumps(spec, indent=2))
    lic = "synthetic dev-assets, project license"
    assets = {n: {"license": lic, "origin": "synthetic"} for n in ["photo.jpg", "video.mp4", "corners.json", "avatar_spec.json", "tracks.json", "LICENSE.md"]}
    (OUT / "manifest.json").write_text(json.dumps({"demo_data": True, "license_file": "LICENSE.md", "assets": assets}, indent=2))


if __name__ == "__main__":
    sys.exit(main())
