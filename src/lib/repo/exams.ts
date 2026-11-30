import { z } from "zod";
import { chatJson } from "../ai/openai";
import { RUBRIC_DRAFT_SCHEMA } from "../ai/json-schemas";
import { RUBRIC_DRAFTER_PROMPT } from "../ai/prompts";
import { config } from "../config";
import type { Db } from "../db";
import { AppError } from "../errors";
import { examDraftSchema, rubricItemSchema, type ExamDraft, type Ward } from "../schemas";

export type BankExam = {
  id: string;
  format: "OSCE" | "MEQ";
  ward: Ward;
  title: string;
  title_en: string | null;
  station_kind: string | null;
  default_minutes: number;
  status: "draft" | "approved" | "archived";
  is_demo: boolean;
  topic_key: string | null;
  topic_name_th: string | null;
  topic_name_en: string | null;
  version_status: string | null;
  sources: { source_type: string; year_be: number | null; round_no: number | null; file_name: string }[];
  part_count: number;
  item_count: number;
  confirmed_sittings: number;
};

/** คลังโจทย์: สมาชิกเห็นเฉพาะที่อนุมัติแล้ว เจ้าของเห็นร่างด้วย */
export async function listBank(db: Db, groupId: string, isOwner: boolean): Promise<BankExam[]> {
  return db.query<BankExam>(
    `select e.id, e.format, e.ward, e.title, e.title_en, e.station_kind, e.default_minutes, e.status, e.is_demo,
            t.key as topic_key, t.name_th as topic_name_th, t.name_en as topic_name_en,
            (select status from rubric_versions v where v.exam_id = e.id order by version_no desc limit 1) as version_status,
            coalesce((select json_agg(json_build_object('source_type', s.source_type, 'year_be', s.year_be, 'round_no', s.round_no, 'file_name', s.file_name))
                        from exam_sources s where s.exam_id = e.id), '[]'::json) as sources,
            (select count(*)::int from meq_parts p where p.version_id = e.current_version_id) as part_count,
            (select count(*)::int from rubric_items i where i.version_id = e.current_version_id) as item_count,
            coalesce((select f.sitting_count from topic_frequency f where f.topic_id = e.topic_id), 0)::int as confirmed_sittings
       from exams e left join topics t on t.id = e.topic_id
      where e.group_id = $1 and (e.status = 'approved' or ($2 and e.status = 'draft'))
      order by e.format, e.ward, e.title`,
    [groupId, isOwner],
  );
}

export type PracticeExam = {
  id: string;
  format: "OSCE" | "MEQ";
  ward: Ward;
  title: string;
  title_en: string | null;
  station_kind: string | null;
  default_minutes: number;
  is_demo: boolean;
  version_id: string;
  version_no: number;
  stem: string;
  stem_en: string | null;
  part_count: number;
  item_count: number;
};

/** ข้อมูลที่ผู้ฝึกเห็นก่อนเริ่ม: โจทย์หลักเท่านั้น ไม่มี Rubric และไม่มีพาร์ทอนาคต */
export async function getPracticeExam(db: Db, groupId: string, examId: string): Promise<PracticeExam> {
  const rows = await db.query<PracticeExam>(
    `select e.id, e.format, e.ward, e.title, e.title_en, e.station_kind, e.default_minutes, e.is_demo,
            v.id as version_id, v.version_no, v.stem, case when v.stem_en_approved then v.stem_en end as stem_en,
            (select count(*)::int from meq_parts p where p.version_id = v.id) as part_count,
            (select count(*)::int from rubric_items i where i.version_id = v.id) as item_count
       from exams e join rubric_versions v on v.id = e.current_version_id and v.status = 'approved'
      where e.id = $1 and e.group_id = $2 and e.status = 'approved'`,
    [examId, groupId],
  );
  if (!rows[0]) throw new AppError("EXAM_NOT_AVAILABLE", 404);
  return rows[0];
}

async function upsertTopic(q: Db, groupId: string, d: ExamDraft): Promise<string> {
  const r = await q.query<{ id: string }>(
    `insert into topics (group_id, key, name_th, name_en, ward, synonyms) values ($1, $2, $3, $4, $5, $6::text[])
     on conflict (group_id, key) do update
       set synonyms = (select array(select distinct unnest(topics.synonyms || excluded.synonyms))),
           name_en = coalesce(topics.name_en, excluded.name_en)
     returning id`,
    [groupId, d.topic.key, d.topic.name_th, d.topic.name_en ?? null, d.ward, d.topic.synonyms],
  );
  return r[0].id;
}

/** เขียนเนื้อหา (โจทย์/พาร์ท/เกณฑ์/ลำดับ) ลงเวอร์ชันใหม่สถานะ ai_draft */
async function insertVersion(q: Db, examId: string, versionNo: number, d: ExamDraft, userId: string | null) {
  const v = await q.query<{ id: string }>(
    `insert into rubric_versions (exam_id, version_no, status, stem, stem_en, stem_en_approved, pass_score, pass_score_origin, created_by)
     values ($1, $2, 'ai_draft', $3, $4, $5, $6, $7, $8) returning id`,
    [examId, versionNo, d.stem, d.stem_en ?? null, Boolean(d.stem_en), d.pass_score, d.pass_score_origin, userId],
  );
  const vid = v[0].id;
  let n = 0;
  for (const it of d.items) {
    n++;
    await q.query(
      `insert into rubric_items (version_id, part_no, item_no, code, text, text_en, text_en_approved, allowed_scores, key_points, origin, source_ref)
       values ($1, $2, $3, $4, $5, $6, $7, $8::numeric[], $9::text[], $10, $11)`,
      [vid, it.part_no, n, it.code, it.text, it.text_en ?? null, Boolean(it.text_en), [...it.allowed_scores].sort((a, b) => b - a), it.key_points, it.origin, it.source_ref ?? null],
    );
  }
  for (const p of d.parts) {
    await q.query(
      `insert into meq_parts (version_id, part_no, reveal_text, reveal_text_en, question, question_en, en_approved)
       values ($1, $2, $3, $4, $5, $6, $7)`,
      [vid, p.part_no, p.reveal_text, p.reveal_text_en ?? null, p.question, p.question_en ?? null, Boolean(p.question_en)],
    );
  }
  for (const r of d.order_rules) {
    await q.query("insert into procedure_steps (version_id, before_code, after_code, rule_text) values ($1, $2, $3, $4)", [vid, r.before_code, r.after_code, r.rule_text]);
  }
  return vid;
}

/**
 * สร้างข้อสอบจากร่าง (ใช้ทั้งตอนอนุมัติร่างนำเข้าและ seed)
 * approve=true จะรับรอง Rubric ทันที; ร่างที่มีเกณฑ์จาก AI ต้องให้ผู้ดูแลยืนยันเอง
 */
export async function createExamFromDraft(
  db: Db,
  groupId: string,
  userId: string | null,
  input: ExamDraft,
  opts: { approve: boolean; isDemo?: boolean; importFileId?: string | null },
) {
  const d = examDraftSchema.parse(input);
  return db.tx(async (q) => {
    const topicId = await upsertTopic(q, groupId, d);
    const e = await q.query<{ id: string }>(
      `insert into exams (group_id, topic_id, format, ward, title, title_en, station_kind, default_minutes, status, is_demo, created_by)
       values ($1, $2, $3, $4, $5, $6, $7, $8, 'draft', $9, $10) returning id`,
      [groupId, topicId, d.format, d.ward, d.title, d.title_en ?? null, d.station_kind, d.default_minutes, Boolean(opts.isDemo), userId],
    );
    const examId = e[0].id;
    const vid = await insertVersion(q, examId, 1, d, userId);
    for (const s of d.sources) {
      await q.query(
        `insert into exam_sources (group_id, exam_id, import_file_id, file_name, source_url, drive_file_id, source_type, year_be, round_no, page_from, page_to, quote, evidence_note)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
        [groupId, examId, opts.importFileId ?? null, s.file_name, s.source_url ?? null, s.drive_file_id ?? null, s.source_type, s.year_be, s.round_no, s.page_from, s.page_to, s.quote, s.evidence_note ?? null],
      );
    }
    if (opts.approve) {
      if (!userId) throw new AppError("FORBIDDEN", 403);
      await q.query("select app_approve_version($1, $2)", [vid, userId]);
    }
    return { examId, versionId: vid };
  });
}

/** แก้โจทย์/Rubric = สร้างเวอร์ชันใหม่เสมอ (attempt เดิมยังชี้เวอร์ชันเก่า) */
export async function createNewVersion(db: Db, groupId: string, ownerId: string, examId: string, input: ExamDraft, approve: boolean) {
  const d = examDraftSchema.parse(input);
  return db.tx(async (q) => {
    const ex = await q.query<{ id: string }>("select id from exams where id = $1 and group_id = $2 for update", [examId, groupId]);
    if (!ex[0]) throw new AppError("NOT_FOUND", 404);
    // ลบร่าง ai_draft ที่ยังไม่ถูกใช้ เพื่อไม่ให้มีร่างค้างหลายชุด
    await q.query(
      `delete from rubric_versions v where v.exam_id = $1 and v.status = 'ai_draft'
         and not exists (select 1 from user_attempts a where a.rubric_version_id = v.id)`,
      [examId],
    );
    const nextNo = (await q.query<{ n: number }>("select coalesce(max(version_no), 0)::int + 1 as n from rubric_versions where exam_id = $1", [examId]))[0].n;
    const topicId = await upsertTopic(q, groupId, d);
    await q.query(
      `update exams set topic_id = $2, ward = $3, title = $4, title_en = $5, station_kind = $6, default_minutes = $7, updated_at = now() where id = $1`,
      [examId, topicId, d.ward, d.title, d.title_en ?? null, d.station_kind, d.default_minutes],
    );
    const vid = await insertVersion(q, examId, nextNo, d, ownerId);
    if (approve) await q.query("select app_approve_version($1, $2)", [vid, ownerId]);
    return { examId, versionId: vid, versionNo: nextNo };
  });
}

export async function approveVersion(db: Db, ownerId: string, versionId: string) {
  await db.query("select app_approve_version($1, $2)", [versionId, ownerId]);
}

export type VersionDetail = {
  version: { id: string; version_no: number; status: string; stem: string; stem_en: string | null; pass_score: number | null; pass_score_origin: string | null };
  items: { code: string; part_no: number | null; item_no: number; text: string; text_en: string | null; text_en_approved: boolean; allowed_scores: number[]; key_points: string[]; origin: string; source_ref: string | null }[];
  parts: { part_no: number; reveal_text: string | null; reveal_text_en: string | null; question: string; question_en: string | null; en_approved: boolean }[];
  rules: { before_code: string; after_code: string; rule_text: string }[];
};

/** อ่าน Rubric ของเวอร์ชัน — ใช้ฝั่งเซิร์ฟเวอร์ตอนตรวจและหน้าผล ไม่ส่งให้ client ระหว่างสอบ */
export async function getVersionDetail(db: Db, versionId: string): Promise<VersionDetail> {
  const v = await db.query<VersionDetail["version"]>(
    "select id, version_no, status, stem, stem_en, pass_score::float8 as pass_score, pass_score_origin from rubric_versions where id = $1",
    [versionId],
  );
  if (!v[0]) throw new AppError("NOT_FOUND", 404);
  const items = await db.query<VersionDetail["items"][number]>(
    `select code, part_no, item_no, text, text_en, text_en_approved, allowed_scores::float8[] as allowed_scores, key_points, origin, source_ref
       from rubric_items where version_id = $1 order by part_no nulls first, item_no`,
    [versionId],
  );
  const parts = await db.query<VersionDetail["parts"][number]>(
    "select part_no, reveal_text, reveal_text_en, question, question_en, en_approved from meq_parts where version_id = $1 order by part_no",
    [versionId],
  );
  const rules = await db.query<VersionDetail["rules"][number]>(
    "select before_code, after_code, rule_text from procedure_steps where version_id = $1 order by before_code",
    [versionId],
  );
  return { version: v[0], items, parts, rules };
}

/** สำหรับหน้าแก้ไขของเจ้าของ: แปลงเวอร์ชันล่าสุดกลับเป็นรูปแบบร่าง */
export async function getExamAsDraft(db: Db, groupId: string, examId: string) {
  const e = await db.query<{ id: string; format: "OSCE" | "MEQ"; ward: Ward; title: string; title_en: string | null; station_kind: ExamDraft["station_kind"]; default_minutes: number; status: string; is_demo: boolean; key: string | null; name_th: string | null; name_en: string | null; synonyms: string[] | null; latest_version: string | null; current_version_id: string | null }>(
    `select e.id, e.format, e.ward, e.title, e.title_en, e.station_kind, e.default_minutes, e.status, e.is_demo, e.current_version_id,
            t.key, t.name_th, t.name_en, t.synonyms,
            (select id from rubric_versions v where v.exam_id = e.id order by version_no desc limit 1) as latest_version
       from exams e left join topics t on t.id = e.topic_id where e.id = $1 and e.group_id = $2`,
    [examId, groupId],
  );
  const ex = e[0];
  if (!ex || !ex.latest_version) throw new AppError("NOT_FOUND", 404);
  const det = await getVersionDetail(db, ex.latest_version);
  const sources = await db.query<ExamDraft["sources"][number] & { id: string }>(
    `select id, file_name, source_url, drive_file_id, source_type, year_be, round_no, page_from, page_to, quote, evidence_note from exam_sources where exam_id = $1 order by created_at`,
    [examId],
  );
  const versions = await db.query<{ id: string; version_no: number; status: string; approved_at: string | null; attempts: number }>(
    `select v.id, v.version_no, v.status, v.approved_at, (select count(*)::int from user_attempts a where a.rubric_version_id = v.id) as attempts
       from rubric_versions v where v.exam_id = $1 order by version_no desc`,
    [examId],
  );
  const draft: ExamDraft = {
    format: ex.format,
    ward: ex.ward,
    title: ex.title,
    title_en: ex.title_en,
    station_kind: ex.station_kind,
    default_minutes: ex.default_minutes,
    topic: { key: ex.key ?? "untitled", name_th: ex.name_th ?? ex.title, name_en: ex.name_en, synonyms: ex.synonyms ?? [] },
    stem: det.version.stem,
    stem_en: det.version.stem_en,
    pass_score: det.version.pass_score,
    pass_score_origin: det.version.pass_score_origin as ExamDraft["pass_score_origin"],
    parts: det.parts.map((p) => ({ part_no: p.part_no, reveal_text: p.reveal_text, reveal_text_en: p.reveal_text_en, question: p.question, question_en: p.question_en })),
    items: det.items.map((i) => ({ code: i.code, part_no: i.part_no, text: i.text, text_en: i.text_en, allowed_scores: i.allowed_scores, key_points: i.key_points, origin: i.origin as "source", source_ref: i.source_ref })),
    order_rules: det.rules,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    sources: sources.map(({ id: _id, ...s }) => s),
  };
  return { exam: ex, draft, versionStatus: det.version.status, latestVersionId: ex.latest_version, sources, versions };
}

const rubricDraftZod = z.object({
  items: z.array(z.object({ code: z.string(), part_no: z.number().int().nullable(), text: z.string(), allowed_scores: z.array(z.number()), key_points: z.array(z.string()) })),
});

/** โจทย์ในคลังที่ยังไม่มีเกณฑ์เลย (ร่างเวอร์ชันล่าสุดไม่มี rubric_items) */
export async function listExamsWithoutRubric(db: Db, groupId: string) {
  return db.query<{ id: string; version_id: string }>(
    `select e.id, v.id as version_id from exams e
       join lateral (select id, status from rubric_versions v where v.exam_id = e.id order by version_no desc limit 1) v on true
      where e.group_id = $1 and not e.is_demo and v.status = 'ai_draft'
        and not exists (select 1 from rubric_items i where i.version_id = v.id)
      order by e.created_at`,
    [groupId],
  );
}

/**
 * ให้ AI ร่างเกณฑ์ให้โจทย์ที่ไม่มีเฉลย แล้วเพิ่มลงร่างเวอร์ชันเดิม (ยังไม่รับรอง — origin = ai_draft ทุกข้อ)
 * ตรวจผล AI ด้วย rubricItemSchema และ part_no ต้องมีอยู่จริง ข้อที่ผิดรูปจะถูกตัดทิ้ง
 */
export async function aiDraftRubric(db: Db, groupId: string, examId: string): Promise<{ added: number }> {
  const ex = (
    await db.query<{ format: string; ward: string; title: string; version_id: string; status: string; stem: string }>(
      `select e.format, e.ward, e.title, v.id as version_id, v.status, v.stem from exams e
         join lateral (select * from rubric_versions v where v.exam_id = e.id order by version_no desc limit 1) v on true
        where e.id = $1 and e.group_id = $2`,
      [examId, groupId],
    )
  )[0];
  if (!ex) throw new AppError("NOT_FOUND", 404);
  if (ex.status !== "ai_draft") throw new AppError("RUBRIC_VERSION_LOCKED", 409);
  const parts = await db.query<{ part_no: number; reveal_text: string | null; question: string }>(
    "select part_no, reveal_text, question from meq_parts where version_id = $1 order by part_no",
    [ex.version_id],
  );
  const out = await chatJson({
    model: config.importModel,
    system: RUBRIC_DRAFTER_PROMPT,
    name: "rubric_draft",
    schema: RUBRIC_DRAFT_SCHEMA,
    zod: rubricDraftZod,
    payload: { format: ex.format, ward: ex.ward, title: ex.title, stem: ex.stem, parts },
  });
  const partNos = new Set(parts.map((p) => p.part_no));
  const used = new Set<string>();
  const items = out.items
    .map((it, i) => ({
      ...it,
      code: (it.code.replace(/[^A-Za-z0-9_.-]/g, "_").slice(0, 16) || "C") + (used.has(it.code) ? `_${i}` : ""),
      part_no: ex.format === "MEQ" ? it.part_no : null,
      allowed_scores: [...new Set(it.allowed_scores.filter((s) => s >= 0 && s <= 100))].sort((a, b) => b - a),
      origin: "ai_draft" as const,
      source_ref: null,
    }))
    .filter((it) => {
      const ok = rubricItemSchema.safeParse(it).success && (ex.format !== "MEQ" || (it.part_no != null && partNos.has(it.part_no))) && !used.has(it.code);
      if (ok) used.add(it.code);
      return ok;
    });
  if (!items.length) return { added: 0 };
  await db.tx(async (q) => {
    // กันกดซ้อน: เพิ่มเฉพาะเมื่อยังไม่มีเกณฑ์
    const has = await q.query("select 1 from rubric_items where version_id = $1 limit 1", [ex.version_id]);
    if (has.length) return;
    let n = 0;
    for (const it of items) {
      await q.query(
        `insert into rubric_items (version_id, part_no, item_no, code, text, allowed_scores, key_points, origin, source_ref)
         values ($1, $2, $3, $4, $5, $6::numeric[], $7::text[], 'ai_draft', null)`,
        [ex.version_id, it.part_no, ++n, it.code, it.text.trim(), it.allowed_scores, it.key_points.map((k) => k.trim()).filter(Boolean).slice(0, 30)],
      );
    }
  });
  return { added: items.length };
}

/** รับรอง Rubric ร่างจาก AI ของทุกโจทย์ที่มีเกณฑ์แล้วแต่ยังไม่รับรอง */
export async function approveAllDraftRubrics(db: Db, groupId: string, ownerId: string) {
  const rows = await db.query<{ version_id: string }>(
    `select v.id as version_id from exams e
       join lateral (select id, status from rubric_versions v where v.exam_id = e.id order by version_no desc limit 1) v on true
      where e.group_id = $1 and not e.is_demo and v.status = 'ai_draft'
        and exists (select 1 from rubric_items i where i.version_id = v.id)`,
    [groupId],
  );
  let ok = 0;
  for (const r of rows) {
    try {
      await db.query("select app_approve_version($1, $2)", [r.version_id, ownerId]);
      ok++;
    } catch {
      /* ข้อที่รับรองไม่ได้ยังค้างให้แก้เอง */
    }
  }
  return { approved: ok, total: rows.length };
}
