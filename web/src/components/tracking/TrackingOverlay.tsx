"use client";

import clsx from "clsx";
import { useEffect, useMemo, useRef } from "react";
import type { Tracks } from "@/lib/contracts";
import { useReducedMotionPref } from "@/components/ui/useReducedMotion";
import { buildTrackIndex, feetOf, playersAt, type BBox, type PlayerAt } from "./interpolate";
import { buildTelemetry, telemetryAt, type TelemetrySample } from "./telemetry";

export type OverlaySample = TelemetrySample & {
  /** Court positions (m) of the other visible players, for the minimap. */
  others: [number, number][];
  /** The tracked player is in frame at this instant. */
  targetVisible: boolean;
};

export type TrackingOverlayProps = {
  /** The <video> the canvas is synced to (object-fit contain/cover letterboxing is respected). */
  video: HTMLVideoElement | null;
  /** Worker output (contract `Tracks`, bboxes normalized, 10-15 fps). */
  tracks: Tracks;
  /** Track ids to highlight. Defaults to `tracks.target_track_ids`. */
  targetIds?: number[];
  /** URL of the player's avatar PNG (shown as a badge above the head). Optional. */
  avatarPng?: string | null;
  /** 4 normalized corners (baseline_left, baseline_right, halfline_right, halfline_left). Enables live speed. */
  calibration?: ReadonlyArray<{ x: number; y: number }> | null;
  /** How the video fills its box. Must match the video's CSS `object-fit`. Default "contain". */
  fit?: "contain" | "cover";
  /** Called (about 20 Hz at most) with the target's speed, distance, 2 s trail and the rest of the players. */
  onSample?: (s: OverlaySample) => void;
  /** Exposes `window.__overlayDebug` (which ids were highlighted/outlined, interpolated box). For tests. */
  debug?: boolean;
  className?: string;
};

type Rect = { x: number; y: number; w: number; h: number };

/** Where the video frame lands inside a box of `cw x ch` for the given fit. */
export function videoRect(cw: number, ch: number, vw: number, vh: number, fit: "contain" | "cover"): Rect {
  const s = fit === "cover" ? Math.max(cw / vw, ch / vh) : Math.min(cw / vw, ch / vh);
  const w = vw * s;
  const h = vh * s;
  return { x: (cw - w) / 2, y: (ch - h) / 2, w, h };
}

type Palette = { glow: string; accent: string; text: string; text2: string; bg: string; display: string; body: string };

function readPalette(el: Element): Palette {
  const cs = getComputedStyle(el);
  const v = (n: string, d: string) => cs.getPropertyValue(n).trim() || d;
  return {
    glow: v("--glow", "#FFD7A8"),
    accent: v("--accent", "#FF5A1F"),
    text: v("--text", "#F4F1EA"),
    text2: v("--text-2", "#9BA1A9"),
    bg: v("--bg", "#0B0D10"),
    display: v("--font-display", '"Arial Narrow", sans-serif'),
    body: v("--font-body", "system-ui, sans-serif"),
  };
}

function withAlpha(hex: string, a: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

type DrawState = {
  ctx: CanvasRenderingContext2D;
  rect: Rect;
  cw: number;
  ch: number;
  pal: Palette;
  target: PlayerAt | null;
  highlighted: PlayerAt[];
  others: PlayerAt[];
  speedKmh: number | null;
  avatar: HTMLImageElement | null;
  /** 0..1 phase of the pulse; null when reduced motion. */
  pulse: number | null;
};

const px = (r: Rect, b: BBox): [number, number, number, number] => [r.x + b[0] * r.w, r.y + b[1] * r.h, b[2] * r.w, b[3] * r.h];

function draw(s: DrawState) {
  const { ctx, rect, pal } = s;
  ctx.clearRect(0, 0, s.cw, s.ch);

  // 1. Dim everything except a soft spotlight around the target.
  ctx.fillStyle = withAlpha(pal.bg, 0.6);
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
  for (const p of s.highlighted) {
    const [x, y, w, h] = px(rect, p.bbox);
    const cx = x + w / 2;
    const cy = y + h * 0.55;
    const rx = Math.max(w * 2.1, h * 0.75);
    ctx.save();
    ctx.globalCompositeOperation = "destination-out";
    ctx.translate(cx, cy);
    ctx.scale(1, (h * 0.95) / rx);
    const g = ctx.createRadialGradient(0, 0, rx * 0.25, 0, 0, rx);
    g.addColorStop(0, "rgba(0,0,0,1)");
    g.addColorStop(0.55, "rgba(0,0,0,0.75)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 2. Other players: subtle outlines only.
  ctx.lineWidth = 1.25;
  ctx.strokeStyle = withAlpha(pal.text, 0.34);
  for (const p of s.others) {
    const [x, y, w, h] = px(rect, p.bbox);
    roundRect(ctx, x, y, w, h, Math.min(10, w * 0.25));
    ctx.stroke();
  }

  // 3. Highlighted players: spotlight cone, ground ring, corner brackets.
  for (const p of s.highlighted) drawHalo(s, p, p === s.target);
}

function drawHalo(s: DrawState, p: PlayerAt, primary: boolean) {
  const { ctx, rect, pal } = s;
  const [x, y, w, h] = px(rect, p.bbox);
  const cx = x + w / 2;
  const fy = y + h;
  const rx = Math.max(w * 0.78, 14);
  const ry = rx * 0.3;
  const k = s.pulse === null ? 0 : s.pulse;

  // light cone from the head down to the ring
  const cone = ctx.createLinearGradient(0, y - h * 0.15, 0, fy);
  cone.addColorStop(0, withAlpha(pal.glow, 0));
  cone.addColorStop(1, withAlpha(pal.glow, 0.26));
  ctx.fillStyle = cone;
  ctx.beginPath();
  ctx.moveTo(cx - w * 0.28, y - h * 0.15);
  ctx.lineTo(cx + w * 0.28, y - h * 0.15);
  ctx.lineTo(cx + rx, fy);
  ctx.lineTo(cx - rx, fy);
  ctx.closePath();
  ctx.fill();

  // pool of light on the floor
  const pool = ctx.createRadialGradient(cx, fy, 0, cx, fy, rx * 1.2);
  pool.addColorStop(0, withAlpha(pal.glow, 0.5));
  pool.addColorStop(0.6, withAlpha(pal.accent, 0.22));
  pool.addColorStop(1, withAlpha(pal.accent, 0));
  ctx.save();
  ctx.translate(cx, fy);
  ctx.scale(1, ry / rx);
  ctx.translate(-cx, -fy);
  ctx.fillStyle = pool;
  ctx.beginPath();
  ctx.arc(cx, fy, rx * 1.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // ring (soft glow + crisp line)
  const grow = 1 + 0.05 * k;
  ctx.save();
  ctx.shadowColor = pal.glow;
  ctx.shadowBlur = 16;
  ctx.lineWidth = primary ? 3 : 2;
  ctx.strokeStyle = pal.glow;
  ctx.beginPath();
  ctx.ellipse(cx, fy, rx * grow, ry * grow, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = withAlpha(pal.accent, 0.95);
  ctx.beginPath();
  ctx.ellipse(cx, fy, rx * 0.72, ry * 0.72, 0, 0, Math.PI * 2);
  ctx.stroke();
  // expanding echo ring (not with reduced motion)
  if (s.pulse !== null) {
    ctx.strokeStyle = withAlpha(pal.glow, 0.5 * (1 - s.pulse));
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(cx, fy, rx * (1 + 0.55 * s.pulse), ry * (1 + 0.55 * s.pulse), 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // corner brackets
  const L = Math.min(w, h) * 0.22;
  ctx.strokeStyle = pal.glow;
  ctx.lineWidth = 2.5;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const bx = x - 3, by = y - 3, bw = w + 6, bh = h + 6;
  ctx.beginPath();
  ctx.moveTo(bx, by + L); ctx.lineTo(bx, by); ctx.lineTo(bx + L, by);
  ctx.moveTo(bx + bw - L, by); ctx.lineTo(bx + bw, by); ctx.lineTo(bx + bw, by + L);
  ctx.moveTo(bx + bw, by + bh - L); ctx.lineTo(bx + bw, by + bh); ctx.lineTo(bx + bw - L, by + bh);
  ctx.moveTo(bx + L, by + bh); ctx.lineTo(bx, by + bh); ctx.lineTo(bx, by + bh - L);
  ctx.stroke();

  if (primary) drawBadge(s, cx, y, h);
}

function drawBadge(s: DrawState, cx: number, top: number, h: number) {
  const { ctx, pal, rect } = s;
  const r = Math.min(24, Math.max(14, h * 0.1));
  const cy = Math.max(rect.y + r + 6, top - r - 12);
  // tail
  ctx.fillStyle = pal.accent;
  ctx.beginPath();
  ctx.moveTo(cx - 5, cy + r - 1);
  ctx.lineTo(cx + 5, cy + r - 1);
  ctx.lineTo(cx, cy + r + 7);
  ctx.closePath();
  ctx.fill();
  // avatar disc
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = "#15181D";
  ctx.fill();
  ctx.clip();
  if (s.avatar && s.avatar.naturalWidth) {
    const a = s.avatar;
    // square crop from the top of the image (face first)
    const sw = a.naturalWidth;
    const sh = Math.min(a.naturalHeight, sw);
    ctx.drawImage(a, 0, 0, sw, sh, cx - r, cy - r, r * 2, r * 2);
  } else {
    ctx.fillStyle = withAlpha(pal.accent, 0.9);
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    ctx.fillStyle = "#0B0D10";
    ctx.beginPath();
    ctx.arc(cx, cy - r * 0.2, r * 0.32, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(cx, cy + r * 0.85, r * 0.62, r * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = pal.accent;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();

  // live speed pill, to the right of the badge
  if (s.speedKmh !== null) {
    const num = s.speedKmh.toFixed(1);
    const fs = Math.round(Math.min(26, Math.max(16, r * 1.1)));
    ctx.font = `800 ${fs}px ${pal.display}`;
    const nw = ctx.measureText(num).width;
    ctx.font = `600 ${Math.round(fs * 0.5)}px ${pal.body}`;
    const uw = ctx.measureText("km/h").width;
    const padX = 10;
    const ph = fs + 10;
    const pw = nw + uw + 6 + padX * 2;
    let x0 = cx + r + 8;
    if (x0 + pw > rect.x + rect.w - 4) x0 = cx - r - 8 - pw;
    const y0 = cy - ph / 2;
    ctx.fillStyle = withAlpha(pal.bg, 0.82);
    roundRect(ctx, x0, y0, pw, ph, ph / 2);
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = withAlpha(pal.glow, 0.45);
    ctx.stroke();
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = pal.text;
    ctx.font = `800 ${fs}px ${pal.display}`;
    ctx.fillText(num, x0 + padX, y0 + ph / 2 + fs * 0.34);
    ctx.fillStyle = pal.text2;
    ctx.font = `600 ${Math.round(fs * 0.5)}px ${pal.body}`;
    ctx.fillText("km/h", x0 + padX + nw + 6, y0 + ph / 2 + fs * 0.34);
  }
}

declare global {
  interface Window {
    __overlayDebug?: {
      t: number;
      highlighted: number[];
      outlined: number[];
      targetBbox: BBox | null;
      interpolated: boolean;
      speedKmh: number | null;
    };
  }
}

/**
 * Canvas drawn on top of a <video>: dims the frame, spotlights the tracked player(s) with a halo,
 * a mini avatar badge and live speed; other players get thin outlines. Positions are interpolated
 * from the 10-15 fps tracks to the exact video time (requestVideoFrameCallback, rAF fallback).
 * Place it inside a `relative` wrapper with the same box as the video (see `TrackedVideo`).
 */
export function TrackingOverlay({
  video, tracks, targetIds, avatarPng, calibration, fit = "contain", onSample, debug, className,
}: TrackingOverlayProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const reduced = useReducedMotionPref();
  const reducedRef = useRef(reduced);
  const onSampleRef = useRef(onSample);
  useEffect(() => {
    reducedRef.current = reduced;
    onSampleRef.current = onSample;
  });

  const ids = useMemo(() => targetIds ?? tracks.target_track_ids, [targetIds, tracks]);
  const index = useMemo(() => buildTrackIndex(tracks), [tracks]);
  const telemetry = useMemo(
    () => (calibration ? buildTelemetry(tracks, ids, calibration, index) : null),
    [tracks, ids, calibration, index],
  );

  const avatarRef = useRef<HTMLImageElement | null>(null);
  useEffect(() => {
    avatarRef.current = null;
    if (!avatarPng) return;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => { avatarRef.current = img; };
    img.src = avatarPng;
    return () => { img.onload = null; };
  }, [avatarPng]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!video || !canvas) return;
    const ctx2d = canvas.getContext("2d");
    if (!ctx2d) return;
    const ctx: CanvasRenderingContext2D = ctx2d;
    let pal = readPalette(canvas);
    let cw = 0, ch = 0;
    let lastT = -1;
    let lastEmit = -1;
    let lastKey = "";

    const resize = () => {
      const r = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      cw = r.width; ch = r.height;
      canvas.width = Math.max(1, Math.round(cw * dpr));
      canvas.height = Math.max(1, Math.round(ch * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      pal = readPalette(canvas);
      render(lastT < 0 ? video.currentTime : lastT);
    };

    function render(t: number) {
      lastT = t;
      if (!cw || !ch) return;
      const vw = video!.videoWidth || tracks.width;
      const vh = video!.videoHeight || tracks.height;
      const all = playersAt(index, t);
      const highlighted = all.filter((p) => ids.includes(p.track_id));
      const others = all.filter((p) => !ids.includes(p.track_id));
      const target = highlighted[0] ?? null;
      const tel = telemetry ? telemetryAt(telemetry, t) : null;
      const speed = target && tel ? tel.speedKmh : null;
      const phase = reducedRef.current ? null : (performance.now() % 1800) / 1800;
      // pulse eases like a breath: 0..1
      draw({
        ctx, rect: videoRect(cw, ch, vw, vh, fit), cw, ch, pal, target, highlighted, others,
        speedKmh: speed, avatar: avatarRef.current, pulse: phase,
      });

      const hl = highlighted.map((p) => p.track_id);
      const ol = others.map((p) => p.track_id);
      const key = `${hl}|${ol}`;
      if (key !== lastKey) {
        lastKey = key;
        canvas!.dataset.highlighted = hl.join(",");
        canvas!.dataset.outlined = ol.join(",");
      }
      if (debug) {
        window.__overlayDebug = {
          t, highlighted: hl, outlined: ol, targetBbox: target ? target.bbox : null,
          interpolated: !!target?.interpolated, speedKmh: speed,
        };
      }
      const cb = onSampleRef.current;
      if (cb && Math.abs(t - lastEmit) >= 0.05) {
        lastEmit = t;
        const base: TelemetrySample = tel ?? { t, speedKmh: 0, distM: 0, topSpeedKmh: 0, court: null, trail: [] };
        const otherCourt = telemetry
          ? others.map((p) => {
              const [nx, ny] = feetOf(p.bbox);
              const w = telemetry.H;
              const d = w[6] * nx + w[7] * ny + w[8];
              return [(w[0] * nx + w[1] * ny + w[2]) / d, (w[3] * nx + w[4] * ny + w[5]) / d] as [number, number];
            })
          : [];
        cb({ ...base, others: otherCourt, targetVisible: !!target });
      }
    }

    let raf = 0;
    let vfc = 0;
    const hasVfc = typeof video.requestVideoFrameCallback === "function";
    const loop = (_now?: number, meta?: VideoFrameCallbackMetadata) => {
      render(meta?.mediaTime ?? video.currentTime);
      schedule();
    };
    const schedule = () => {
      if (hasVfc) vfc = video.requestVideoFrameCallback(loop);
      else raf = requestAnimationFrame(() => loop());
    };
    const redraw = () => render(video.currentTime);

    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    // re-render when the device pixel ratio changes (zoom, moving between screens)
    let mq: MediaQueryList | null = null;
    const watchDpr = () => {
      mq?.removeEventListener("change", onDpr);
      mq = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
      mq.addEventListener("change", onDpr);
    };
    function onDpr() { resize(); watchDpr(); }
    watchDpr();
    resize();
    schedule();
    const evts = ["seeked", "seeking", "loadeddata", "loadedmetadata", "timeupdate", "pause", "play"] as const;
    evts.forEach((e) => video.addEventListener(e, redraw));
    return () => {
      ro.disconnect();
      mq?.removeEventListener("change", onDpr);
      evts.forEach((e) => video.removeEventListener(e, redraw));
      if (hasVfc) video.cancelVideoFrameCallback(vfc);
      cancelAnimationFrame(raf);
    };
  }, [video, tracks, ids, index, telemetry, fit, debug]);

  return (
    <canvas
      ref={canvasRef}
      data-testid="tracking-overlay"
      aria-hidden
      className={clsx("pointer-events-none absolute inset-0 h-full w-full", className)}
    />
  );
}
