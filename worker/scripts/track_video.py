"""CLI: track_video.py VIDEO --out tracks.json --preview preview.mp4 [--stride 3] [--imgsz 640]"""

import argparse
import json
import sys
import time
from pathlib import Path

import cv2

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from usports.tracking import estimate_cost, pick_device, track_video  # noqa: E402
from usports.video_io import read_meta  # noqa: E402


def draw_preview(video: Path, tracks, out: Path) -> None:
    meta = read_meta(video)
    cap = cv2.VideoCapture(str(video))
    vw = cv2.VideoWriter(str(out), cv2.VideoWriter_fourcc(*"mp4v"), meta.fps, (meta.width, meta.height))
    times = [f.t for f in tracks.frames]
    i = 0
    idx = 0
    while True:
        ok, img = cap.read()
        if not ok:
            break
        t = idx / meta.fps
        while i + 1 < len(times) and times[i + 1] <= t:
            i += 1
        if tracks.frames:
            for p in tracks.frames[i].players:
                x, y, w, h = p.bbox
                x1, y1, x2, y2 = int(x * meta.width), int(y * meta.height), int((x + w) * meta.width), int((y + h) * meta.height)
                cv2.rectangle(img, (x1, y1), (x2, y2), (0, 255, 0), 2)
                cv2.putText(img, f"#{p.track_id}", (x1, max(14, y1 - 4)), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (0, 255, 0), 2)
                for kx, ky, kc in p.keypoints or []:
                    if kc > 0.5:
                        cv2.circle(img, (int(kx * meta.width), int(ky * meta.height)), 3, (0, 200, 255), -1)
            for b in tracks.ball:
                if abs(b.t - times[i]) < 1e-6:
                    x, y, w, h = b.bbox
                    cv2.rectangle(
                        img,
                        (int(x * meta.width), int(y * meta.height)),
                        (int((x + w) * meta.width), int((y + h) * meta.height)),
                        (0, 128, 255),
                        2,
                    )
        vw.write(img)
        idx += 1
    cap.release()
    vw.release()


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("video", type=Path)
    ap.add_argument("--out", type=Path, default=Path("tracks.json"))
    ap.add_argument("--preview", type=Path)
    ap.add_argument("--stride", type=int, default=2)
    ap.add_argument("--imgsz", type=int, default=640)
    ap.add_argument("--no-ball", action="store_true")
    a = ap.parse_args()

    meta = read_meta(a.video)
    est = estimate_cost(meta.frame_count, a.stride, pick_device(), a.imgsz)
    print(f"{meta.width}x{meta.height} {meta.fps:.1f}fps {meta.duration_s:.1f}s; est {est.est_seconds:.0f}s")
    t0 = time.time()
    last = [-1]

    def prog(f: float) -> None:
        pct = int(f * 100)
        if pct // 10 != last[0] // 10:
            print(f"  {pct}%", flush=True)
        last[0] = pct

    tracks = track_video(a.video, a.stride, prog, imgsz=a.imgsz, ball_model=None if a.no_ball else "default")
    dt = time.time() - t0
    a.out.write_text(json.dumps(tracks.to_json()))
    print(f"{len(tracks.frames)} frames in {dt:.1f}s ({len(tracks.frames) / dt:.1f} fps procesados) -> {a.out}")
    if a.preview:
        draw_preview(a.video, tracks, a.preview)
        print(f"preview -> {a.preview}")


if __name__ == "__main__":
    main()
