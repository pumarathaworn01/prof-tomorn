"use client";

import type { Dict } from "./i18n/dict";

export class ApiError extends Error {
  constructor(public code: string, public status: number, public detail?: unknown) {
    super(code);
  }
}

/** เรียก Route Handler แล้วแปลงข้อผิดพลาดเป็นรหัส (แปลเป็นข้อความด้วย errText) */
export async function apiFetch<T = unknown>(url: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const { json, ...rest } = init ?? {};
  let res: Response;
  try {
    res = await fetch(url, {
      ...rest,
      headers: json !== undefined ? { "content-type": "application/json", ...(rest.headers ?? {}) } : rest.headers,
      body: json !== undefined ? JSON.stringify(json) : rest.body,
      cache: "no-store",
    });
  } catch {
    throw new ApiError("NETWORK", 0);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.error ?? "INTERNAL", res.status, data.detail);
  return data as T;
}

export function errText(t: Dict, e: unknown) {
  const code = e instanceof ApiError ? e.code : "INTERNAL";
  return (t.errors as Record<string, string>)[code] ?? `${t.common.error} (${code})`;
}

export function fmtClock(totalSeconds: number) {
  const s = Math.max(0, Math.floor(totalSeconds));
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

export function uuid() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

/** เวลาปัจจุบัน (ms) — ใช้เป็น seq ของร่างคำตอบ ให้ร่างใหม่กว่ามีค่ามากกว่าเสมอแม้มาจากแท็บอื่น */
export const nowMs = () => Date.now();
