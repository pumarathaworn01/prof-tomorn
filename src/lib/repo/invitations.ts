import crypto from "node:crypto";
import type { Db } from "../db";
import { AppError } from "../errors";

export const hashToken = (t: string) => crypto.createHash("sha256").update(t).digest("hex");

/**
 * สร้างคำเชิญ: ล็อกแถว groups ก่อนนับ (สมาชิก + คำเชิญที่ยังใช้ได้) เพื่อไม่ให้เชิญพร้อมกันจนเกินโควตา
 * โควตาจริงยังบังคับซ้ำอีกชั้นตอนรับคำเชิญด้วย trigger ในฐานข้อมูล
 */
export async function createInvitation(db: Db, groupId: string, ownerId: string, email: string | null) {
  const token = crypto.randomBytes(24).toString("base64url");
  await db.tx(async (q) => {
    const g = await q.query<{ max_members: number }>("select max_members from groups where id = $1 and owner_id = $2 for update", [groupId, ownerId]);
    if (!g[0]) throw new AppError("FORBIDDEN", 403);
    const c = await q.query<{ members: number; pending: number }>(
      `select (select count(*)::int from group_members where group_id = $1 and role = 'member') as members,
              (select count(*)::int from invitations where group_id = $1 and status = 'pending' and expires_at > now()) as pending`,
      [groupId],
    );
    if (c[0].members + c[0].pending >= g[0].max_members) throw new AppError("GROUP_FULL", 409);
    await q.query("insert into invitations (group_id, email, token_hash, created_by) values ($1, $2, $3, $4)", [groupId, email, hashToken(token), ownerId]);
  });
  return token;
}

export async function listInvitations(db: Db, groupId: string) {
  return db.query<{ id: string; email: string | null; status: string; created_at: string; expires_at: string; accepted_name: string | null; expired: boolean }>(
    `select i.id, i.email, i.status, i.created_at, i.expires_at, p.display_name as accepted_name, (i.status = 'pending' and i.expires_at < now()) as expired
       from invitations i left join profiles p on p.id = i.accepted_by where i.group_id = $1 order by i.created_at desc`,
    [groupId],
  );
}

export async function revokeInvitation(db: Db, groupId: string, id: string) {
  await db.query("update invitations set status = 'revoked' where id = $1 and group_id = $2 and status = 'pending'", [id, groupId]);
}

export async function listMembers(db: Db, groupId: string) {
  return db.query<{ user_id: string; display_name: string; email: string | null; role: string; joined_at: string }>(
    `select gm.user_id, coalesce(p.display_name, u.email, 'user') as display_name, u.email, gm.role, gm.joined_at
       from group_members gm join auth.users u on u.id = gm.user_id left join profiles p on p.id = gm.user_id
      where gm.group_id = $1 order by gm.role desc, gm.joined_at`,
    [groupId],
  );
}

export async function removeMember(db: Db, groupId: string, userId: string) {
  await db.query("delete from group_members where group_id = $1 and user_id = $2 and role = 'member'", [groupId, userId]);
}

export async function groupInfo(db: Db, groupId: string) {
  const r = await db.query<{ name: string; max_members: number; members: number }>(
    `select name, max_members, (select count(*)::int from group_members where group_id = g.id and role = 'member') as members from groups g where id = $1`,
    [groupId],
  );
  return r[0];
}

export async function acceptInvitation(db: Db, token: string, userId: string) {
  const r = await db.query<{ r: { status: string; group_id: string } }>("select app_accept_invitation($1, $2) as r", [hashToken(token), userId]);
  return r[0].r;
}
