import clsx from "clsx";

/**
 * The brand moment: a player silhouette standing in a spotlight on a glowing court line.
 * Placeholder for the 3D avatar (CS-005). Motion (scan, ball) is pure CSS and disabled
 * by prefers-reduced-motion, leaving the final static pose.
 */
export function AvatarStage({ className, dribble = true }: { className?: string; dribble?: boolean }) {
  const limbs = (
    <>
      {/* torso: shoulders to waist */}
      <path d="M84 98 Q100 90 116 98 L111 148 Q100 154 89 148 Z" strokeWidth="16" />
      {/* hips */}
      <path d="M90 152 L110 152" strokeWidth="22" />
      {/* dribbling arm */}
      <path d="M118 98 L138 134" strokeWidth="12" />
      <path d="M138 134 L143 188" strokeWidth="10" />
      {/* balance arm */}
      <path d="M82 98 L62 122" strokeWidth="12" />
      <path d="M62 122 L47 98" strokeWidth="10" />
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
    <div className={clsx("relative isolate mx-auto aspect-square w-full max-w-[520px] md:aspect-[4/5] overflow-hidden", className)} aria-hidden>
      {/* spotlight cone */}
      <div
        className="absolute left-1/2 top-0 h-[88%] w-[130%] -translate-x-1/2 breathe"
        style={{
          clipPath: "polygon(41% 0, 59% 0, 100% 100%, 0 100%)",
          maskImage: "linear-gradient(to right, transparent, black 22%, black 78%, transparent)",
          background:
            "linear-gradient(to bottom, color-mix(in srgb, var(--glow) 46%, transparent), color-mix(in srgb, var(--glow) 8%, transparent) 78%, transparent)",
          filter: "blur(10px)",
        }}
      />
      {/* lamp */}
      <div
        className="absolute left-1/2 top-0 h-3 w-24 -translate-x-1/2 rounded-b-full"
        style={{ background: "var(--glow)", boxShadow: "0 0 60px 20px color-mix(in srgb, var(--glow) 60%, transparent)" }}
      />
      {/* scan beam */}
      {dribble && (
        <div
          className="absolute inset-x-[22%] top-[8%] bottom-[10%] overflow-hidden"
          style={{ maskImage: "linear-gradient(to right, transparent, black 30%, black 70%, transparent)" }}
        >
          <div
            className="scan absolute inset-x-0 h-20"
            style={{ background: "linear-gradient(to bottom, transparent, color-mix(in srgb, var(--accent) 40%, transparent) 85%, var(--accent))" }}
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
        {/* shorts band */}
        <path d="M98 150 L98 168" stroke="var(--surface)" strokeWidth="32" strokeLinecap="round" opacity=".0" />

        {/* ball */}
        <g className={clsx(dribble && "ball")} style={{ transformBox: "fill-box" }}>
          <circle cx="142" cy="246" r="15" fill="var(--accent)" />
          <path d="M127 246h30M142 231v30M131 235c6 6 6 18 0 24M153 235c-6 6-6 18 0 24" stroke="var(--accent-ink)" strokeWidth="1.4" opacity=".7" />
        </g>
      </svg>
    </div>
  );
}
