import { z } from "zod";
import { requireOwner } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { api, parseBody } from "@/lib/http";
import { createInvitation, groupInfo, listInvitations, listMembers } from "@/lib/repo/invitations";

export const GET = api(async () => {
  const me = await requireOwner();
  const db = await getDb();
  return { group: await groupInfo(db, me.groupId), members: await listMembers(db, me.groupId), invitations: await listInvitations(db, me.groupId) };
});

export const POST = api(async (req: Request) => {
  const me = await requireOwner();
  const { email } = await parseBody(req, z.object({ email: z.string().email().max(200).nullable().optional() }));
  const token = await createInvitation(await getDb(), me.groupId, me.id, email ?? null);
  // token จริงแสดงครั้งเดียว ฐานข้อมูลเก็บเฉพาะ hash
  return { url: `${new URL(req.url).origin}/invite/${token}` };
});
