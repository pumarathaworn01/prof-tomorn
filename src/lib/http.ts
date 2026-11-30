import { NextResponse } from "next/server";
import type { ZodType } from "zod";
import { AppError, toAppError } from "./errors";

/** ห่อ Route Handler: แปลงข้อผิดพลาดเป็น JSON { error: CODE } พร้อม status ที่เหมาะสม */
export function api<A extends unknown[]>(fn: (...args: A) => Promise<unknown>) {
  return async (...args: A) => {
    try {
      const out = await fn(...args);
      if (out instanceof Response) return out;
      return NextResponse.json(out ?? { ok: true });
    } catch (e) {
      const err = toAppError(e);
      if (err.status >= 500) console.error("[api]", err.detail ?? e);
      return NextResponse.json({ error: err.code, detail: err.status < 500 ? err.detail : undefined }, { status: err.status });
    }
  };
}

export async function parseBody<T>(req: Request, schema: ZodType<T>): Promise<T> {
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    throw new AppError("BAD_JSON", 400);
  }
  const r = schema.safeParse(json);
  if (!r.success) throw new AppError("VALIDATION", 400, r.error.issues.slice(0, 5));
  return r.data;
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function assertUuid(id: string) {
  if (!UUID.test(id)) throw new AppError("NOT_FOUND", 404);
  return id;
}
