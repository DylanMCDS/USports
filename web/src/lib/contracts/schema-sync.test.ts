import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// La web compila solo con archivos dentro de web/: esta copia debe ser idéntica a la fuente de verdad.
describe("contracts sync", () => {
  it("avatar_spec_copy_matches_root_contract", () => {
    const root = readFileSync(resolve(__dirname, "../../../../contracts/avatar_spec.schema.json"), "utf8");
    const copy = readFileSync(resolve(__dirname, "avatar_spec.schema.json"), "utf8");
    expect(JSON.parse(copy)).toEqual(JSON.parse(root));
  });
});
