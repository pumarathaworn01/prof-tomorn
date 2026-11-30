import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { api, parseBody } from "@/lib/http";
import { acceptInvitation } from "@/lib/repo/invitations";

export const POST = api(async (req: Request) => {
  const me = await requireUser();
  const { token } = await parseBody(req, z.object({ token: z.string().min(10).max(200) }));
  return acceptInvitation(await getDb(), token, me.id);
});
