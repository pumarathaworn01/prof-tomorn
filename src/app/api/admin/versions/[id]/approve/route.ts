import { requireOwner } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { api, assertUuid } from "@/lib/http";
import { approveVersion } from "@/lib/repo/exams";

export const POST = api(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireOwner();
  // app_approve_version ตรวจว่าเวอร์ชันนี้อยู่ในกลุ่มที่ผู้เรียกเป็นเจ้าของ
  await approveVersion(await getDb(), me.id, assertUuid((await ctx.params).id));
  return { ok: true };
});
