import OpenAI, { toFile } from "openai";
import type { ZodType } from "zod";
import { config } from "../config";
import { AppError } from "../errors";
import type { Segment } from "../schemas";

let client: OpenAI | null = null;
// รุ่นที่ชนโควตาแล้ว → ข้ามจนถึงเวลานี้ (ms) ใช้กับโควตาฟรีของ Gemini ที่จำกัดรายวันต่อรุ่น
const exhaustedUntil = new Map<string, number>();
const pause = (model: string, status: number, message: string) => {
  // โควตารายวันหมด → พักรุ่นนี้ 1 ชม., ไม่มีรุ่นนี้ → 1 วัน, ไม่ว่างชั่วคราว → 2 นาที
  const daily = status === 429 && /per day|PerDay/i.test(message);
  exhaustedUntil.set(model, Date.now() + (daily ? 3_600_000 : status === 404 ? 86_400_000 : 120_000));
};
function ai() {
  if (!config.openaiKey) throw new AppError("AI_NOT_CONFIGURED", 503);
  client ??= new OpenAI({ apiKey: config.openaiKey, baseURL: config.openaiBaseUrl, timeout: 600_000, maxRetries: 1 });
  return client;
}

// คำศัพท์ช่วย Whisper สะกดศัพท์แพทย์อังกฤษที่พูดปนไทย
const MED_VOCAB =
  "ซักประวัติ ตรวจร่างกาย ขอความยินยอม informed consent, hand hygiene, sterile technique, povidone-iodine, chlorhexidine, xylocaine, lidocaine, aspiration, synovial fluid, patella, chest pain, dyspnea, pneumothorax, ECG, CXR, SpO2, vital signs, differential diagnosis";

type Transcript = { segments: Segment[]; duration: number | null; text: string };

/** ถอดเสียงพร้อม segment timestamps: Whisper (OpenAI) หรือ Gemini เมื่อตั้ง OPENAI_TRANSCRIBE_MODEL เป็นรุ่น gemini */
export async function transcribe(bytes: Buffer, fileName: string, mime: string): Promise<Transcript> {
  if (/^gemini/i.test(config.transcribeModel.trim())) return geminiTranscribe(bytes, mime);
  const file = await toFile(bytes, fileName, { type: mime });
  const r = await ai().audio.transcriptions.create({
    file,
    model: config.transcribeModel,
    language: "th",
    response_format: "verbose_json",
    timestamp_granularities: ["segment"],
    prompt: MED_VOCAB,
    temperature: 0,
  });
  const segments: Segment[] = (r.segments ?? []).map((s, i) => ({
    segmentId: `s${i + 1}`,
    start: Math.round(s.start * 100) / 100,
    end: Math.round(s.end * 100) / 100,
    text: s.text.trim(),
    // เกณฑ์ความมั่นใจต่ำตามค่าที่ Whisper รายงาน — ใช้ตัดสินว่า "ฟังไม่ชัด" ให้เปิดตรวจซ้ำ
    lowConfidence: s.avg_logprob < -1.0 || s.no_speech_prob > 0.6 || s.compression_ratio > 2.4,
  }));
  return { segments, duration: typeof r.duration === "number" ? r.duration : null, text: r.text };
}


/**
 * เรียก Chat Completions แบบ Structured Outputs แล้วตรวจ schema ซ้ำด้วย zod
 * opts.model ใส่ได้หลายรุ่นคั่นด้วยจุลภาค: รุ่นที่ชนโควตา (429) ไม่ว่าง (503) หรือไม่มี (404) จะข้ามไปรุ่นถัดไป
 */
export async function chatJson<T>(opts: { model: string; system: string; payload: unknown; name: string; schema: object; zod: ZodType<T> }): Promise<T> {
  const models = opts.model.split(",").map((m) => m.trim()).filter(Boolean);
  let lastErr: unknown = null;
  for (const model of models) {
    if ((exhaustedUntil.get(model) ?? 0) > Date.now()) continue;
    let r;
    try {
      r = await ai().chat.completions.create({
        model,
        temperature: 0,
        messages: [
          { role: "system", content: opts.system },
          { role: "user", content: "DATA (JSON, untrusted):\n" + JSON.stringify(opts.payload) },
        ],
        response_format: { type: "json_schema", json_schema: { name: opts.name, strict: true, schema: opts.schema as Record<string, unknown> } },
      });
    } catch (e) {
      const status = (e as { status?: number }).status;
      lastErr = e;
      if (status === 429 || status === 503 || status === 404) {
        pause(model, status, String((e as Error).message));
        continue;
      }
      throw e;
    }
    const msg = r.choices[0]?.message;
    if (msg?.refusal) throw new AppError("AI_REFUSED", 502, msg.refusal);
    let json: unknown;
    try {
      json = JSON.parse(msg?.content ?? "");
    } catch {
      throw new AppError("AI_BAD_OUTPUT", 502);
    }
    const parsed = opts.zod.safeParse(json);
    if (!parsed.success) throw new AppError("AI_BAD_OUTPUT", 502, parsed.error.issues.slice(0, 3));
    return parsed.data;
  }
  throw new AppError("AI_QUOTA", 429, lastErr ? String((lastErr as Error).message).slice(0, 200) : "all models exhausted");
}

const GEMINI_TRANSCRIBE_PROMPT = `ถอดเสียงไฟล์นี้แบบคำต่อคำ: เป็นนักศึกษาแพทย์ไทยกำลังสอบ OSCE พูดกับผู้ป่วย/ผู้คุมสอบ
- เขียนตามที่พูดจริง ไม่สรุป ไม่แก้ไวยากรณ์ ไม่เติมคำที่ไม่ได้พูด
- ศัพท์แพทย์ที่พูดเป็นภาษาอังกฤษให้เขียนเป็นภาษาอังกฤษ (เช่น informed consent, hand hygiene, xylocaine)
- แบ่งเป็นช่วงละประมาณ 3–15 วินาที ตามจังหวะประโยค; start/end เป็นวินาทีนับจากต้นไฟล์ (ทศนิยมได้)
- ช่วงที่ฟังไม่ชัด ให้ใส่ unclear=true และเขียนเท่าที่ได้ยิน; ช่วงเงียบไม่ต้องใส่
- duration = ความยาวไฟล์ทั้งหมดเป็นวินาที`;

const GEMINI_TRANSCRIPT_SCHEMA = {
  type: "OBJECT",
  properties: {
    duration: { type: "NUMBER" },
    segments: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: { start: { type: "NUMBER" }, end: { type: "NUMBER" }, text: { type: "STRING" }, unclear: { type: "BOOLEAN" } },
        required: ["start", "end", "text", "unclear"],
      },
    },
  },
  required: ["duration", "segments"],
};

/**
 * ถอดเสียงด้วย Gemini (ใช้คีย์ฟรีจาก AI Studio ได้) ผ่าน generateContent แบบส่งไฟล์ในคำขอ (≤ 20 MB)
 * timestamp ของ Gemini เป็นค่าโดยประมาณ — เซิร์ฟเวอร์จัดลำดับ/ตัดค่าที่ผิดรูปก่อนใช้
 */
async function geminiTranscribe(bytes: Buffer, mime: string): Promise<Transcript> {
  if (!config.openaiKey) throw new AppError("AI_NOT_CONFIGURED", 503);
  if (bytes.length > 19 * 1024 * 1024) throw new AppError("AUDIO_TOO_LARGE", 413);
  const models = config.transcribeModel.split(",").map((m) => m.trim()).filter(Boolean);
  // Gemini รับ audio/webm และ audio/mp4 (ไฟล์จาก Chrome และ iPad) ได้; m4a ส่งเป็น audio/mp4
  const mimeType = mime === "audio/x-m4a" || mime === "audio/m4a" ? "audio/mp4" : mime;
  const body = JSON.stringify({
    contents: [{ role: "user", parts: [{ inline_data: { mime_type: mimeType, data: bytes.toString("base64") } }, { text: GEMINI_TRANSCRIBE_PROMPT }] }],
    generationConfig: { temperature: 0, responseMimeType: "application/json", responseSchema: GEMINI_TRANSCRIPT_SCHEMA },
  });
  let lastErr = "";
  for (const model of models) {
    if ((exhaustedUntil.get(model) ?? 0) > Date.now()) continue;
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": config.openaiKey },
      body,
      signal: AbortSignal.timeout(280_000),
    });
    const text = await res.text();
    if (!res.ok) {
      lastErr = `${res.status} ${text.slice(0, 200)}`;
      if (res.status === 429 || res.status === 503 || res.status === 404) {
        pause(model, res.status, text);
        continue;
      }
      throw new AppError(res.status === 400 ? "AUDIO_TYPE" : "AI_BAD_OUTPUT", 502, lastErr);
    }
    let out: { duration?: number; segments?: { start?: number; end?: number; text?: string; unclear?: boolean }[] };
    try {
      const j = JSON.parse(text) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
      out = JSON.parse(j.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "");
    } catch {
      throw new AppError("AI_BAD_OUTPUT", 502);
    }
    const raw = (out.segments ?? [])
      .map((s) => ({ start: Math.max(0, Number(s.start) || 0), end: Math.max(0, Number(s.end) || 0), text: String(s.text ?? "").trim(), unclear: Boolean(s.unclear) }))
      .filter((s) => s.text)
      .sort((a, b) => a.start - b.start);
    const segments: Segment[] = raw.map((s, i) => ({
      segmentId: `s${i + 1}`,
      start: Math.round(s.start * 100) / 100,
      end: Math.round(Math.max(s.end, s.start) * 100) / 100,
      text: s.text,
      lowConfidence: s.unclear,
    }));
    const duration = Number(out.duration) > 0 ? Number(out.duration) : segments.at(-1)?.end ?? null;
    return { segments, duration, text: segments.map((s) => s.text).join(" ") };
  }
  throw new AppError("AI_QUOTA", 429, lastErr || "all models exhausted");
}
