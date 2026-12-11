import type { ReactNode } from "react";

/** satori element trees: flex only, inline styles, no CSS variables. Colors mirror DESIGN.md tokens. */
export const C = { bg: "#0B0D10", surface: "#15181D", line: "#262B33", text: "#F4F1EA", text2: "#9BA1A9", accent: "#FF5A1F", ink: "#0B0D10", glow: "#FFD7A8" };

const display = { fontFamily: "Big Shoulders", fontWeight: 800 } as const;
const body = { fontFamily: "Manrope" } as const;

function Wordmark({ size }: { size: number }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: size * 0.4 }}>
      <svg width={size * 1.3} height={size * 1.3} viewBox="0 0 24 24">
        <circle cx="12" cy="12" r="10" fill={C.accent} />
        <path d="M12 2v20M2 12h20M5 5c4 3 4 11 0 14M19 5c-4 3-4 11 0 14" stroke={C.ink} strokeWidth="1.4" fill="none" />
      </svg>
      <div style={{ ...display, fontSize: size, color: C.text, letterSpacing: 2, display: "flex" }}>USPORTS</div>
    </div>
  );
}

function Stat({ label, value, unit, big, w }: { label: string; value: string; unit?: string; big: number; w?: number }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4, width: w }}>
      <div style={{ ...body, fontWeight: 700, fontSize: big * 0.26, color: C.text2, display: "flex" }}>{label}</div>
      <div style={{ display: "flex", alignItems: "baseline", gap: big * 0.1 }}>
        <div style={{ ...display, fontSize: big, lineHeight: 0.95, color: C.text, display: "flex" }}>{value}</div>
        {unit && <div style={{ ...body, fontWeight: 700, fontSize: big * 0.3, color: C.text2, display: "flex" }}>{unit}</div>}
      </div>
    </div>
  );
}

/** Avatar PNG in a spotlight, or a silhouette stand-in when the player has none. */
function Figure({ w, h, avatar }: { w: number; h: number; avatar: string | null }) {
  return (
    <div style={{ display: "flex", position: "relative", width: w, height: h, justifyContent: "center", alignItems: "flex-end" }}>
      <div style={{ position: "absolute", top: 0, left: 0, width: w, height: h, display: "flex", backgroundImage: `radial-gradient(ellipse 46% 64% at 50% 0%, rgba(255,215,168,0.34), rgba(255,215,168,0) 100%)` }} />
      <div style={{ position: "absolute", top: 0, left: w / 2 - 70, width: 140, height: 14, borderRadius: 14, background: C.glow, display: "flex", boxShadow: "0 0 80px 24px rgba(255,215,168,0.5)" }} />
      <div style={{ position: "absolute", bottom: h * 0.03, left: w * 0.06, width: w * 0.88, height: h * 0.08, borderRadius: "50%", display: "flex", border: `3px solid ${C.glow}`, boxShadow: "0 0 34px rgba(255,215,168,0.55)" }} />
      {avatar ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={avatar} width={w} height={h * 0.94} style={{ objectFit: "contain", objectPosition: "bottom" }} alt="" />
      ) : (
        <svg width={w * 0.7} height={h * 0.86} viewBox="40 40 130 240" style={{ marginBottom: h * 0.05 }}>
          <g stroke="#2a2f37" fill="#2a2f37" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="100" cy="64" r="14" strokeWidth="0" />
            <path d="M84 98 Q100 90 116 98 L111 148 Q100 154 89 148 Z" strokeWidth="16" />
            <path d="M90 152 L110 152" strokeWidth="22" />
            <path d="M117 100 L136 138" strokeWidth="12" /><path d="M136 138 L146 196" strokeWidth="10" />
            <path d="M83 100 L66 130" strokeWidth="12" /><path d="M66 130 L60 170" strokeWidth="10" />
            <path d="M106 156 L124 208" strokeWidth="19" /><path d="M124 208 L120 254" strokeWidth="13" />
            <path d="M94 156 L78 208" strokeWidth="19" /><path d="M78 208 L64 254" strokeWidth="13" />
            <path d="M114 262 L132 262" strokeWidth="10" /><path d="M54 262 L72 262" strokeWidth="10" />
          </g>
          <g stroke={C.glow} strokeWidth="1.6" fill="none" opacity="0.8"><path d="M84 98 Q100 90 116 98" /></g>
          <circle cx="147" cy="214" r="15" fill={C.accent} />
        </svg>
      )}
    </div>
  );
}

export type CardProps = {
  format: "story" | "square";
  title: string;
  name: string;
  avatar: string | null;
  heat: string;
  stats: { distanceKm: string; topSpeed: string; jumps: string };
};

export function ShareCard({ format, title, name, avatar, heat, stats }: CardProps): ReactNode {
  if (format === "story") {
    return (
      <div style={{ ...body, display: "flex", flexDirection: "column", width: 1080, height: 1920, background: C.bg, color: C.text, padding: "88px 72px 72px" }}>
        <Wordmark size={44} />
        <Figure w={936} h={700} avatar={avatar} />
        <div style={{ display: "flex", flexDirection: "column", gap: 12, marginTop: 24 }}>
          <div style={{ ...body, fontWeight: 700, fontSize: 34, color: C.accent, display: "flex" }}>{name}</div>
          <div style={{ ...display, fontSize: 132, lineHeight: 0.92, textTransform: "uppercase", display: "flex", width: 936 }}>{title}</div>
        </div>
        <div style={{ display: "flex", width: 936, marginTop: 56 }}>
          <Stat label="Distancia" value={stats.distanceKm} unit="km" big={128} w={312} />
          <Stat label="Vel. máxima" value={stats.topSpeed} unit="km/h" big={128} w={312} />
          <Stat label="Saltos" value={stats.jumps} big={128} w={312} />
        </div>
        <div style={{ display: "flex", width: 936, alignItems: "flex-end", justifyContent: "space-between", marginTop: 64 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 10, paddingBottom: 6, width: 400 }}>
            <div style={{ ...body, fontWeight: 700, fontSize: 28, color: C.text2, display: "flex" }}>Dónde jugué</div>
            <div style={{ ...body, fontSize: 24, color: C.text2, display: "flex" }}>Métricas estimadas por visión</div>
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={heat} width={500} height={Math.round((500 * 144) / 154)} alt="" style={{ borderRadius: 18 }} />
        </div>
      </div>
    );
  }
  return (
    <div style={{ ...body, display: "flex", flexDirection: "column", width: 1080, height: 1080, background: C.bg, color: C.text, padding: "64px 64px 56px" }}>
      <Wordmark size={38} />
      <div style={{ display: "flex", flex: 1, marginTop: 8 }}>
        <div style={{ display: "flex", flexDirection: "column", width: 440 }}>
          <Figure w={440} h={760} avatar={avatar} />
        </div>
        <div style={{ display: "flex", flexDirection: "column", width: 520, paddingLeft: 24, justifyContent: "center" }}>
          <div style={{ ...body, fontWeight: 700, fontSize: 30, color: C.accent, display: "flex" }}>{name}</div>
          <div style={{ ...display, fontSize: 84, lineHeight: 0.92, textTransform: "uppercase", display: "flex", marginTop: 8, width: 496 }}>{title}</div>
          <div style={{ display: "flex", width: 496, marginTop: 36 }}>
            <Stat label="Distancia" value={stats.distanceKm} unit="km" big={84} w={200} />
            <Stat label="Vel. máx." value={stats.topSpeed} unit="km/h" big={84} w={240} />
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={heat} width={440} height={Math.round((440 * 144) / 154)} alt="" style={{ borderRadius: 18, marginTop: 36 }} />
        </div>
      </div>
      <div style={{ ...body, fontSize: 22, color: C.text2, display: "flex" }}>Métricas estimadas por visión</div>
    </div>
  );
}
