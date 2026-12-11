import clsx from "clsx";

/**
 * The brand moment: a player silhouette standing in a spotlight on a glowing court line.
 * Placeholder for the 3D avatar (CS-005). Motion (scan, ball) is pure CSS and disabled
 * by prefers-reduced-motion, leaving the final static pose (ball in the hand).
 */
export function AvatarStage({ className, dribble = true }: { className?: string; dribble?: boolean }) {
  const limbs = (
    <>
      {/* torso: shoulders to waist, then hips */}
      <path d="M84 98 Q100 90 116 98 L111 148 Q100 154 89 148 Z" strokeWidth="16" />
      <path d="M90 152 L110 152" strokeWidth="22" />
      {/* dribbling arm reaches the ball */}
      <path d="M117 100 L136 138" strokeWidth="12" />
      <path d="M136 138 L146 196" strokeWidth="10" />
      {/* free arm hangs relaxed, slightly bent */}
      <path d="M83 100 L66 130" strokeWidth="12" />
      <path d="M66 130 L60 170" strokeWidth="10" />
      {/* legs */}
      <path d="M106 156 L124 208" strokeWidth="19" />
      <path d="M124 208 L120 254" strokeWidth="13" />
      <path d="M94 156 L78 208" strokeWidth="19" />
      <path d="M78 208 L64 254" strokeWidth="13" />
      {/* shoes */}
      <path d="M114 262 L132 262" strokeWidth="10" />
      <path d="M54 262 L72 262" strokeWidth="10" />
    </>
  );
  return (
    <div className={clsx("relative isolate mx-auto aspect-square w-full max-w-[520px] md:aspect-[4/5]", className)} aria-hidden>
      {/* spotlight: a conic beam with soft edges, fading to the page color on every side */}
      <div
        className="breathe absolute inset-0"
        style={{
          background:
            "conic-gradient(from 142deg at 50% 0%, transparent 0deg, color-mix(in srgb, var(--glow) 40%, transparent) 38deg, transparent 76deg, transparent 360deg)",
          maskImage:
            "radial-gradient(ellipse 66% 96% at 50% 0%, black 38%, transparent 100%)",
          WebkitMaskImage:
            "radial-gradient(ellipse 66% 96% at 50% 0%, black 38%, transparent 100%)",
        }}
      />
      {/* lamp */}
      <div
        className="absolute left-1/2 top-0 h-2.5 w-20 -translate-x-1/2 rounded-b-full"
        style={{ background: "var(--glow)", boxShadow: "0 0 60px 18px color-mix(in srgb, var(--glow) 55%, transparent)" }}
      />
      {/* scan: feathered light sweeping up the body, only over the silhouette column */}
      {dribble && (
        <div
          className="absolute inset-x-[30%] top-[16%] bottom-[14%] overflow-hidden"
          style={{
            maskImage: "linear-gradient(to bottom, transparent, black 25%, black 75%, transparent), linear-gradient(to right, transparent, black 35%, black 65%, transparent)",
            maskComposite: "intersect",
            WebkitMaskComposite: "source-in",
          }}
        >
          <div
            className="scan absolute inset-x-0 h-[22%]"
            style={{ background: "linear-gradient(to bottom, transparent, color-mix(in srgb, var(--accent) 38%, transparent) 60%, transparent)" }}
          />
        </div>
      )}

      <svg viewBox="0 0 200 300" className="absolute inset-0 h-full w-full" fill="none">
        <defs>
          <filter id="as-blur" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="4" />
          </filter>
          <linearGradient id="as-body" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="var(--surface)" />
            <stop offset="1" stopColor="var(--bg)" />
          </linearGradient>
          <radialGradient id="as-floor" cx="50%" cy="50%" r="50%">
            <stop offset="0" stopColor="var(--glow)" stopOpacity=".38" />
            <stop offset="1" stopColor="var(--glow)" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* court line in perspective: center circle + half-way line, glowing */}
        <ellipse cx="100" cy="268" rx="88" ry="17" fill="url(#as-floor)" />
        <g className="breathe" stroke="var(--glow)" strokeLinecap="round">
          <g filter="url(#as-blur)" strokeWidth="5" opacity=".9">
            <ellipse cx="100" cy="268" rx="88" ry="17" />
            <path d="M12 268H188" />
          </g>
          <ellipse cx="100" cy="268" rx="88" ry="17" strokeWidth="1.6" />
          <path d="M12 268H188" strokeWidth="1.6" />
        </g>

        {/* player: rim light then body */}
        <g stroke="var(--glow)" fill="var(--glow)" strokeLinecap="round" strokeLinejoin="round" filter="url(#as-blur)" opacity=".75" transform="translate(0 -1)">
          <circle cx="100" cy="64" r="17" strokeWidth="3" />
          <g>{limbs}</g>
        </g>
        <g stroke="url(#as-body)" fill="url(#as-body)" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="100" cy="64" r="14" strokeWidth="0" />
          <g>{limbs}</g>
        </g>

        {/* ball: rests in the hand; the dribble drops it to the floor and back */}
        <g className={clsx(dribble && "ball")}>
          <circle cx="147" cy="214" r="15" fill="var(--accent)" />
          <path d="M132 214h30M147 199v30M136 203c6 6 6 18 0 24M158 203c-6 6-6 18 0 24" stroke="var(--accent-ink)" strokeWidth="1.4" opacity=".7" />
        </g>
      </svg>
    </div>
  );
}
