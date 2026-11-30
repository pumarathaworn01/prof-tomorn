import { requireMember } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { gradeAttempt } from "@/lib/grading/run";
import { api, assertUuid } from "@/lib/http";

export const maxDuration = 300;

/** เริ่มตรวจ (Whisper + GPT-4o หรือตัวจำลอง) — request ที่ซ้อนกันได้ { started:false } ไม่ตรวจซ้ำ */
export const POST = api(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireMember();
  const id = assertUuid((await ctx.params).id);
  const db = await getDb();
  const r = await gradeAttempt(db, me.id, id);
  const status = (await db.query<{ status: string }>("select status from attempt_results where attempt_id = $1", [id]))[0]?.status;
  return { ...r, resultStatus: status ?? null };
});

export const GET = api(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireMember();
  const id = assertUuid((await ctx.params).id);
  const db = await getDb();
  const r = await db.query<{ status: string; error: string | null }>(
    "select r.status, r.error from attempt_results r join user_attempts a on a.id = r.attempt_id where r.attempt_id = $1 and a.user_id = $2",
    [id, me.id],
  );
  return { resultStatus: r[0]?.status ?? null, error: r[0]?.error ?? null };
});
