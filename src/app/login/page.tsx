import { LoginClient } from "@/components/login-client";
import { config } from "@/lib/config";
import { getDb } from "@/lib/db";
import { DEMO_USERS } from "@/lib/demo/seed";

export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  // อนุญาตเฉพาะ path ภายในแอป (กัน open redirect)
  const safeNext = next && next.startsWith("/") && !next.startsWith("//") ? next : "/";
  if (config.mode === "demo") {
    await getDb(); // สร้างฐานข้อมูลสาธิตครั้งแรก
    return <LoginClient mode="demo" next={safeNext} demoUsers={DEMO_USERS.map((u) => ({ id: u.id, name: u.name, role: u.role }))} />;
  }
  return <LoginClient mode="supabase" next={safeNext} supabaseUrl={config.supabaseUrl} supabaseAnonKey={config.supabaseAnonKey} />;
}
