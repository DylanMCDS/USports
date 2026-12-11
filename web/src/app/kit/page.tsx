import type { Metadata } from "next";
import { KitDemo } from "./KitDemo";

export const metadata: Metadata = { title: "Kit · USports" };

export default function KitPage() {
  return <KitDemo />;
}
