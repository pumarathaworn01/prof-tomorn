import { requireOwner } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { api } from "@/lib/http";
import { aiDraftRubric, listExamsWithoutRubric } from "@/lib/repo/exams";

export const maxDuration = 120;

/** ให้ AI ร่างเกณฑ์ให้โจทย์ที่ไม่มีเฉลย ทีละข้อจนหมดเวลารอบนี้ (~60 วิ) หรือโควตาหมด — client เรียกซ้ำจน remaining = 0 */
export const POST = api(async () => {
  const me = await requireOwner();
  const db = await getDb();
  const list = await listExamsWithoutRubric(db, me.groupId);
  const started = Date.now();
  const res = { drafted: 0, empty: 0, failed: 0, remaining: list.length, quota: false };
  for (const e of list) {
    if (Date.now() - started > 60_000) break;
    try {
      const r = await aiDraftRubric(db, me.groupId, e.id);
      if (r.added) res.drafted++;
      else res.empty++;
    } catch (err) {
      if (err instanceof AppError && err.code === "AI_QUOTA") {
        res.quota = true;
        break;
      }
      res.failed++;
    }
  }
  res.remaining = (await listExamsWithoutRubric(db, me.groupId)).length;
  return res;
});
