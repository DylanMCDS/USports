import { describe, expect, it } from "vitest";
import { jumpNote, shareStats, statValue } from "./SummaryView";

const base = { distance_m: 3200, top_speed_kmh: 18.34, jumps: 4, max_jump_cm: 52.4 };

describe("unmeasured metrics show a dash", () => {
  it("statValue_null_is_dash_without_unit", () => {
    expect(statValue(null)).toEqual({ value: "—", unit: undefined });
    expect(statValue(18.34, "km/h", 1)).toEqual({ value: 18.34, unit: "km/h" });
    expect(statValue(0, "km/h", 1)).toEqual({ value: 0, unit: "km/h" });
  });
  it("jump_note_hidden_when_unmeasured", () => {
    expect(jumpNote(null)).toBeUndefined();
    expect(jumpNote(52.4)).toBe("mejor 52 cm");
    expect(jumpNote(0)).toBe("mejor 0 cm");
  });
  it("share_card_uses_dash_for_null", () => {
    expect(shareStats({ ...base, top_speed_kmh: null, jumps: null }).topSpeed).toBe("—");
    expect(shareStats({ ...base, top_speed_kmh: null, jumps: null }).jumps).toBe("—");
    expect(shareStats(base)).toEqual({ distanceKm: "3.2", topSpeed: "18.3", jumps: "4" });
    expect(shareStats({ ...base, jumps: 0 }).jumps).toBe("0");
  });
});
