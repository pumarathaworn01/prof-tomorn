import { z } from "zod";
import { requireOwner } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { api, assertUuid, parseBody } from "@/lib/http";
import { approveDraft, rejectDraft, updateDraft } from "@/lib/repo/imports";
import type { ExamDraft } from "@/lib/schemas";

type Ctx = { params: Promise<{ id: string }> };

/** บันทึกการแก้ร่าง (ยอมให้ยังไม่ผ่าน schema — แสดงข้อผิดพลาดให้แก้ต่อ) */
export const PATCH = api(async (req: Request, ctx: Ctx) => {
  const me = await requireOwner();
  const { draft } = await parseBody(req, z.object({ draft: z.record(z.string(), z.unknown()) }));
  return updateDraft(await getDb(), me.groupId, assertUuid((await ctx.params).id), draft as unknown as ExamDraft);
});

/** อนุมัติร่างเข้าคลัง (approveRubric=false = เข้าคลังเป็นร่าง ยังใช้ตรวจไม่ได้) */
export const POST = api(async (req: Request, ctx: Ctx) => {
  const me = await requireOwner();
  const { approveRubric } = await parseBody(req, z.object({ approveRubric: z.boolean() }));
  return approveDraft(await getDb(), me.groupId, me.id, assertUuid((await ctx.params).id), approveRubric);
});

export const DELETE = api(async (_req: Request, ctx: Ctx) => {
  const me = await requireOwner();
  await rejectDraft(await getDb(), me.groupId, me.id, assertUuid((await ctx.params).id));
  return { ok: true };
});
