import { requireOwner } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { api, assertUuid } from "@/lib/http";
import { revokeInvitation } from "@/lib/repo/invitations";

export const DELETE = api(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireOwner();
  await revokeInvitation(await getDb(), me.groupId, assertUuid((await ctx.params).id));
  return { ok: true };
});
