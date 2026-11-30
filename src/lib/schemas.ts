import { z } from "zod";

export const WARDS = ["med", "sx", "obgyn", "ped", "ortho", "psych", "er", "eye_ent"] as const;
export type Ward = (typeof WARDS)[number];

export const SOURCE_TYPES = ["nl3_real", "nl3_recall", "camp", "mock", "tutor_sheet", "textbook", "other", "unknown"] as const;
export type SourceType = (typeof SOURCE_TYPES)[number];
/** แหล่งที่นับความถี่ได้ (เมื่อผู้ดูแลยืนยันรอบแล้วเท่านั้น) */
export const COUNTABLE_SOURCES: SourceType[] = ["nl3_real", "nl3_recall"];

const yearBe = z.number().int().min(2540).max(2700).nullable();
const roundNo = z.number().int().min(1).max(4).nullable();

export const rubricItemSchema = z.object({
  code: z.string().trim().min(1).max(20).regex(/^[A-Za-z0-9_.-]+$/),
  part_no: z.number().int().min(1).nullable(),
  text: z.string().trim().min(1).max(2000),
  text_en: z.string().trim().max(2000).nullable().optional(),
  allowed_scores: z.array(z.number().min(0).max(100)).min(1).max(10),
  key_points: z.array(z.string().trim().min(1).max(300)).max(30).default([]),
  origin: z.enum(["source", "admin", "ai_draft"]),
  source_ref: z.string().max(300).nullable().optional(),
});

export const meqPartSchema = z.object({
  part_no: z.number().int().min(1),
  reveal_text: z.string().max(8000).nullable(),
  reveal_text_en: z.string().max(8000).nullable().optional(),
  question: z.string().trim().min(1).max(4000),
  question_en: z.string().max(4000).nullable().optional(),
});

export const sourceSchema = z.object({
  file_name: z.string().trim().min(1).max(300),
  source_url: z.string().url().max(1000).nullable().optional(),
  drive_file_id: z.string().max(200).nullable().optional(),
  source_type: z.enum(SOURCE_TYPES),
  year_be: yearBe,
  round_no: roundNo,
  page_from: z.number().int().min(1).nullable(),
  page_to: z.number().int().min(1).nullable(),
  quote: z.string().max(2000).nullable(),
  evidence_note: z.string().max(1000).nullable().optional(),
});

export const examDraftSchema = z
  .object({
    format: z.enum(["OSCE", "MEQ"]),
    ward: z.enum(WARDS),
    title: z.string().trim().min(1).max(300),
    title_en: z.string().max(300).nullable().optional(),
    station_kind: z.enum(["history", "procedure", "counselling", "mixed"]).nullable(),
    default_minutes: z.number().int().min(1).max(120),
    topic: z.object({
      key: z.string().trim().min(1).max(80).regex(/^[a-z0-9][a-z0-9-]*$/),
      name_th: z.string().trim().min(1).max(200),
      name_en: z.string().max(200).nullable().optional(),
      synonyms: z.array(z.string().trim().min(1).max(100)).max(30).default([]),
    }),
    stem: z.string().trim().min(1).max(12000),
    stem_en: z.string().max(12000).nullable().optional(),
    pass_score: z.number().min(0).nullable(),
    pass_score_origin: z.enum(["source", "admin"]).nullable(),
    parts: z.array(meqPartSchema).max(20).default([]),
    items: z.array(rubricItemSchema).max(200),
    order_rules: z
      .array(z.object({ before_code: z.string(), after_code: z.string(), rule_text: z.string().min(1).max(500) }))
      .max(50)
      .default([]),
    sources: z.array(sourceSchema).max(50).default([]),
  })
  .superRefine((d, ctx) => {
    const codes = new Set<string>();
    for (const it of d.items) {
      if (codes.has(it.code)) ctx.addIssue({ code: "custom", message: `duplicate code ${it.code}` });
      codes.add(it.code);
      if (d.format === "MEQ" && it.part_no == null) ctx.addIssue({ code: "custom", message: `MEQ item ${it.code} needs part_no` });
    }
    for (const r of d.order_rules) {
      if (!codes.has(r.before_code) || !codes.has(r.after_code))
        ctx.addIssue({ code: "custom", message: `order rule references unknown code` });
    }
    if (d.format === "MEQ") {
      const nos = d.parts.map((p) => p.part_no).sort((a, b) => a - b);
      if (nos.length === 0) ctx.addIssue({ code: "custom", message: "MEQ needs parts" });
      nos.forEach((n, i) => n !== i + 1 && ctx.addIssue({ code: "custom", message: "parts must be numbered 1..n" }));
      for (const it of d.items)
        if (it.part_no != null && !nos.includes(it.part_no))
          ctx.addIssue({ code: "custom", message: `item ${it.code} refers to missing part` });
    }
  });

export type ExamDraft = z.infer<typeof examDraftSchema>;
export type RubricItemInput = z.infer<typeof rubricItemSchema>;

/** segment ของ transcript ที่ส่งให้ AI และเก็บในผลตรวจ */
export type Segment = {
  segmentId: string;
  start: number;
  end: number;
  text: string;
  /** true เมื่อ Whisper มั่นใจต่ำ (avg_logprob ต่ำ หรือ no_speech_prob สูง) */
  lowConfidence?: boolean;
};

/** not_opened / blank ใช้กับ MEQ: พาร์ทที่ยังไปไม่ถึง vs เปิดแล้วแต่ส่งว่าง */
export type ItemStatus = "met" | "partial" | "not_mentioned" | "unclear" | "not_opened" | "blank";

export type GradedItem = {
  code: string;
  part_no: number | null;
  status: ItemStatus;
  score: number | null; // null = รอตรวจ (unclear)
  max: number;
  allowed: number[];
  reason: string;
  quotes: { text: string; segmentId?: string; start?: number; end?: number }[];
  missing: string[];
  /** true เมื่อ AI ตอบมาไม่ผ่านการตรวจหลักฐาน (เช่น quote ไม่พบใน transcript) แล้วเซิร์ฟเวอร์ปรับเป็น unclear */
  downgraded?: boolean;
  firstAt?: number | null;
  lastAt?: number | null;
};

export type SequenceCheck = {
  before_code: string;
  after_code: string;
  rule_text: string;
  result: "ok" | "violated" | "missing" | "indeterminate";
  beforeAt: number | null;
  afterAt: number | null;
};

export type ActivityWindow = {
  activity: "history" | "explain_procedure" | "procedure" | "counselling" | "other";
  start: number;
  end: number;
  segmentIds: string[];
};

/**
 * แก้ข้อผิดพลาดเชิงรูปแบบที่ AI ทำบ่อยก่อนตรวจ schema (ไม่เปลี่ยนเนื้อหาโจทย์หรือเกณฑ์)
 * - เวลาสอบ 0/ไม่ระบุ → 10 นาที (OSCE) หรือ 30 นาที (MEQ)
 * - เลขพาร์ท MEQ ไม่เรียง/เว้น/ซ้ำ → เรียงใหม่เป็น 1..n และแก้ part_no ของเกณฑ์ตาม
 * - รหัสเกณฑ์ยาวเกิน 20 ตัวหรือมีอักขระต้องห้าม → ตัด/แทนที่ แล้วกันรหัสซ้ำ
 */
export function normalizeDraft(input: unknown): unknown {
  if (!input || typeof input !== "object") return input;
  const d = structuredClone(input) as Record<string, unknown> & { parts?: { part_no?: unknown }[]; items?: Record<string, unknown>[]; order_rules?: Record<string, unknown>[]; sources?: unknown[] };
  const mins = Number(d.default_minutes);
  if (!Number.isFinite(mins) || mins < 1) d.default_minutes = d.format === "MEQ" ? 30 : 10;
  else if (mins > 120) d.default_minutes = 120;
  else d.default_minutes = Math.round(mins);

  if (Array.isArray(d.parts) && d.parts.length) {
    const order = d.parts.map((p, i) => ({ p, i, n: Number(p.part_no) })).sort((a, b) => (Number.isFinite(a.n) ? a.n : 1e9) - (Number.isFinite(b.n) ? b.n : 1e9) || a.i - b.i);
    const map = new Map<number, number>();
    order.forEach((o, k) => { if (Number.isFinite(o.n) && !map.has(o.n)) map.set(o.n, k + 1); o.p.part_no = k + 1; });
    d.parts = order.map((o) => o.p);
    for (const it of d.items ?? []) {
      const n = Number(it.part_no);
      if (it.part_no != null && map.has(n)) it.part_no = map.get(n);
    }
  }

  if (Array.isArray(d.items)) {
    const used = new Set<string>();
    const rename = new Map<string, string>();
    for (const it of d.items) {
      const orig = String(it.code ?? "");
      let c = orig.replace(/[^A-Za-z0-9_.-]/g, "_").slice(0, 20) || "item";
      for (let k = 2; used.has(c); k++) c = c.slice(0, 20 - String(k).length - 1) + "_" + k;
      used.add(c);
      if (c !== orig) rename.set(orig, c);
      it.code = c;
    }
    for (const r of d.order_rules ?? []) {
      if (rename.has(String(r.before_code))) r.before_code = rename.get(String(r.before_code));
      if (rename.has(String(r.after_code))) r.after_code = rename.get(String(r.after_code));
    }
    // AI บางครั้งอ้างรหัสข้อที่ไม่มีจริงในกฎลำดับ → ตัดกฎนั้นทิ้ง (เป็นแค่ข้อเสริม ไม่กระทบเกณฑ์หลัก)
    if (Array.isArray(d.order_rules))
      d.order_rules = d.order_rules.filter((r) => used.has(String(r.before_code)) && used.has(String(r.after_code)) && r.before_code !== r.after_code);
  }
  // AI บางครั้งให้ปี ค.ศ. (เช่น 2021) → แปลงเป็น พ.ศ.; ปีที่ยังผิดรูปให้เป็น "ไม่ระบุปี"
  for (const s of (d.sources ?? []) as Record<string, unknown>[]) {
    if (s.year_be == null) continue;
    let y = Number(s.year_be);
    if (y >= 1990 && y <= 2100) y += 543;
    s.year_be = Number.isInteger(y) && y >= 2540 && y <= 2700 ? y : null;
  }
  return d;
}
