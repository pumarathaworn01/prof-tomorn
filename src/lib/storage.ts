import fs from "node:fs/promises";
import path from "node:path";
import { config } from "./config";
import { AppError } from "./errors";

const BUCKET = "attempt-audio";

async function supa() {
  const { createClient } = await import("@supabase/supabase-js");
  return createClient(config.supabaseUrl, config.supabaseServiceKey, { auth: { persistSession: false } });
}

/** path ภายใน bucket: {user_id}/{attempt_id}.{ext} — ตรงกับ policy ใน 0004_storage.sql */
export const audioPath = (userId: string, attemptId: string, ext: string) => `${userId}/${attemptId}.${ext}`;

function demoFile(p: string) {
  // กัน path traversal: path ต้องอยู่ใต้โฟลเดอร์เสียงเท่านั้น
  const root = path.resolve(config.demoAudioDir);
  const full = path.resolve(root, p);
  if (!full.startsWith(root + path.sep)) throw new AppError("FORBIDDEN", 403);
  return full;
}

export async function putAudio(p: string, bytes: Buffer, contentType: string) {
  if (config.mode === "demo") {
    const f = demoFile(p);
    await fs.mkdir(path.dirname(f), { recursive: true });
    await fs.writeFile(f, bytes);
    return;
  }
  const { error } = await (await supa()).storage.from(BUCKET).upload(p, bytes, { contentType, upsert: true });
  if (error) throw new AppError("STORAGE_FAILED", 502, error.message);
}

export async function getAudio(p: string): Promise<Buffer> {
  if (config.mode === "demo") return fs.readFile(demoFile(p));
  const { data, error } = await (await supa()).storage.from(BUCKET).download(p);
  if (error || !data) throw new AppError("STORAGE_FAILED", 502, error?.message);
  return Buffer.from(await data.arrayBuffer());
}

export async function removeAudio(p: string) {
  if (config.mode === "demo") return fs.rm(demoFile(p), { force: true });
  await (await supa()).storage.from(BUCKET).remove([p]);
}

export const AUDIO_TYPES: Record<string, string> = {
  "audio/webm": "webm",
  "audio/ogg": "ogg",
  "audio/mp4": "m4a",
  "audio/x-m4a": "m4a",
  "audio/m4a": "m4a",
  "audio/aac": "m4a",
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/wave": "wav",
};

/**
 * ลิงก์อัปโหลดตรงเข้า Supabase Storage (ใช้ได้ครั้งเดียว อายุ 2 ชม.)
 * เบราว์เซอร์ส่งไฟล์เข้า Storage เอง ไม่ผ่าน Route Handler — เลี่ยงขีดจำกัด body 4.5 MB ของ Vercel
 */
export async function signedAudioUpload(p: string): Promise<string> {
  const { data, error } = await (await supa()).storage.from(BUCKET).createSignedUploadUrl(p, { upsert: true });
  if (error || !data) throw new AppError("STORAGE_FAILED", 502, error?.message);
  return data.signedUrl;
}

/** ขนาดไฟล์ใน Storage (null = ไม่มีไฟล์) — ใช้ยืนยันว่าเบราว์เซอร์อัปโหลดสำเร็จจริงก่อนส่ง attempt */
export async function storedAudioSize(p: string): Promise<number | null> {
  const dir = p.slice(0, p.lastIndexOf("/"));
  const name = p.slice(p.lastIndexOf("/") + 1);
  const { data, error } = await (await supa()).storage.from(BUCKET).list(dir, { search: name, limit: 10 });
  if (error) throw new AppError("STORAGE_FAILED", 502, error.message);
  const f = data?.find((x) => x.name === name);
  return f ? Number((f.metadata as { size?: number } | null)?.size ?? 0) : null;
}
