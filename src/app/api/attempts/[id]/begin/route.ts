import { requireMember } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { api, assertUuid } from "@/lib/http";
import { beginExam, getAttemptState } from "@/lib/repo/attempts";

export const POST = api(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireMember();
  const id = assertUuid((await ctx.params).id);
  const db = await getDb();
  await beginExam(db, me.id, id);
  return getAttemptState(db, me.id, id);
});
