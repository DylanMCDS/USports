"use client";
import { AvatarStage } from "@/components/ui/AvatarStage";
import { Avatar3D } from "@/components/avatar";
import { LazyScene } from "./LazyScene";
import type { AvatarSpec } from "@/lib/contracts";

/** El avatar bajo el reflector: la silueta CSS al instante y el avatar 3D encima en cuanto hay WebGL. */
export function HeroStage({ spec }: { spec: AvatarSpec }) {
  return (
    <div className="relative mx-auto aspect-square w-full max-w-[520px] md:aspect-[4/5]" data-testid="hero-stage">
      <LazyScene fallback={<AvatarStage className="absolute inset-0 !max-w-none" />} className="absolute inset-0" rootMargin="0px">
        <div className="absolute inset-0" aria-hidden>
          <Avatar3D spec={spec} pose="dribble" />
        </div>
      </LazyScene>
    </div>
  );
}
