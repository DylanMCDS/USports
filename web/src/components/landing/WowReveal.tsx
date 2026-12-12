"use client";
import { AvatarReveal } from "@/components/avatar";
import { LazyScene } from "./LazyScene";
import type { AvatarSpec } from "@/lib/contracts";

/** Wow 1: el revelado real del avatar (el mismo del check-in), con el avatar de ejemplo. */
export function WowReveal({ spec, name, playerCode }: { spec: AvatarSpec; name: string; playerCode: string | null }) {
  return (
    <LazyScene className="h-full min-h-[360px] w-full" fallback={<div className="h-full min-h-[360px] w-full bg-surface" />}>
      <AvatarReveal spec={spec} name={name} playerCode={playerCode ?? undefined} />
    </LazyScene>
  );
}
