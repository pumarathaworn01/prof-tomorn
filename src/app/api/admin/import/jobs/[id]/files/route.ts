import { z } from "zod";
import { requireOwner } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { api, assertUuid, parseBody } from "@/lib/http";
import { registerFile } from "@/lib/repo/imports";
import { SOURCE_TYPES } from "@/lib/schemas";

const schema = z.object({
  file_name: z.string().min(1).max(300),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  page_count: z.number().int().min(0).max(5000),
  source_url: z.string().url().max(1000).nullable(),
  declared_source_type: z.enum(SOURCE_TYPES),
});

/** ดึงรหัสไฟล์ Google Drive จากลิงก์ เพื่อเก็บเป็นรหัสต้นฉบับ */
function driveId(url: string | null) {
  return url?.match(/\/d\/([\w-]{10,})/)?.[1] ?? url?.match(/[?&]id=([\w-]{10,})/)?.[1] ?? null;
}

export const POST = api(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireOwner();
  const body = await parseBody(req, schema);
  return registerFile(await getDb(), me.groupId, assertUuid((await ctx.params).id), { ...body, drive_file_id: driveId(body.source_url) });
});
