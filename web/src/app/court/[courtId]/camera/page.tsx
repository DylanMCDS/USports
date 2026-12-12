import type { Metadata } from "next";
import { notFound } from "next/navigation";
import StationCamera from "@/components/station/StationCamera";
import { isCourtId } from "@/components/checkin/court-id";
import { CourtCalibrationSchema, type CourtCalibration } from "@/lib/contracts";
import { createAdminClient } from "@/lib/supabase/admin";

export const metadata: Metadata = { title: "Cámara de respaldo · USports" };
export const dynamic = "force-dynamic";

// Mientras la cancha no tenga calibración propia: el mismo polígono de ejemplo que usa el worker.
const DEFAULT_CORNERS: CourtCalibration["corners"] = [
  { x: 0.06, y: 0.86 },
  { x: 0.94, y: 0.86 },
  { x: 0.78, y: 0.34 },
  { x: 0.22, y: 0.34 },
];

async function loadCorners(courtId: string): Promise<CourtCalibration["corners"]> {
  try {
    const { data } = await createAdminClient().from("courts").select("calibration").eq("id", courtId).maybeSingle();
    const parsed = CourtCalibrationSchema.safeParse(data?.calibration);
    return parsed.success ? parsed.data.corners : DEFAULT_CORNERS;
  } catch {
    return DEFAULT_CORNERS;
  }
}

export default async function CameraPage({ params }: PageProps<"/court/[courtId]/camera">) {
  const { courtId } = await params;
  if (!isCourtId(courtId)) notFound();
  return <StationCamera courtId={courtId} corners={await loadCorners(courtId)} />;
}
