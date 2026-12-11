import type { Metadata } from "next";
import { LiveConsole } from "./LiveConsole";
import { loadLive } from "./load";
import fixtureTracks from "../../../../../public/demo/fixture-tracks.json";
import fixtureCalibration from "../../../../../public/demo/fixture-calibration.json";
import { CourtCalibrationSchema, TracksSchema } from "@/lib/contracts";

export const metadata: Metadata = { title: "Cancha en vivo · USports" };
export const dynamic = "force-dynamic";

const FIXTURE_SOURCES = [
  { src: "/demo/fixture-court.webm", type: "video/webm" },
  { src: "/demo/fixture-court.mp4", type: "video/mp4" },
];

export default async function LivePage({ params, searchParams }: PageProps<"/court/[courtId]/live">) {
  const sp = await searchParams;
  const { courtId } = await params;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

  if (one(sp.fixture) === "1") {
    return (
      <LiveConsole
        state={{
          kind: "ok",
          fixture: true,
          sources: FIXTURE_SOURCES,
          tracks: TracksSchema.parse(fixtureTracks),
          calibration: CourtCalibrationSchema.parse(fixtureCalibration).corners,
          avatarUrl: null,
          playerName: "Jugador de prueba",
        }}
      />
    );
  }

  const res = await loadLive(one(sp.session), courtId);
  if (res.kind !== "ok") return <LiveConsole state={res} />;
  const { data } = res;
  return (
    <LiveConsole
      state={{
        kind: "ok",
        fixture: false,
        sources: [{ src: data.videoUrl, type: "video/mp4" }],
        tracks: data.tracks,
        calibration: data.calibration,
        avatarUrl: data.avatarUrl,
        playerName: data.playerName,
      }}
    />
  );
}
