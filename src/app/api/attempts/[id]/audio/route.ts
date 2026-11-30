import { requireMember } from "@/lib/auth";
import { config } from "@/lib/config";
import { getDb } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { api, assertUuid } from "@/lib/http";
import { attachAudio, getAttemptState, syncOwnAttempt } from "@/lib/repo/attempts";
import { AUDIO_TYPES, audioPath, getAudio, putAudio, storedAudioSize } from "@/lib/storage";

export const maxDuration = 120;

/** อัปโหลดเสียง OSCE แล้วส่ง attempt (ครั้งแรกเท่านั้นที่มีผล) */
export const POST = api(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireMember();
  const id = assertUuid((await ctx.params).id);
  const db = await getDb();
  const a = await syncOwnAttempt(db, me.id, id); // ตรวจเจ้าของก่อนรับไฟล์
  if (a.format !== "OSCE") throw new AppError("NOT_OSCE", 400);
  if (a.audio_path) return getAttemptState(db, me.id, id); // ส่งไปแล้ว: ไม่เขียนทับไฟล์เดิม

  // แบบที่ 1 (Supabase): เบราว์เซอร์อัปโหลดเข้า Storage เองแล้ว ส่งมาแค่ path — ตรวจว่า path เป็นของ attempt นี้และไฟล์มีอยู่จริง
  if ((req.headers.get("content-type") ?? "").includes("application/json")) {
    if (config.mode !== "supabase") throw new AppError("NO_AUDIO", 400);
    const b = (await req.json().catch(() => ({}))) as { path?: string; duration?: number; reason?: string };
    const ext = String(b.path ?? "").split(".").pop() ?? "";
    if (!Object.values(AUDIO_TYPES).includes(ext) || b.path !== audioPath(me.id, id, ext)) throw new AppError("FORBIDDEN", 403);
    const size = await storedAudioSize(b.path);
    if (!size) throw new AppError("NO_AUDIO", 400);
    if (size > config.maxAudioBytes) throw new AppError("AUDIO_TOO_LARGE", 413);
    const d = Number(b.duration);
    await attachAudio(db, me.id, id, b.path, Number.isFinite(d) && d > 0 && d < 7200 ? d : null, b.reason === "timeout" ? "timeout" : "user");
    return getAttemptState(db, me.id, id);
  }

  // แบบที่ 2 (โหมดสาธิต): ส่งไฟล์มาใน form
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) throw new AppError("NO_AUDIO", 400);
  if (file.size > config.maxAudioBytes) throw new AppError("AUDIO_TOO_LARGE", 413);
  const mime = (file.type || "").split(";")[0].toLowerCase();
  const ext = AUDIO_TYPES[mime] ?? (/\.(mp3|wav|m4a|webm|ogg)$/i.exec(file.name)?.[1]?.toLowerCase() ?? "");
  if (!ext) throw new AppError("AUDIO_TYPE", 415);
  const rawDur = Number(form.get("duration"));
  const duration = Number.isFinite(rawDur) && rawDur > 0 && rawDur < 7200 ? rawDur : null;
  const reason = form.get("reason") === "timeout" ? "timeout" : "user";

  const path = audioPath(me.id, id, ext);
  await putAudio(path, Buffer.from(await file.arrayBuffer()), mime || "application/octet-stream");
  await attachAudio(db, me.id, id, path, duration, reason);
  return getAttemptState(db, me.id, id);
});

/** เล่นเสียงของตัวเองเท่านั้น: attempt ของคนอื่นตอบ 404 */
export const GET = api(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireMember();
  const id = assertUuid((await ctx.params).id);
  const a = await syncOwnAttempt(await getDb(), me.id, id);
  if (!a.audio_path) throw new AppError("NO_AUDIO", 404);
  const bytes = await getAudio(a.audio_path);
  const ext = a.audio_path.split(".").pop() ?? "webm";
  const type = { m4a: "audio/mp4", mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg" }[ext] ?? "audio/webm";
  return new Response(new Uint8Array(bytes), { headers: { "content-type": type, "cache-control": "private, no-store", "content-length": String(bytes.length) } });
});
