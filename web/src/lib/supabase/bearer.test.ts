import { describe, expect, it } from "vitest";
import { bearerToken } from "./bearer";

describe("bearerToken", () => {
  it("reads_the_token_from_the_authorization_header", () => {
    expect(bearerToken(new Request("https://x", { headers: { authorization: "Bearer abc.def" } }))).toBe("abc.def");
  });
  it("returns_null_without_a_bearer_header", () => {
    expect(bearerToken(new Request("https://x"))).toBeNull();
    expect(bearerToken(new Request("https://x", { headers: { authorization: "Basic zz" } }))).toBeNull();
  });
});
