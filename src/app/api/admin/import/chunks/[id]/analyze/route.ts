import { requireOwner } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { api, assertUuid } from "@/lib/http";
import { analyzeChunk } from "@/lib/repo/imports";

export const maxDuration = 300;

export const POST = api(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireOwner();
  return analyzeChunk(await getDb(), me.groupId, assertUuid((await ctx.params).id));
});
