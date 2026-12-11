import * as THREE from "three";
import type { AvatarSpec } from "@/lib/contracts";
import { buildCharacter } from "./buildCharacter";
import type { Pose } from "./poses";
import { createStage, frameCamera, readTokens } from "./stage";

export interface ToPngOptions {
  /** lado (cuadrado) o {width,height}; por defecto 1024 */
  size?: number | { width: number; height: number };
  pose?: Pose;
  /** fondo transparente (por defecto false: fondo --bg) */
  transparent?: boolean;
}

const SNAP_T: Record<Pose, number> = { idle: 0.8, dribble: 0.2, celebrate: 0.3 };

/** Renderiza el avatar en su spotlight a un PNG (para compartir y para el worker). */
export async function toPng(spec: AvatarSpec, opts: ToPngOptions = {}): Promise<Blob> {
  const { pose = "celebrate", transparent = false } = opts;
  const w = typeof opts.size === "object" ? opts.size.width : (opts.size ?? 1024);
  const h = typeof opts.size === "object" ? opts.size.height : (opts.size ?? 1024);
  try {
    await document.fonts?.ready;
  } catch {
    /* fuentes opcionales */
  }
  const tokens = readTokens();
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(w, h, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(new THREE.Color(tokens.bg), transparent ? 0 : 1);
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera();
  frameCamera(cam, w / h);
  const stage = createStage(tokens);
  const char = buildCharacter(spec);
  char.snap(pose, SNAP_T[pose]);
  scene.add(stage.group, char.root);
  try {
    renderer.render(scene, cam);
    return await new Promise<Blob>((resolve, reject) =>
      renderer.domElement.toBlob((b) => (b ? resolve(b) : reject(new Error("toBlob devolvió null"))), "image/png"),
    );
  } finally {
    char.dispose();
    stage.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  }
}
