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
    <div className="relative mx-auto flex h-[clamp(360px,49svh,500px)] w-full max-w-[650px] flex-col md:h-[min(78svh,680px)] md:min-h-[440px]" data-testid="hero-stage">
      <div
        className="relative min-h-0 flex-1"
        style={{
          maskImage: "linear-gradient(to bottom, black 91%, transparent 100%)", // design-lint: ok · máscara de desvanecido, no relleno
          WebkitMaskImage: "linear-gradient(to bottom, black 91%, transparent 100%)", // design-lint: ok
        }}
      >
        <LazyScene fallback={<AvatarStage className="absolute inset-0 !max-w-none" />} className="h-full w-full" rootMargin="0px">
          <div className="absolute inset-0" aria-hidden>
            <Avatar3D spec={spec} pose="dribble" />
          </div>
        </LazyScene>
      </div>
      {children && <div className="border-t border-line pt-3 md:px-3">{children}</div>}
    </div>
  );
}
