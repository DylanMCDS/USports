import type { Metadata } from "next";
import { notFound } from "next/navigation";
import CheckinFlow from "@/components/checkin/CheckinFlow";
import { isCourtId } from "@/components/checkin/court-id";

export const metadata: Metadata = { title: "Check-in · USports", robots: { index: false } };

export default async function CheckinPage({ params }: PageProps<"/c/[courtId]">) {
  const { courtId } = await params;
  if (!isCourtId(courtId)) notFound();
  return <CheckinFlow courtId={courtId} />;
}
