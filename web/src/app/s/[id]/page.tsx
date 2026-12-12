import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { loadSummaryState } from "@/components/summary/data";
import { SummaryView, UnconfirmedView } from "@/components/summary/SummaryView";
import Avatar3D from "@/components/avatar/Avatar3D";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ fixture?: string; public?: string }> };

const base = () =>
  new URL(
    process.env.NEXT_PUBLIC_SITE_URL ??
      (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000"),
  );

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { id } = await params;
  const fixtureKind = (await searchParams).fixture;
  const fixture = !!fixtureKind;
  const state = await loadSummaryState(id, fixtureKind);
  const data = state?.kind === "ready" ? state.data : null;
  if (!data) return { title: "Sesión no encontrada · USports", robots: { index: false } };
  const title = `${data.recap.title} · ${data.player.displayName} en USports`;
  const image = { url: `/api/share/${id}?format=square${fixture ? "&fixture=1" : ""}`, width: 1080, height: 1080, alt: data.recap.title };
  return {
    metadataBase: base(),
    title,
    description: data.recap.headline,
    openGraph: { title, description: data.recap.headline, type: "website", images: [image] },
    twitter: { card: "summary_large_image", title, description: data.recap.headline, images: [image.url] },
  };
}

export default async function SummaryPage({ params, searchParams }: Props) {
  const { id } = await params;
  const sp = await searchParams;
  const fixture = !!sp.fixture;
  const isPublic = sp.public === "1";
  const state = await loadSummaryState(id, sp.fixture);
  if (!state) notFound();
  if (state.kind === "unconfirmed") return <UnconfirmedView data={state.data} />;
  const data = state.data;
  const spec = data.player.avatarSpec;
  return (
    <SummaryView
      data={data}
      fixture={fixture}
      isPublic={isPublic}
      render3d={spec ? <Avatar3D spec={spec} pose="celebrate" /> : undefined}
    />
  );
}
