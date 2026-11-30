import { requireOwner } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { api } from "@/lib/http";
import { jobOverview } from "@/lib/repo/imports";

export const GET = api(async () => {
  const me = await requireOwner();
  return jobOverview(await getDb(), me.groupId);
});
