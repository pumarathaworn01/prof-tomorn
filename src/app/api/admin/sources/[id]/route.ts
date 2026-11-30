import { z } from "zod";
import { requireOwner } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { api, assertUuid, parseBody } from "@/lib/http";
import { confirmOccurrence, setSourceMeta } from "@/lib/repo/frequency";
import { SOURCE_TYPES } from "@/lib/schemas";

type Ctx = { params: Promise<{ id: string }> };

/** ยืนยันรอบ NL3 ของแหล่งข้อมูล (การตัดสินใจแยกจากการอนุมัติโจทย์) */
export const POST = api(async (req: Request, ctx: Ctx) => {
  const me = await requireOwner();
  const body = await parseBody(
    req,
    z.object({ year: z.number().int().min(2540).max(2700), round: z.number().int().min(1).max(4), sourceType: z.enum(["nl3_real", "nl3_recall"]), note: z.string().max(1000).nullable() }),
  );
  return confirmOccurrence(await getDb(), me.id, { sourceId: assertUuid((await ctx.params).id), ...body });
});

export const PATCH = api(async (req: Request, ctx: Ctx) => {
  const me = await requireOwner();
  const body = await parseBody(
    req,
    z.object({ sourceType: z.enum(SOURCE_TYPES), year: z.number().int().min(2540).max(2700).nullable(), round: z.number().int().min(1).max(4).nullable() }),
  );
  await setSourceMeta(await getDb(), me.groupId, assertUuid((await ctx.params).id), body);
  return { ok: true };
});
