import { NextResponse } from "next/server";
import { ORGANIZER_COOKIE, bearer, isOrganizer } from "@/app/court/[courtId]/setup/access";
import { createClient } from "@/lib/supabase/server";

export const NO_STORE = { "Cache-Control": "no-store" };

export function reply(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

function cookie(req: Request, name: string): string | null {
  for (const part of (req.headers.get("cookie") ?? "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return null;
}

async function user() {
  try {
    const { data } = await (await createClient()).auth.getUser();
    return data.user ?? null;
  } catch {
    return null;
  }
}

/** Organizador = rol admin o el `WORKER_TOKEN` (cabecera Bearer o cookie `organizer_token`). */
export async function requireOrganizer(req: Request): Promise<boolean> {
  const role = ((await user())?.app_metadata?.role as string | undefined) ?? null;
  return isOrganizer({ token: bearer(req.headers.get("authorization")) ?? cookie(req, ORGANIZER_COOKIE), role });
}

/** Id del jugador con sesión (anónima o no), o null. */
export async function playerId(): Promise<string | null> {
  return (await user())?.id ?? null;
}

export const tabletToken = (req: Request) => bearer(req.headers.get("authorization"));
