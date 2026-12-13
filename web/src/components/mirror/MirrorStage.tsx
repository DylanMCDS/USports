"use client";
/**
 * La cancha virtual de noche con un avatar por persona frente a la cámara, copiando su pose en espejo.
 * Cámara fija (también en movimiento reducido). Personajes de la caché de plantillas compartidas.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import type * as THREE from "three";
import { readTokens } from "@/components/avatar/stage";
import CourtMesh from "@/components/court3d/CourtMesh";
import { Cast } from "./cast";
import type { MirrorEngine } from "./engine";
import { frameStage, STAGE } from "./mirror";

export interface MirrorStats {
  people: number;
  ready: boolean;
}

function World({ engine, onStats }: { engine: MirrorEngine; onStats: (s: MirrorStats) => void }) {
  const tokens = useMemo(() => readTokens(), []);
  const { camera, scene, size } = useThree();
  const [cast] = useState(() => new Cast(readTokens().glow));
  const st = useRef({ frames: 0, lastUi: -1, wall: 0, people: -1, ready: false });

  useEffect(() => frameStage(camera as THREE.PerspectiveCamera, size.width / Math.max(1, size.height)), [camera, size.width, size.height]);

  useEffect(() => () => cast.dispose(scene), [cast, scene]);

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    cast.sync(engine, scene, dt);
    const s = st.current;
    s.wall += dt;
    s.frames++;
    if (s.wall - s.lastUi >= 0.2 || s.lastUi < 0) {
      s.lastUi = s.wall;
      const people = engine.visibleCount();
      const ready = s.frames >= 5;
      if (people !== s.people || ready !== s.ready) {
        s.people = people;
        s.ready = ready;
        onStats({ people, ready });
      }
    }
  });

  // Temperaturas de los focos del estadio, como en la cancha de la TV.
  const skylight = "#bccae0"; // design-lint: ok · relleno frío
  const keyLight = "#fff1dd"; // design-lint: ok · reflector cálido
  return (
    <>
      <color attach="background" args={[tokens.bg]} />
      <fog attach="fog" args={[tokens.bg, 18, 48]} />
      <hemisphereLight args={[skylight, tokens.bg, 1.25]} />
      <directionalLight position={[14, 12, 4]} intensity={1.95} color={keyLight} />
      <directionalLight position={[2, 8, -6]} intensity={1.1} color={tokens.glow} />
      <CourtMesh tokens={tokens} halfCourt={false} />
    </>
  );
}

export default function MirrorStage({ engine, onStats }: { engine: MirrorEngine; onStats: (s: MirrorStats) => void }) {
  const [x, y, z] = STAGE.camera.position;
  return (
    <Canvas
      className="!absolute inset-0"
      camera={{ position: [x, y, z], fov: STAGE.camera.fov, near: 0.1, far: 80 }}
      dpr={[1, 2]}
      gl={{ antialias: true, powerPreference: "high-performance" }}
    >
      <World engine={engine} onStats={onStats} />
    </Canvas>
  );
}
