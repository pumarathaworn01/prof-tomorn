import { requireMember } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { api, assertUuid } from "@/lib/http";
import { getAttemptState } from "@/lib/repo/attempts";

/** สถานะปัจจุบันของ attempt (ใช้ตอนเปิดหน้าใหม่/รีเฟรช/แท็บที่สอง) — คืน deadline เดิมจากเซิร์ฟเวอร์ */
export const GET = api(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireMember();
  return getAttemptState(await getDb(), me.id, assertUuid((await ctx.params).id));
});
