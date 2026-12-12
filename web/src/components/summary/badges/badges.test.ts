import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BadgeIcon } from "../badgeIcons";
import { BadgeList } from "./BadgeList";
import { CoachTip } from "./CoachTip";
import { SecondaryMetrics } from "./SecondaryMetrics";

// Las reglas viven en el worker; el contrato del recap no las transporta, así que se comparan contra la fuente.
const RECAP_PY = readFileSync(path.resolve(__dirname, "../../../../../worker/usports/recap.py"), "utf8");
const RULES = [...RECAP_PY.matchAll(/BadgeRule\("(\w+)", "([\w-]+)", "([^"]+)",.*, "([^"]+)"\)/g)].map(
  ([, id, icon, label, rule]) => ({ id, icon, label, rule }),
);

const earned = (r: (typeof RULES)[number]) => ({ id: r.id, label: r.label, emoji_free_icon: r.icon });
const list = (badges: Parameters<typeof BadgeList>[0]["badges"]) => renderToStaticMarkup(createElement(BadgeList, { badges }));

describe("badges", () => {
  it("shows_only_earned_badges_with_rule", () => {
    expect(RULES).toHaveLength(7);
    const html = list([earned(RULES[0]), earned(RULES[2])]);
    for (const r of [RULES[0], RULES[2]]) {
      expect(html).toContain(r.label);
      expect(html).toContain(r.rule);
    }
    for (const r of RULES.filter((_, i) => i !== 0 && i !== 2)) expect(html).not.toContain(r.label);
    expect(html.match(/<li/g)).toHaveLength(2);
    // cada insignia del worker tiene su regla en la web, no solo las dos de arriba
    for (const r of RULES) expect(list([earned(r)])).toContain(r.rule);
  });

  it("an unknown badge shows its label without inventing a rule", () => {
    const html = list([{ id: "esquina_caliente", label: "Esquina caliente", emoji_free_icon: "target" }]);
    expect(html).toContain("Esquina caliente");
    expect(html).not.toContain('data-testid="badge-rule"');
  });

  it("no badges is said, not left blank", () => {
    expect(list([])).toMatch(/sin insignias/i);
  });

  it("every worker icon has its own drawing", () => {
    const draw = (slug: string) => renderToStaticMarkup(createElement(BadgeIcon, { slug }));
    for (const r of RULES) expect(draw(r.icon), r.icon).not.toBe(draw("unknown-slug"));
  });

  it("shots_are_labeled_as_estimated", () => {
    const html = renderToStaticMarkup(createElement(SecondaryMetrics, { avgSpeedKmh: 6.2, shots: 11 }));
    const shots = html.slice(html.indexOf('data-testid="metric-shots"'));
    expect(shots).toContain(">11<");
    expect(shots).toMatch(/estimados/i);
    expect(shots).toContain("sabemos que tiraste, no si entró");

    const none = renderToStaticMarkup(createElement(SecondaryMetrics, { avgSpeedKmh: 6.2, shots: null }));
    const empty = none.slice(none.indexOf('data-testid="metric-shots"'));
    expect(empty).toContain("—");
    expect(empty).toContain("no medido");
    expect(empty).not.toContain("sabemos que tiraste");
  });

  it("shows_avg_speed_and_coach_tip", () => {
    const metrics = renderToStaticMarkup(createElement(SecondaryMetrics, { avgSpeedKmh: 6.249, shots: 3 }));
    expect(metrics).toContain("Velocidad media");
    expect(metrics).toContain(">6.2<");
    expect(metrics).toContain("km/h");
    expect(metrics).toMatch(/estimado por visión/i);
    const tip = renderToStaticMarkup(createElement(CoachTip, { tip: "Guarda energía en defensa." }));
    expect(tip).toContain("Guarda energía en defensa.");
    expect(tip).toContain("Consejo del coach");
  });
});
