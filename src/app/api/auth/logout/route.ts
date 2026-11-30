import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { DEMO_COOKIE } from "@/lib/auth";
import { config } from "@/lib/config";

export async function POST(req: Request) {
  const store = await cookies();
  store.delete(DEMO_COOKIE);
  if (config.mode === "supabase") {
    const { createServerClient } = await import("@supabase/ssr");
    const sb = createServerClient(config.supabaseUrl, config.supabaseAnonKey, {
      cookies: { getAll: () => store.getAll(), setAll: (l) => l.forEach(({ name, value, options }) => store.set(name, value, options)) },
    });
    await sb.auth.signOut();
  }
  return NextResponse.redirect(new URL("/login", req.url), { status: 303 });
}
