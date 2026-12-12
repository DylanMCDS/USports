import { describe, expect, it } from "vitest";
import { mirroredCookies } from "./session-cookies";

/** Un document.cookie que Safari no deja escribir: lo escrito se pierde. */
function blockedDoc() {
  return { get cookie() { return ""; }, set cookie(_v: string) {} };
}

/** Un document.cookie que sí guarda (como Chrome). */
function workingDoc() {
  const jar = new Map<string, string>();
  return {
    get cookie() { return [...jar].map(([k, v]) => `${k}=${v}`).join("; "); },
    set cookie(v: string) {
      const [pair, ...attrs] = v.split("; ");
      const [k, val] = pair.split("=");
      if (attrs.some((a) => /^max-age=0$/i.test(a))) jar.delete(k);
      else jar.set(k, val);
    },
  };
}

describe("mirroredCookies", () => {
  it("keeps_session_when_safari_drops_cookies", () => {
    const c = mirroredCookies(blockedDoc());
    c.setAll([{ name: "sb-x-auth-token", value: "base64-abc", options: { path: "/", maxAge: 3600 } }]);
    expect(c.getAll()).toEqual([{ name: "sb-x-auth-token", value: "base64-abc" }]);
  });

  it("still_writes_and_reads_real_cookies", () => {
    const doc = workingDoc();
    const c = mirroredCookies(doc);
    c.setAll([{ name: "a", value: "1", options: { path: "/" } }]);
    expect(doc.cookie).toBe("a=1");
    expect(mirroredCookies(doc).getAll()).toEqual([{ name: "a", value: "1" }]);
  });

  it("forgets_a_cookie_on_sign_out", () => {
    const c = mirroredCookies(blockedDoc());
    c.setAll([{ name: "a", value: "1", options: {} }]);
    c.setAll([{ name: "a", value: "", options: { maxAge: 0 } }]);
    expect(c.getAll()).toEqual([]);
  });
});
