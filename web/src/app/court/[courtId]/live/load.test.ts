import { describe, expect, it, vi } from "vitest";
import fixture from "../../../../../public/demo/fixture-tracks.json";
import { loadLive, type LiveDeps } from "./load";

const session = {
  id: "s1", player_id: "p1", court_id: "demo-court", status: "ready",
  video_path: "p1/s1/video.mp4", tracks_path: "worker/p1/s1/tracks.json",
};

function deps(over: Partial<typeof session> = {}, uid: string | null = "p1"): LiveDeps & { signed: ReturnType<typeof vi.fn> } {
  const signed = vi.fn(async () => ({ data: { signedUrl: "https://signed" }, error: null }));
  const row = { ...session, ...over };
  const table = (data: unknown) => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data, error: null }) }) }) });
  const admin = {
    from: (t: string) => table(t === "sessions" ? row : t === "courts" ? { calibration: null } : { display_name: "Ana", avatar_png_path: null }),
    storage: {
      from: (b: string) =>
        b === "worker"
          ? { download: async () => ({ data: new Blob([JSON.stringify(fixture)]), error: null }) }
          : { createSignedUrl: signed, getPublicUrl: () => ({ data: { publicUrl: "" } }) },
    },
  };
  return { admin: admin as never, getUserId: async () => uid, signed };
}

describe("loadLive", () => {
  it("gives the owner video and tracks", async () => {
    const r = await loadLive("s1", "demo-court", deps());
    expect(r.kind).toBe("ok");
  });
  it("hides a ready session from non-owners and anonymous callers", async () => {
    for (const uid of ["p2", null]) {
      const d = deps({}, uid);
      expect(await loadLive("s1", "demo-court", d)).toEqual({ kind: "empty", reason: "not-found" });
      expect(d.signed).not.toHaveBeenCalled();
    }
  });
  it("returns not-found when the court in the URL does not match", async () => {
    expect(await loadLive("s1", "other-court", deps())).toEqual({ kind: "empty", reason: "not-found" });
  });
  it("refuses video paths outside the player's folder", async () => {
    for (const video_path of ["p2/s1/v.mp4", "p1/../p2/v.mp4"]) {
      expect((await loadLive("s1", "demo-court", deps({ video_path }))).kind).toBe("error");
    }
  });
  it("never leaks raw error messages", async () => {
    const d = deps();
    d.admin = { from: () => { throw new Error("secret pg detail"); } } as never;
    const r = await loadLive("s1", "demo-court", d);
    expect(JSON.stringify(r)).not.toContain("secret");
  });
});
