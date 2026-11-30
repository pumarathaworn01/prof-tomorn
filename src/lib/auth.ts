import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { config } from "./config";
import { getDb, type Db } from "./db";
import { AppError } from "./errors";

export type SessionUser = {
  id: string;
  email: string | null;
  displayName: string;
  groupId: string | null;
  role: "owner" | "member" | null;
};

export const DEMO_COOKIE = "pt_demo_uid";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function loadSessionUser(db: Db, userId: string): Promise<SessionUser | null> {
  const rows = await db.query<{ id: string; email: string | null; display_name: string | null; group_id: string | null; role: SessionUser["role"] }>(
    `select u.id, u.email, p.display_name, gm.group_id, gm.role
       from auth.users u
       left join profiles p on p.id = u.id
       left join group_members gm on gm.user_id = u.id
      where u.id = $1`,
    [userId],
  );
  const r = rows[0];
  if (!r) return null;
  return { id: r.id, email: r.email, displayName: r.display_name ?? r.email ?? "user", groupId: r.group_id, role: r.role };
}

/** เจ้าของกลุ่มคนแรก: อีเมลตรงกับ OWNER_EMAIL และยังไม่มีกลุ่ม → สร้างกลุ่มและตั้งเป็นเจ้าของ */
async function bootstrapOwner(db: Db, userId: string, email: string | null) {
  if (!config.ownerEmail || !email || email.toLowerCase() !== config.ownerEmail) return;
  await db.tx(async (q) => {
    const has = await q.query("select 1 from group_members where user_id = $1", [userId]);
    if (has.length) return;
    const g = await q.query<{ id: string }>(
      "insert into groups (name, owner_id) values ($1, $2) on conflict (owner_id) do update set name = groups.name returning id",
      [config.groupName, userId],
    );
    await q.query("insert into group_members (group_id, user_id, role) values ($1, $2, 'owner') on conflict do nothing", [g[0].id, userId]);
  });
}

async function supabaseUser() {
  const { createServerClient } = await import("@supabase/ssr");
  const store = await cookies();
  const supabase = createServerClient(config.supabaseUrl, config.supabaseAnonKey, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          list.forEach(({ name, value, options }) => store.set(name, value, options));
        } catch {
          // เรียกจาก Server Component ตั้ง cookie ไม่ได้ — proxy.ts จะรีเฟรช session ให้
        }
      },
    },
  });
  const { data } = await supabase.auth.getUser();
  return data.user;
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const db = await getDb();
  if (config.mode === "demo") {
    const uid = (await cookies()).get(DEMO_COOKIE)?.value;
    if (!uid || !UUID_RE.test(uid)) return null;
    return loadSessionUser(db, uid);
  }
  const u = await supabaseUser();
  if (!u) return null;
  const name = (u.user_metadata?.full_name as string | undefined) ?? u.email?.split("@")[0] ?? "user";
  await db.query("insert into profiles (id, display_name, email) values ($1, $2, $3) on conflict (id) do nothing", [u.id, name, u.email ?? null]);
  await bootstrapOwner(db, u.id, u.email ?? null);
  if (config.openAccess)
    await db.query(
      `insert into group_members (group_id, user_id, role)
       select g.id, $1, 'member' from groups g
        where not exists (select 1 from group_members where user_id = $1)
        order by g.created_at limit 1
       on conflict do nothing`,
      [u.id],
    );
  return loadSessionUser(db, u.id);
}

export async function requireUser(): Promise<SessionUser> {
  const u = await getSessionUser();
  if (!u) throw new AppError("UNAUTHENTICATED", 401);
  return u;
}

export type Member = SessionUser & { groupId: string; role: "owner" | "member" };

export async function requireMember(): Promise<Member> {
  const u = await requireUser();
  if (!u.groupId || !u.role) throw new AppError("NOT_A_MEMBER", 403);
  return u as Member;
}

export async function requireOwner(): Promise<Member> {
  const u = await requireMember();
  if (u.role !== "owner") throw new AppError("FORBIDDEN", 403);
  return u;
}

/** สำหรับหน้า admin: ไม่ใช่เจ้าของกลุ่ม → 404 (ไม่เปิดเผยว่ามีหน้านี้) */
export async function pageOwner(): Promise<Member> {
  const u = await getSessionUser();
  if (!u || u.role !== "owner" || !u.groupId) notFound();
  return u as Member;
}

/** สำหรับหน้าสมาชิก: ยังไม่ล็อกอิน → /login, ไม่อยู่ในกลุ่ม → 404 (ไม่โยน error ระหว่าง layout redirect) */
export async function pageMember(): Promise<Member> {
  const u = await getSessionUser();
  if (!u) redirect(config.mode === "supabase" && config.openAccess ? "/enter" : "/login");
  if (!u.groupId || !u.role) notFound();
  return u as Member;
}
