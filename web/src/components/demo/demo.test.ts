import { describe, expect, it } from "vitest";
import { DEFAULT_CORNERS, moveCorner, pointerToNormalized } from "./calibration";
import { humanStage, DEFAULT_STAGE_TEXT } from "./stages";
import { MAX_VIDEO_BYTES, videoProblem } from "./upload";

describe("demo helpers", () => {
  it("humanStage nombra las etapas del pipeline y nunca muestra el id crudo", () => {
    expect(humanStage("track")).toBe("Buscándote en la cancha…");
    expect(humanStage("metrics")).toBe("Midiendo tu velocidad…");
    expect(humanStage(null)).toBe(DEFAULT_STAGE_TEXT);
    expect(humanStage("etapa_rara")).toBe(DEFAULT_STAGE_TEXT);
    expect(humanStage("Subiendo clips")).toBe("Subiendo clips");
  });
  it("moveCorner mantiene la esquina dentro del cuadro y no toca las demás", () => {
    const next = moveCorner(DEFAULT_CORNERS, 0, -0.5, 1.7);
    expect(next[0]).toEqual({ x: 0, y: 1 });
    expect(next.slice(1)).toEqual(DEFAULT_CORNERS.slice(1));
  });
  it("pointerToNormalized normaliza y recorta", () => {
    expect(pointerToNormalized({ left: 100, top: 50, width: 200, height: 100 }, 200, 100)).toEqual({ x: 0.5, y: 0.5 });
    expect(pointerToNormalized({ left: 0, top: 0, width: 0, height: 0 }, 5, 5)).toEqual({ x: 0, y: 0 });
  });
  it("videoProblem acepta mp4/mov ≤ 500 MB y rechaza el resto", () => {
    expect(videoProblem({ name: "a.mp4", type: "video/mp4", size: 10 })).toBeNull();
    expect(videoProblem({ name: "a.MOV", type: "", size: 10 })).toBeNull();
    expect(videoProblem({ name: "a.avi", type: "video/x-msvideo", size: 10 })).toMatch(/MP4 o MOV/);
    expect(videoProblem({ name: "a.mp4", type: "video/mp4", size: MAX_VIDEO_BYTES + 1 })).toMatch(/500 MB/);
  });
});
