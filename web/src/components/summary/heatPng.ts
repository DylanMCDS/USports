import { resvg } from "./resvg";
import { COURT } from "@/components/ui/CourtSvg";

// Same ramp as DESIGN.md: --bg -> #5A2A12 -> --accent -> --glow (satori has no CSS vars or filters, so this is rendered with resvg).
const STOPS = [[11, 13, 16], [90, 42, 18], [255, 90, 31], [255, 215, 168]];
function ramp(t: number): string {
  const x = Math.min(1, Math.max(0, t)) * 3;
  const i = Math.min(2, Math.floor(x));
  const f = x - i;
  const c = STOPS[i].map((v, k) => Math.round(v + (STOPS[i + 1][k] - v) * f));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}

/** Half court + soft heat (row 0 = baseline, same convention as CourtSvg) as a PNG data URI. */
export function heatPng(cells: number[], widthPx: number, cols = 14, rows = 8): string {
  const { width: W, halfLength: L, basketX: BX, basketY: BY, threeRadius: R3, cornerInset: CI, paintHalfWidth: PH, freeThrowY: FT, ftRadius: FR, restrictedRadius: RR } = COURT;
  const cw = W / cols, ch = L / rows;
  const arcDy = Math.sqrt(R3 * R3 - (BX - CI) ** 2);
  const cornerEnd = (BY + arcDy).toFixed(2);
  const blobs = cells
    .map((v, i) => ({ v, i }))
    .filter(({ v }) => v > 0.04)
    .sort((a, b) => a.v - b.v)
    .map(({ v, i }) => `<ellipse cx="${(((i % cols) + 0.5) * cw).toFixed(2)}" cy="${((Math.floor(i / cols) + 0.5) * ch).toFixed(2)}" rx="${(cw * 0.95).toFixed(2)}" ry="${(ch * 0.95).toFixed(2)}" fill="${ramp(0.3 + 0.7 * v)}" opacity="${Math.min(1, (v * 1.25) ** 1.2).toFixed(3)}"/>`)
    .join("");
  const line = `fill="none" stroke="#5C6570" stroke-width="0.9" stroke-linecap="round" stroke-linejoin="round"`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-2 -2 ${W + 4} ${L + 4}" width="${widthPx}" height="${Math.round((widthPx * (L + 4)) / (W + 4))}">
<defs><clipPath id="c"><rect width="${W}" height="${L}"/></clipPath><filter id="b" filterUnits="userSpaceOnUse" x="-40" y="-40" width="${W + 80}" height="${L + 80}"><feGaussianBlur stdDeviation="${(Math.max(cw, ch) * 0.7).toFixed(2)}"/></filter></defs>
<rect width="${W}" height="${L}" rx="1" fill="#0B0D10"/>
<g clip-path="url(#c)"><g filter="url(#b)">${blobs}</g></g>
<rect width="${W}" height="${L}" rx="1" ${line}/>
<path d="M${BX - PH} 0H${BX + PH}V${FT}H${BX - PH}Z" ${line}/>
<path d="M${BX - FR} ${FT}A${FR} ${FR} 0 0 0 ${BX + FR} ${FT}" ${line}/>
<path d="M${BX - FR} ${FT}A${FR} ${FR} 0 0 1 ${BX + FR} ${FT}" ${line} stroke-dasharray="2.2 2.6"/>
<path d="M${CI} 0V${cornerEnd}A${R3} ${R3} 0 0 0 ${W - CI} ${cornerEnd}V0" ${line}/>
<path d="M${BX - RR} 0V${BY}A${RR} ${RR} 0 0 0 ${BX + RR} ${BY}V0" ${line}/>
<path d="M${BX - 9} 12H${BX + 9}" ${line}/><circle cx="${BX}" cy="${BY}" r="2.25" ${line}/>
<path d="M0 ${L}H${W}" ${line}/><path d="M${BX - 18} ${L}A18 18 0 0 1 ${BX + 18} ${L}" ${line}/>
</svg>`;
  const png = new (resvg())(svg, { fitTo: { mode: "width", value: widthPx } }).render().asPng();
  return `data:image/png;base64,${Buffer.from(png).toString("base64")}`;
}
