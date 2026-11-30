import { requireOwner } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { api, assertUuid } from "@/lib/http";
import { planChunks } from "@/lib/repo/imports";

export const POST = api(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireOwner();
  return { chunks: await planChunks(await getDb(), me.groupId, assertUuid((await ctx.params).id)) };
});
