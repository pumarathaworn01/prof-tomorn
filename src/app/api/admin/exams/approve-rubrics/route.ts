import { requireOwner } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { api } from "@/lib/http";
import { approveAllDraftRubrics } from "@/lib/repo/exams";

export const maxDuration = 120;

/** รับรอง Rubric ร่างทุกข้อที่มีเกณฑ์แล้ว (ข้อที่ยังไม่มีเกณฑ์ข้ามไป) */
export const POST = api(async () => {
  const me = await requireOwner();
  return approveAllDraftRubrics(await getDb(), me.groupId, me.id);
});
