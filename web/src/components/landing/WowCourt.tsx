"use client";
import { VirtualCourt3D } from "@/components/court3d";
import { LazyScene } from "./LazyScene";
import { EXAMPLE_SCENE } from "./scene";

/** Wow 2: la cancha virtual real (la de la TV de la cancha), reproduciendo la escena de ejemplo. */
export function WowCourt() {
  return (
    <LazyScene className="h-full min-h-[360px] w-full" fallback={<div className="h-full min-h-[360px] w-full bg-surface" />}>
      <VirtualCourt3D scene={EXAMPLE_SCENE} playing cameraMode="broadcast" className="h-full w-full" />
    </LazyScene>
  );
}
