import type { Metadata } from "next";
import { headers } from "next/headers";
import { ScoreboardFixture } from "@/components/scoreboard/ScoreboardFixture";

export const metadata: Metadata = { title: "Marcador · Kit · USports" };

type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const STATES = ["play", "empty", "loading", "lost"] as const;

export default async function ScoreboardKitPage({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const state = STATES.find((s) => s === one(sp.state)) ?? "play";
  const t = Number(one(sp.t) ?? 0);
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return <ScoreboardFixture state={state} t={Number.isFinite(t) ? t : 0} paused={one(sp.paused) === "1"} joinUrl={`${proto}://${host}/c/cancha-demo`} />;
}
