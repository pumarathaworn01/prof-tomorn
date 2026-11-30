import { z } from "zod";
import { requireOwner } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { api, parseBody } from "@/lib/http";
import { bulkApproveDrafts } from "@/lib/repo/imports";
import { WARDS } from "@/lib/schemas";

export const maxDuration = 120;

/** อนุมัติร่างทีละหลายข้อ — ตอบ remaining > 0 เมื่อหมดเวลารอบนี้ ให้ client เรียกซ้ำ */
export const POST = api(async (req: Request) => {
  const me = await requireOwner();
  const body = await parseBody(
    req,
    z.object({ approveRubric: z.boolean(), format: z.enum(["OSCE", "MEQ"]).optional(), ward: z.enum(WARDS).optional() }),
  );
  return bulkApproveDrafts(await getDb(), me.groupId, me.id, { ...body, budgetMs: 60_000 });
});
