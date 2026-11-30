import { z } from "zod";
import { requireMember } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { api, parseBody } from "@/lib/http";
import { startAttempt } from "@/lib/repo/attempts";

const schema = z.object({
  examId: z.string().uuid(),
  mode: z.enum(["field", "overtime", "upload"]),
  durationSeconds: z.number().int().min(60).max(7200),
  readingSeconds: z.number().int().min(0).max(600),
  // คีย์ idempotency จาก client: กดเริ่มซ้ำ/retry ได้ attempt เดิม
  clientRequestId: z.string().min(8).max(100),
});

export const POST = api(async (req: Request) => {
  const me = await requireMember();
  const body = await parseBody(req, schema);
  return { attempt: await startAttempt(await getDb(), me.id, body) };
});
