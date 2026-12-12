import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { headers } from "next/headers";
import QRCode from "qrcode";
import { isCourtId } from "@/components/checkin/court-id";
import { TvScreen } from "@/components/tv/TvScreen";

export const metadata: Metadata = { title: "Pantalla de la cancha · USports" };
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

/** Milisegundos de un parámetro opcional, acotado; `undefined` si no viene o no es un número. */
function ms(v: string | string[] | undefined, min: number, max: number): number | undefined {
  const n = Number(Array.isArray(v) ? v[0] : v);
  return Number.isFinite(n) && n > 0 ? Math.min(max, Math.max(min, Math.round(n))) : undefined;
}

export default async function CourtTvPage({ params, searchParams }: PageProps<"/court/[courtId]/tv">) {
  const { courtId } = await params;
  if (!isCourtId(courtId)) notFound();
  const sp = await searchParams;
  const joinUrl = `${await origin()}/c/${courtId}`;
  const qrSvg = await QRCode.toString(joinUrl, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#0B0D10", light: "#F4F1EA" } }); // design-lint: ok (la librería del QR pide hex; mismos valores que --bg y --text)
  return (
    <TvScreen
      courtId={courtId}
      joinUrl={joinUrl}
      qrSvg={qrSvg}
      // ?stall=ms y ?retry=ms: solo para ensayos y pruebas; sin ellos valen 10 s y 2 s
      stallMs={ms(sp.stall, 500, 60_000)}
      backoffBaseMs={ms(sp.retry, 200, 30_000)}
    />
  );
}
