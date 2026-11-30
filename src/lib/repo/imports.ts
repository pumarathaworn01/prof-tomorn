import { z } from "zod";
import { IMPORT_SCHEMA } from "../ai/json-schemas";
import { chatJson } from "../ai/openai";
import { IMPORT_ANALYST_PROMPT } from "../ai/prompts";
import { simulateImport } from "../ai/simulate";
import { aiEnabled, config } from "../config";
import type { Db } from "../db";
import { AppError, toAppError } from "../errors";
import { examDraftSchema, normalizeDraft, SOURCE_TYPES, WARDS, type ExamDraft } from "../schemas";
import { createExamFromDraft } from "./exams";

/** จำนวนหน้าต่อหนึ่งงานย่อยที่ส่งให้ AI (เอกสารใหญ่ถูกแบ่งเป็นหลายงานย่อย) */
// จำนวนหน้าต่องานย่อย 1 ครั้ง (ตั้งผ่าน IMPORT_CHUNK_PAGES): หน้ามากขึ้น = เรียก AI น้อยลง ประหยัดโควตา
// ใช้ตอนวางแผนงานย่อยของไฟล์ที่ยังไม่เคยแบ่งเท่านั้น ไฟล์ที่แบ่งไว้แล้วใช้ช่วงเดิม (idempotent)
export const CHUNK_PAGES = Math.max(1, Math.min(40, Number(process.env.IMPORT_CHUNK_PAGES) || 6));

export const importAiSchema = z.object({
  drafts: z.array(
    z.object({
      format: z.enum(["OSCE", "MEQ"]),
      ward: z.enum(WARDS),
      title: z.string(),
      title_en: z.string().nullable(),
      station_kind: z.enum(["history", "procedure", "counselling", "mixed"]).nullable(),
      default_minutes: z.number().int(),
      topic: z.object({ key: z.string(), name_th: z.string(), name_en: z.string().nullable(), synonyms: z.array(z.string()) }),
      stem: z.string(),
      pass_score: z.number().nullable(),
      pass_score_origin: z.enum(["source"]).nullable(),
      parts: z.array(z.object({ part_no: z.number().int(), reveal_text: z.string().nullable(), question: z.string() })),
      items: z.array(
        z.object({
          code: z.string(),
          part_no: z.number().int().nullable(),
          text: z.string(),
          allowed_scores: z.array(z.number()),
          key_points: z.array(z.string()),
          origin: z.enum(["source", "ai_draft"]),
          source_ref: z.string().nullable(),
        }),
      ),
      order_rules: z.array(z.object({ before_code: z.string(), after_code: z.string(), rule_text: z.string() })),
      sources: z.array(
        z.object({
          file_name: z.string(),
          source_type: z.enum(SOURCE_TYPES),
          year_be: z.number().int().nullable(),
          round_no: z.number().int().nullable(),
          page_from: z.number().int().nullable(),
          page_to: z.number().int().nullable(),
          quote: z.string().nullable(),
          evidence_note: z.string().nullable(),
        }),
      ),
    }),
  ),
  page_issues: z.array(z.object({ page_no: z.number().int(), issue: z.string() })),
});

export async function createJob(db: Db, groupId: string, ownerId: string, label: string | null) {
  const r = await db.query<{ id: string }>("insert into import_jobs (group_id, created_by, label) values ($1, $2, $3) returning id", [groupId, ownerId, label]);
  return r[0].id;
}

async function ownedJob(db: Db, groupId: string, jobId: string) {
  const r = await db.query<{ id: string }>("select id from import_jobs where id = $1 and group_id = $2", [jobId, groupId]);
  if (!r[0]) throw new AppError("NOT_FOUND", 404);
}

export async function ownedFile(db: Db, groupId: string, fileId: string) {
  const r = await db.query<{ id: string; job_id: string; file_name: string; source_url: string | null; drive_file_id: string | null; declared_source_type: string; page_count: number }>(
    "select id, job_id, file_name, source_url, drive_file_id, declared_source_type, page_count from import_files where id = $1 and group_id = $2",
    [fileId, groupId],
  );
  if (!r[0]) throw new AppError("NOT_FOUND", 404);
  return r[0];
}

/**
 * ลงทะเบียนไฟล์ด้วย sha256: ไฟล์เดิมในกลุ่มจะได้ record เดิมกลับไป (ไม่สร้างซ้ำ)
 * พร้อมรายการหน้าที่บันทึกแล้ว เพื่อให้ client ทำต่อเฉพาะหน้าที่ยังขาด
 */
export async function registerFile(
  db: Db,
  groupId: string,
  jobId: string,
  f: { file_name: string; sha256: string; page_count: number; source_url: string | null; drive_file_id: string | null; declared_source_type: string },
) {
  await ownedJob(db, groupId, jobId);
  const r = await db.query<{ id: string; job_id: string; inserted: boolean }>(
    `insert into import_files (job_id, group_id, file_name, sha256, page_count, source_url, drive_file_id, declared_source_type)
     values ($1, $2, $3, $4, $5, $6, $7, $8)
     on conflict (group_id, sha256) do update set page_count = greatest(import_files.page_count, excluded.page_count)
     returning id, job_id, (xmax = 0) as inserted`,
    [jobId, groupId, f.file_name, f.sha256, f.page_count, f.source_url, f.drive_file_id, f.declared_source_type],
  );
  const pages = await db.query<{ page_no: number; quality: string }>("select page_no, quality from import_pages where file_id = $1 order by page_no", [r[0].id]);
  return { fileId: r[0].id, jobId: r[0].job_id, duplicate: !r[0].inserted, donePages: pages };
}

export async function upsertPages(db: Db, groupId: string, fileId: string, pages: { page_no: number; text: string; method: string; quality: string; quality_score: number | null }[]) {
  await ownedFile(db, groupId, fileId);
  await db.tx(async (q) => {
    for (const p of pages) {
      await q.query(
        `insert into import_pages (file_id, page_no, text, method, quality, quality_score) values ($1, $2, $3, $4, $5, $6)
         on conflict (file_id, page_no) do update set text = excluded.text, method = excluded.method, quality = excluded.quality,
           quality_score = excluded.quality_score, updated_at = now()`,
        // PDF บางไฟล์มีอักขระ NUL ซึ่ง Postgres ไม่รับในข้อความ — ตัดออกก่อนบันทึก
        [fileId, p.page_no, p.text.replace(/\u0000/g, ""), p.method, p.quality, p.quality_score],
      );
    }
    const bad = await q.query<{ n: number }>("select count(*)::int as n from import_pages where file_id = $1 and quality in ('garbled', 'empty', 'ocr_failed')", [fileId]);
    await q.query("update import_files set status = case when $2 > 0 then 'needs_review' else 'extracted' end where id = $1 and status <> 'analyzed'", [fileId, bad[0].n]);
  });
}

/** วางแผนงานย่อยแบบ idempotent: ช่วงหน้าเดิมได้ chunk เดิม */
export async function planChunks(db: Db, groupId: string, fileId: string) {
  const f = await ownedFile(db, groupId, fileId);
  const maxPage = (await db.query<{ n: number | null }>("select max(page_no) as n from import_pages where file_id = $1", [fileId]))[0].n ?? 0;
  const total = Math.max(f.page_count, maxPage);
  // ไฟล์ที่เคยแบ่งงานย่อยแล้ว ใช้ช่วงเดิม — ไม่สร้างช่วงใหม่ที่ทับกันเมื่อเปลี่ยน CHUNK_PAGES
  const has = await db.query("select 1 from import_chunks where file_id = $1 limit 1", [fileId]);
  if (!has.length) for (let from = 1; from <= total; from += CHUNK_PAGES) {
    await db.query("insert into import_chunks (file_id, page_from, page_to) values ($1, $2, $3) on conflict do nothing", [fileId, from, Math.min(total, from + CHUNK_PAGES - 1)]);
  }
  return db.query<{ id: string; page_from: number; page_to: number; status: string; tries: number; error: string | null }>(
    "select id, page_from, page_to, status, tries, error from import_chunks where file_id = $1 order by page_from",
    [fileId],
  );
}

/**
 * วิเคราะห์งานย่อยหนึ่งชิ้นด้วย Import analyst
 * ลองใหม่ได้: ร่างที่ยังไม่อนุมัติของ chunk นี้ถูกเขียนทับตาม (chunk_id, draft_index) ไม่เกิดร่างซ้ำ
 */
export async function analyzeChunk(db: Db, groupId: string, chunkId: string) {
  const c = await db.query<{ id: string; file_id: string; page_from: number; page_to: number; job_id: string }>(
    `select c.id, c.file_id, c.page_from, c.page_to, f.job_id from import_chunks c join import_files f on f.id = c.file_id
      where c.id = $1 and f.group_id = $2`,
    [chunkId, groupId],
  );
  const chunk = c[0];
  if (!chunk) throw new AppError("NOT_FOUND", 404);
  const claim = await db.query("update import_chunks set status = 'running', tries = tries + 1, updated_at = now() where id = $1 and (status <> 'running' or updated_at < now() - interval '5 minutes') returning id", [chunkId]);
  if (!claim.length) throw new AppError("CHUNK_BUSY", 409);
  const file = await ownedFile(db, groupId, chunk.file_id);

  try {
    const pages = await db.query<{ page_no: number; text: string; quality: string }>(
      "select page_no, text, quality from import_pages where file_id = $1 and page_no between $2 and $3 order by page_no",
      [chunk.file_id, chunk.page_from, chunk.page_to],
    );
    const usable = pages.filter((p) => p.text.trim());
    const simulated = !aiEnabled();
    const out = !usable.length
      ? { drafts: [], page_issues: [] }
      : simulated
        ? simulateImport(file.file_name, usable)
        : await chatJson({
            model: config.importModel,
            system: IMPORT_ANALYST_PROMPT,
            payload: { file_name: file.file_name, declared_source_type: config.importSourceType ?? file.declared_source_type, pages: usable.map((p) => ({ page_no: p.page_no, quality: p.quality, text: p.text })) },
            name: "import_analysis",
            schema: IMPORT_SCHEMA,
            zod: importAiSchema,
          });

    await db.tx(async (q) => {
      for (const [i, d] of out.drafts.entries()) {
        // ข้อมูลแหล่งที่มา (ชื่อไฟล์ ลิงก์) มาจาก record ของไฟล์ ไม่ใช้ค่าที่ AI เขียน
        const draft = {
          ...d,
          stem_en: null,
          parts: d.parts,
          sources: (d.sources.length ? d.sources : [{ source_type: file.declared_source_type, year_be: null, round_no: null, page_from: chunk.page_from, page_to: chunk.page_to, quote: null, evidence_note: null }]).map((s) => ({
            ...s,
            file_name: file.file_name,
            source_url: file.source_url,
            drive_file_id: file.drive_file_id,
            // ประเภทแหล่งข้อมูลที่ผู้ดูแลระบุตอนอัปโหลดมีน้ำหนักกว่าการเดาของ AI ยกเว้นระบุว่า unknown
            // IMPORT_SOURCE_TYPE (เช่น nl3_real เมื่อเจ้าของยืนยันว่าทุกไฟล์เป็นข้อสอบเก่าจริง) มีน้ำหนักสูงสุด
            source_type: config.importSourceType ?? (file.declared_source_type !== "unknown" ? file.declared_source_type : s.source_type),
          })),
        };
        const fixed = normalizeDraft(draft) as typeof draft;
        const check = examDraftSchema.safeParse(fixed);
        const payload = { draft: fixed, errors: check.success ? [] : check.error.issues.slice(0, 8).map((x) => `${x.path.join(".")}: ${x.message}`) };
        await q.query(
          `insert into import_drafts (job_id, chunk_id, draft_index, payload, ai_model, is_simulated) values ($1, $2, $3, $4::jsonb, $5, $6)
           on conflict (chunk_id, draft_index) do update set payload = excluded.payload, ai_model = excluded.ai_model, is_simulated = excluded.is_simulated
           where import_drafts.status = 'pending'`,
          [chunk.job_id, chunkId, i, JSON.stringify(payload), simulated ? "simulated" : config.importModel, simulated],
        );
      }
      await q.query("delete from import_drafts where chunk_id = $1 and status = 'pending' and draft_index >= $2", [chunkId, out.drafts.length]);
      for (const issue of out.page_issues) {
        await q.query("update import_pages set quality = 'garbled' where file_id = $1 and page_no = $2 and quality = 'ok'", [chunk.file_id, issue.page_no]);
      }
      await q.query("update import_chunks set status = 'done', error = null, updated_at = now() where id = $1", [chunkId]);
      const left = await q.query("select 1 from import_chunks where file_id = $1 and status <> 'done'", [chunk.file_id]);
      if (!left.length) await q.query("update import_files set status = 'analyzed' where id = $1", [chunk.file_id]);
      await q.query("update import_jobs set status = 'review', updated_at = now() where id = $1", [chunk.job_id]);
    });
    return { drafts: out.drafts.length, simulated, pageIssues: out.page_issues };
  } catch (e) {
    const err = toAppError(e);
    await db.query("update import_chunks set status = 'failed', error = $2, updated_at = now() where id = $1", [chunkId, err.code]);
    throw err;
  }
}

export async function jobOverview(db: Db, groupId: string) {
  const jobs = await db.query<{ id: string; label: string | null; status: string; created_at: string }>(
    "select id, label, status, created_at from import_jobs where group_id = $1 order by created_at desc limit 30",
    [groupId],
  );
  const files = await db.query<{ id: string; job_id: string; file_name: string; page_count: number; status: string; declared_source_type: string; source_url: string | null; pages_done: number; pages_bad: number; chunks_total: number; chunks_done: number; chunks_failed: number }>(
    `select f.id, f.job_id, f.file_name, f.page_count, f.status, f.declared_source_type, f.source_url,
            (select count(*)::int from import_pages p where p.file_id = f.id) as pages_done,
            (select count(*)::int from import_pages p where p.file_id = f.id and p.quality in ('garbled', 'empty', 'ocr_failed')) as pages_bad,
            (select count(*)::int from import_chunks c where c.file_id = f.id) as chunks_total,
            (select count(*)::int from import_chunks c where c.file_id = f.id and c.status = 'done') as chunks_done,
            (select count(*)::int from import_chunks c where c.file_id = f.id and c.status = 'failed') as chunks_failed
       from import_files f where f.group_id = $1 order by f.created_at desc limit 1000`,
    [groupId],
  );
  return { jobs, files };
}

export async function problemPages(db: Db, groupId: string, fileId: string) {
  await ownedFile(db, groupId, fileId);
  return db.query<{ page_no: number; text: string; method: string; quality: string; quality_score: number | null }>(
    "select page_no, text, method, quality, quality_score::float8 as quality_score from import_pages where file_id = $1 and quality in ('garbled', 'empty', 'ocr_failed') order by page_no",
    [fileId],
  );
}

export async function listDrafts(db: Db, groupId: string, status = "pending") {
  return db.query<{ id: string; job_id: string; chunk_id: string; draft_index: number; payload: { draft: ExamDraft; errors: string[] }; status: string; is_simulated: boolean; ai_model: string | null; exam_id: string | null; file_name: string; page_from: number; page_to: number; created_at: string }>(
    `select d.id, d.job_id, d.chunk_id, d.draft_index, d.payload, d.status, d.is_simulated, d.ai_model, d.exam_id, f.file_name, c.page_from, c.page_to, d.created_at
       from import_drafts d join import_chunks c on c.id = d.chunk_id join import_files f on f.id = c.file_id
      where f.group_id = $1 and d.status = $2 order by d.created_at desc limit 100`,
    [groupId, status],
  );
}

export async function updateDraft(db: Db, groupId: string, draftId: string, input: ExamDraft) {
  const draft = normalizeDraft(input) as ExamDraft;
  const check = examDraftSchema.safeParse(draft);
  const payload = { draft, errors: check.success ? [] : check.error.issues.slice(0, 8).map((x) => `${x.path.join(".")}: ${x.message}`) };
  const r = await db.query(
    `update import_drafts d set payload = $3::jsonb from import_jobs j where d.id = $1 and j.id = d.job_id and j.group_id = $2 and d.status = 'pending' returning d.id`,
    [draftId, groupId, JSON.stringify(payload)],
  );
  if (!r.length) throw new AppError("NOT_FOUND", 404);
  return payload;
}

/**
 * อนุมัติร่างเข้าคลัง: สร้าง exam + เวอร์ชัน (รับรอง Rubric ถ้า approveRubric) ครั้งเดียวเท่านั้น
 * การยืนยันว่าเป็นข้อสอบ NL3 รอบใดเป็นอีกขั้นตอนหนึ่ง (confirmOccurrence) ไม่เกิดอัตโนมัติ
 */
export async function approveDraft(db: Db, groupId: string, ownerId: string, draftId: string, approveRubric: boolean) {
  return db.tx(async (q) => {
    const r = await q.query<{ id: string; status: string; exam_id: string | null; payload: { draft: ExamDraft }; file_id: string }>(
      `select d.id, d.status, d.exam_id, d.payload, c.file_id from import_drafts d join import_chunks c on c.id = d.chunk_id
         join import_jobs j on j.id = d.job_id where d.id = $1 and j.group_id = $2 for update of d`,
      [draftId, groupId],
    );
    const d = r[0];
    if (!d) throw new AppError("NOT_FOUND", 404);
    if (d.status === "approved") return { examId: d.exam_id, already: true };
    // payload เก่าที่ถูกบันทึกเป็นข้อความ JSON (บั๊ก driver เดิม) ก็อ่านได้
    const payload = (typeof d.payload === "string" ? JSON.parse(d.payload) : d.payload) as { draft: ExamDraft };
    const parsed = examDraftSchema.safeParse(normalizeDraft(payload.draft));
    if (!parsed.success) throw new AppError("VALIDATION", 400, parsed.error.issues.slice(0, 5));
    const { examId } = await createExamFromDraft(q, groupId, ownerId, parsed.data, { approve: approveRubric, importFileId: d.file_id });
    await q.query("update import_drafts set status = 'approved', exam_id = $2, reviewed_by = $3, reviewed_at = now() where id = $1", [draftId, examId, ownerId]);
    return { examId, already: false };
  });
}

export async function rejectDraft(db: Db, groupId: string, ownerId: string, draftId: string) {
  await db.query(
    `update import_drafts d set status = 'rejected', reviewed_by = $3, reviewed_at = now() from import_jobs j
      where d.id = $1 and j.id = d.job_id and j.group_id = $2 and d.status = 'pending'`,
    [draftId, groupId, ownerId],
  );
}

/** คีย์ตรวจโจทย์ซ้ำ: รูปแบบ + แผนก + ชื่อโจทย์ที่ตัดช่องว่าง/เครื่องหมายออก (ไฟล์รวมข้อสอบหลายชุดมีโจทย์เดียวกันซ้ำกัน) */
export const dupKey = (format: string, ward: string, title: string) =>
  `${format}|${ward}|${title.toLowerCase().replace(/\(สาธิต\)/g, "").replace(/[\s\p{P}\p{S}]+/gu, "")}`;

/**
 * อนุมัติร่างทีละหลายข้อ (เฉพาะเจ้าของกลุ่ม)
 * - ร่างที่ชื่อซ้ำกับโจทย์ในคลัง/ร่างก่อนหน้า → ไม่สร้างโจทย์ใหม่ แต่เพิ่มแหล่งที่มาให้โจทย์เดิม (หลักฐานความถี่ไม่หาย) แล้วปิดร่างเป็น approved
 * - ร่างที่ยังไม่ผ่าน schema หลังแก้อัตโนมัติ → ข้ามไว้ให้แก้เอง
 * - ทำทีละข้อในทรานแซกชันของตัวเอง และหยุดเมื่อใกล้หมดเวลา (client เรียกซ้ำจนครบ)
 */
export async function bulkApproveDrafts(
  db: Db,
  groupId: string,
  ownerId: string,
  opts: { approveRubric: boolean; format?: "OSCE" | "MEQ"; ward?: string; budgetMs?: number },
) {
  const started = Date.now();
  const budget = opts.budgetMs ?? 45_000;
  const drafts = await db.query<{ id: string; payload: { draft: ExamDraft } | string; file_id: string }>(
    `select d.id, d.payload, c.file_id from import_drafts d join import_chunks c on c.id = d.chunk_id join import_jobs j on j.id = d.job_id
      where j.group_id = $1 and d.status = 'pending'
        and ($2::text is null or d.payload->'draft'->>'format' = $2) and ($3::text is null or d.payload->'draft'->>'ward' = $3)
      order by d.created_at, d.draft_index`,
    [groupId, opts.format ?? null, opts.ward ?? null],
  );
  const existing = new Map<string, string>();
  for (const e of await db.query<{ id: string; format: string; ward: string; title: string }>(
    "select id, format, ward, title from exams where group_id = $1 and not is_demo order by created_at",
    [groupId],
  )) {
    const k = dupKey(e.format, e.ward, e.title);
    if (!existing.has(k)) existing.set(k, e.id);
  }

  const res = { approved: 0, merged: 0, noRubric: 0, invalid: 0, failed: 0, remaining: 0 };
  for (let i = 0; i < drafts.length; i++) {
    if (Date.now() - started > budget) {
      res.remaining = drafts.length - i;
      break;
    }
    const row = drafts[i];
    const payload = (typeof row.payload === "string" ? JSON.parse(row.payload) : row.payload) as { draft: ExamDraft };
    const parsed = examDraftSchema.safeParse(normalizeDraft(payload.draft));
    if (!parsed.success) {
      res.invalid++;
      continue;
    }
    const d = parsed.data;
    const key = dupKey(d.format, d.ward, d.title);
    const dup = existing.get(key);
    if (dup) {
      await db.tx(async (q) => {
        for (const s of d.sources) {
          await q.query(
            `insert into exam_sources (group_id, exam_id, import_file_id, file_name, source_url, drive_file_id, source_type, year_be, round_no, page_from, page_to, quote, evidence_note)
             select $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13
              where not exists (select 1 from exam_sources x where x.exam_id = $2 and x.file_name = $4 and x.page_from is not distinct from $10)`,
            [groupId, dup, row.file_id, s.file_name, s.source_url ?? null, s.drive_file_id ?? null, s.source_type, s.year_be, s.round_no, s.page_from, s.page_to, s.quote, s.evidence_note ?? null],
          );
        }
        await q.query("update import_drafts set status = 'approved', exam_id = $2, reviewed_by = $3, reviewed_at = now() where id = $1 and status = 'pending'", [row.id, dup, ownerId]);
      });
      res.merged++;
      continue;
    }
    // ร่างที่ AI ไม่ได้แยกเกณฑ์ให้ รับรอง Rubric ไม่ได้ → เข้าคลังเป็นร่างให้ไปเติมเกณฑ์เอง
    const canApprove = opts.approveRubric && d.items.length > 0;
    try {
      const r = await approveDraft(db, groupId, ownerId, row.id, canApprove);
      if (r.examId) existing.set(key, r.examId);
      if (opts.approveRubric && !canApprove) res.noRubric++;
      else res.approved++;
    } catch {
      // ข้อที่พลาดยังค้างเป็นร่าง ให้กดอนุมัติทีละข้อเพื่อดูสาเหตุ — ไม่ทำให้ทั้งชุดหยุด
      res.failed++;
    }
  }
  return res;
}

export async function countPendingDrafts(db: Db, groupId: string) {
  return (
    await db.query<{ n: number }>(
      "select count(*)::int n from import_drafts d join import_jobs j on j.id = d.job_id where j.group_id = $1 and d.status = 'pending'",
      [groupId],
    )
  )[0].n;
}
