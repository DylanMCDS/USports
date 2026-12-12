"use client";
/**
 * Cancha FIBA "Night Court" en metros: arce ahumado, líneas que brillan con `--glow` y aros con tablero.
 * Ejes three: (X, Y, Z) = (x, z, y) del contrato `court_scene` (Y arriba).
 */
import { useEffect, useMemo } from "react";
import { useThree } from "@react-three/fiber";
import * as THREE from "three";
import { parquet, basketNet } from "./arena";
import type { Tokens } from "@/components/avatar/stage";
import { COURT, courtLines, courtSpan, type Polyline } from "./geometry";

/** Una sola geometría de cintas planas (en el piso) para todas las polilíneas. */
export function ribbonGeometry(lines: Polyline[], width: number, lift: number, extend = true) {
  const pos: number[] = [];
  const idx: number[] = [];
  const h = width / 2;
  for (const { pts, closed } of lines) {
    const P = closed ? [...pts, pts[0]] : pts;
    for (let i = 0; i < P.length - 1; i++) {
      const [x0, y0] = P[i];
      const [x1, y1] = P[i + 1];
      const len = Math.hypot(x1 - x0, y1 - y0);
      if (len < 1e-6) continue;
      // normal en el plano; `extend` alarga el segmento h por ambos lados para tapar las juntas (solo el núcleo:
      // en el halo transparente el traslape se vería como bandas)
      const nx = (-(y1 - y0) / len) * h;
      const ny = ((x1 - x0) / len) * h;
      const ex = extend ? ((x1 - x0) / len) * h : 0;
      const ey = extend ? ((y1 - y0) / len) * h : 0;
      const b = pos.length / 3;
      pos.push(x0 - ex + nx, lift, y0 - ey + ny, x0 - ex - nx, lift, y0 - ey - ny);
      pos.push(x1 + ex + nx, lift, y1 + ey + ny, x1 + ex - nx, lift, y1 + ey - ny);
      idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function buildCourt(tokens: Tokens, halfCourt: boolean) {
  const group = new THREE.Group();
  group.name = "court";
  const disposables: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(x: T) => (disposables.push(x), x);
  const L = courtSpan(halfCourt);
  const W = COURT.width;

  // asfalto alrededor y superficie de juego un tono arriba
  const ground = new THREE.Mesh(
    keep(new THREE.PlaneGeometry(L + 16, W + 14)),
    keep(new THREE.MeshBasicMaterial({ color: tokens.bg, toneMapped: false })),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(L / 2, 0, W / 2);
  ground.name = "asphalt";
  group.add(ground);
  const surface = new THREE.Mesh(
    keep(new THREE.PlaneGeometry(L + 2, W + 2)),
    keep(new THREE.MeshStandardMaterial({ map: keep(parquet(L)), roughness: 0.48 })),
  );
  surface.name = "parquet";
  surface.rotation.x = -Math.PI / 2;
  surface.position.set(L / 2, 0.002, W / 2);
  group.add(surface);

  // líneas: núcleo nítido + halo suave aditivo, ambos en --glow
  const lines = courtLines(halfCourt);
  const core = new THREE.Mesh(
    keep(ribbonGeometry(lines, COURT.lineW * 1.25, 0.006)),
    keep(new THREE.MeshBasicMaterial({ color: tokens.glow, toneMapped: false, side: THREE.DoubleSide })),
  );
  core.name = "lines";
  group.add(core);
  const halo = new THREE.Mesh(
    keep(ribbonGeometry(lines, 0.3, 0.004, false)),
    keep(
      new THREE.MeshBasicMaterial({
        color: tokens.glow,
        transparent: true,
        opacity: 0.06,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
        side: THREE.DoubleSide,
      }),
    ),
  );
  halo.name = "lines-glow";
  group.add(halo);

  // Materiales físicos del soporte, cristal y aro.
  const steel = keep(new THREE.MeshLambertMaterial({ color: "#687489" })); // design-lint: ok · acero azulado
  const board = keep(new THREE.MeshLambertMaterial({ color: "#acc6d8", transparent: true, opacity: 0.42, depthWrite: false })); // design-lint: ok · vidrio templado
  const glowM = keep(new THREE.MeshBasicMaterial({ color: "#ff6732", toneMapped: false })); // design-lint: ok · esmalte del aro, distinto del indicador de velocidad
  const poleG = keep(new THREE.CylinderGeometry(0.07, 0.09, 3.6, 12));
  const armG = keep(new THREE.BoxGeometry(COURT.boardX + 1, 0.12, 0.12));
  const boardG = keep(new THREE.BoxGeometry(0.04, COURT.boardH, COURT.boardW));
  const frameG = keep(new THREE.EdgesGeometry(boardG));
  const rimG = keep(new THREE.TorusGeometry(COURT.rimR, 0.022, 8, 32));
  const netG = keep(basketNet());
  const white = keep(new THREE.LineBasicMaterial({ color: "#fff6e7" })); // design-lint: ok · cordón de algodón
  const targetG = keep(new THREE.BufferGeometry().setFromPoints(
    [[0, -0.295], [0.45, -0.295], [0.45, 0.295], [0, 0.295]].map(([y, z]) => new THREE.Vector3(0, y, z)),
  ));
  const mountG = keep(new THREE.BoxGeometry(0.16, 0.05, 0.09));
  const padG = keep(new THREE.BoxGeometry(0.44, 1.9, 0.5));
  const ends = halfCourt ? [false] : [false, true];
  for (const mirror of ends) {
    const hoop = new THREE.Group();
    hoop.name = "hoop";
    const s = mirror ? -1 : 1;
    const ox = mirror ? COURT.length : 0;
    const boardY = COURT.boardBottom + COURT.boardH / 2;
    const pole = new THREE.Mesh(poleG, steel);
    pole.position.set(ox - s * 1.0, 1.8, W / 2);
    const arm = new THREE.Mesh(armG, steel);
    arm.position.set(ox + s * (COURT.boardX - 1) / 2, boardY, W / 2);
    const b = new THREE.Mesh(boardG, board);
    b.name = "backboard";
    b.position.set(ox + s * COURT.boardX, boardY, W / 2);
    const frame = new THREE.LineSegments(frameG, white);

    frame.position.copy(b.position);
    const rim = new THREE.Mesh(rimG, glowM);
    rim.rotation.x = Math.PI / 2;
    rim.position.set(ox + s * COURT.basketX, COURT.rimHeight, W / 2);
    const net = new THREE.LineSegments(netG, white);
    net.name = "net";
    net.position.copy(rim.position);
    const target = new THREE.LineLoop(targetG, white);
    target.position.set(b.position.x + s * 0.025, COURT.rimHeight, W / 2);
    const mount = new THREE.Mesh(mountG, glowM);
    mount.position.set(b.position.x + s * 0.08, COURT.rimHeight, W / 2);
    const pad = new THREE.Mesh(padG, steel);
    pad.position.set(pole.position.x, 0.95, W / 2);
    hoop.add(pole, pad, arm, b, frame, target, mount, rim, net);
    group.add(hoop);
  }
  return { group, dispose: () => disposables.forEach((d) => d.dispose()) };
}

/** La cancha como nodo de R3F. */
export default function CourtMesh({ tokens, halfCourt }: { tokens: Tokens; halfCourt: boolean }) {
  const { scene } = useThree();
  const court = useMemo(() => buildCourt(tokens, halfCourt), [tokens, halfCourt]);
  useEffect(() => {
    scene.add(court.group);
    return () => {
      scene.remove(court.group);
      court.dispose();
    };
  }, [scene, court]);
  return null;
}
