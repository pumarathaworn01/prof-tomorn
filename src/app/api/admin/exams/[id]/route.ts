import { z } from "zod";
import { requireOwner } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { api, assertUuid, parseBody } from "@/lib/http";
import { createNewVersion, getExamAsDraft } from "@/lib/repo/exams";
import { examDraftSchema } from "@/lib/schemas";

type Ctx = { params: Promise<{ id: string }> };

export const GET = api(async (_req: Request, ctx: Ctx) => {
  const me = await requireOwner();
  return getExamAsDraft(await getDb(), me.groupId, assertUuid((await ctx.params).id));
});

/** แก้โจทย์/Rubric = สร้างเวอร์ชันใหม่ (approve=true รับรองทันที) */
export const PUT = api(async (req: Request, ctx: Ctx) => {
  const me = await requireOwner();
  const { draft, approve } = await parseBody(req, z.object({ draft: examDraftSchema, approve: z.boolean() }));
  return createNewVersion(await getDb(), me.groupId, me.id, assertUuid((await ctx.params).id), draft, approve);
});
