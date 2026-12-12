import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isCourtId } from "@/components/checkin/court-id";
import KioskCapture from "@/components/kiosk-capture/KioskCapture";

export const metadata: Metadata = { title: "Laboratorio de captura · USports", robots: { index: false } };

/** Ruta de prueba: monta <KioskCapture> con un token falso hasta que CS-052 monte la tablet real. */
export default async function KioskCaptureLab({ params }: { params: Promise<{ courtId: string }> }) {
  if (process.env.NODE_ENV === "production") notFound();
  const { courtId } = await params;
  if (!isCourtId(courtId)) notFound();
  return (
    <KioskCapture courtId={courtId} token="tablet-token-de-prueba" supabase={{ url: "http://127.0.0.1:54321", anonKey: "lab-anon-key" }}>
      <main data-testid="kiosk-idle" className="grid min-h-screen place-items-center">
        <p>Escanea el QR para tomarte la foto</p>
      </main>
    </KioskCapture>
  );
}
