import { redirect } from "next/navigation";
import { EnterClient } from "@/components/enter-client";
import { getSessionUser } from "@/lib/auth";
import { config } from "@/lib/config";

export const dynamic = "force-dynamic";

/** ลิงก์กลาง (OPEN_ACCESS=1): เปิดเว็บแล้วเข้าได้ทันที ไม่ต้องล็อกอิน */
export default async function EnterPage() {
  if (config.mode !== "supabase" || !config.openAccess) redirect("/login");
  if (await getSessionUser()) redirect("/");
  return <EnterClient supabaseUrl={config.supabaseUrl} supabaseAnonKey={config.supabaseAnonKey} />;
}
