import type { Db } from "../db";
import { createExamFromDraft } from "../repo/exams";
import { DEMO_CHEST_PAIN, DEMO_DRAFTS } from "./content";

/** ผู้ใช้สาธิต (เฉพาะโหมดสาธิต): เจ้าของ 1 + เพื่อนในกลุ่ม 4 + คนนอกกลุ่ม 2 สำหรับทดสอบโควตา */
export const DEMO_USERS = [
  { id: "00000000-0000-4000-8000-000000000001", name: "อ.โทมร (เจ้าของกลุ่ม)", email: "owner@demo.local", role: "owner" },
  { id: "00000000-0000-4000-8000-000000000002", name: "แพรว", email: "praew@demo.local", role: "member" },
  { id: "00000000-0000-4000-8000-000000000003", name: "ต้น", email: "ton@demo.local", role: "member" },
  { id: "00000000-0000-4000-8000-000000000004", name: "มิ้นท์", email: "mint@demo.local", role: "member" },
  { id: "00000000-0000-4000-8000-000000000005", name: "บอส", email: "boss@demo.local", role: "member" },
  { id: "00000000-0000-4000-8000-000000000006", name: "เพื่อนคนที่ 5 (ยังไม่เข้ากลุ่ม)", email: "friend5@demo.local", role: null },
  { id: "00000000-0000-4000-8000-000000000007", name: "เพื่อนคนที่ 6 (ยังไม่เข้ากลุ่ม)", email: "friend6@demo.local", role: null },
] as const;

/** เพิ่มชุดสาธิตลงกลุ่ม (ใช้ได้ทั้งโหมดสาธิตและ Supabase จริงผ่านปุ่มในหน้าผู้ดูแล) — idempotent */
export async function seedDemoContent(db: Db, groupId: string, ownerId: string) {
  const has = await db.query("select 1 from exams where group_id = $1 and is_demo limit 1", [groupId]);
  if (has.length) return { added: 0 };
  for (const d of DEMO_DRAFTS) await createExamFromDraft(db, groupId, ownerId, d, { approve: true, isDemo: true });
  // Chest pain: Rubric ร่างจาก AI ยังไม่รับรอง → อยู่ในคิวตรวจของผู้ดูแล ใช้ตรวจไม่ได้จนกว่าจะอนุมัติ
  await createExamFromDraft(db, groupId, ownerId, DEMO_CHEST_PAIN, { approve: false, isDemo: true });
  return { added: DEMO_DRAFTS.length + 1 };
}

export async function ensureDemoData(db: Db) {
  const exists = await db.query("select 1 from groups limit 1");
  if (exists.length) return;
  const owner = DEMO_USERS[0];
  await db.tx(async (q) => {
    for (const u of DEMO_USERS) {
      await q.query("insert into auth.users (id, email) values ($1, $2) on conflict do nothing", [u.id, u.email]);
      await q.query("insert into profiles (id, display_name, email) values ($1, $2, $3) on conflict do nothing", [u.id, u.name, u.email]);
    }
    const g = await q.query<{ id: string }>("insert into groups (name, owner_id) values ($1, $2) returning id", ["Prof.Tomorn (สาธิต)", owner.id]);
    for (const u of DEMO_USERS) {
      if (u.role) await q.query("insert into group_members (group_id, user_id, role) values ($1, $2, $3)", [g[0].id, u.id, u.role]);
    }
    await seedDemoContent(q, g[0].id, owner.id);
  });
}
