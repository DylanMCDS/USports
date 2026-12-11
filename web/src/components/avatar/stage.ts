/**
 * Escenario "Night Court": spotlight, anillo de línea de cancha brillante, sombra de contacto y luces.
 * Three puro (sin R3F) para compartirlo entre <Avatar3D> y toPng().
 * Los colores salen de los tokens CSS de DESIGN.md (con hex de respaldo).
 */
import * as THREE from "three";

export interface Tokens {
  bg: string;
  surface: string;
  line: string;
  glow: string;
  accent: string;
}

const FALLBACK: Tokens = { bg: "#0B0D10", surface: "#15181D", line: "#262B33", glow: "#FFD7A8", accent: "#FF5A1F" };

export function readTokens(): Tokens {
  if (typeof document === "undefined") return FALLBACK;
  const cs = getComputedStyle(document.documentElement);
  const out = { ...FALLBACK };
  for (const k of Object.keys(FALLBACK) as (keyof Tokens)[]) {
    const v = cs.getPropertyValue(`--${k}`).trim();
    if (/^#[0-9a-f]{6}$/i.test(v)) out[k] = v;
  }
  return out;
}

function radialTexture(stops: [number, string][], size = 256) {
  const cv = document.createElement("canvas");
  cv.width = cv.height = size;
  const g = cv.getContext("2d")!;
  const gr = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [o, c] of stops) gr.addColorStop(o, c);
  g.fillStyle = gr;
  g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const rgba = (hex: string, a: number) => {
  const c = new THREE.Color(hex);
  return `rgba(${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)},${a})`;
};

export interface Stage {
  group: THREE.Group;
  /** barrido de luz: y mundial o null para ocultarlo */
  setScan(y: number | null): void;
  /** intensidad del spotlight 0..1 */
  setSpot(k: number): void;
  dispose(): void;
}

export const POOL_R = 2.7;
export const RING_R = 0.95;

export function createStage(tokens: Tokens): Stage {
  const group = new THREE.Group();
  group.name = "stage";
  const disposables: { dispose(): void }[] = [];
  const track = <T extends { dispose(): void }>(o: T) => (disposables.push(o), o);
  const glow = new THREE.Color(tokens.glow);

  // luces
  group.add(new THREE.HemisphereLight("#a9b9d6", "#1b140f", 1.05));
  const key = new THREE.DirectionalLight("#fff1dd", 2.0);
  key.position.set(-2.2, 4.2, 4.5);
  group.add(key);
  const rimL = new THREE.DirectionalLight(tokens.glow, 2.4);
  rimL.position.set(3, 2.6, -3.5);
  group.add(rimL);
  const fill = new THREE.DirectionalLight("#7fa3ff", 0.55);
  fill.position.set(4, 1.2, 2.5);
  group.add(fill);

  const flat = (r: number, mat: THREE.Material, y: number) => {
    const g = track(new THREE.PlaneGeometry(r * 2, r * 2));
    const m = new THREE.Mesh(g, mat);
    m.rotation.x = -Math.PI / 2;
    m.position.y = y;
    m.renderOrder = 1;
    group.add(m);
    return m;
  };

  // charco de luz en el piso
  const poolTex = track(
    radialTexture([
      [0, rgba(tokens.glow, 0.5)],
      [0.35, rgba(tokens.glow, 0.2)],
      [0.7, rgba(tokens.glow, 0.05)],
      [1, rgba(tokens.glow, 0)],
    ]),
  );
  flat(POOL_R, track(new THREE.MeshBasicMaterial({ map: poolTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })), 0.001);

  // sombra de contacto
  const shTex = track(radialTexture([[0, "rgba(0,0,0,0.7)"], [0.55, "rgba(0,0,0,0.35)"], [1, "rgba(0,0,0,0)"]]));
  flat(0.85, track(new THREE.MeshBasicMaterial({ map: shTex, transparent: true, depthWrite: false })), 0.003);

  // anillo: halo suave + línea nítida
  const halo = track(
    radialTexture(
      [
        [0, rgba(tokens.glow, 0.0)],
        [RING_R / 1.7 - 0.2, rgba(tokens.glow, 0.0)],
        [RING_R / 1.7 - 0.02, rgba(tokens.glow, 0.5)],
        [RING_R / 1.7, rgba(tokens.glow, 0.9)],
        [RING_R / 1.7 + 0.08, rgba(tokens.glow, 0.28)],
        [RING_R / 1.7 + 0.3, rgba(tokens.glow, 0)],
        [1, rgba(tokens.glow, 0)],
      ],
      512,
    ),
  );
  flat(1.7, track(new THREE.MeshBasicMaterial({ map: halo, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })), 0.005);
  const lineG = track(new THREE.RingGeometry(RING_R - 0.022, RING_R + 0.022, 128));
  const lineM = track(new THREE.MeshBasicMaterial({ color: new THREE.Color(tokens.glow).lerp(new THREE.Color("#ffffff"), 0.35), transparent: true, depthWrite: false, side: THREE.DoubleSide }));
  const line = new THREE.Mesh(lineG, lineM);
  line.rotation.x = -Math.PI / 2;
  line.position.y = 0.007;
  line.renderOrder = 2;
  group.add(line);
  // arco interior (zona de "pintura" de la cancha)
  const arcG = track(new THREE.RingGeometry(0.62, 0.636, 96, 1, 0.5, Math.PI * 1.1));
  const arc = new THREE.Mesh(arcG, track(new THREE.MeshBasicMaterial({ color: tokens.accent, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide })));
  arc.rotation.x = -Math.PI / 2;
  arc.position.y = 0.006;
  arc.renderOrder = 2;
  group.add(arc);

  // cono de spotlight
  const coneU = { uColor: { value: glow }, uK: { value: 1 } };
  const coneG = track(new THREE.CylinderGeometry(0.35, 1.55, 5.6, 48, 1, true));
  coneG.translate(0, 2.8, 0);
  const coneM = track(
    new THREE.ShaderMaterial({
      uniforms: coneU,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      vertexShader: `varying float vY; varying vec3 vN; varying vec3 vV;
        void main(){ vY = position.y / 5.6; vN = normalize(normalMatrix * normal);
          vec4 mv = modelViewMatrix * vec4(position,1.0); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform vec3 uColor; uniform float uK; varying float vY; varying vec3 vN; varying vec3 vV;
        void main(){ float f = abs(dot(normalize(vN), normalize(vV)));
          float a = (0.03 + 0.17 * (1.0 - vY)) * pow(1.0 - f, 1.8) * smoothstep(0.0, 0.12, vY) * smoothstep(1.0, 0.7, vY);
          gl_FragColor = vec4(uColor, a * uK); }`,
    }),
  );
  const cone = new THREE.Mesh(coneG, coneM);
  cone.renderOrder = 3;
  group.add(cone);

  // barrido de luz (revelado)
  const scanG = track(new THREE.RingGeometry(0.5, 0.66, 64));
  const scanM = track(new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
  const scan = new THREE.Mesh(scanG, scanM);
  scan.rotation.x = -Math.PI / 2;
  scan.renderOrder = 4;
  scan.visible = false;
  group.add(scan);
  const trailG = track(new THREE.CylinderGeometry(0.66, 0.66, 0.5, 48, 1, true));
  trailG.translate(0, -0.25, 0);
  const trailM = track(
    new THREE.ShaderMaterial({
      uniforms: { uColor: { value: glow } },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      vertexShader: `varying float vY; void main(){ vY = position.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `uniform vec3 uColor; varying float vY; void main(){ gl_FragColor = vec4(uColor, 0.45 * (1.0 + vY / 0.25 * 1.0) * step(vY, 0.0)); }`,
    }),
  );
  const trail = new THREE.Mesh(trailG, trailM);
  trail.visible = false;
  trail.renderOrder = 4;
  group.add(trail);

  return {
    group,
    setScan(y) {
      scan.visible = trail.visible = y !== null;
      if (y !== null) scan.position.y = trail.position.y = y;
    },
    setSpot(k) {
      coneU.uK.value = k;
    },
    dispose() {
      disposables.forEach((d) => d.dispose());
    },
  };
}

/** Encuadra el personaje (pies en y=0, ~1.9 m) y el anillo según la proporción del lienzo. */
export function frameCamera(cam: THREE.PerspectiveCamera, aspect: number) {
  const fov = 28;
  const t = Math.tan(THREE.MathUtils.degToRad(fov) / 2);
  const halfH = 1.36;
  const halfW = 1.05;
  const dist = Math.max(halfH / t, halfW / (t * aspect));
  cam.fov = fov;
  cam.aspect = aspect;
  cam.near = 0.1;
  cam.far = 60;
  const cy = 1.06;
  cam.position.set(0, cy + dist * 0.17, dist * 0.985);
  cam.lookAt(0, cy, 0);
  cam.updateProjectionMatrix();
}
