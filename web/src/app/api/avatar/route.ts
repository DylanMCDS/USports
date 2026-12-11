import { handleAvatarPost } from "@/lib/claude/avatar-handler";

export const maxDuration = 60;
export const runtime = "nodejs";

export async function POST(req: Request): Promise<Response> {
  return handleAvatarPost(req);
}
