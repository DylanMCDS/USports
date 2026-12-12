import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { headers } from "next/headers";
import QRCode from "qrcode";
import { isCourtId } from "@/components/checkin/court-id";
import ArrivalsQueue from "@/components/arrivals/ArrivalsQueue";

export const metadata: Metadata = { title: "Escanea y entra a la cancha · USports" };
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

export default async function CourtQrPage({ params }: PageProps<"/court/[courtId]/qr">) {
  const { courtId } = await params;
  if (!isCourtId(courtId)) notFound();
  const url = `${await origin()}/c/${courtId}`;
  const svg = await QRCode.toString(url, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#0B0D10", light: "#F4F1EA" } }); // design-lint: ok — la librería del QR exige hex (tokens --bg y --text)
  return (
    <main className="relative isolate flex min-h-dvh flex-col items-center justify-center gap-8 overflow-hidden bg-bg px-6 py-12 text-center">
      {/* foco de luz sobre el QR */}
      <div
        aria-hidden
        className="breathe absolute inset-0 -z-10"
        style={{
          background:
            "radial-gradient(ellipse 60% 55% at 50% 42%, color-mix(in srgb, var(--glow) 24%, transparent), transparent 70%)",
        }}
      />
      {/* líneas de cancha en reposo, con un brillo lento */}
      <svg aria-hidden viewBox="0 0 1000 600" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 -z-10 h-full w-full opacity-60">
        <g fill="none" stroke="var(--line)" strokeWidth="3">
          <rect x="60" y="60" width="880" height="480" rx="6" />
          <path d="M500 60V540" />
          <circle cx="500" cy="300" r="90" />
        </g>
      </svg>
      <h1 className="num text-h1 font-extrabold uppercase md:text-hero">Escanea y entra a la cancha</h1>
      <div
        data-testid="qr-code"
        role="img"
        aria-label="Código QR para hacer check-in en esta cancha"
        className="rise w-[min(78vw,62dvh)] rounded-sheet bg-[#F4F1EA] p-4 shadow-[0_0_80px_-10px_color-mix(in_srgb,var(--glow)_55%,transparent)] [&>svg]:h-auto [&>svg]:w-full"
        dangerouslySetInnerHTML={{ __html: svg }}
      />
      <p className="text-lead text-text-2">Apunta la cámara de tu celular. Tu avatar te espera.</p>
      <p data-testid="qr-url" className="text-caption text-text-2">{url}</p>
      <ArrivalsQueue courtId={courtId} qr={<div className="[&>svg]:h-auto [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: svg }} />} />
    </main>
  );
}
