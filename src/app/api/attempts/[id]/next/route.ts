import { requireMember } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { api, assertUuid } from "@/lib/http";
import { getAttemptState, openNextPart } from "@/lib/repo/attempts";

/** MEQ «ถัดไป»: เปิดพาร์ทถัดไป (ไม่ล็อกพาร์ทเดิม) แล้วคืนสถานะพร้อมพาร์ทที่เปิดแล้วทั้งหมด */
export const POST = api(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireMember();
  const id = assertUuid((await ctx.params).id);
  const db = await getDb();
  await openNextPart(db, me.id, id);
  return getAttemptState(db, me.id, id);
});
