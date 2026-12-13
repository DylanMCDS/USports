import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isCourtId } from "@/components/checkin/court-id";
import PhotoChoiceLab from "@/components/photo-choice/PhotoChoiceLab";

export const metadata: Metadata = { title: "Laboratorio de elección de foto · USports", robots: { index: false } };

/** Ruta de prueba: monta <PhotoChoice> con un código fijo hasta que CheckinFlow (CS-043) lo monte. */
export default async function PhotoChoiceLabPage({ params }: { params: Promise<{ courtId: string }> }) {
  if (process.env.NODE_ENV === "production") notFound();
  const { courtId } = await params;
  if (!isCourtId(courtId)) notFound();
  return <PhotoChoiceLab courtId={courtId} playerCode="US-K7M2" />;
}
