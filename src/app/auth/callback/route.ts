import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { config } from "@/lib/config";

/** ปลายทางของลิงก์อีเมล Supabase: แลก code เป็น session แล้วกลับไปหน้าที่ต้องการ */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const next = url.searchParams.get("next") ?? "/";
  const safeNext = next.startsWith("/") && !next.startsWith("//") ? next : "/";
  if (config.mode === "supabase" && code) {
    const { createServerClient } = await import("@supabase/ssr");
    const store = await cookies();
    const sb = createServerClient(config.supabaseUrl, config.supabaseAnonKey, {
      cookies: { getAll: () => store.getAll(), setAll: (l) => l.forEach(({ name, value, options }) => store.set(name, value, options)) },
    });
    await sb.auth.exchangeCodeForSession(code);
  }
  return NextResponse.redirect(new URL(safeNext, url.origin));
}
