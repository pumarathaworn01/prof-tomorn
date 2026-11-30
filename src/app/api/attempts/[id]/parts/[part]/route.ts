import { z } from "zod";
import { requireMember } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { api, assertUuid, parseBody } from "@/lib/http";
import { getAttemptState, lockPart } from "@/lib/repo/attempts";

/** «ส่งพาร์ทนี้»: ล็อกพาร์ทในฐานข้อมูลก่อน แล้วจึงคืนพาร์ทถัดไป */
export const POST = api(async (req: Request, ctx: { params: Promise<{ id: string; part: string }> }) => {
  const me = await requireMember();
  const p = await ctx.params;
  const id = assertUuid(p.id);
  const part = Number(p.part);
  if (!Number.isInteger(part) || part < 1) throw new AppError("NOT_FOUND", 404);
  const { answer, reason } = await parseBody(req, z.object({ answer: z.string().max(20000).nullable(), reason: z.enum(["user", "timeout"]) }));
  const db = await getDb();
  await lockPart(db, me.id, id, part, answer, reason);
  return getAttemptState(db, me.id, id);
});
