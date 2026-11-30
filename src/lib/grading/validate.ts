import { z } from "zod";
import type { GradedItem, Segment } from "../schemas";
import { locateQuote, maxOf, minOf, quoteInText } from "./evidence";

export type RubricItemLite = { code: string; part_no: number | null; text: string; allowed_scores: number[] };

// ---------- OSCE ----------
export const osceAiSchema = z.object({
  items: z.array(
    z.object({
      code: z.string(),
      status: z.enum(["met", "partial", "not_mentioned", "unclear"]),
      score: z.number().nullable(),
      reason: z.string(),
      quotes: z.array(z.object({ text: z.string(), segmentIds: z.array(z.string()) })),
      missing: z.array(z.string()),
    }),
  ),
  activity_windows: z.array(z.object({ activity: z.string(), segmentIds: z.array(z.string()) })),
  summary: z.string(),
});
export type OsceAiOutput = z.infer<typeof osceAiSchema>;

export type ValidatedOsceItem = GradedItem & { firstSegmentId: string | null };

/**
 * ตรวจผลจาก AI ทีละเกณฑ์ ไม่เชื่อ AI โดยตรง:
 * - รหัสเกณฑ์ต้องมีใน Rubric ที่อนุมัติ (รหัสแปลกปลอมถูกทิ้ง)
 * - met/partial ต้องมีคำพูดอ้างอิงที่พบใน transcript จริง ไม่งั้นปรับเป็น unclear (รอตรวจ)
 * - คะแนนต้องเป็นระดับที่ Rubric อนุญาต และสอดคล้องกับสถานะ
 * - หลักฐานจาก segment ที่ Whisper มั่นใจต่ำทั้งหมด → unclear ให้เปิดฟังซ้ำ
 */
export function validateOsce(ai: OsceAiOutput, rubric: RubricItemLite[], segments: Segment[]): ValidatedOsceItem[] {
  const byCode = new Map<string, OsceAiOutput["items"][number]>();
  for (const it of ai.items) if (!byCode.has(it.code)) byCode.set(it.code, it);

  return rubric.map((r) => {
    const max = maxOf(r.allowed_scores);
    const min = minOf(r.allowed_scores);
    const base = { code: r.code, part_no: null, max, allowed: r.allowed_scores, missing: [] as string[] };
    const got = byCode.get(r.code);
    if (!got) {
      return { ...base, status: "unclear", score: null, reason: "AI ไม่ได้ประเมินเกณฑ์นี้ — รอตรวจ", quotes: [], downgraded: true, firstAt: null, lastAt: null, firstSegmentId: null };
    }

    const quotes: GradedItem["quotes"] = [];
    let first: Segment | null = null;
    let last: Segment | null = null;
    let allLowConf = true;
    for (const q of got.quotes) {
      const hit = locateQuote(q.text, segments, q.segmentIds);
      if (!hit) continue;
      quotes.push({ text: q.text, segmentId: hit[0].segmentId, start: hit[0].start, end: hit[hit.length - 1].end });
      if (!first || hit[0].start < first.start) first = hit[0];
      if (!last || hit[hit.length - 1].end > last.end) last = hit[hit.length - 1];
      if (hit.some((s) => !s.lowConfidence)) allLowConf = false;
    }
    const times = { firstAt: first?.start ?? null, lastAt: last?.end ?? null, firstSegmentId: first?.segmentId ?? null };
    const missing = got.missing.slice(0, 10);

    if (got.status === "unclear") {
      return { ...base, status: "unclear", score: null, reason: got.reason, quotes, missing, ...times };
    }
    if (got.status === "not_mentioned") {
      return { ...base, status: "not_mentioned", score: min, reason: got.reason, quotes: [], missing, ...times, firstAt: null, lastAt: null, firstSegmentId: null };
    }
    // met / partial
    const downgrade = (why: string): ValidatedOsceItem => ({ ...base, status: "unclear", score: null, reason: `${got.reason} (${why})`, quotes, missing, downgraded: true, ...times });
    if (!quotes.length) return downgrade("ไม่พบคำพูดอ้างอิงใน transcript");
    if (allLowConf) return { ...base, status: "unclear", score: null, reason: `${got.reason} (เสียงช่วงนี้ฟังไม่ชัด)`, quotes, missing, ...times };
    if (got.score === null || !r.allowed_scores.includes(got.score)) return downgrade("คะแนนไม่อยู่ในระดับที่ Rubric อนุญาต");
    if (got.status === "met" && got.score !== max) return downgrade("สถานะครบแต่คะแนนไม่เต็ม");
    if (got.status === "partial" && (got.score === max || got.score === min)) return downgrade("Rubric ไม่มีระดับบางส่วนที่ตรงกัน");
    return { ...base, status: got.status, score: got.score, reason: got.reason, quotes, missing, ...times };
  });
}

// ---------- MEQ ----------
export const meqAiSchema = z.object({
  items: z.array(
    z.object({
      code: z.string(),
      status: z.enum(["met", "partial", "not_mentioned", "unclear"]),
      score: z.number().nullable(),
      reason: z.string(),
      evidence: z.array(z.string()),
      errors: z.array(z.string()),
      missing: z.array(z.string()),
    }),
  ),
  common_pitfalls: z.array(z.string()),
  summary: z.string(),
});
export type MeqAiOutput = z.infer<typeof meqAiSchema>;

export type MeqPartAnswer = { part_no: number; opened: boolean; answer: string };

/** สถานะคำตอบรายพาร์ท: ยังไม่เปิด / เปิดแล้วส่งว่าง / มีคำตอบ */
export function partAnswerState(p: MeqPartAnswer): "not_opened" | "blank" | "answered" {
  if (!p.opened) return "not_opened";
  return p.answer.trim() ? "answered" : "blank";
}

/** ให้ 0 คะแนนกับพาร์ทที่ไม่ได้เปิด/ส่งว่างโดยไม่ต้องถาม AI และตรวจผล AI ของพาร์ทที่มีคำตอบ */
export function validateMeq(ai: MeqAiOutput | null, rubric: RubricItemLite[], answers: MeqPartAnswer[]): GradedItem[] {
  const ans = new Map(answers.map((a) => [a.part_no, a]));
  const byCode = new Map<string, MeqAiOutput["items"][number]>();
  for (const it of ai?.items ?? []) if (!byCode.has(it.code)) byCode.set(it.code, it);

  return rubric.map((r) => {
    const max = maxOf(r.allowed_scores);
    const min = minOf(r.allowed_scores);
    const a = ans.get(r.part_no ?? -1) ?? { part_no: r.part_no ?? 0, opened: false, answer: "" };
    const state = partAnswerState(a);
    const base = { code: r.code, part_no: r.part_no, max, allowed: r.allowed_scores, firstAt: null, lastAt: null };
    if (state === "not_opened") return { ...base, status: "not_opened", score: min, reason: "ยังไม่ได้เปิดพาร์ทนี้", quotes: [], missing: [] };
    if (state === "blank") return { ...base, status: "blank", score: min, reason: "เปิดพาร์ทแล้วแต่ส่งคำตอบว่าง", quotes: [], missing: [] };

    const got = byCode.get(r.code);
    if (!got) return { ...base, status: "unclear", score: null, reason: "AI ไม่ได้ประเมินเกณฑ์นี้ — รอตรวจ", quotes: [], missing: [], downgraded: true };
    const quotes = got.evidence.filter((q) => quoteInText(q, a.answer)).map((text) => ({ text }));
    const missing = [...got.missing, ...got.errors.map((e) => `⚠ ${e}`)].slice(0, 12);
    if (got.status === "unclear") return { ...base, status: "unclear", score: null, reason: got.reason, quotes, missing };
    if (got.status === "not_mentioned") return { ...base, status: "not_mentioned", score: min, reason: got.reason, quotes: [], missing };
    const downgrade = (why: string): GradedItem => ({ ...base, status: "unclear", score: null, reason: `${got.reason} (${why})`, quotes, missing, downgraded: true });
    if (!quotes.length) return downgrade("ไม่พบข้อความอ้างอิงในคำตอบ");
    if (got.score === null || !r.allowed_scores.includes(got.score)) return downgrade("คะแนนไม่อยู่ในระดับที่ Rubric อนุญาต");
    if (got.status === "met" && got.score !== max) return downgrade("สถานะครบแต่คะแนนไม่เต็ม");
    if (got.status === "partial" && (got.score === max || got.score === min)) return downgrade("Rubric ไม่มีระดับบางส่วนที่ตรงกัน");
    return { ...base, status: got.status, score: got.score, reason: got.reason, quotes, missing };
  });
}
