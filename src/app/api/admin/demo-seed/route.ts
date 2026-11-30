import { requireOwner } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { seedDemoContent } from "@/lib/demo/seed";
import { api } from "@/lib/http";

/** เพิ่มชุดสาธิต (ติดป้ายโจทย์ฝึก is_demo) ให้กลุ่มจริงบน Supabase — กดซ้ำไม่เพิ่มซ้ำ */
export const POST = api(async () => {
  const me = await requireOwner();
  return seedDemoContent(await getDb(), me.groupId, me.id);
});
