"use client";
import type { ReactNode } from "react";
import { AvatarStage } from "@/components/ui/AvatarStage";
import { Avatar3D } from "@/components/avatar";
import { LazyScene } from "./LazyScene";
import type { AvatarSpec } from "@/lib/contracts";

/**
 * El avatar bajo el reflector: la silueta CSS al instante y el avatar 3D encima en cuanto hay WebGL.
 * El borde inferior se desvanece hacia --bg (sin costura) y los números van encima, abajo.
 */
export function HeroStage({ spec, children }: { spec: AvatarSpec; children?: ReactNode }) {
  return (
    <div className="relative mx-auto h-96 w-full max-w-[650px] md:h-160" style={{ maxHeight: "45vh" }} data-testid="hero-stage">
      <div
        className="absolute inset-0"
        style={{
          maskImage: "linear-gradient(to bottom, black 78%, transparent 100%)", // design-lint: ok · máscara de desvanecido, no relleno
          WebkitMaskImage: "linear-gradient(to bottom, black 78%, transparent 100%)", // design-lint: ok
        }}
      >
        <LazyScene fallback={<AvatarStage className="absolute inset-0 !max-w-none" />} className="h-full w-full" rootMargin="0px">
          <div className="absolute inset-0" aria-hidden>
            <Avatar3D spec={spec} pose="dribble" />
          </div>
        </LazyScene>
      </div>
      {children && <div className="absolute inset-x-0 bottom-0 px-4 pb-4">{children}</div>}
    </div>
  );
}
