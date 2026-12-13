import * as THREE from "three";
import type { TopDescriptor } from "./spec-mapping";

const hasDom = () => typeof document !== "undefined";

function lum(hex: string) {
  const c = new THREE.Color(hex);
  return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
}

/** Color de impresión (número/texto): el secundario, o blanco/negro si no contrasta. */
export function printColor(primary: string, secondary: string) {
  const a = lum(primary);
  const b = lum(secondary);
  if (Math.abs(a - b) > 0.12) return secondary;
  return a > 0.4 ? "#10141a" : "#f9fafb";
}
function outlineColor(fill: string) {
  return lum(fill) > 0.45 ? "rgba(10,12,16,0.55)" : "rgba(255,255,255,0.5)";
}

export const PRINT_W = 1024;
export const PRINT_H = 640;
/** altura (m) del torso mapeada al lienzo: de y=-0.06 (borde) a 0.585 (cuello) */
const Y_TOP = 0.585;
const Y_SPAN = 0.645;
const py = (y: number) => ((Y_TOP - y) / Y_SPAN) * PRINT_H;

/**
 * Lienzo transparente con lo "impreso" en la prenda: franjas, número, texto, bolsillo.
 * u=0.25 es el frente y u=0.75 la espalda.
 */
export function drawTorsoPrint(top: TopDescriptor): HTMLCanvasElement | null {
  if (!hasDom()) return null;
  const cv = document.createElement("canvas");
  cv.width = PRINT_W;
  cv.height = PRINT_H;
  const g = cv.getContext("2d");
  if (!g) return null;
  const ink = printColor(top.primary, top.secondary);
  const fx = PRINT_W * 0.25;
  const bx = PRINT_W * 0.75;
  const FONT = '"Big Shoulders Display", Impact, "Arial Narrow", sans-serif';

  // Perforaciones del tejido y doble costura de la camiseta.
  if (top.texture.trim) {
    g.fillStyle = "rgba(0,0,0,.24)"; // design-lint: ok · sombra de las perforaciones textiles
    for (let y = 15; y < PRINT_H; y += 10) {
      for (let x = y % 20; x < PRINT_W; x += 12) g.fillRect(x, y, 4, 3);
    }
    g.fillStyle = top.secondary;
    g.fillRect(0, PRINT_H - 42, PRINT_W, 5);
  }
  // franjas laterales + dobladillo + cuello
  if (top.texture.trim) {
    g.fillStyle = top.secondary;
    g.fillRect(0, 0, 34, PRINT_H);
    g.fillRect(PRINT_W / 2 - 34, 0, 68, PRINT_H);
    g.fillRect(PRINT_W - 34, 0, 34, PRINT_H);
    g.fillRect(0, PRINT_H - 30, PRINT_W, 30);
  } else if (!top.hood) {
    g.fillStyle = top.secondary;
    g.fillRect(0, PRINT_H - 14, PRINT_W, 14);
  }
  g.fillStyle = top.secondary;
  g.fillRect(0, 0, PRINT_W, 16); // cuello

  const text = (s: string, x: number, y: number, size: number, stroke = true) => {
    g.font = `800 ${size}px ${FONT}`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    if (stroke) {
      g.lineWidth = Math.max(4, size * 0.08);
      g.lineJoin = "round";
      g.strokeStyle = outlineColor(ink);
      g.strokeText(s, x, y);
    }
    g.fillStyle = ink;
    g.fillText(s, x, y);
  };

  const { number, text: label } = top.texture;
  if (label) {
    const size = label.length > 8 ? 46 : 62;
    text(label.toUpperCase(), fx, py(0.455), size);
    text(label.toUpperCase(), bx, py(0.5), size);
  }
  if (number) {
    text(number, fx, py(0.30), number.length > 1 ? 202 : 218);
    text(number, bx, py(0.31), number.length > 1 ? 270 : 290);
  }

  if (top.texture.pocket) {
    g.fillStyle = "rgba(0,0,0,0.20)";
    g.beginPath();
    g.roundRect(fx - 150, py(0.2), 300, 120, 22);
    g.fill();
    g.strokeStyle = "rgba(0,0,0,0.35)";
    g.lineWidth = 4;
    g.stroke();
    g.strokeStyle = top.secondary;
    g.lineWidth = 7;
    for (const dx of [-34, 34]) {
      g.beginPath();
      g.moveTo(fx + dx, 8);
      g.lineTo(fx + dx * 1.2, py(0.26));
      g.stroke();
    }
  }
  // La parte inferior queda metida en el pantalón. Evita que la tinta
  // atraviese los shorts al girar el torso.
  g.clearRect(0, py(0.105), PRINT_W, PRINT_H);
  return cv;
}

export function printTexture(top: TopDescriptor): THREE.CanvasTexture | null {
  const cv = drawTorsoPrint(top);
  if (!cv) return null;
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function ballTexture(color: string): THREE.CanvasTexture | null {
  if (!hasDom()) return null;
  const cv = document.createElement("canvas");
  cv.width = 512;
  cv.height = 256;
  const g = cv.getContext("2d");
  if (!g) return null;
  g.fillStyle = color;
  g.fillRect(0, 0, 512, 256);
  g.strokeStyle = "#1a0f0a";
  g.lineWidth = 7;
  g.beginPath();
  g.moveTo(0, 128);
  g.lineTo(512, 128);
  for (const x of [0, 256, 512]) {
    g.moveTo(x, 0);
    g.lineTo(x, 256);
  }
  g.stroke();
  for (const cx of [128, 384]) {
    g.beginPath();
    g.ellipse(cx - 118, 128, 118, 120, 0, -Math.PI / 2, Math.PI / 2);
    g.stroke();
    g.beginPath();
    g.ellipse(cx + 118, 128, 118, 120, 0, Math.PI / 2, (Math.PI * 3) / 2);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
