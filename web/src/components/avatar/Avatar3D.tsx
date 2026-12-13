"use client";
import { useEffect, useMemo, useRef, type MutableRefObject } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import type { AvatarSpec } from "@/lib/contracts";
import { buildCharacter, type Character } from "./buildCharacter";
import type { Pose } from "./poses";
import { createStage, frameCamera, readTokens, type Stage } from "./stage";
import type { RevealFrame } from "./reveal";

export interface Avatar3DProps {
  spec: AvatarSpec;
  pose?: Pose;
  className?: string;
  /** controlador externo del revelado (lo escribe <AvatarReveal>) */
  revealRef?: MutableRefObject<RevealFrame | null>;
  /** se llama una vez, cuando ya se pintaron frames */
  onReady?: () => void;
}

function Scene({ spec, pose, revealRef, onReady }: Required<Pick<Avatar3DProps, "spec" | "pose">> & Pick<Avatar3DProps, "revealRef" | "onReady">) {
  const { camera, size, scene } = useThree();
  const charRef = useRef<Character | null>(null);
  const stageRef = useRef<Stage | null>(null);
  const key = useMemo(() => JSON.stringify(spec), [spec]);
  const poseRef = useRef(pose);
  const readyRef = useRef(onReady);
  const motion = useRef<MediaQueryList | null>(null);
  const frames = useRef(0);
  useEffect(() => {
    motion.current ??= window.matchMedia("(prefers-reduced-motion: reduce)");
    if (motion.current.matches && poseRef.current !== pose) charRef.current?.snap(pose, 0.3);
    poseRef.current = pose;
    readyRef.current = onReady;
    charRef.current?.setPose(pose);
  });

  useEffect(() => {
    const s = createStage(readTokens());
    scene.add(s.group);
    stageRef.current = s;
    return () => {
      stageRef.current = null;
      scene.remove(s.group);
      s.dispose();
    };
  }, [scene]);
  useEffect(() => {
    const c = buildCharacter(JSON.parse(key) as AvatarSpec);
    c.snap(poseRef.current, 0.3);
    scene.add(c.root);
    charRef.current = c;
    return () => {
      charRef.current = null;
      scene.remove(c.root);
      c.dispose();
    };
  }, [key, scene]);
  useEffect(() => {
    frameCamera(camera as THREE.PerspectiveCamera, size.width / Math.max(1, size.height));
  }, [camera, size]);

  useFrame((_, dt) => {
    const char = charRef.current;
    const stage = stageRef.current;
    if (!char || !stage) return;
    const r = revealRef?.current ?? null;
    if (r) {
      char.setReveal({ k: r.k });
      stage.setScan(r.scan);
      stage.setSpot(r.spot);
    } else if (revealRef) {
      char.setReveal(null);
      stage.setScan(null);
      stage.setSpot(1);
    }
    if (!motion.current?.matches) char.update(Math.min(dt, 0.05));
    if (++frames.current === 3) readyRef.current?.();
  });
  return null;
}

/** El avatar 3D del jugador en su spotlight. Fondo transparente: hereda el de la página. */
export default function Avatar3D({ spec, pose = "idle", className, revealRef, onReady }: Avatar3DProps) {
  return (
    <div className={className} style={{ width: "100%", height: "100%", minHeight: 240 }} data-avatar-pose={pose}>
      <Canvas
        dpr={[1, 2]}
        gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
        camera={{ fov: 28, position: [0, 1.4, 7] }}
        onCreated={({ gl }) => {
          gl.outputColorSpace = THREE.SRGBColorSpace;
          gl.setClearColor(0x000000, 0);
        }}
      >
        <Scene spec={spec} pose={pose} revealRef={revealRef} onReady={onReady} />
      </Canvas>
    </div>
  );
}
