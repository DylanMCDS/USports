import * as THREE from "three";
import { COURT } from "./geometry";

// Arce ahumado. Una textura para el piso entero, con la luz de las gradas
// horneada en la veta para evitar pases de sombra en cada fotograma.
export function parquet(length: number) {
  const width = (length + 2) * 48;
  const height = (COURT.width + 2) * 48;
  const pixels = new Uint8Array(width * height * 4);
  let seed = 73;
  const random = () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296);

  for (let y = 0; y < height; y++) {
    const z = Math.abs((y - height / 2) / 48);
    const row = Math.floor(y / 9);
    const offset = (row * 43) % 109;
    const grain = random() * 6;
    for (let x = 0; x < width; x++) {
      const u = x / 48 - 1;
      const end = length === COURT.length ? Math.min(u, length - u) : u;
      const joint = (x + offset) % 109;
      const board = Math.floor((x + offset) / 109);
      const tone = 13 * Math.sin(row * 79 + board * 13);
      const wave = Math.sin(y * 3 + Math.sin(x * 0.05 + row) * 1.4);
      const seam = y % 9 === 0 || !joint;
      const light = Math.exp(-((end - 6) ** 2 / 25 + z * z / 36));
      const v = (134 + tone + grain + wave * 4 + random() * 8) * (seam ? 0.77 : 1) * (0.62 + light * 0.52);
      const border = end < 0 || u > length || z > COURT.width / 2;
      const paint = end < COURT.keyLen && z < COURT.keyW / 2;
      const center = (u - COURT.length / 2) ** 2 + z * z < COURT.circleR ** 2;
      const i = 4 * (y * width + x);
      pixels[i] = v * (border ? 0.21 : paint || center ? 0.39 : 1);
      pixels[i + 1] = v * (border ? 0.32 : paint || center ? 0.42 : 0.72);
      pixels[i + 2] = v * (border ? 0.48 : paint || center ? 0.51 : 0.49);
      pixels[i + 3] = 255;
    }
  }
  const map = new THREE.DataTexture(pixels, width, height);
  map.colorSpace = THREE.SRGBColorSpace;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.anisotropy = 4;
  map.needsUpdate = true;
  return map;
}

// Doce ganchos, rombos entrelazados y boca estrecha en una sola malla de líneas.
export function basketNet() {
  const vertices: number[] = [];
  function knot(row: number, i: number) {
    const angle = (i + row * 0.5) * Math.PI / 6;
    const r = 0.13 + (COURT.rimR - 0.13) * (1 - row / 6) ** 2;
    return [r * Math.cos(angle), -row * 0.07, r * Math.sin(angle)];
  }
  for (let row = 0; row < 6; row++) {
    for (let i = 0; i < 12; i++) {
      const a = knot(row, i);
      vertices.push(...a, ...knot(row + 1, i), ...a, ...knot(row + 1, i - 1));
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  return geometry;
}
