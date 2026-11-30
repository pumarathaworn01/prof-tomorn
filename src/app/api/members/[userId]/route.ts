import { requireOwner } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { api, assertUuid } from "@/lib/http";
import { removeMember } from "@/lib/repo/invitations";

export const DELETE = api(async (_req: Request, ctx: { params: Promise<{ userId: string }> }) => {
  const me = await requireOwner();
  await removeMember(await getDb(), me.groupId, assertUuid((await ctx.params).userId));
  return { ok: true };
});
