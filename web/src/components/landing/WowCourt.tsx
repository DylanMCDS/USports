"use client";
import { VirtualCourt3D } from "@/components/court3d";
import { LazyScene } from "./LazyScene";
import { EXAMPLE_SCENE } from "./scene";

// Solo se rotula al jugador más rápido: sin etiquetas encimadas ni cortadas en el borde (props de VirtualCourt3D no lo permiten).
const ONLY_FASTEST = "[&_[data-testid=court3d-label]:not([data-fastest=true])]:hidden!";

/** Wow 2: la cancha virtual real (la de la TV de la cancha), reproduciendo la escena de ejemplo. */
export function WowCourt() {
  return (
    <LazyScene className={`h-full w-full ${ONLY_FASTEST}`} fallback={<div className="h-full w-full bg-surface" />}>
      <VirtualCourt3D scene={EXAMPLE_SCENE} playing cameraMode="detail" className="h-full w-full" />
    </LazyScene>
  );
}
