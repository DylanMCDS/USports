import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { CourtCalibrationSchema } from "@/lib/contracts";
import { ORGANIZER_COOKIE, bearer, isOrganizer } from "../../../../court/[courtId]/setup/access";

export const dynamic = "force-dynamic";
const NO_STORE = { "Cache-Control": "no-store" };

/** `PUT /api/court/[courtId]/calibration`: guarda `courts.calibration`. Solo el organizador (rol admin o `WORKER_TOKEN`). */
export async function PUT(req: Request, { params }: RouteContext<"/api/court/[courtId]/calibration">) {
  const { courtId } = await params;
  let role: string | null = null;
  try {
    const { data } = await (await createClient()).auth.getUser();
    role = (data.user?.app_metadata?.role as string | undefined) ?? null;
  } catch {
    role = null;
  }
  const token = bearer(req.headers.get("authorization")) ?? (await cookies()).get(ORGANIZER_COOKIE)?.value ?? null;
  if (!isOrganizer({ token, role })) {
    return NextResponse.json({ error: "no_autorizado" }, { status: 401, headers: NO_STORE });
  }

  const body = CourtCalibrationSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "calibracion_invalida" }, { status: 400, headers: NO_STORE });
  // El encuadre ya es definitivo: deja de ser el de ejemplo.
  const { placeholder: _placeholder, ...calibration } = body.data;
  void _placeholder;

  try {
    const { data, error } = await createAdminClient()
      .from("courts")
      .update({ calibration })
      .eq("id", courtId)
      .select("id")
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return NextResponse.json({ error: "cancha_no_encontrada" }, { status: 404, headers: NO_STORE });
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  } catch (e) {
    console.error("[calibration] update", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "no_se_pudo_guardar" }, { status: 503, headers: NO_STORE });
  }
}
