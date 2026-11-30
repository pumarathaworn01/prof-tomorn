import { z } from "zod";
import { requireMember } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { api, assertUuid, parseBody } from "@/lib/http";
import { saveDraft } from "@/lib/repo/attempts";

const schema = z.object({ part: z.number().int().min(1), text: z.string().max(20000), seq: z.number().int().min(1) });

export const PUT = api(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireMember();
  const { part, text, seq } = await parseBody(req, schema);
  return { result: await saveDraft(await getDb(), me.id, assertUuid((await ctx.params).id), part, text, seq) };
});
