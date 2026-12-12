import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { advanceProgress } from "./useMonotonicProgress";
import { storyText } from "./story";
import { StoryProgress } from "./StoryProgress";

const html = (props: Parameters<typeof StoryProgress>[0]) => renderToStaticMarkup(createElement(StoryProgress, props));

describe("StoryProgress", () => {
  it("ring_never_goes_backwards", () => {
    let v = 0;
    const seen: number[] = [];
    for (const next of [10, 40, 25, 60, 59.9, 100, 0, NaN]) {
      v = advanceProgress(v, next);
      seen.push(v);
    }
    expect(seen).toEqual([10, 40, 40, 60, 60, 100, 100, 100]);
    expect(advanceProgress(0, 140)).toBe(100);
    expect(advanceProgress(0, -5)).toBe(0);
  });

  it("cuenta las etapas como historia", () => {
    expect(storyText("track")).toBe("Buscándote en la cancha…");
    expect(storyText("metrics")).toBe("Midiendo tu velocidad…");
    expect(storyText("highlights")).toBe("Armando tus mejores jugadas…");
    expect(storyText("recap")).toBe("Escribiendo tu resumen…");
    expect(storyText("etapa_rara")).not.toMatch(/etapa_rara/);
    const out = html({ stage: "metrics", progress: 40, status: "processing" });
    expect(out).toContain("Midiendo tu velocidad…");
    expect(out).toContain('aria-valuenow="40"');
  });

  it("error_shows_retry", () => {
    const out = html({ stage: "track", progress: 30, status: "failed", error: "boom interno", sessionId: "abc" });
    expect(out).toContain("Reintentar");
    expect(out).toMatch(/No pudimos terminar|Algo salió mal/);
    expect(out).not.toContain("boom interno");
    expect(html({ stage: "track", progress: 30, status: "processing" })).not.toContain("Reintentar");
  });

  it("secondary_failure_still_links_summary", () => {
    const out = html({ stage: "highlights", progress: 90, status: "ready", error: "reel falló", sessionId: "abc" });
    expect(out).toContain("Tus números están listos; el video no se pudo armar");
    expect(out).toContain('href="/s/abc"');
    expect(out).not.toContain("Reintentar");
  });
});
