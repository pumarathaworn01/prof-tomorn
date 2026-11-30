import { z } from "zod";
import { requireOwner } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { api, assertUuid, parseBody } from "@/lib/http";
import { problemPages, upsertPages } from "@/lib/repo/imports";

const schema = z.object({
  pages: z
    .array(
      z.object({
        page_no: z.number().int().min(1).max(5000),
        text: z.string().max(60000),
        method: z.enum(["text_layer", "ocr", "paste", "manual"]),
        quality: z.enum(["ok", "garbled", "empty", "ocr_failed", "fixed"]),
        quality_score: z.number().min(0).max(1).nullable(),
      }),
    )
    .max(20),
});

/** บันทึกข้อความรายหน้า (upsert ตามเลขหน้า — ส่งซ้ำไม่เกิดหน้าซ้ำ) */
export const PUT = api(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireOwner();
  const { pages } = await parseBody(req, schema);
  await upsertPages(await getDb(), me.groupId, assertUuid((await ctx.params).id), pages);
  return { ok: true };
});

export const GET = api(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireOwner();
  return { pages: await problemPages(await getDb(), me.groupId, assertUuid((await ctx.params).id)) };
});
