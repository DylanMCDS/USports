import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isCourtId } from "@/components/checkin/court-id";
import MirrorScreen from "@/components/mirror/MirrorScreen";

export const metadata: Metadata = { title: "Espejo · USports" };

/** Pantalla Espejo (CS-079): la webcam convierte a cada persona frente a ella en su avatar, en vivo. */
export default async function CourtMirrorPage({ params }: PageProps<"/court/[courtId]/mirror">) {
  const { courtId } = await params;
  if (!isCourtId(courtId)) notFound();
  return <MirrorScreen />;
}
