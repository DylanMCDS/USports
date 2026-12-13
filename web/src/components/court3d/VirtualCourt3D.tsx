"use client";
/**
 * <VirtualCourt3D> (CS-024): la cancha virtual de noche con cada jugador como su avatar guiado por la escena.
 * Reutilizable en la TV y en el resumen: `t` controlado por quien lo usa, o `playing` con reloj propio.
 *
 * Señales para pruebas y para quien lo embebe (en el div raíz, `data-testid="court3d"`):
 * data-ready, data-t, data-camera ("x,y,z"), data-camera-mode, data-fastest-track, data-accent-count.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import type { CourtScene } from "@/lib/contracts/court_scene";
import { buildCharacter, type Character } from "@/components/avatar/buildCharacter";
import { sampleScene } from "@/components/avatar/driven";
import { readTokens, type Tokens } from "@/components/avatar/stage";
import CourtMesh from "./CourtMesh";
import { COURT, courtSpan } from "./geometry";
import { fastestTrack, formatKmh, playerLabels, sampleBall } from "./labels";

export type CameraMode = "auto" | "broadcast" | "detail" | "fixed";
type ActiveCamera = Exclude<CameraMode, "auto">;

export interface VirtualCourt3DProps {
  scene: CourtScene;
  /** tiempo de la escena (s), controlado por quien lo usa; si se omite, el componente lleva su reloj */
  t?: number;
  /** con `t` omitido: avanza el reloj propio (en bucle en repetición) */
  playing?: boolean;
  /** auto = transmisión con vistas de detalle del poseedor cada ~10 s. Con reduced motion siempre es fija. */
  cameraMode?: CameraMode;
  className?: string;
  /** se llama ~4 veces por segundo con el tiempo actual (para un scrubber) */
  onTime?: (t: number) => void;
  onReady?: () => void;
}

const LABEL_Y = 2.35;
const BROADCAST_S = 10;
const DETAIL_S = 4;
const FADE_S = 0.8;
const RING = { inner: 0.5, outer: 0.62 };

function radialTexture(hex: string, alpha: number) {
  const size = 128;
  const cv = document.createElement("canvas");
  cv.width = cv.height = size;
  const g = cv.getContext("2d")!;
  const c = new THREE.Color(hex);
  const rgb = `${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)}`;
  const gr = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gr.addColorStop(0, `rgba(${rgb},${alpha})`);
  gr.addColorStop(0.55, `rgba(${rgb},${alpha * 0.35})`);
  gr.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = gr;
  g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const on = () => setReduced(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return reduced;
}

/** Recursos compartidos: spotlight suave por jugador, sombra de contacto, anillo --accent y balón libre. */
/** Color del balón: `--heat-1` (cuero oscuro). Nunca `--accent`: el anillo del más rápido es el único accent. */
export function ballColor() {
  if (typeof document === "undefined") return "#5A2A12";
  const v = getComputedStyle(document.documentElement).getPropertyValue("--heat-1").trim();
  return /^#[0-9a-f]{6}$/i.test(v) ? v : "#5A2A12";
}

function createFx(tokens: Tokens) {
  const spotTex = radialTexture(tokens.glow, 0.55);
  const shadowTex = radialTexture("#000000", 0.7);
  const disc = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const spotMat = new THREE.MeshBasicMaterial({
    map: spotTex,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
    opacity: 0.5,
  });
  const shadowMat = new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false });
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(RING.inner, RING.outer, 48).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: tokens.accent, toneMapped: false, side: THREE.DoubleSide }),
  );
  ring.name = "fastest-ring";
  ring.position.y = 0.012;
  ring.visible = false;
  const ballMat = new THREE.MeshLambertMaterial({ color: ballColor() });
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.12, 20, 14), ballMat);
  ball.name = "ball";
  ball.visible = false;
  const ballShadow = new THREE.Mesh(disc, shadowMat);
  ballShadow.visible = false;
  ballShadow.position.y = 0.01;
  return {
    disc,
    spotMat,
    shadowMat,
    ring,
    ball,
    ballShadow,
    dispose() {
      spotTex.dispose();
      shadowTex.dispose();
      disc.dispose();
      spotMat.dispose();
      shadowMat.dispose();
      ring.geometry.dispose();
      (ring.material as THREE.Material).dispose();
      ball.geometry.dispose();
      ballMat.dispose();
    },
  };
}
type Fx = ReturnType<typeof createFx>;

interface LabelEls {
  label: HTMLDivElement | null;
  speed: HTMLSpanElement | null;
}

interface Slot {
  group: THREE.Group | null;
  char: Character | null;
}

interface WorldProps {
  scene: CourtScene;
  t?: number;
  reduced: boolean;
  playing: boolean;
  mode: CameraMode;
  rootRef: React.RefObject<HTMLDivElement | null>;
  labelsRef: React.RefObject<Map<number, LabelEls>>;
  fadeRef: React.RefObject<HTMLDivElement | null>;
  onTime?: (t: number) => void;
  onReady?: () => void;
}

function World({ scene, t, reduced, playing, mode, rootRef, labelsRef, fadeRef, onTime, onReady }: WorldProps) {
  const { size } = useThree();
  const tokens = useMemo(() => readTokens(), []);
  const { camera, scene: three } = useThree();
  const players = scene.players;
  const specKey = useMemo(() => JSON.stringify(players.map((p) => [p.track_id, p.avatar_spec])), [players]);
  const slots = useRef(new Map<number, Slot>());
  const slot = (id: number) => {
    let s = slots.current.get(id);
    if (!s) slots.current.set(id, (s = { group: null, char: null }));
    return s;
  };
  const builtRef = useRef(false);
  const fxRef = useRef<Fx | null>(null);

  // recursos del escenario y un personaje por jugador (geometría compartida entre specs iguales)
  useEffect(() => {
    const fx = createFx(tokens);
    fxRef.current = fx;
    three.add(fx.ring, fx.ball, fx.ballShadow);
    const map = slots.current;
    const extras: THREE.Object3D[] = [];
    for (const [id, spec] of JSON.parse(specKey) as [number, CourtScene["players"][number]["avatar_spec"]][]) {
      const s = map.get(id);
      if (!s?.group) continue;
      const spot = new THREE.Mesh(fx.disc, fx.spotMat);
      spot.scale.setScalar(4.2);
      spot.position.y = 0.008;
      const shadow = new THREE.Mesh(fx.disc, fx.shadowMat);
      shadow.scale.setScalar(1.1);
      shadow.position.y = 0.009;
      const c = buildCharacter(spec, { shared: true, ballColor: ballColor() });
      c.snap("idle", 0.3);
      s.group.add(spot, shadow, c.root);
      extras.push(spot, shadow);
      s.char = c;
    }
    builtRef.current = true;
    return () => {
      builtRef.current = false;
      for (const o of extras) o.removeFromParent();
      for (const [, s] of map) {
        if (s.char) {
          s.group?.remove(s.char.root);
          s.char.dispose();
          s.char = null;
        }
      }
      fxRef.current = null;
      three.remove(fx.ring, fx.ball, fx.ballShadow);
      fx.dispose();
    };
  }, [specKey, tokens, three]);

  const state = useRef({
    clock: t ?? 0,
    frames: 0,
    ready: false,
    lastUi: -1,
    lastAccent: -1,
    wall: 0,
    active: "broadcast" as ActiveCamera,
    phaseAt: 0,
    fadeAt: -1,
    switchTo: null as ActiveCamera | null,
    snap: true,
    target: new THREE.Vector3(),
    lastMode: mode,
    desired: { pos: new THREE.Vector3(), look: new THREE.Vector3() },
    tmp: new THREE.Vector3(),
  });
  // Temperaturas de los focos del estadio en WebGL.
  const skylight = "#bccae0"; // design-lint: ok · relleno frío
  const keyLight = "#fff1dd"; // design-lint: ok · reflector cálido
  const accentHex = useMemo(() => new THREE.Color(tokens.accent).getHexString(), [tokens]);

  useFrame((_, rawDt) => {
    const st = state.current;
    const fx = fxRef.current;
    if (!fx) return;
    const { desired, tmp } = st;
    const dt = Math.min(rawDt, 0.1);
    st.wall += dt;
    const dur = scene.duration_s || (scene.frames.at(-1)?.t ?? 0);
    if (t !== undefined) st.clock = t;
    else if (playing) {
      st.clock += dt;
      if (st.clock > dur) st.clock = scene.mode === "replay" ? 0 : dur;
    }
    // El transporte sigue activo. En movimiento reducido solo cambia la
    // imagen al seleccionar explícitamente un instante.
    const now = reduced ? (t ?? 0) : st.clock;

    // jugadores
    const speeds: [number, number][] = [];
    const pos = new Map<number, { x: number; y: number }>();
    let cx = 0;
    let cy = 0;
    for (const p of players) {
      const s = slots.current.get(p.track_id);
      if (!s?.group) continue;
      const smp = sampleScene(scene, p.track_id, now);
      const on = !!smp;
      s.group.visible = on;
      const le = labelsRef.current?.get(p.track_id);
      if (le?.label && !on) le.label.style.visibility = "hidden";
      if (!smp) continue;
      s.group.position.set(smp.x, 0, smp.y);
      if (s.char) {
        // el personaje mira a +Z; heading 0 = +X del contrato
        s.char.root.rotation.y = Math.PI / 2 - smp.heading;
        s.char.setJoints(smp.joints, smp.ball);
        s.char.update(reduced ? 0 : dt);
      }
      speeds.push([p.track_id, smp.speedKmh]);
      pos.set(p.track_id, { x: smp.x, y: smp.y });
      cx += smp.x;
      cy += smp.y;
      (s.group.userData as { speed?: number; heading?: number; ball?: unknown }).speed = smp.speedKmh;
      s.group.userData.heading = smp.heading;
      s.group.userData.ball = smp.ball;
    }

    // el más rápido: anillo --accent bajo los pies
    const fastest = fastestTrack(speeds);
    const fp = fastest !== null ? pos.get(fastest) : undefined;
    fx.ring.visible = !!fp;
    if (fp) fx.ring.position.set(fp.x, 0.012, fp.y);

    // balón: el del poseedor lo dibuja el personaje (dribble); si no hay poseedor, el balón libre con su altura
    const b = sampleBall(scene, now);
    const holderSlot = b?.holder != null && pos.has(b.holder) ? slots.current.get(b.holder) : undefined;
    let shadowAt: { x: number; y: number; z: number } | null = null;
    if (holderSlot?.group && holderSlot.group.userData.ball) {
      fx.ball.visible = false;
      const lb = holderSlot.group.userData.ball as { x: number; y: number; z: number };
      tmp.set(lb.x, lb.y, lb.z).applyAxisAngle(THREE.Object3D.DEFAULT_UP, Math.PI / 2 - holderSlot.group.userData.heading);
      shadowAt = { x: holderSlot.group.position.x + tmp.x, y: holderSlot.group.position.z + tmp.z, z: Math.max(0, tmp.y) };
    } else if (b) {
      fx.ball.visible = true;
      fx.ball.position.set(b.x, Math.max(0.12, b.z), b.y);
      shadowAt = { x: b.x, y: b.y, z: b.z };
    } else fx.ball.visible = false;
    fx.ballShadow.visible = !!shadowAt;
    if (shadowAt) {
      const k = 1 / (1 + shadowAt.z * 0.5);
      fx.ballShadow.position.set(shadowAt.x, 0.01, shadowAt.y);
      fx.ballShadow.scale.setScalar(0.55 * k + 0.15);
      fx.shadowMat.opacity = 0.35 + 0.65 * k;
    }

    // cámara de transmisión
    const span = courtSpan(scene.half_court);
    const n = pos.size;
    const com = n ? { x: cx / n, y: cy / n } : { x: span / 2, y: COURT.width / 2 };
    if (st.lastMode !== mode) {
      st.lastMode = mode;
      st.snap = true;
      st.phaseAt = st.wall;
      st.switchTo = null;
      st.fadeAt = -1;
    }
    if (mode !== "auto") st.active = mode;
    else if (st.fadeAt < 0) {
      const holderPos = b?.holder != null ? pos.get(b.holder) : undefined;
      const limit = st.active === "broadcast" ? BROADCAST_S : DETAIL_S;
      if (st.wall - st.phaseAt > limit && (st.active === "detail" || holderPos)) {
        st.fadeAt = st.wall;
        st.switchTo = st.active === "broadcast" ? "detail" : "broadcast";
      }
    }
    let fadeK = 0;
    if (st.fadeAt >= 0) {
      const f = (st.wall - st.fadeAt) / FADE_S;
      if (f >= 0.5 && st.switchTo) {
        st.active = st.switchTo;
        st.switchTo = null;
        st.snap = true;
        st.phaseAt = st.wall;
      }
      if (f >= 1) st.fadeAt = -1;
      else fadeK = Math.sin(Math.PI * Math.min(1, f));
    }
    if (fadeRef.current) fadeRef.current.style.opacity = String(0.85 * fadeK);

    const aspect = size.width / size.height;
    if (st.active === "fixed") {
      desired.look.set(span / 2, 0, COURT.width / 2);
      // Reserva espacio para los dos postes incluso con el marcador a un lado.
      const distance = Math.max(29, 7 + (span / 2 + 1.4) / (aspect * Math.tan(17 * Math.PI / 180)));
      desired.pos.set(span / 2, distance * 0.515, COURT.width / 2 + distance * 0.857);
      st.snap = true;
    } else if (st.active === "detail") {
      const hp = (b?.holder != null ? pos.get(b.holder) : undefined) ?? fp ?? com;
      desired.look.set(hp.x, 1.1, hp.y);
      desired.pos.set(hp.x - 1.5, 3.6, hp.y + 7.5);
    } else {
      const lo = Math.min(7.5, span / 2);
      const hi = Math.max(span - 7.5, span / 2);
      desired.look.set(THREE.MathUtils.clamp(com.x, lo, hi), 0.8, COURT.width / 2 + (com.y - COURT.width / 2) * 0.25);
      desired.pos.set(desired.look.x, 10, desired.look.z + 18);
    }
    // En vertical, mirar desde la línea de fondo permite ver ambos aros.
    if (aspect < 1.15 && st.active !== "detail") {
      const distance = Math.max(span * 1.51, 28 / aspect + span * 0.23);
      const center = span / 2;
      desired.look.set(center, 0, COURT.width / 2);
      desired.pos.set(center + distance * 0.55, distance * 0.835, COURT.width / 2);
    }
    if (st.snap) {
      camera.position.copy(desired.pos);
      st.target.copy(desired.look);
      st.snap = false;
    } else {
      const a = 1 - Math.exp(-dt * 1.2);
      camera.position.lerp(desired.pos, a);
      st.target.lerp(desired.look, a);
    }
    camera.lookAt(st.target);
    camera.updateMatrixWorld();

    // etiquetas sobre la cabeza: capa DOM proyectada desde 3D (siempre de frente a la cámara)
    for (const [id, p] of pos) {
      const le = labelsRef.current?.get(id);
      if (!le?.label) continue;
      tmp.set(p.x, LABEL_Y, p.y).project(camera);
      const visible = tmp.z < 1 && Math.abs(tmp.x) < 1.2 && Math.abs(tmp.y) < 1.2;
      le.label.style.visibility = visible ? "visible" : "hidden";
      if (visible) {
        const px = ((tmp.x + 1) / 2) * size.width;
        const py = ((1 - tmp.y) / 2) * size.height;
        le.label.style.transform = `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px) translate(-50%, -100%)`;
      }
    }

    // señales para el DOM (pocas veces por segundo, nunca por frame)
    st.frames++;
    if (!st.ready && builtRef.current && st.frames >= 5) {
      st.ready = true;
      rootRef.current?.setAttribute("data-ready", "true");
      onReady?.();
    }
    if (st.wall - st.lastUi >= 0.25 || st.lastUi < 0) {
      st.lastUi = st.wall;
      for (const [id, v] of speeds) {
        const le = labelsRef.current?.get(id);
        if (le?.speed) le.speed.textContent = formatKmh(v);
        le?.label?.setAttribute("data-fastest", String(id === fastest));
      }
      const r = rootRef.current;
      if (r) {
        r.setAttribute("data-t", st.clock.toFixed(2));
        r.setAttribute("data-camera", camera.position.toArray().map((v) => v.toFixed(2)).join(","));
        r.setAttribute("data-camera-mode", st.active);
        r.setAttribute("data-fastest-track", fastest === null ? "" : String(fastest));
      }
      onTime?.(st.clock);
    }
    if (st.wall - st.lastAccent >= 0.5 || st.lastAccent < 0) {
      st.lastAccent = st.wall;
      let count = 0;
      three.traverseVisible((o) => {
        const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
        if (!m) return;
        for (const mm of Array.isArray(m) ? m : [m]) {
          const c = (mm as THREE.MeshBasicMaterial).color;
          if (c && c.getHexString() === accentHex) count++;
        }
      });
      rootRef.current?.setAttribute("data-accent-count", String(count));
    }
  });

  return (
    <>
      <fog attach="fog" args={[tokens.bg, 32, 70]} />
      <hemisphereLight args={[skylight, tokens.bg, 1.25]} />
      <directionalLight position={[-6, 15, 7]} intensity={1.95} color={keyLight} />
      <directionalLight position={[4, 9, -8]} intensity={1.25} color={tokens.glow} />
      <CourtMesh tokens={tokens} halfCourt={scene.half_court} />
      {players.map((p) => (
        <group
          key={p.track_id}
          ref={(g) => {
            slot(p.track_id).group = g;
          }}
          visible={false}
        />
      ))}
    </>
  );
}

/** La cancha virtual 3D de noche con todos los jugadores como sus avatares. */
export default function VirtualCourt3D({
  scene,
  t,
  playing = true,
  cameraMode = "auto",
  className,
  onTime,
  onReady,
}: VirtualCourt3DProps) {
  const root = useRef<HTMLDivElement>(null);
  const fade = useRef<HTMLDivElement>(null);
  const labels = useRef(new Map<number, LabelEls>());
  const reduced = usePrefersReducedMotion();
  const mode: CameraMode = reduced ? "fixed" : cameraMode;
  const names = useMemo(() => playerLabels(scene.players), [scene.players]);
  const labelSlot = (id: number) => {
    let l = labels.current.get(id);
    if (!l) labels.current.set(id, (l = { label: null, speed: null }));
    return l;
  };
  return (
    <div
      ref={root}
      className={className}
      data-testid="court3d"
      data-ready="false"
      style={{ position: "relative", width: "100%", height: "100%", minHeight: 320, background: "var(--bg)", overflow: "hidden" }}
    >
      <Canvas
        dpr={[1, 1.5]}
        gl={{ antialias: true, powerPreference: "high-performance" }}
        camera={{ fov: 34, near: 0.1, far: 120, position: [14, 10, 26] }}
        onCreated={({ gl }) => {
          gl.outputColorSpace = THREE.SRGBColorSpace;
          gl.setClearColor(readTokens().bg, 1);
        }}
      >
        <World
          scene={scene}
          t={t}
          playing={playing}
          reduced={reduced}
          mode={mode}
          rootRef={root}
          labelsRef={labels}
          fadeRef={fade}
          onTime={onTime}
          onReady={onReady}
        />
      </Canvas>
      <div aria-live="off" style={{ position: "absolute", inset: 0, pointerEvents: "none" }}>
        {scene.players.map((p) => (
          <div
            key={p.track_id}
            data-testid="court3d-label"
            data-track={p.track_id}
            data-fastest="false"
            ref={(el) => {
              labelSlot(p.track_id).label = el;
            }}
            style={{
              position: "absolute",
              left: 0,
              top: 0,
              visibility: "hidden",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              whiteSpace: "nowrap",
              color: "var(--text)",
              fontFamily: "var(--font-display)",
              fontVariantNumeric: "tabular-nums",
              lineHeight: 1,
              textShadow: "0 2px 10px rgba(0,0,0,.85)",
              willChange: "transform",
            }}
          >
            <span data-track-name style={{ fontSize: "clamp(12px, 1.25vw, 18px)", fontWeight: 700, letterSpacing: "0.02em" }}>
              {names.get(p.track_id)}
            </span>
            <span style={{ fontSize: "clamp(17px, 2vw, 30px)", fontWeight: 800 }}>
              <span
                ref={(el) => {
                  labelSlot(p.track_id).speed = el;
                }}
              >
                0.0
              </span>
              <span style={{ fontFamily: "var(--font-body)", fontSize: "0.53em", fontWeight: 500, marginLeft: 4 }}>km/h</span>
            </span>
          </div>
        ))}
      </div>
      <div
        ref={fade}
        aria-hidden
        style={{ position: "absolute", inset: 0, background: "var(--bg)", opacity: 0, pointerEvents: "none" }}
      />
    </div>
  );
}
