import type { ReactNode } from "react";
import { AvatarStage } from "@/components/ui/AvatarStage";

/**
 * Hero avatar for the summary.
 * Seam for CS-005: pass `render3d={<Avatar3D spec={spec} pose="celebrate" />}` and it replaces everything else.
 * Otherwise: the player's avatar PNG standing in the spotlight, or the AvatarStage silhouette when there is none.
 */
export function AvatarHero({ avatarUrl, name, render3d }: { avatarUrl?: string | null; name: string; render3d?: ReactNode }) {
  if (render3d) {
    return <div className="relative mx-auto aspect-square max-h-[40svh] min-h-60 w-full max-w-[520px] md:max-h-[52svh] lg:max-h-[min(60svh,620px)]">{render3d}</div>;
  }
  if (!avatarUrl) return <AvatarStage dribble={false} />;
  return (
    <div className="relative isolate mx-auto aspect-square max-h-[40svh] min-h-60 w-full max-w-[520px] md:max-h-[52svh] lg:max-h-[min(60svh,620px)]">
      <div
        className="breathe absolute inset-0"
        aria-hidden
        style={{
          background:
            "conic-gradient(from 142deg at 50% 0%, transparent 0deg, color-mix(in srgb, var(--glow) 40%, transparent) 38deg, transparent 76deg, transparent 360deg)",
          maskImage: "radial-gradient(ellipse 66% 96% at 50% 0%, black 38%, transparent 100%)",
          WebkitMaskImage: "radial-gradient(ellipse 66% 96% at 50% 0%, black 38%, transparent 100%)",
        }}
      />
      <div
        aria-hidden
        className="absolute bottom-[4%] left-[6%] right-[6%] h-[10%] rounded-[50%]"
        style={{ background: "radial-gradient(closest-side, color-mix(in srgb, var(--glow) 45%, transparent), transparent)" }}
      />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={avatarUrl} alt={`Avatar de ${name}`} className="absolute inset-0 h-full w-full object-contain object-bottom" />
    </div>
  );
}
