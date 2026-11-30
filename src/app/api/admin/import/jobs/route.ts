import { z } from "zod";
import { requireOwner } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { api, parseBody } from "@/lib/http";
import { createJob } from "@/lib/repo/imports";

export const POST = api(async (req: Request) => {
  const me = await requireOwner();
  const { label } = await parseBody(req, z.object({ label: z.string().max(200).nullable() }));
  return { jobId: await createJob(await getDb(), me.groupId, me.id, label) };
});
