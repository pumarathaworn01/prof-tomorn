import { requireMember } from "@/lib/auth";
import { config } from "@/lib/config";
import { getDb } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { api, assertUuid } from "@/lib/http";
import { syncOwnAttempt } from "@/lib/repo/attempts";
import { AUDIO_TYPES, audioPath, signedAudioUpload } from "@/lib/storage";

/**
 * ขอลิงก์อัปโหลดเสียงตรงเข้า Storage (เฉพาะโหมด Supabase)
 * โหมดสาธิตตอบ direct:false ให้เบราว์เซอร์ส่งไฟล์ผ่าน /audio แบบเดิม
 */
export const POST = api(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireMember();
  const id = assertUuid((await ctx.params).id);
  const a = await syncOwnAttempt(await getDb(), me.id, id);
  if (a.format !== "OSCE") throw new AppError("NOT_OSCE", 400);
  if (a.audio_path) throw new AppError("DUPLICATE", 409);
  if (config.mode !== "supabase") return { direct: false };
  const body = (await req.json().catch(() => ({}))) as { mime?: string };
  const ext = AUDIO_TYPES[String(body.mime ?? "").split(";")[0].toLowerCase()];
  if (!ext) throw new AppError("AUDIO_TYPE", 415);
  const path = audioPath(me.id, id, ext);
  return { direct: true, path, url: await signedAudioUpload(path) };
});
