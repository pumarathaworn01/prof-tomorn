import { cookies } from "next/headers";
import { z } from "zod";
import { DEMO_COOKIE } from "@/lib/auth";
import { config } from "@/lib/config";
import { getDb } from "@/lib/db";
import { DEMO_USERS } from "@/lib/demo/seed";
import { AppError } from "@/lib/errors";
import { api, parseBody } from "@/lib/http";

// ใช้ได้เฉพาะโหมดสาธิต — โหมด Supabase ตอบ 404 เสมอ
export const POST = api(async (req: Request) => {
  if (config.mode !== "demo") throw new AppError("NOT_FOUND", 404);
  const { userId } = await parseBody(req, z.object({ userId: z.string().uuid() }));
  if (!DEMO_USERS.some((u) => u.id === userId)) throw new AppError("NOT_FOUND", 404);
  await getDb();
  (await cookies()).set(DEMO_COOKIE, userId, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 30 });
  return { ok: true };
});
