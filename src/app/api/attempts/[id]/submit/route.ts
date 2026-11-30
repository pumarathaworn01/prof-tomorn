import { z } from "zod";
import { requireMember } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { api, assertUuid, parseBody } from "@/lib/http";
import { getAttemptState, submitMeq } from "@/lib/repo/attempts";

/** ส่ง MEQ ทั้งข้อ (ผู้ใช้กด หรือหมดเวลาขณะหน้าเปิด) — เรียกซ้ำได้ผลเดิม ไม่สร้าง attempt ใหม่ */
export const POST = api(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireMember();
  const id = assertUuid((await ctx.params).id);
  const { part, answer, reason } = await parseBody(
    req,
    z.object({ part: z.number().int().min(1).nullable(), answer: z.string().max(20000).nullable(), reason: z.enum(["user", "timeout"]) }),
  );
  const db = await getDb();
  await submitMeq(db, me.id, id, part, answer, reason);
  return getAttemptState(db, me.id, id);
});
