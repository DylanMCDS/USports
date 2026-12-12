import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { headers } from "next/headers";
import QRCode from "qrcode";
import { isCourtId } from "@/components/checkin/court-id";
import TabletScreen from "./TabletScreen";

export const metadata: Metadata = {
  title: "Tablet de la cancha · USports",
  manifest: "/tablet.webmanifest",
  appleWebApp: { capable: true, title: "USports Cancha", statusBarStyle: "black-translucent" },
};
export const dynamic = "force-dynamic";

/** Origen público: NEXT_PUBLIC_SITE_URL si está definido; si no, el host de la petición (útil en la red local). */
async function origin(): Promise<string> {
  const site = process.env.NEXT_PUBLIC_SITE_URL;
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  if (host && (!site || /localhost|127\.0\.0\.1/.test(site))) {
    return `${h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https")}://${host}`;
  }
  return (site ?? "http://localhost:3000").replace(/\/$/, "");
}

export default async function CourtTabletPage({ params }: PageProps<"/court/[courtId]/tablet">) {
  const { courtId } = await params;
  if (!isCourtId(courtId)) notFound();
  const url = `${await origin()}/c/${courtId}`;
  const svg = await QRCode.toString(url, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#0B0D10", light: "#F4F1EA" } }); // design-lint: ok — la librería del QR exige hex (tokens --bg y --text)
  return <TabletScreen courtId={courtId} url={url} svg={svg} />;
}
