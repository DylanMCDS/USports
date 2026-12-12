import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HeatGlow } from "./HeatGlow";
import { zonePercents } from "./percent";
import { ZoneSplit } from "./ZoneSplit";

const grid = (hot: Record<number, number>) => ({
  cols: 14,
  rows: 8,
  values: Array.from({ length: 112 }, (_, i) => hot[i] ?? 0),
});

describe("HeatGlow", () => {
  it("renders_glow_blobs_from_heatmap_grid", () => {
    // Tres celdas encendidas: esquina de la línea de fondo, centro de la pintura y una tenue.
    const html = renderToStaticMarkup(createElement(HeatGlow, { heatmap: grid({ 0: 1, 6: 0.6, 50: 0.2 }) }));
    const blobs = html.match(/data-testid="heat-blob"/g) ?? [];
    expect(blobs).toHaveLength(3);
    // Manchas de luz, no una tabla: un gradiente radial por celda y nada de rectángulos por celda.
    expect((html.match(/<radialGradient/g) ?? []).length).toBe(3);
    expect(html).not.toMatch(/<table/);
    expect(html).toMatch(/var\(--heat-/);
    // Va sobre la cancha (CourtSvg) y con nombre accesible.
    expect(html).toContain('data-testid="court-paint"');
    expect(html).toMatch(/aria-label="[^"]*calor/i);
    // Las más intensas se pintan encima: la última es la celda 0 (columna 0, fila 0, valor 1),
    // que cae junto a la línea de fondo izquierda.
    const circles = html.match(/<circle[^>]*data-testid="heat-blob"[^>]*>/g)!;
    const first = circles[circles.length - 1];
    const cx = Number(first.match(/cx="([\d.]+)"/)![1]);
    const cy = Number(first.match(/cy="([\d.]+)"/)![1]);
    expect(cx).toBeLessThan(150 / 14);
    expect(cy).toBeLessThan(140 / 8);
  });

  it("an empty grid draws no blobs", () => {
    const html = renderToStaticMarkup(createElement(HeatGlow, { heatmap: grid({}) }));
    expect(html.match(/data-testid="heat-blob"/g) ?? []).toHaveLength(0);
    expect(html).toContain('data-testid="court-paint"');
  });
});

describe("zones", () => {
  it("shows_zone_percentages", () => {
    const html = renderToStaticMarkup(createElement(ZoneSplit, { zones: { paint: 0.5, midrange: 0.3, three: 0.2 } }));
    expect(html).toContain("Pintura");
    expect(html).toContain("Media distancia");
    expect(html).toContain("Triples");
    const pct = [...html.matchAll(/data-testid="zone-(paint|midrange|three)"[\s\S]*?data-testid="zone-pct">(\d+)</g)].map((m) => [m[1], Number(m[2])]);
    expect(pct).toEqual([
      ["paint", 50],
      ["midrange", 30],
      ["three", 20],
    ]);
    expect(html).toMatch(/estimado por visión/i);
  });

  it("zone_percentages_sum_to_100", () => {
    // Tercios exactos: el redondeo ingenuo da 33+33+33 = 99.
    const thirds = zonePercents({ paint: 1 / 3, midrange: 1 / 3, three: 1 / 3 });
    expect(thirds.paint + thirds.midrange + thirds.three).toBe(100);
    // Redondeo ingenuo 101: 0.335/0.335/0.33 → 34+34+33.
    const over = zonePercents({ paint: 0.335, midrange: 0.335, three: 0.33 });
    expect(over.paint + over.midrange + over.three).toBe(100);
    // El que más resto tiene recibe el punto que falta; ninguno se aleja más de 1 de su valor real.
    const z = { paint: 0.456, midrange: 0.322, three: 0.222 };
    const p = zonePercents(z);
    expect(p).toEqual({ paint: 46, midrange: 32, three: 22 });
    // Si no suman 1 se normalizan; sin datos, todo es 0 y no se inventa un reparto.
    expect(zonePercents({ paint: 0.2, midrange: 0.2, three: 0.1 })).toEqual({ paint: 40, midrange: 40, three: 20 });
    expect(zonePercents({ paint: 0, midrange: 0, three: 0 })).toEqual({ paint: 0, midrange: 0, three: 0 });
  });
});
